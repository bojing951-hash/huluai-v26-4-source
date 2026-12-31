// No live invocation. File tests use only empty synthetic schemas. Only the
// controlled transport ever receives game requests, always on a temporary port.
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {once} from 'node:events'
import {chmodSync,copyFileSync,existsSync,linkSync,lstatSync,mkdtempSync,readdirSync,readFileSync,
  renameSync,symlinkSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {userInfo} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {cloudChat,hasAccountTransport} from '../cloud-chat.mjs'
import {library} from '../server.mjs'
import {startV26} from '../tools/v26-local.mjs'
import {accountGate,trialStore,trialOptions,trialConfig,checkTerminal} from '../tools/v26-3-runtime.mjs'
import {args,fakeEnv,unsafe} from './v25-0-fixture.mjs'
import {check,same,client,sandbox,peer,read,write,next,deferred} from './v26-fixture.mjs'

const root=resolve(fileURLToPath(new URL('../',import.meta.url)))
const script=join(root,'tools','v26-3-trial.mjs')
const fresh={create:true,limit:3},saved={create:false,limit:3}
const workspace=()=>mkdtempSync(join(root,'.build','v263-guard-'))
const env={PATH:process.env.PATH,HOME:userInfo().homedir,LANG:'en_US.UTF-8'}
const flag='--approve-live-trial'
const batch='v263-personal-01'

test('M1 默认关闭、静态预检、独立配置与严格终端参数',()=>{
 const run=(argv,extra={})=>spawnSync(process.execPath,[script,...argv],{
   env:{...env,...extra},encoding:'utf8',timeout:10000,cwd:root})
 const initial=run([],{QIANJING_V25_LIVE:'deepseek',QIANJING_V25_LIMIT:'33'})
 check(initial.status===0&&initial.stdout.includes('默认关闭')&&!initial.stderr)
 const preflight=run(['--check'])
 check(preflight.status===0&&preflight.stdout.includes('deepseek-flash')&&preflight.stdout.includes('未启用')&&
   !unsafe(preflight.stdout+preflight.stderr))
 check(run(['--check','--new']).status===1)
 check(run([flag,'--new','--limit=3'],{NODE_TEST_CONTEXT:'isolated'}).status===1)
 same(trialOptions([flag,'--new','--limit=3']),fresh)
 same(trialOptions([flag,'--reopen','--limit=3']),saved)
 for(const argv of [[],[flag],[flag,'--new'],[flag,'--limit=1'],['--new','--limit=3'],
   [flag,'--new','--reopen','--limit=3'],[flag,'--reopen','--limit=2','--limit=3'],
   ...['0','-1','01','1.2','+2','2e2','9007199254740992',''].map(v=>[flag,'--new','--limit='+v]),
   ...['--new','--test-store','--port=0','--key=x','--url=x','--path=x','--profile=A'].map(v=>[flag,'--new','--limit=1',v])])
   assert.throws(()=>trialOptions(argv))
 const tty={isTTY:true},terminal={stdin:tty,stdout:tty,stderr:tty,execArgv:[],env}
 checkTerminal(terminal)
 for(const k of ['NODE_TEST_CONTEXT','NODE_OPTIONS','NODE_DEBUG','NODE_TLS_REJECT_UNAUTHORIZED','DEEPSEEK_API_KEY',
   'QIANJING_V25_LIMIT','QIANJING_V25_LIVE','QIANJING_V25_KEYCHAIN','HTTP_PROXY','NODE_PATH'])
   assert.throws(()=>checkTerminal({...terminal,env:{...env,[k]:'test'}}))
 for(const override of [{stdin:{}},{stdout:{}},{stderr:{}},{execArgv:['--inspect']}])
   assert.throws(()=>checkTerminal({...terminal,...override}))
 same(trialConfig(3),{args:['--test-store','--v25','--profile=deepseek'],env:{
   QIANJING_V25_BATCH:batch,QIANJING_V25_LIMIT:'3',QIANJING_V25_LIVE:'deepseek',QIANJING_V25_KEYCHAIN:'1'}})
})

test('M1 门禁在占用端口时零次取凭据，就绪前只返回 503，初始化失败释放自身资源',async t=>{
 const taken=createServer((req,res)=>res.end('available'))
 taken.listen(0,'127.0.0.1')
 await once(taken,'listening')
 t.after(()=>taken.close())
 const port=taken.address().port
 let reads=0,closes=0
 const credentialError=()=>{reads++;throw Error('合成凭据不可用')}
 await assert.rejects(accountGate(port,credentialError),{code:'EADDRINUSE'})
 check(reads===0&&await (await fetch('http://127.0.0.1:'+port+'/')).text()==='available')
 let reserved
 await assert.rejects(accountGate(0,async url=>{
   reserved=Number(new URL(url).port)
   for(const path of ['','api','v26/api','v26/auth']){
     const res=await fetch(url+path,{method:path?'POST':'GET'})
     check(res.status===503&&!res.headers.has('set-cookie')&&!await res.text())
   }
   credentialError()
 }),/合成凭据不可用/)
 check(reads===1)
 await assert.rejects(accountGate(reserved,()=>({version:24,worldModes:true,close(){closes++}})),/核对失败/)
 check(closes===1)
 await assert.rejects(accountGate(reserved,credentialError),/合成凭据不可用/)
 check(reads===2)
})

// Retag an empty schema to test read-only validation. Never retag a transport,
// an account, a game, or a dispatch record as a live model response.
function schema(template){
 const data=workspace(),store=trialStore(data,fresh)
 store.prepare()
 const {file}=store,folder=dirname(file),marker=folder+'.batch'
 copyFileSync(template,file)
 write(file,db=>{
   check(db.prepare('SELECT count(*) n FROM dispatch').get().n===0)
   db.exec('PRAGMA application_id=0x514a0126')
   db.prepare("UPDATE batches SET batch=?,source='deepseek',cap=3").run(batch)
 })
 return {data,folder,file,marker}
}

test('M1 私有目录、独占批次、权限、链接、旁文件、缺库与丢目录均在凭据前拒绝',async t=>{
 const source=await sandbox(t)
 await source.close()
 let reads=0
 const open=(data,options=saved)=>{trialStore(data,options);reads++}
 const data=workspace()
 assert.throws(()=>open(data))
 const store=trialStore(data,fresh)
 check(!existsSync(dirname(store.file)))
 store.prepare()
 check((lstatSync(dirname(store.file)).mode&0o777)===0o700)
 assert.throws(()=>open(data,fresh))
 assert.throws(()=>open(data))
 renameSync(dirname(store.file),join(data,'lost'))
 assert.throws(()=>open(data,fresh))
 assert.throws(()=>open(data))
 const other=join(data,'sample')
 writeFileSync(other,'isolated',{mode:0o600})
 for(const change of [
   ({file})=>linkSync(file,file+'.link'),
   ({file})=>linkSync(file,join(workspace(),'copy')),
   ({file})=>{symlinkSync(other,file+'-wal');writeFileSync(file+'-shm','',{mode:0o600})},
   ({file})=>{linkSync(other,file+'-shm');writeFileSync(file+'-wal','',{mode:0o600})},
   ({file})=>{for(const suffix of ['-shm','-wal'])writeFileSync(file+suffix,'wrong',{mode:0o600})},
   ({file})=>writeFileSync(file+'-unexpected','x',{mode:0o600}),
   ({file})=>chmodSync(file,0o640),
   ({folder})=>chmodSync(folder,0o750),
   ({marker})=>chmodSync(marker,0o644),
   ({marker})=>writeFileSync(marker,'wrong'),
   ({data})=>chmodSync(data,0o755),
   ({file})=>{renameSync(file,join(workspace(),'old'));symlinkSync(other,file)},
   ({folder})=>{renameSync(folder,folder+'.old');symlinkSync(folder+'.old',folder)}]){
   const entry=schema(source.path)
   change(entry)
   assert.throws(()=>open(entry.data))
 }
 const entry=schema(source.path),alias=join(workspace(),'alias')
 symlinkSync(entry.data,alias)
 assert.throws(()=>open(alias))
 assert.throws(()=>open(entry.data,{...saved,limit:4}))
 assert.throws(()=>open(entry.data,fresh))
 check(reads===0&&readFileSync(other,'utf8')==='isolated')
 const verified=trialStore(entry.data,saved)
 same(readdirSync(entry.folder),['trial.sqlite'])
 write(entry.file,db=>{
   db.exec('BEGIN IMMEDIATE; COMMIT')
   check(lstatSync(entry.file+'-wal').size===0&&lstatSync(entry.file+'-shm').size>=32768)
   same(verified.usage(),{limit:3,used:0,remaining:3,groups:[]})
   db.exec('BEGIN IMMEDIATE; INSERT INTO dispatch VALUES(\'test\',\'v263-personal-01\',\'local\',NULL); COMMIT')
   // Uncheckpointed WAL damage cannot be hidden by an immutable read.
   assert.throws(()=>trialStore(entry.data,saved))
 })
 const race=schema(source.path),pending=trialStore(race.data,saved)
 linkSync(other,race.file+'-journal')
 assert.throws(()=>pending.prepare())
})

test('M1 只读重开拒绝异库、损坏、错误版本、来源、批次、上限与派发异常',async t=>{
 const s=await sandbox(t)
 await s.close()
 let reads=0
 for(const sql of ['PRAGMA application_id=0x514a0026','PRAGMA application_id=0x514a0025','PRAGMA user_version=261',
   "UPDATE batches SET source='controlled'","UPDATE batches SET batch='other'",'UPDATE batches SET cap=4',
   "INSERT INTO batches VALUES('extra','deepseek',3)",'DROP TABLE invites','DROP TABLE world_meta',
   "INSERT INTO dispatch VALUES('x','other','sample',NULL)",
   "INSERT INTO dispatch VALUES('x','v263-personal-01','sample',NULL)",
   "WITH nums(i) AS (VALUES(1),(2),(3),(4)) INSERT INTO dispatch SELECT i,'v263-personal-01','sample',NULL FROM nums",
   'damaged']){
   const {data,file}=schema(s.path)
   if(sql==='damaged')writeFileSync(file,'invalid')
   else write(file,db=>db.exec(sql))
   const before=readFileSync(file)
   assert.throws(()=>{trialStore(data,saved);reads++})
   check(readFileSync(file).equals(before))
   same(readdirSync(dirname(file)),['trial.sqlite'])
 }
 check(reads===0)
 const opt={testStore:true,request:s.h.request,inspectBody:s.h.inspectBody}
 const isolated=join(mkdtempSync(join(dirname(dirname(s.path)),'run-')),'trial.sqlite')
 copyFileSync(schema(s.path).file,isolated)
 const before=readFileSync(isolated)
 await assert.rejects(startV26({...opt,path:isolated,reopen:true}))
 same(readdirSync(dirname(isolated)),['trial.sqlite'])
 assert.throws(()=>library(isolated))
 check(readFileSync(isolated).equals(before))
 same(readdirSync(dirname(isolated)),['trial.sqlite'])
 for(const extra of [{port:4183},{env:{QIANJING_V25_LIVE:'deepseek'}},{kind:'liveTrial'},{path:isolated}])
   await assert.rejects(startV26({...opt,...extra}))
 check(s.h.calls.length===0)
})

test('M1 受控传输不能冒用正式来源，错模式或假配置均不能建库',async()=>{
 const h=peer()
 const controlled=cloudChat(args('deepseek'),fakeEnv(3,'v26-synthetic'),h)
 check(hasAccountTransport(controlled,'controlled')&&!hasAccountTransport(controlled,'liveTrial'))
 const file=join(workspace(),'trial.sqlite')
 for(const [cloud,kind,create] of [[controlled,'liveTrial',true],[controlled,'other',true],[controlled,'controlled',false],
   [{...controlled},'controlled',true],[cloudChat(args('deepseek'),fakeEnv(3,'other'),h),'controlled',true],
   [cloudChat(args('A'),fakeEnv(3,'v26-synthetic'),h),'controlled',true]]){
   assert.throws(()=>library(file,true,cloud.send,undefined,{newVersion:24,cloud,accountMode:{kind,create}}))
   check(!existsSync(file))
 }
 check(h.calls.length===0)
})

test('M2 预留套接字交给完整账号页面，受控双端读写，重启保留原库与批次',async t=>{
 const h=peer(),file=join(workspace(),'trial.sqlite')
 const launch=async create=>{
   const cloud=cloudChat(args('deepseek'),fakeEnv(3,'v26-synthetic'),h)
   const service=await accountGate(0,()=>library(file,true,cloud.send,undefined,
     {newVersion:24,cloud,accountMode:{kind:'controlled',create}}))
   t.after(service.close)
   return service
 }
 const s=await launch(true)
 const html=await (await fetch(s.url)).text()
 check(html.includes('data-accounts')&&html.includes('data-world-modes')&&html.includes('data-section-breaks')&&
   !html.includes('data-live-trial')&&!unsafe(html))
 const a=client(s),b=client(s)
 check((await a.request({type:'worlds'})).status===401&&(await a.request({type:'worlds'},{route:'api'})).status===404)
 const credentials=await a.register()
 check((await b.auth('login',credentials)).status===200)
 const world=await a.begin('合成测试用世界。','create')
 for(const key of ['batch','model','source','profile','limit','owner','accountMode','guideRevision','provider']){
   const res=await b.request({...next(world,'只核对。'),[key]:'test'})
   check(res.status===400&&!unsafe(res.raw))
 }
 check(h.calls.length===2)
 const accepted=deferred(),finish=deferred(),controller=new AbortController()
 h.chat=async()=>{accepted.resolve();await finish.promise;return '已保存的合成进度。'}
 const action=next(world,'继续。')
 const reply=fetch(s.url+'v26/api',{method:'POST',headers:b.headers(),body:JSON.stringify(action),signal:controller.signal})
 await accepted.promise
 controller.abort()
 await assert.rejects(reply,{name:'AbortError'})
 let stopped=false
 const stopping=s.close().then(()=>{stopped=true})
 await new Promise(done=>setTimeout(done,50))
 finish.resolve()
 check(!stopped)
 await stopping
 const resumed=await launch(false),c=client(resumed)
 check((await c.auth('login',credentials)).status===200)
 const second=await c.act({type:'restore',id:world.id,ticket:action.ticket})
 check(second.saved&&second.rev===2&&h.calls.length===3&&second.turns[1].reply==='已保存的合成进度。')
 same((await c.act(action)).turns,second.turns)
 check((await c.request(next(second,'额度不足。'))).status===429&&h.calls.length===3)
 read(file,db=>check(db.prepare('SELECT count(*) n FROM dispatch').get().n===3))
})

// No production config, keychain, prior DB or network transport in this suite.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {once} from 'node:events'
import {spawn,spawnSync} from 'node:child_process'
import {createServer} from 'node:http'
import {dirname,join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {cloudChat,hasAccountTransport,ownerChannel,fitsOwnerBudget} from '../cloud-chat.mjs'
import {fingerprint} from '../talk-store.mjs'
import {library} from '../server.mjs'
import {loadConfig,prepareControlled,startBeta,openAdmin,preflight} from '../tools/v26-4-runtime.mjs'
import {pack,manifest} from '../tools/v26-4-pack.mjs'
import {rehearsal} from '../tools/v26-4-peer.mjs'
import {args,fakeEnv,unsafe} from './v25-0-fixture.mjs'
import {check,same,first,peer,read,write,client} from './v26-fixture.mjs'
import {sandbox264} from './v26-4-fixture.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))

test('V26.4 仅本人预算闸门，按峰时未命中上限逐笔拦截',()=>{
 const p={mode:'live',seats:1,personal:6,limit:6,amount:1}
 const fits=(edit={},bytes=30000,out=8192,model='deepseek-flash')=>fitsOwnerBudget({...p,...edit},model,bytes,out)
 check(fits()&&fits({},42373)&&!fits({},42374))
 check(!fits({},1,8193)&&!fits({},1,0)&&!fits({},1,1,'hy3-preview'))
 for(const edit of [{mode:'controlled'},{amount:null},{amount:0.01},{amount:1.01},{amount:'1'},{personal:7},{seats:2},
   {limit:7},{limit:0},{limit:5},{limit:1.5}])check(!fits(edit))
})

const tool='tools/v26-4-beta.mjs'
const options=cwd=>({cwd,encoding:'utf8',timeout:15000,env:{PATH:process.env.PATH,HOME:process.env.HOME,
  LANG:'en_US.UTF-8',NODE_TEST_CONTEXT:'isolated'}})
function run(argv,code=0,cwd=root){
 const result=spawnSync(process.execPath,[tool,...argv],options(cwd))
 check(result.status===code&&!unsafe(result.stdout+result.stderr)&&!result.stderr.includes('file:///'),'启动命令退出状态及脱敏')
 return result.stdout
}
function update(path,values){
 const c=JSON.parse(fs.readFileSync(path))
 fs.writeFileSync(path,JSON.stringify({...c,...values}))
}
const database=c=>join(c.dataDir,'beta.sqlite')
const files=dir=>fs.readdirSync(dir).sort().map(n=>[n,fingerprint(fs.readFileSync(join(dir,n)))])
const control=()=>({h:peer(),create:true})
const rejected=(file,o=control())=>assert.rejects(startBeta(file,o))

test('A01 无参数关闭、无库无凭据也能离线检查，严格拒绝错参数和未批准外测',async()=>{
 const f=prepareControlled(),c=loadConfig(f)
 const before=files(c.proofDir)
 check(run([]).includes('未启动')&&run(['--check']).includes('通过'))
 check(run(['--check','--config='+f]).includes('通过'))
 same(before,files(c.proofDir))
 same(files(c.dataDir),[])
 for(const bad of [['--controlled'],['--approve-live-owner','--new'],['--check','--serve'],
   ['--approve-live-owner','--config='+f,'--init'],
   ['--controlled','--config='+f,'--init','--key=CONTROLLED_PLACEHOLDER']])run(bad,1)
 same(before,files(c.proofDir))
 run(['--controlled','--config='+f,'--serve'],1)
 check(!fs.existsSync(join(c.proofDir,'beta.generation')))
 check(!fs.existsSync(database(c)))
 for(const change of [{port:4178},{port:4179},{port:4181},{port:4182},{port:4183},{port:18672},{port:80},
   {origin:'http://beta.test'},{origin:'https://beta.test/'},{origin:'https://beta.test/a'},{origin:'https://test@beta.test'},
   {backupDir:c.dataDir},{dataDir:join(c.materialsDir,'sub')},{external:true},{model:'other'},{keyFile:c.backupKeyFile},
   ...[{seats:11},{limit:501},{personal:51},{amount:0},{concurrency:4},{end:c.policy.end+1},
     {mode:'live',batch:'v264-owner-sample'},{batch:'v263-personal-01'}].map(p=>({policy:{...c.policy,...p}}))]){
   fs.writeFileSync(f,JSON.stringify({...c,...change}))
   assert.throws(()=>loadConfig(f))
 }
 // Verify the owner template without creating any of its paths.
 const template=JSON.parse(fs.readFileSync('deploy/v26-4/beta.example.json','utf8'))
 const pilot={...template,keyFile:'/etc/qianjing-model/owner.key',policy:{...template.policy,mode:'live',seats:1,personal:6,limit:6,amount:1,batch:'v264-owner-test'}}
 const {validateConfig}=await import('../tools/v26-4-runtime.mjs')
 validateConfig(pilot,'/etc/qianjing/beta.json')
 for(const invalid of [{seats:2},{amount:null},{amount:1.1},{limit:7},{personal:7}]){
   assert.throws(()=>validateConfig({...pilot,policy:{...pilot.policy,...invalid}},'/etc/qianjing/beta.json'))
 }
 assert.throws(()=>ownerChannel(pilot))
})

test('A01 六份材料逐个缺失、损坏、错误权限和链接，热缓存不能绕过，目录不写回',async()=>{
 const f=prepareControlled(),c=loadConfig(f)
 const dir=join(dirname(f),'private')
 fs.mkdirSync(dir,{mode:0o700})
 const names=['meta-v17.txt','meta-v25-7.txt','meta-v25-8.txt','guides-v25-8.json','guides-v25-9.json','guides-v25-10.json']
 for(const n of names)fs.copyFileSync(join(c.materialsDir,n),join(dir,n))
 update(f,{materialsDir:dir})
 preflight(loadConfig(f))
 for(const n of names){
   const target=join(dir,n)
   fs.renameSync(target,target+'.saved')
   await rejected(f)
   check(!fs.existsSync(target))
   fs.writeFileSync(target,'invalid',{flag:'wx',mode:0o600})
   await rejected(f)
   fs.renameSync(target+'.saved',target)
 }
 fs.chmodSync(dir,0o755)
 await rejected(f)
 fs.chmodSync(dir,0o700)
 fs.chmodSync(f,0o640)
 await rejected(f)
 fs.chmodSync(f,0o600)
 fs.symlinkSync(f,f+'.symlink')
 assert.throws(()=>loadConfig(f+'.symlink'))
 fs.linkSync(f,f+'.hardlink')
 assert.throws(()=>loadConfig(f))
 same(files(c.dataDir),[])
 same(files(c.proofDir),[])
})

test('A01 预留端口、独占锁、旧通道与克隆传输、同批复开和缺库拒绝',async t=>{
 const taken=createServer()
 taken.listen(0,'127.0.0.1')
 await once(taken,'listening')
 t.after(()=>taken.close())
 const f=prepareControlled(),c=loadConfig(f)
 update(f,{port:taken.address().port})
 await rejected(f)
 check(!fs.existsSync(database(c)))
 update(f,{port:0})
 const h=peer(),cloud=cloudChat(args('deepseek'),fakeEnv(c.policy.limit,c.policy.batch),h)
 check(hasAccountTransport(cloud,'betaControlled')&&!hasAccountTransport({...cloud},'betaControlled')&&!hasAccountTransport(cloud,'betaLive'))
 for(const transport of [cloud,{...cloud,source:'deepseek'},Object.create(cloud),{...cloud,send:async()=>''}]){
   assert.throws(()=>library(database(c),true,transport.send,undefined,{newVersion:24,cloud:transport,
     accountMode:{kind:'betaLive',beta:{...c,policy:{...c.policy,mode:'live'}},create:true}}))
 }
 await rejected(f,{live:true,create:true,h})
 await rejected(f,{create:true})
 const s=await sandbox264(t,{configFile:f,create:true})
 await rejected(f,{h})
 check(await (await fetch(s.url+'healthz')).text()==='ok\n'&&s.count()===0)
 check(read(s.path,d=>d.prepare('PRAGMA journal_mode').get().journal_mode==='wal'))
 await s.close()
 const before=files(c.dataDir)
 await rejected(f)
 for(const patch of [{batch:'v264-test-other'},{limit:100},{rate:99},{personal:10},{start:c.policy.start+1}]){
   update(f,{policy:{...c.policy,...patch}})
   await rejected(f,{h})
   same(files(c.dataDir),before)
 }
 update(f,{policy:c.policy})
 const reopened=await sandbox264(t,{configFile:f})
 await reopened.close()
 fs.renameSync(s.path,f+'.hold')
 await rejected(f,{h})
 await rejected(f)
 check(!fs.existsSync(s.path)&&h.calls.length===0)
})

test('A01/A08 清单构建、离线验真、独立初始化和两个兼容包间停写回退',async()=>{
 const a=pack(),b=pack()
 const entries=fs.readdirSync(a,{recursive:true}).filter(f=>fs.statSync(join(a,f)).isFile())
 same(entries.sort(),[...manifest,'SHA256SUMS'].sort())
 for(const file of entries){
   check(!/(?:\.git|\.data|\.build|^test|\.sqlite|\.key|\.log|\.md|\/meta-v|\/guides-v)/.test(file))
   check(fs.realpathSync(join(a,file))===join(a,file))
 }
 const nginx=fs.readFileSync(join(a,'deploy/v26-4/nginx.conf'),'utf8')
 for(const value of ['proxy_pass_request_headers off','proxy_set_header X-Real-IP $remote_addr','proxy_buffering off',
   'proxy_next_upstream off','proxy_read_timeout 960s','access_log off','proxy_pass http://127.0.0.1:19164'])check(nginx.includes(value))
 const f=prepareControlled(),config='--config='+f
 run(['--check',config],0,a)
 run(['--controlled',config,'--init'],0,a)
 run(['--controlled',config,'--init'],1,b)
 const serve=async(cwd,task)=>{
   const child=spawn(process.execPath,[tool,'--controlled',config,'--serve'],{...options(cwd),timeout:30000})
   const done=once(child,'exit')
   let output=''
   for(const pipe of [child.stdout,child.stderr])pipe.on('data',b=>{output+=b})
   try{
     const line=await Promise.race([once(child.stdout,'data'),done])
     const url=/http:\/\/127\.0\.0\.1:\d+\//.exec(String(line[0]))?.[0]
     check(url&&await (await fetch(url+'healthz')).text()==='ok\n')
     const c=client({url,agreement:'beta-1',invite(){const admin=openAdmin(f)
       try{return admin.admin('invite').code}finally{admin.close()}}})
     await task(c)
   }finally{
     child.kill('SIGTERM')
     check((await done)[0]===0&&!unsafe(output)&&!output.includes('合成回退'))
   }
 }
 let who,id
 await serve(a,async c=>{who=await c.register();id=(await c.act(first('合成回退'))).id})
 await serve(b,async c=>{
   check((await c.auth('login',who)).status===200&&(await c.act({type:'read',id})).rev===1)
   check((await c.act({type:'usage'})).used===2)
 })
 fs.appendFileSync(join(b,'public/talk.css'),'\n')
 run(['--check',config],1,b)
 await serve(a,async c=>{
   check((await c.auth('login',who)).status===200&&(await c.act({type:'read',id})).rev===1)
 })
})
test('A01 旧端不能打开新库，错库及权限异常原样保留',async t=>{
 const s=await sandbox264(t,{h:rehearsal()}),c=s.client()
 await c.register()
 const job=first('重启核对')
 await c.act(job)
 await s.close()
 const before=files(s.config.dataDir)
 for(const version of [22,23,24])assert.throws(()=>library(s.path,false,undefined,undefined,{newVersion:version}))
 same(files(s.config.dataDir),before)
 fs.chmodSync(s.path,0o640)
 await rejected(s.configFile,{h:peer()})
 fs.chmodSync(s.path,0o600)
 for(const application of [0x514a0364,0x514a0126,0x514a0026,0x514a0025,0]){
   write(s.path,d=>d.exec('PRAGMA application_id='+application))
   const wrong=files(s.config.dataDir)
   await rejected(s.configFile,{h:peer()})
   same(files(s.config.dataDir),wrong)
 }
 write(s.path,d=>d.exec('PRAGMA application_id=0x514a0264'))
})

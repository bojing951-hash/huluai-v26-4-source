// No live argument is executed here. The fixture always supplies a fake
// transport, an empty private directory, and port 0 on IPv4 loopback.
import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {spawnSync} from 'node:child_process'
import {copyFileSync,linkSync,lstatSync,mkdirSync,mkdtempSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {approvedLimit,controlledTrial} from '../tools/v25-10-trial.mjs'
import {first,next,peer,read,unsafe} from './v25-0-fixture.mjs'
import {same,kinds} from './v25-5-check.mjs'

const root=resolve(fileURLToPath(new URL('../',import.meta.url)))
const candidate=process.env.QJ2510_TEST_CANDIDATE??root
function workspace(t){
 const dir=mkdtempSync(join(root,'.build','trial2510-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 return dir
}

test('真人入口缺少单独授权或有效次数时关闭，环境变量不能代替参数',()=>{
 const flag='--approve-live-trial'
 for(const argv of [[],[flag],['--limit=2'],['--approve','--limit=2'],[flag,'--limit=2','--port=4178'],
   ...['0','1.5','-3','2e4','+2','01','1000001',''].map(n=>[flag,'--limit='+n])]){
   assert.equal(approvedLimit(argv),undefined)
 }
 assert.equal(approvedLimit([flag,'--limit=3']),3)
 const launcher=join(root,'tools','v25-10-trial.mjs')
 const proc=spawnSync(process.execPath,[launcher],{timeout:5000,encoding:'utf8',
   env:{QIANJING_V25_LIVE:'deepseek',QIANJING_V25_LIMIT:'123',QIANJING_V25_BATCH:'ignored'}})
 assert.equal(proc.status,0)
 assert.ok(proc.stdout.includes('默认关闭')&&!proc.stderr)
})

test('制备工具拒绝链接和错误材料，原件与目标均不覆盖',async t=>{
 const home=workspace(t),dir=join(home,'tools'),data=join(home,'.data')
 mkdirSync(dir)
 mkdirSync(data,{mode:0o700})
 const script=join(dir,'v25-10-env.mjs')
 copyFileSync(join(root,'tools','v25-10-env.mjs'),script)
 const {environments}=await import(pathToFileURL(script))
 const source=join(data,'meta-v17.txt'),target=join(home,'sample')
 writeFileSync(target,'合成错误材料',{mode:0o600})
 symlinkSync(target,source)
 await assert.rejects(environments(),/核对失败/)
 assert.ok(lstatSync(source).isSymbolicLink())
 rmSync(source)
 copyFileSync(target,source)
 await assert.rejects(environments(),/核对失败/)
 assert.equal(lstatSync(join(home,'.build/v25-10-lab/10'),{throwIfNoEntry:false}),undefined)
})

test('受控入口拒绝缺失传输、链接、硬链接和丢失的独立数据库',async t=>{
 const h=peer(),base={candidate,limit:3,...h},home=workspace(t)
 await assert.rejects(controlledTrial({...base,workspace:home,request:undefined}))
 await assert.rejects(controlledTrial({...base,workspace:home,inspectBody:undefined}))
 const target=join(home,'sentinel')
 writeFileSync(target,'合成文件',{mode:0o600})
 for(const attack of ['folder','file','link','absent']){
   const dir=workspace(t),folder=join(dir,'v25-10-trial'),db=join(folder,'trial.sqlite')
   if(attack==='folder')symlinkSync(home,folder)
   else{
     mkdirSync(folder,{mode:0o700})
     if(attack==='file')symlinkSync(target,db)
     if(attack==='link')linkSync(target,db)
   }
   await assert.rejects(controlledTrial({...base,workspace:dir}),/核对失败/)
 }
 same(kinds(h),[])
})

test('候选副本回环试玩，端口专属身份、建局续聊、重启与拒绝额外派发',async t=>{
 const dir=workspace(t),h=peer(),config={workspace:dir,candidate,limit:3,...h}
 const path=join(dir,'v25-10-trial','trial.sqlite')
 const start=async()=>{
   const server=await controlledTrial(config)
   const close=async()=>{
     if(!server.listening)return
     const closed=once(server,'close')
     server.close()
     server.closeAllConnections()
     await closed
   }
   t.after(close)
   const {address,port}=server.address()
   assert.ok(address==='127.0.0.1'&&port>0&&![4177,4178,4179].includes(port))
   const prefix='qj24_'+port+'=',url='http://127.0.0.1:'+port
   const page=await fetch(url,{redirect:'error'})
   assert.ok(page.ok&&(await page.text()).includes('data-world-modes'))
   const post=async(body,identity)=>{
     const headers={'Content-Type':'application/json',Origin:url}
     if(identity)headers.Cookie=prefix+identity
     const response=await fetch(url+'/api',{method:'POST',headers,redirect:'error',body:JSON.stringify(body)})
     const cookie=response.headers.get('set-cookie'),raw=await response.text()
     assert.ok(!unsafe(raw)&&!raw.includes('guideRevision'))
     if(cookie)assert.ok(cookie.startsWith(prefix)&&!cookie.includes('qj24_4178='))
     return {status:response.status,data:JSON.parse(raw),identity:cookie?.split(';')[0].slice(prefix.length)}
   }
   return {post,close}
 }
 const initial=await start()
 const {identity,data}=await initial.post({type:'restore'})
 assert.ok(identity&&data.rev===0)
 same(kinds(h),[])
 const begin={...first('坐在岸边。'),worldMode:'create'}
 const {data:s}=await initial.post(begin,identity)
 assert.equal(s.rev,1)
 same(kinds(h),['director','open'])
 await initial.close()
 assert.equal(lstatSync(path).mode&0o777,0o600)
 assert.equal(lstatSync(join(dir,'v25-10-trial')).mode&0o777,0o700)
 await assert.rejects(controlledTrial({...config,limit:4}),/核对失败/)
 const again=await start()
 // Test port changes on restart. Carry this synthetic owner to the new cookie.
 same((await again.post({type:'restore',id:s.id},identity)).data.turns,s.turns)
 same((await again.post(begin,identity)).data.turns,s.turns)
 same(kinds(h),['director','open'])
 const {data:r}=await again.post(next(s,'等一会。'),identity)
 assert.equal(r.rev,2)
 assert.equal((await again.post(next(r,'再等等。'),identity)).status,429)
 same(kinds(h),['director','open','chat'])
 await again.close()
 read(path,db=>{
   same(db.prepare('SELECT * FROM batches').all(),[{batch:'v2510-personal-01',source:'controlled',cap:3}])
   same(db.prepare('SELECT * FROM world_guide_versions').all(),[{world:s.id,guide_version:'25.10'}])
   assert.equal(db.prepare('SELECT count(*) AS n FROM dispatch').get().n,3)
   assert.equal(db.prepare('SELECT count(*) AS n FROM messages').get().n,2)
   assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok')
 })
})

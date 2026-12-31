import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {join,dirname} from 'node:path'
import {readFileSync,mkdtempSync,symlinkSync,linkSync,writeFileSync,existsSync,chmodSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {startV26} from '../tools/v26-local.mjs'
import {sandbox,read,check,same,secret,deferred,first,next,stream} from './v26-fixture.mjs'

test('A01 严格区分路径、端口、传输、初建与重开，错误库不写入',async t=>{
 const s=await sandbox(t)
 const opt={testStore:true,request:s.h.request,inspectBody:s.h.inspectBody}
 const reject=extra=>assert.rejects(startV26({...opt,...extra}))
 await s.close()
 for(const extra of [{host:'0.0.0.0'},{port:4178},{port:4179},{port:18672},{request:null},
   {testStore:false},{env:{}},{path:s.path},{reopen:true},{reopen:true,path:join(dirname(s.path),'other.sqlite')}])
   await reject(extra)
 const dir=dirname(dirname(s.path))
 const path=()=>join(mkdtempSync(join(dir,'run-')),'trial.sqlite')
 const missing=path()
 await reject({path:missing,reopen:true})
 check(!existsSync(missing))
 for(const kind of ['empty','wrong','old','damaged','link','hardlink','wal','directory']){
   const p=path(),other=path()
   writeFileSync(other,'无害占位',{mode:0o600})
   if(kind==='link')symlinkSync(other,p)
   else if(kind==='hardlink')linkSync(other,p)
   else if(kind==='directory'){
     const alias=join(dir,'run-'+randomUUID().slice(0,6))
     symlinkSync(dirname(other),alias)
     await reject({path:join(alias,'trial.sqlite'),reopen:true})
     continue
   }else if(kind==='damaged')writeFileSync(p,'invalid',{mode:0o600})
   else{
     const db=new DatabaseSync(p)
     if(kind!=='empty')db.exec('PRAGMA application_id='+(kind==='old'?0x514a0025:123)+'; PRAGMA user_version=24; CREATE TABLE guard(id)')
     db.close()
     chmodSync(p,0o600)
     if(kind==='wal')symlinkSync(other,p+'-wal')
   }
   const before=readFileSync(p)
   await reject({path:p,reopen:true})
   check(readFileSync(p).equals(before)&&readFileSync(other,'utf8')==='无害占位')
 }
 await reject({path:fileURLToPath(import.meta.url),reopen:true})
 const reopened=await startV26({...opt,path:s.path,reopen:true})
 await reopened.close()
 check(s.h.calls.length===0)
})

test('A03 同账号独立登录、恢复、当前设备退出，另一设备不受影响',async t=>{
 const s=await sandbox(t),a=s.client(),b=s.client(),c=s.client()
 const info=await a.register()
 const game=await a.begin('  初冬的港口。  ','create')
 check((await b.auth('login',info)).status===200)
 await c.register()
 same((await b.act({type:'restore'})).turns,game.turns)
 const items=(await b.act({type:'worlds'})).items
 check(items.length===1&&items[0].id===game.id&&items[0].label==='初冬的港口。')
 same((await c.act({type:'worlds'})).items,[])
 check((await a.auth('logout')).status===200)
 check((await a.request({type:'restore'})).status===401)
 check((await b.act(next(game,'只问时间。'))).rev===2)
 check(s.count()===3)
})

test('A05 六个动作先认证。同源、页面、旧 Cookie、越权与旧匿名入口',async t=>{
 const s=await sandbox(t),a=s.client(),b=s.client(),anon=s.client()
 const user=await a.register()
 await b.register()
 const job=first('只有甲知道的街道。')
 const world=await a.act(job,{stream:true})
 const draft=next(world,'不应向另一账号展示的输入。')
 s.h.chat=stream('',{finish:'content_filter'})
 check((await a.request(draft,{stream:true})).status===503)
 const id=world.id,rev=world.rev
 const visible={type:'visible',id,ticket:job.ticket,ms:7}
 const six=[{type:'worlds'},{type:'restore',id},{type:'read',id},job,next(world,'越权'),visible]
 const baseline=s.count()
 const old=a.headers()
 await a.auth('logout')
 check((await a.auth('login',user)).status===200)
 const session=a.headers()
 for(const body of six){
   for(const [extra,status] of [[{Cookie:null},401],[{'X-Qianjing-Page':null},401],
     [{Origin:null},403],[{Origin:'https://example.invalid'},403],[{'X-Qianjing-Client':null},403],
     [{Cookie:'qj24_1234='+randomUUID()},401],[old,401],[{...session,'X-Qianjing-Page':old['X-Qianjing-Page']},401]]){
     const r=await a.request(body,{extra,stream:true})
     check(r.http===status&&r.lines.length===1&&!r.raw.includes('只有甲')&&!r.raw.includes(id))
   }
   for(const key of ['owner','userId','model','guideRevision']){
     check((await a.request({...body,[key]:'local'})).status===400)
   }
   await assert.rejects(s.lib.act(body),{status:401})
   await assert.rejects(s.lib.act(body,undefined,'local'),{status:401})
 }
 check((await anon.request({type:'restore'},{route:'api'})).status===404)
 check((await anon.auth('login',user,{extra:{Origin:null}})).status===403)
 check((await anon.auth('me')).status===401)
 check((await b.auth('me',{}, {extra:{'X-Qianjing-Page':session['X-Qianjing-Page']}})).status===401)
 check(!(await b.act({type:'restore'})).id)
 const forbidden=[...six.slice(1),draft,{type:'restore',ticket:job.ticket},{type:'restore',ticket:draft.ticket},
   {type:'restore',ticket:draft.ticket,id},{type:'read',id,ticket:job.ticket}]
 for(const body of forbidden){
   const r=await b.request(body,{stream:true})
   check(r.status===404&&!r.raw.includes(id)&&!r.raw.includes('只有甲')&&!r.raw.includes('另一账号')&&!r.raw.includes('phase'))
 }
 check((await b.request({type:'restore',id},{after:rev})).status===404)
 same((await b.request({type:'read',id})).data,(await b.request({type:'read',id:randomUUID()})).data)
 same((await b.act({type:'worlds'})).items,[])
 check(s.count()===baseline)
 read(s.path,db=>check(!db.prepare('SELECT 1 FROM dispatch WHERE visible_ms IS NOT NULL').get()))
})

test('A06 撤销时服务端让已受理任务完成，流不再返回旧账号正文',async t=>{
 const s=await sandbox(t),a=s.client(),b=s.client(),start=deferred(),end=deferred()
 const info=await a.register()
 await b.auth('login',info)
 const world=await a.begin('甲的渡口。')
 s.h.chat=async()=>{start.resolve();await end.promise;return '只给甲的完整进度。'}
 const job=next(world,'继续。')
 const response=a.request(job,{stream:true})
 await start.promise
 try{check((await b.auth('logoutAll')).status===200)}finally{end.resolve()}
 const r=await response
 check(r.status===401&&!r.raw.includes('只给甲'))
 check((await a.auth('login',info)).status===200)
 const saved=await a.act({type:'restore',id:world.id,ticket:job.ticket})
 check(saved.rev===2&&saved.saved&&saved.turns[1].reply==='只给甲的完整进度。'&&s.count()===3)
})

test('A07 注销的在途互斥、未完成与已完成世界清理、旧票和重名隔离',async t=>{
 const s=await sandbox(t),a=s.client(),b=s.client(),other=s.client()
 const user=await a.register(),{password}=user
 await other.auth('login',user)
 await b.register()
 const keep=await b.begin('乙的世界。')
 const world=await a.begin('旧世界。')
 const open=s.h.open
 s.h.open=stream('',{finish:'length'})
 const failed=first('失败开局。')
 check((await a.request(failed)).status===503)
 s.h.open=open
 const start=deferred(),end=deferred()
 s.h.chat=async()=>{start.resolve();await end.promise;return '这次已完成。'}
 const active=a.act(next(world,'等一会。'))
 await start.promise
 const remove=(confirm=true,p=password)=>a.auth('deleteAccount',{password:p,confirm})
 try{check((await remove()).status===409)}finally{end.resolve()}
 await active
 check((await remove(false)).status===400)
 check((await remove(true,secret())).status===401)
 const used=s.count()
 check((await remove()).status===200)
 check((await other.request({type:'worlds'})).status===401)
 await a.register(user.username)
 check((await a.request({type:'restore',ticket:failed.ticket})).status===404)
 same((await a.act({type:'worlds'})).items,[])
 same((await b.act({type:'restore'})).turns,keep.turns)
 check(s.count()===used)
 read(s.path,db=>{
   for(const table of ['messages','requests','memories','profiles','world_modes','world_guide_versions','sessions'])
     check(!db.prepare('SELECT 1 FROM '+table+' WHERE world!=?').get(keep.id))
   check(db.prepare("SELECT count(*) n FROM calls WHERE world=''").get().n===used-2)
   check(!db.prepare("SELECT 1 FROM calls WHERE world='' AND (doc LIKE '%旧世界%' OR doc LIKE '%失败开局%')").get())
 })
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,existsSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {sandbox,next,first,read,write,check,same,deferred,stream} from './v26-fixture.mjs'

const hash=x=>createHash('sha256').update(x).digest('hex')
const digest=(db,tables)=>hash(JSON.stringify(tables.map(name=>db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all())))
const old=['users','auth_sessions','invites','auth_limits','sessions','requests','messages','memories','profiles',
 'world_modes','world_guide_versions','batches','dispatch','calls']
const table=(db,name)=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name)
const version=db=>db.prepare('PRAGMA user_version').get().user_version
const clone=()=>{
 const path=resolve('.build/previous/sample.sqlite')
 check(existsSync(path)&&realpathSync(path)===path,'请运行 test/v26-review.zsh 准备专用 V26.0 合成升级样本')
 const root=resolve('.build/v26-stores')
 mkdirSync(root,{mode:0o700,recursive:true})
 const target=join(mkdtempSync(join(root,'run-')),'trial.sqlite')
 copyFileSync(path,target)
 return target
}

test('S01 真实 V26.0 合成库两次启动，升级中途失败全事务回滚，拒绝未来版本',async t=>{
 const path=clone(),source=read(path,db=>{
   check(version(db)===260&&!table(db,'world_meta'))
   check(db.prepare('SELECT count(*) n FROM sessions').get().n===3)
   return digest(db,old)
 })
 for(let i=0;i<2;i++){
   const srv=await sandbox(t,{path,reopen:true})
   await srv.close()
   read(path,db=>{
     check(version(db)===263&&digest(db,old)===source)
     check(db.prepare("SELECT count(*) n FROM sessions JOIN world_meta USING(world) WHERE title='' AND meta_rev=0 AND restore_rev=0 AND deleted_at IS NULL").get().n===3)
     check(db.prepare('SELECT count(*) n FROM account_sync WHERE seq=0').get().n===1)
     check(db.prepare('PRAGMA quick_check').get().quick_check==='ok')
   })
   check(!srv.h.calls.length)
 }
 const bad=clone()
 // Fail after the metadata insert but before the sync table can be built.
 write(bad,db=>db.exec('CREATE TABLE account_sync(guard INTEGER)'))
 await assert.rejects(sandbox(t,{path:bad,reopen:true}))
 read(bad,db=>check(version(db)===260&&!table(db,'world_meta')&&digest(db,old)===source))
 write(bad,db=>db.exec('DROP TABLE account_sync;PRAGMA user_version=999'))
 const before=hash(readFileSync(bad))
 await assert.rejects(sandbox(t,{path:bad,reopen:true}))
 check(before===hash(readFileSync(bad)))
})

test('S01 模式、引导、配置、专属材料和已提交轮次缺损均拒绝升级',async t=>{
 for(const sql of ['DELETE FROM world_modes','DELETE FROM world_guide_versions','DELETE FROM profiles',
   "UPDATE profiles SET checksum=''","UPDATE sessions SET checksum='' WHERE rev>0",
   'UPDATE sessions SET manual=NULL,checksum=NULL WHERE rev=0','DELETE FROM messages WHERE turn=1']){
   const path=clone()
   write(path,db=>db.exec(sql))
   const before=read(path,db=>digest(db,old))
   await assert.rejects(sandbox(t,{path,reopen:true}))
   read(path,db=>check(version(db)===260&&!table(db,'world_meta')&&digest(db,old)===before))
 }
})

const rename=(s,title)=>({type:'rename',id:s.id,meta_rev:s.meta_rev,title})
const trash=s=>({type:'trash',id:s.id,meta_rev:s.meta_rev,rev:s.rev})
const untrash=s=>({type:'untrash',id:s.id,meta_rev:s.meta_rev})
const head=(c,id)=>c.act({type:'syncHead',id})
const list=(c,deleted)=>c.act({type:deleted?'trashList':'worlds'})
const denial=async(c,body,status=404,options)=>check((await c.request(body,options)).status===status,body.type+' 缺少预期拒绝')

test('S02/S06/S07 默认选最近成功世界，改名冲突和回收按元数据版本生效，状态头最小化',async t=>{
 let time=1000000000
 const s=await sandbox(t,{now:()=>time}),a=s.client(),b=s.client(),other=s.client()
 const user=await a.register()
 await b.auth('login',user)
 await other.register()
 const empty=await head(a)
 check(empty.seq===0&&!empty.busy)
 await denial(a,first('\ud800'),400)
 const job={...first('晨雾里的河口。'),worldMode:'create'}
 const one=await a.act(job)
 check(one.seq>0&&one.rev===1&&one.meta_rev===0)
 const before=await head(b,one.id)
 same(Object.keys(before).sort(),['busy','seq','world'])
 same(Object.keys(before.world).sort(),['busy','failed','id','meta_rev','restore_rev','rev'])
 check(!JSON.stringify(before).includes('河口'))
 await a.act({type:'visible',id:one.id,ticket:job.ticket,ms:32})
 await denial(a,{type:'visible',id:one.id,ticket:job.ticket,ms:-1},400)
 await a.act({type:'read',id:one.id})
 await b.act({type:'restore',id:one.id},{after:1})
 await list(a)
 same(await head(a,one.id),before)
 const two=await b.begin('同一个午后。')
 const alias='  <河口>   青石\r\n台阶  '
 const edit=await a.act(rename(one,alias))
 check(edit.seq>two.seq&&edit.item.label==='<河口> 青石 台阶'&&edit.item.rev===one.rev&&edit.item.meta_rev===1)
 await denial(b,rename(one,'竞态'),409)
 await denial(a,rename(edit.item,'舟'.repeat(37)),400)
 const duplicate=(await b.act(rename(two,edit.item.label))).item
 const visible=await list(a)
 check(visible.items.length===2&&visible.items.every(i=>i.label===edit.item.label))
 check(visible.items[0].id===two.id&&visible.items[1].updated===one.updated)
 const named=(await a.act(rename(duplicate,'海'.repeat(36)))).item
 check(named.label.length===36)
 check((await a.act(rename(named,'    '))).item.label===two.label)
 check((await b.act({type:'restore'})).id===two.id)
 const continued=await b.act(next(one,'望向桥头。'))
 check(continued.label===edit.item.label)
 await denial(a,trash(edit.item),409)
 for(const body of [rename(continued,'外人'),trash(continued),untrash(continued)])await denial(other,body)
 same((await head(other,one.id)).world,{id:one.id,unavailable:true})
 const count=s.count()
 const deleted=await a.act(trash(continued))
 check(deleted.item.remainingMs===7*86400000&&deleted.item.meta_rev===2)
 check((await b.act({type:'restore'})).id===two.id)
 check((await list(b)).items.length===1&&(await list(other,true)).items.length===0)
 same((await head(b,one.id)).world,{id:one.id,unavailable:true})
 for(const action of [{type:'restore',id:one.id},{type:'read',id:one.id},{type:'restore',ticket:job.ticket},
   job,next(continued,'旧标签'),rename(continued,'旧标题'),{type:'visible',id:one.id,ticket:job.ticket,ms:1}])
   await denial(b,action)
 await denial(b,{type:'restore',id:one.id},404,{after:1})
 await denial(b,{type:'visible',id:one.id,ticket:job.ticket,ms:-1})
 await denial(other,untrash(deleted.item))
 time+=60000
 const bin=await list(b,true)
 check(bin.items.length===1&&bin.items[0].remainingMs===7*86400000-60000)
 await denial(b,untrash(continued),409)
 const restored=(await b.act(untrash(bin.items[0]))).item
 check(restored.id===one.id&&restored.meta_rev===3&&restored.worldMode==='create'&&
   restored.updated===continued.updated&&restored.label===continued.label)
 same((await a.act({type:'read',id:one.id})).turns,continued.turns)
 check(s.count()===count)
})

test('S06 七天期满、启动清理、运行清理、去重和含回收站注销，派发上限不变',async t=>{
 let time=1730000000000
 const now=()=>time
 const srv=await sandbox(t,{now}),a=srv.client(),info=await a.register()
 const old=first('第一局。'),firstWorld=await a.act(old)
 const late=await a.act(trash(firstWorld))
 const used=srv.count()
 time+=7*86400000
 await denial(a,untrash(late.item))
 check(!(await list(a,true)).items.length)
 await srv.close()
 const s=await sandbox(t,{now,path:srv.path,reopen:true}),b=s.client()
 check((await b.auth('login',info)).status===200)
 await denial(b,old)
 check(s.count()===used&&(await head(b)).seq>late.seq)
 const unfinished=first('未完成。')
 s.h.open=stream('',{done:false})
 check((await b.request(unfinished)).status===503)
 const pending=(await list(b)).items[0]
 check(pending.rev===0&&pending.label==='开局未完成'&&!pending.updated&&!(await b.act({type:'restore'})).id)
 await b.act(trash(pending))
 time+=7*86400000
 check(s.lib.cleanExpired()===1&&s.lib.cleanExpired()===0)
 await denial(b,unfinished)
 read(s.path,db=>{
   for(const table of [...oldTables,'world_meta'])check(!db.prepare('SELECT 1 FROM '+table).get())
   check(db.prepare('SELECT count(*) n FROM closed_begins').get().n===2)
   check(!JSON.stringify(db.prepare('SELECT * FROM closed_begins').all()).includes(old.ticket))
   check(db.prepare("SELECT count(*) n FROM calls WHERE world=''").get().n===used+2)
 })
 s.h.open='晚风吹过。'
 const game=await b.begin('最后一局。')
 await b.act(trash(game))
 const count=s.count()
 check((await b.auth('deleteAccount',{password:info.password,confirm:true})).status===200)
 read(s.path,db=>{
   for(const table of [...oldTables,'world_meta','users','auth_sessions','closed_begins','account_sync'])
     check(!db.prepare('SELECT 1 FROM '+table).get())
   check(db.prepare('SELECT cap FROM batches').get().cap===1000)
   check(db.prepare('SELECT count(*) n FROM dispatch').get().n===count)
 })
})
const oldTables=['messages','requests','profiles','memories','world_modes','world_guide_versions','sessions']

test('S04/S06 在途移除被拒绝，接单、成功、失败、过期均更新 seq，读头不增加',async t=>{
 const s=await sandbox(t),a=s.client(),info=await a.register(),b=s.client()
 await b.auth('login',info)
 const game=await a.begin('开局。')
 const start=deferred(),finish=deferred()
 s.h.chat=async()=>{start.resolve();await finish.promise;return '成功。'}
 const pending=b.act(next(game,'走一步。'))
 await start.promise
 const busy=await head(a,game.id)
 try{
   check(busy.seq>game.seq&&busy.busy&&busy.world.busy)
   await denial(a,trash(game),409)
 }finally{finish.resolve()}
 const result=await pending
 check(result.seq>busy.seq&&!result.busy)
 await denial(a,trash(game),409)
 s.h.chat=stream('',{done:false})
 const attempt=next(result,'再走。')
 await denial(a,attempt,503)
 const after=await head(a)
 check(after.seq>result.seq+1)
 check((await head(b,game.id)).world.failed)
 write(s.path,db=>db.prepare("UPDATE requests SET state='busy',lease=?,pid=? WHERE ticket=?").run(randomUUID(),process.pid,attempt.ticket))
 const expired=await head(a)
 check(expired.seq===after.seq+1&&!expired.busy)
 same(await head(a),expired)
})

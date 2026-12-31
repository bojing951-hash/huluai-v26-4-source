// Only synthetic stores. Compare hashes in memory, never print SQL rows.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {copyFileSync,mkdtempSync,mkdirSync,realpathSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {sandbox,read,write,same,check,next,first,stream} from './v26-fixture.mjs'
import {unsafe} from './v25-0-fixture.mjs'

const counts=s=>read(s.path,db=>['requests','messages','dispatch','calls','sessions']
 .map(t=>db.prepare('SELECT count(*) n FROM '+t).get().n))
const remove=(a,{id,meta_rev,rev})=>a.act({type:'trash',id,meta_rev,rev})
const bring=({id,meta_rev})=>({type:'untrash',id,meta_rev})
const again=async(a,w)=>(await a.act(bring((await remove(a,w)).item))).item
async function denied(a,body,code,stream=false){
 const r=await a.request(body,{stream})
 check(r.status===code&&!unsafe(r.raw)&&r.data.error&&!r.lines.some(f=>f.phase||f.result),'拒绝状态应为 '+code)
 if(stream&&code!==401)check(r.http===200&&r.lines.at(-1).status===code)
 else check(r.http===code)
}

for(const streaming of [false,true])test('D5/D8 '+(streaming?'NDJSON':'JSON')+' 旧确认、非法版本与越权在接单前拒绝',async t=>{
 let clock=1750000000000
 const s=await sandbox(t,{now:()=>clock}),a=s.client(),b=s.client(),x=s.client()
 const login=await a.register()
 check((await b.auth('login',login)).status===200)
 await x.register()
 const w=await a.begin('在码头。')
 const job=next(w,'  看看岸上。\n先等一等。  '),{restore_rev,...raw}=job
 check(restore_rev===0)
 const before=counts(s)
 const refuse=(client,body,code)=>denied(client,body,code,streaming)
 await refuse(b,raw,400)
 for(const restore_rev of [-1,0.5,'0',true,null,9007199254740992]){
   await refuse(b,{...raw,restore_rev},400)
   await refuse(b,{...first('不应开局。'),restore_rev},400)
 }
 await refuse(b,{...first('无原票。'),restore_rev:0},404)
 await refuse(b,{...job,restore_rev:1},409)
 await refuse(x,job,404)
 await refuse(s.client(),job,401)
 const deleted=await remove(a,w)
 check(deleted.item.restore_rev===0)
 await refuse(b,job,404)
 const restored=await a.act(bring(deleted.item))
 check(restored.seq===deleted.seq+1&&restored.item.restore_rev===1)
 await denied(a,bring(deleted.item),404)
 const readOne=await b.act({type:'read',id:w.id})
 const delta=await b.act({type:'restore',id:w.id},{after:1})
 const head=await b.act({type:'syncHead',id:w.id})
 const list=await b.act({type:'worlds'})
 for(const item of [readOne,delta,head.world,list.items[0]])
   check(item.id===w.id&&item.rev===1&&item.restore_rev===1&&item.meta_rev===2)
 same(readOne.turns,w.turns)
 check(!delta.turns.length&&readOne.updated===w.updated)
 await refuse(b,job,409)
 await denied(b,{type:'restore',ticket:job.ticket},404)
 const restoredTwice=await again(a,restored.item)
 check(restoredTwice.restore_rev===2)
 await refuse(b,next(readOne,'过期。'),409)
 const alias=await a.act({type:'rename',id:w.id,meta_rev:restoredTwice.meta_rev,title:'河岸'})
 check(alias.item.restore_rev===2)
 same(counts(s),before,'不增加票据、正文、派发、调用记录或世界')
 const accepted=next(restoredTwice,job.action)
 const committed=await b.act(accepted,{stream:streaming})
 check(committed.restore_rev===2&&committed.rev===2&&committed.turns.at(-1).player===job.action)
 await refuse(a,next(restoredTwice,'旧轮。'),409)
 same((await b.act(accepted)).turns,committed.turns)
 same(counts(s),[2,2,3,3,1])
 clock+=31*86400000
 await refuse(a,next(committed,'失效。'),401)
 same(counts(s),[2,2,3,3,1])
})

test('D7/D8 未完成开局及失败续聊恢复后只准本次核对过的原票，检查点与原文不变',async t=>{
 const s=await sandbox(t),a=s.client(),b=s.client()
 check((await b.auth('login',await a.register())).status===200)
 const job={...first('  灯塔。\r\n等天亮。  '),id:null,worldMode:'create'}
 s.h.open=stream('中断',{done:false})
 check((await b.request(job)).status===503)
 const pending=await a.act({type:'restore',ticket:job.ticket})
 check(pending.rev===0&&pending.restore_rev===0&&pending.pending.ticket===job.ticket)
 const w=await again(a,pending)
 const before=counts(s)
 await denied(b,job,409)
 await denied(b,{...job,restore_rev:0},409,true)
 const retried={...job,restore_rev:w.restore_rev}
 await denied(b,{...retried,worldMode:'explore'},409)
 await denied(b,{...retried,brief:'不同开局。'},409)
 await denied(b,{...retried,ticket:first('未接单。').ticket},404)
 same(counts(s),before)
 s.h.open='海风渐小。'
 const opened=await b.act(retried)
 same(s.h.calls[1].body,s.h.calls[2].body)
 check(opened.id===pending.id&&opened.rev===1&&opened.turns[0].player===job.brief&&opened.restore_rev===1)
 same((await a.act(retried)).turns,opened.turns)
 s.h.chat=stream('中断',{done:false})
 const chat=next(opened,'  我继续等。  ')
 check((await b.request(chat)).status===503)
 const latest=await again(a,opened)
 await denied(b,chat,409,true)
 s.h.chat='一阵细雨。'
 const done=await b.act({...chat,restore_rev:latest.restore_rev})
 same(s.h.calls[3].body,s.h.calls[4].body)
 check(done.rev===2&&done.restore_rev===2&&done.turns[1].player===chat.action)
 same(s.h.calls.map(x=>x.kind),['director','open','open','chat','chat'])
 same(counts(s),[2,2,5,5,1])
 const info=await a.register()
 check(info.username)
 await denied(a,retried,404)
 await denied(a,{...chat,restore_rev:2},404)
})

const clone=v=>{
 const src=resolve('.build/previous',v===260?'sample.sqlite':'sample261.sqlite')
 check(realpathSync(src)===src)
 const root=resolve('.build/v26-stores')
 mkdirSync(root,{mode:0o700,recursive:true})
 const target=join(mkdtempSync(join(root,'run-')),'trial.sqlite')
 copyFileSync(src,target)
 return target
}
const version=db=>db.prepare('PRAGMA user_version').get().user_version
const recovery=db=>db.prepare("SELECT 1 FROM pragma_table_info('world_meta') WHERE name='restore_rev'").get()
const digest=(db,v)=>{
 const tables=['users','auth_sessions','invites','auth_limits','sessions','messages','requests','memories',
   'profiles','world_modes','world_guide_versions','batches','dispatch','calls']
 if(v===261)tables.push('account_sync','closed_begins','world_meta')
 const data=tables.map(table=>db.prepare('SELECT '+(table==='world_meta'?'world,title,meta_rev,deleted_at,purge_at':'*')+
   ' FROM '+table+' ORDER BY rowid').all())
 return createHash('sha256').update(JSON.stringify(data)).digest('hex')
}
test('D8 261 元数据列缺损时拒绝升级',async t=>{
 const path=clone(261)
 write(path,db=>db.exec('ALTER TABLE world_meta DROP COLUMN title'))
 await assert.rejects(sandbox(t,{path,reopen:true}))
 read(path,db=>check(version(db)===261&&!recovery(db)))
})
test('D8 261 升级与重开保持原表、截止时间与计量，后续每次恢复持久化',async t=>{
 const path=clone(261)
 const source=read(path,db=>{
   check(version(db)===261&&!recovery(db))
   return digest(db,261)
 })
 for(let i=0;i<2;i++){
   const s=await sandbox(t,{path,reopen:true})
   await s.close()
   read(path,db=>{
     check(version(db)===263&&digest(db,261)===source)
     check(db.prepare('SELECT count(*) n FROM world_meta WHERE restore_rev=0').get().n===3)
   })
   check(!s.h.calls.length&&s.count()===7)
 }
 const s=await sandbox(t,{path,reopen:true}),a=s.client(),login=await a.register()
 const w=await again(a,await again(a,await a.begin('湖边。')))
 await s.close()
 const fresh=await sandbox(t,{path,reopen:true}),b=fresh.client()
 check((await b.auth('login',login)).status===200)
 const current=await b.act({type:'read',id:w.id})
 check(current.restore_rev===2&&current.rev===1&&fresh.count()===9&&!fresh.h.calls.length)
 await fresh.close()
 write(path,db=>db.exec('UPDATE world_meta SET restore_rev=0.5'))
 await assert.rejects(sandbox(t,{path,reopen:true}))
})
for(const v of [260,261])test('D8 '+v+' → 263 写入新列后故障，整次升级回滚',async t=>{
 const path=clone(v),original=read(path,db=>digest(db,v))
 let reached=false
 const exec=DatabaseSync.prototype.exec
 const hooked=t.mock.method(DatabaseSync.prototype,'exec',function(sql){
   const result=exec.call(this,sql)
   if(sql==='PRAGMA user_version=263'&&this.isTransaction&&recovery(this)){
     reached=true
     throw Error('合成故障')
   }
   return result
 })
 try{await assert.rejects(sandbox(t,{path,reopen:true}))}finally{hooked.mock.restore()}
 read(path,db=>check(reached&&version(db)===v&&!recovery(db)&&digest(db,v)===original))
 const s=await sandbox(t,{path,reopen:true})
 await s.close()
 read(path,db=>check(version(db)===263&&digest(db,v)===original))
})

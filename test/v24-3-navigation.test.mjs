import test from 'node:test'
import assert from 'node:assert/strict'
import {current,file,first,next,read,metrics,summary} from './v24-fixture.mjs'
const conflict={status:409}
const tables=path=>read(path,db=>['sessions','messages','requests','memories','calls'].map(
 name=>db.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()))
const worlds=(h,owner)=>h.act({type:'worlds'},undefined,owner)
const restore=(h,params,owner)=>h.act({type:'restore',...params},undefined,owner)
const open=(h,id,owner)=>h.act({type:'read',id},undefined,owner)

test('S1/S3 同名另开、最小列表、身份隔离和只读排序',async t=>{
 const path=file(),h=current(path)
 t.after(h.close)
 assert.deepEqual(await worlds(h),{items:[]})
 const brief='  天光\n 林场。🌱'+'长'.repeat(60)+'尾部不可见'
 const a=await h.begin(brief)
 await assert.rejects(h.act({...first(brief),id:null}),conflict)
 const b=await h.begin(brief)
 assert.notEqual(a.id,b.id)
 const c=first('另一位用户。')
 const other=await h.act(c,undefined,'other')
 const before=tables(path)
 const {items}=await worlds(h)
 assert.deepEqual(items.map(i=>i.id),[b.id,a.id])
 assert.deepEqual((await worlds(h,'other')).items.map(i=>i.id),[other.id])
 for(const i of items){
   assert.deepEqual(Object.keys(i).sort(),['id','label','rev','updated'])
   assert.equal(i.rev,1)
   assert.ok(Number.isFinite(i.updated)&&i.label.startsWith('天光 林场')&&Array.from(i.label).length===14)
 }
 for(const call of [open(h,other.id),restore(h,{id:other.id}),restore(h,{ticket:c.ticket}),
   restore(h,{id:a.id,ticket:c.ticket}),restore(h,{id:'absent'})])await assert.rejects(call,conflict)
 for(const body of [{id:''},{ticket:3},{id:[]},{id:null}])await assert.rejects(restore(h,body),{status:400})
 assert.deepEqual(await open(h,a.id),a)
 assert.deepEqual(await restore(h,{id:a.id}),a)
 assert.equal((await h.restore()).id,b.id)
 assert.ok(JSON.stringify(before)===JSON.stringify(tables(path)))
 await h.send(a,'改动仅限此地。')
 assert.deepEqual((await worlds(h)).items.map(i=>[i.id,i.rev]),[[a.id,2],[b.id,1]])
 assert.deepEqual(await open(h,b.id),b)
})

test('S4 非最近世界按票找回，未知票、错配、跨身份不能领到其他回执',async t=>{
 const h=current(file())
 t.after(h.close)
 const request=first('甲地')
 const a=await h.act(request)
 const job=next(a,'试试。')
 const saved=await h.act(job)
 const b=await h.begin('乙地')
 const n=h.calls.length
 for(const ticket of [job.ticket,request.ticket]){
   const receipt=await restore(h,{ticket})
   assert.equal(receipt.id,a.id)
   assert.ok(receipt.saved&&receipt.rev===saved.rev)
   assert.deepEqual(await restore(h,{id:a.id,ticket}),receipt)
   await assert.rejects(restore(h,{id:b.id,ticket}),conflict)
   await assert.rejects(restore(h,{ticket},'another'),conflict)
 }
 await assert.rejects(restore(h,{ticket:'missing'}),conflict)
 assert.deepEqual(await h.act(job),saved)
 assert.equal((await h.restore()).id,b.id)
 assert.equal(h.calls.length,n)
})

test('S4 零轮只提供恢复入口，失败和忙碌请求重开后按原票核验',async t=>{
 const path=file(),req=first('不应在标题中出现。')
 let h=current(path)
 t.after(()=>h.close())
 const a=await h.begin('已有世界')
 h.open={partial:true}
 await assert.rejects(h.act(req),{status:503})
 const entry=(await worlds(h)).items[0]
 assert.equal(entry.label,'开局未完成')
 assert.equal(entry.rev,0)
 await h.send(a,'更新另一局')
 h.close()
 h=current(path)
 const interrupted=await restore(h,{ticket:req.ticket})
 assert.equal(interrupted.id,entry.id)
 assert.equal(interrupted.pending.input,req.brief)
 assert.equal(interrupted.pending.state,'failed')
 assert.equal(h.calls.length,0)
 const gate=Promise.withResolvers(),started=Promise.withResolvers()
 h.open=()=>{started.resolve();return gate.promise}
 const task=h.act(req)
 await started.promise
 try{
   assert.equal((await restore(h,{id:entry.id,ticket:req.ticket})).pending.state,'busy')
   await assert.rejects(h.begin('同时新建'),conflict)
   await assert.rejects(h.act(req),conflict)
   assert.equal((await open(h,a.id)).rev,2)
 }finally{gate.resolve('清晨。')}
 const done=await task
 assert.equal(done.id,entry.id)
 assert.equal(done.rev,1)
 assert.deepEqual(h.calls.map(c=>c.kind),['open'])
})

test('S2/S5/S6 打开第 4 轮后仍从第 30 轮继续，导航与回看不改变快照后输入',async t=>{
 async function play(navigate){
   const path=file(),h=current(path,{budget:{threshold:.18,keep:1}})
   t.after(h.close)
   h.open='仅在旧原话中出现的标记。'
   let s=await h.begin('翻看旧案。')
   h.compress=summary('已处理。')
   for(let i=2;i<=30;i++){
     h.chat=i===2?'丁'.repeat(3800):'这轮已完成。'
     s=await h.send(s,'第'+i+'次询问')
   }
   const at=h.calls.length
   const before=tables(path)
   if(navigate){
     await worlds(h)
     const preview=await open(h,s.id)
     assert.equal(preview.turns[3].turn,4)
     assert.ok(preview.turns[0].reply.includes('旧原话'))
     await restore(h,{id:s.id})
     assert.equal(h.calls.length,at)
     assert.ok(JSON.stringify(tables(path))===JSON.stringify(before))
   }
   const done=await h.send(s,'旧案后来怎样？')
   assert.equal(done.rev,31)
   assert.deepEqual(done.turns.slice(0,30),s.turns)
   await assert.rejects(h.send(s,'过期版本'),conflict)
   const calls=metrics(path)
   assert.equal(calls.length,2+30+1)
   const {messages}=h.calls.at(-1).request
   assert.ok(!JSON.stringify(messages).includes('旧原话')&&!messages[0].content.includes('历史原文节选'))
   assert.equal(messages.length,2+2*(30-2))
   return JSON.stringify(messages)
 }
 assert.ok(await play(false)===await play(true))
})

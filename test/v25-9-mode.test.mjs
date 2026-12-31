import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,first,next,read,write,metrics,stream,unsafe,service} from './v25-0-fixture.mjs'
import {same,wire,kinds,stored} from './v25-5-check.mjs'
import {instruction} from './v25-2-check.mjs'
import {mergeView,Inconsistent} from '../public/talk-sync.js'

const idea='  只设定这里没有货币。\r\n  '
const rows=path=>read(path,d=>d.prepare('SELECT world,world_mode FROM world_modes ORDER BY rowid').all())
test('E5 枚举只接受两种字符串，仅 begin 可带，缺省新票探索',async t=>{
 const f=fixture(t)
 const begin=first(idea)
 for(const worldMode of [null,false,true,0,1,'','create ','CREATE','unknown',[],{},['create'],undefined])
   await assert.rejects(f.act({...begin,worldMode}),{status:400})
 for(const type of ['worlds','restore','read','chat','visible'])await assert.rejects(f.act({type,worldMode:'explore'}),{status:400})
 assert.equal(f.h.calls.length,0)
 const s=await f.act({...begin,id:null})
 instruction(wire(f.h,0),'director',idea)
 same(rows(f.path),[{world:s.id,world_mode:'explore'}])
 await assert.rejects(f.act({...begin,worldMode:'create'}),{status:409})
 const request=next(s,'现在呢？')
 await assert.rejects(f.act({...request,worldMode:'create'}),{status:400})
 await f.act({...begin,worldMode:'explore'})
 assert.equal(f.h.calls.length,2)
 const other=await f.act({...begin,worldMode:'create'},'other')
 assert.notEqual(s.id,other.id)
 await assert.rejects(f.restore(s.id,'other'),{status:409})
 const r=await f.act(request)
 assert.ok(!JSON.stringify([r,s,other,await f.act({type:'worlds'}),metrics(f.path)]).includes('worldMode'))
 same(kinds(f.h),['director','open','director','open','chat'])
})
for(const worldMode of ['create','explore'])for(const stage of ['director','open']){
 test('E5 '+worldMode+' '+stage+' 断流、同票冲突、进程重开与重放',async t=>{
   const f=fixture(t),{h,path}=f,job={...first(idea),worldMode}
   const conflict={...job,worldMode:worldMode==='create'?'explore':'create'}
   const absent={...job}
   delete absent.worldMode
   const rule=h.director
   h[stage]=stream('断流。',{done:false})
   await assert.rejects(f.act(job),{status:503})
   const s=await f.restore()
   same(s.pending,{input:idea,state:'failed',worldMode,ticket:job.ticket})
   same(rows(path),[{world:s.id,world_mode:worldMode}])
   const saved=()=>read(path,d=>d.prepare('SELECT manual FROM sessions').get().manual)
   assert.ok(saved()===(stage==='open'?rule:null))
   f.close()
   const g=fixture(t,{h,path})
   const rejectChanges=async()=>{
     for(const value of [conflict,{...job,brief:idea.trim()},...worldMode==='create'?[absent]:[]]){
       const n=h.calls.length
       await assert.rejects(g.act(value),{status:409})
       assert.equal(h.calls.length,n)
     }
   }
   await rejectChanges()
   const view=await g.act({type:'restore',id:s.id,ticket:job.ticket})
   same(view.pending,s.pending)
   Object.assign(h,{director:stage==='open'?'不应生成。':rule,open:'退潮。'})
   const r=await g.act(job)
   await rejectChanges()
   same((await g.act(job)).turns,r.turns)
   if(worldMode==='explore')same((await g.act(absent)).turns,r.turns)
   same(kinds(h),stage==='open'?['director','open','open']:['director','director','open'])
   same(h.calls[stage==='open'?1:0].body,h.calls[stage==='open'?2:1].body)
   instruction(wire(h),'open',rule,false,worldMode)
   assert.ok(saved()===rule&&r.rev===1&&!unsafe(JSON.stringify(r)))
   same(stored(path,r.id),r.turns)
   const chat=await g.send(r,'看一眼。')
   same((await g.act(job)).turns,chat.turns)
   assert.equal(h.calls.length,4)
 })
}
test('E5 在途双标签，恢复不暴露给其他用户，同票模式冲突先全量核对',async t=>{
 const f=fixture(t),g=fixture(t,{path:f.path})
 const job={...first(idea),worldMode:'create'},owner='visitor'
 const gate=Promise.withResolvers(),entered=Promise.withResolvers()
 f.h.open=async()=>{entered.resolve();await gate.promise;return '水面平静。'}
 const busy=f.act(job,owner)
 await entered.promise
 try{
   const restore={type:'restore',ticket:job.ticket}
   const s=await g.act(restore,owner)
   assert.equal(s.pending.worldMode,'create')
   await assert.rejects(g.act(restore,'another'),{status:409})
   await assert.rejects(g.act({...job,worldMode:'explore'},owner),{status:409})
   await assert.rejects(g.act(job,owner),{status:409})
   const body={...restore,id:s.id}
   const delta=await g.act(body,owner,{after:0})
   assert.equal(delta.mode,'delta')
   assert.ok(!Object.hasOwn(delta.pending,'input'))
   const valid=mergeView(delta,body,s,0,job)
   assert.ok(valid.pending.input===idea&&valid.pending.worldMode==='create')
   for(const worldMode of [null,'explore',undefined]){
     const mismatch={...delta,pending:{...delta.pending,worldMode}}
     assert.throws(()=>mergeView(mismatch,body,s,0,job),Inconsistent)
   }
   assert.equal(g.h.calls.length,0)
 }finally{gate.resolve()}
 const result=await busy
 same((await g.act(job,owner)).turns,result.turns)
 assert.equal(g.h.calls.length,0)
})
test('E5 新局写入失败全事务撤销，损坏的值不回落默认模式',async t=>{
 const f=fixture(t),job={...first(idea),worldMode:'create'}
 write(f.path,d=>d.exec("CREATE TRIGGER fail_mode BEFORE INSERT ON world_modes BEGIN SELECT RAISE(ABORT,'stop'); END"))
 await assert.rejects(f.act(job),{status:503})
 for(const table of ['sessions','profiles','requests','world_modes'])assert.equal(read(f.path,d=>d.prepare('SELECT count(*) n FROM '+table).get().n),0)
 assert.equal(f.h.calls.length,0)
 write(f.path,d=>d.exec('DROP TRIGGER fail_mode'))
 f.h.director=stream('断流。',{done:false})
 await assert.rejects(f.act(job),{status:503})
 write(f.path,d=>d.exec("PRAGMA ignore_check_constraints=ON;UPDATE world_modes SET world_mode='broken'"))
 await assert.rejects(f.act(job),{status:503})
 await assert.rejects(f.restore(),{status:503})
 assert.equal(f.h.calls.length,1)
})
test('E5 HTTP 票据错误状态与响应范围',async t=>{
 const {close,post,h}=await service({group:'deepseek'})
 t.after(close)
 await post({type:'restore'})
 const headers={Accept:'application/json'}
 const job={...first(idea),worldMode:'create'}
 assert.equal((await post({...job,worldMode:null},headers)).http,400)
 const v=await post(job,headers)
 assert.ok(v.http===200&&!v.raw.includes('worldMode'))
 assert.equal((await post({...job,worldMode:'explore'},headers)).http,409)
 assert.equal((await post({...next(v.data,'好。'),worldMode:'create'},headers)).http,400)
 assert.equal(h.calls.length,2)
})

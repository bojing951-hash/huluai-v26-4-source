import test from 'node:test'
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {profile} from '../cloud-config.mjs'
import {qwen as models} from '../model-providers.mjs'
import {report} from '../v25-report.mjs'
import {talkStore} from '../talk-store.mjs'
import {fullMeta,fullMeta257,fullMeta258} from '../meta.mjs'
import {fixture,service,peer,file,write,read,stream,first,next,metrics,summary,privateC,unsafe} from './v25-0-fixture.mjs'

const n=(path,table)=>read(path,d=>d.prepare('select count(*) n from '+table).get().n)
const notes=body=>JSON.parse(body.messages[0].content.split('之后的完整对话优先）\n')[1])
const equal=(a,b)=>assert.ok(isDeepStrictEqual(a,b,true))
const kinds=h=>h.calls.map(x=>x.kind)
const latest=h=>h.calls.at(-1).body
test('E2/E5 设定检查点、默认组切换及重试仍用原组，一次可见首轮',async t=>{
 const h=peer(),b=first('我是木匠。')
 const a=fixture(t,{h,extra:['--max-open=4096','--max-chat=3000','--max-compress=1800']})
 const {path}=a
 h.open=stream('REMOTE_DETAIL',{done:false})
 await assert.rejects(a.act(b),/设定已保存/)
 assert.equal(n(path,'profiles'),1)
 assert.ok(h.calls[0].body.messages[0].content===fullMeta())
 const saved=await a.restore()
 assert.ok(!saved.rev&&saved.pending.ticket===b.ticket)
 a.close()
 h.open='晴'.repeat(21000)
 const other=fixture(t,{path,h,group:'B',extra:['--window=49152']})
 const s=await other.act(b)
 assert.ok(s.rev===1&&s.id===saved.id)
 assert.deepEqual(kinds(h),['director','open','open'])
 assert.deepEqual(h.calls.map(c=>c.body.model),[models[1],models[0],models[0]])
 assert.equal(latest(h).max_tokens,4096)
 assert.equal(n(path,'sessions'),1)
 assert.equal(n(path,'messages'),1)
 await other.act(b)
 await other.send(s,'看看。')
 assert.deepEqual(h.calls.slice(-2).map(x=>[x.body.model,x.body.max_tokens]),[[models[0],1800],[models[0],3000]])
 h.open='晴天。'
 const newer=await other.begin('去赶集。')
 await other.send(newer,'继续。')
 assert.ok(h.calls.slice(-3).every(x=>x.body.model===models[1]))
 assert.ok(metrics(path).slice(-3).every(m=>m.context===49152&&m.group==='B'))
 assert.ok(metrics(path).slice(0,5).every(m=>m.context===24576&&m.group==='A'))
 assert.ok(!unsafe(JSON.stringify(metrics(path))))
})
test('E1/E2 旧库隔离，配置损坏或缺失可读不可改，无默认覆盖或静默替换',async t=>{
 const path=file()
 talkStore(path).close()
 assert.throws(()=>fixture(null,{path}),/数据库/)
 for(const damage of ['DELETE FROM profiles','UPDATE profiles SET doc=\'{}\'']){
   const a=fixture(t)
   const s=await a.begin('星海。')
   a.close()
   assert.throws(()=>talkStore(a.path),/数据库/)
   write(a.path,d=>d.exec(damage))
   const b=fixture(t,{path:a.path,group:'B'})
   equal((await b.restore(s.id)).turns,s.turns)
   await assert.rejects(b.send(s,'继续。'),/配置/)
   assert.equal(b.h.calls.length,0)
   const m=metrics(a.path).at(-1)
   assert.ok(!m.dispatched&&m.error==='profile')
   assert.equal((await b.restore(s.id)).rev,1)
 }
})
test('E2/E4 同一模型固定历史只改窗口，扩窗保留更多原文',async t=>{
 for(const context of [24576,49152]){
   const {h,begin,send}=fixture(t,{extra:['--window='+context]})
   h.chat=h.open='山'.repeat(3550)
   let s=await begin('登山。')
   for(let i=0;i<4;i++)s=await send(s,'第'+i+'次远望。')
   const q=latest(h)
   const recorded=q.messages.filter(x=>x.role==='assistant').length
   const k=kinds(h).filter(x=>x==='compress').length
   assert.equal(q.model,models[0])
   assert.equal(recorded,context===24576?2:4)
   assert.equal(k,context===24576?1:0)
   t.diagnostic(JSON.stringify({context,recorded,k}))
 }
})
test('E4 云端百轮反复更正、撤销、重启和每次快照之后的完整原文',async t=>{
 const edits=new Map([[2,'周三交班。'],[22,'改在周五。'],[49,'定在周二。'],[68,'取消交班要求。'],[85,'今后周四交班。']])
 const last=end=>[...edits].filter(([i])=>i+1<=end).at(-1)
 const h=peer(),stored=[]
 let lib=fixture(t,{h}),s=await lib.begin('值班。'),cutoff=0
 const path=lib.path
 stored.push(...s.turns)
 h.compress=body=>{
   const {previous,turns}=JSON.parse(body.messages[1].content)
   const end=turns.at(-1).turn
   equal(turns,stored.slice(cutoff,end))
   const prior=previous?.requirements[0]
   const edit=last(end)
   const changes=edit&&edit[0]+1>cutoff?[{kind:edit[0]===68?'撤销':'规则',ref:prior?.id??0,
     key:'排班',quote:edit[1],source:edit[0]+1}]:[]
   cutoff=end
   return summary('轮值记录。',{changes})
 }
 for(let i=1;i<=100;i++){
   const text=edits.get(i)||'查询 '+i+'。'
   h.chat='当日记录。'+'林'.repeat(1190)
   s=await lib.send(s,text)
   const q=latest(h)
   assert.ok(q.messages[0].content.startsWith(privateC+'\n\n')&&![fullMeta(),fullMeta257(),fullMeta258()].some(b=>q.messages[0].content.includes(b.slice(0,30))))
   if(cutoff){
     const f=notes(q),e=last(cutoff)
     assert.equal(f.cutoff,cutoff)
     equal(f.revisions,e&&e[0]!==68?[{quote:e[1],source:e[0]+1}]:[])
   }
   equal(q.messages.slice(1),[...stored.slice(cutoff).flatMap(r=>[{role:'user',content:r.player},{role:'assistant',content:r.reply}]),
     {role:'user',content:text}])
   stored.push({turn:i+1,player:text,reply:h.chat})
   if(i%25===0){
     lib.close()
     lib=fixture(t,{path,h,group:'B'})
     equal((await lib.restore(s.id)).turns,stored)
   }
 }
 const k=n(path,'memories')
 assert.ok(k>=4&&cutoff>=86&&s.rev===101)
 assert.ok(metrics(path).every(m=>m.group==='A'&&m.status==='ok'))
 assert.equal(h.calls.length,102+k)
 t.diagnostic(JSON.stringify({rounds:s.rev,k,cutoff,dispatch:h.calls.length}))
})
test('E4 超长轮两段共享本局整理上限，坏快照回退到原文',async t=>{
 const {h,begin,send,path}=fixture(t,{extra:['--max-compress=1300']})
 h.open='雨'.repeat(26500)
 const a=await begin('海面。')
 const b=await send(a,'回到岸上。')
 assert.deepEqual(kinds(h),['director','open','compress','compress','chat'])
 const [head,end]=h.calls.filter(x=>x.kind==='compress').map(({body})=>{
   assert.equal(body.max_tokens,1300)
   return JSON.parse(body.messages[1].content)
 })
 assert.ok(end.part===2&&end.draft&&head.part===1)
 assert.ok(head.turns[0].reply+end.turns[0].reply===h.open)
 assert.equal(n(path,'memories'),1)
 write(path,d=>d.exec("UPDATE memories SET checksum='bad'"))
 await send(b,'看看。')
 assert.equal(kinds(h).filter(x=>x==='compress').length,4)
 assert.equal(n(path,'messages'),3)
})
test('E3/E4 可选整理失败用全量，必要整理失败保留进度，续聊失败不丢新快照',async t=>{
 const a=fixture(t)
 a.h.open=a.h.chat='岛'.repeat(3550)
 let s=await a.begin('入岛。')
 for(let i=0;i<3;i++)s=await a.send(s,'继续。')
 a.h.compress='not JSON'
 await a.send(s,'再看。')
 assert.equal(latest(a.h).messages.length,10)
 assert.equal(n(a.path,'memories'),0)
 assert.equal(metrics(a.path).at(-2).error,'memory')
 const b=fixture(t)
 b.h.open='湖'.repeat(19200)
 const q=await b.begin('行舟。'),job=next(q,'靠岸。')
 b.h.compress=summary('错误。',{changes:[{key:'地点',kind:'规则',source:1,quote:'从未提过',ref:0}]})
 await assert.rejects(b.act(job),/整理/)
 assert.equal(n(b.path,'memories'),0)
 assert.equal(n(b.path,'messages'),1)
 assert.ok((await b.restore(q.id)).pending.input===job.action)
 b.h.compress=summary()
 b.h.chat=stream('REMOTE_DETAIL',{finish:'length'})
 await assert.rejects(b.act(job),/未完整/)
 assert.equal(n(b.path,'memories'),1)
 assert.equal(n(b.path,'messages'),1)
 b.h.chat='到岸了。'
 const v=await b.act(job)
 assert.equal(v.rev,2)
 assert.equal(notes(latest(b.h)).cutoff,1)
 assert.deepEqual(kinds(b.h),['director','open','compress','compress','chat','chat'])
})
test('E5 同票丢包、重放、跨身份、错世界和双标签推进',async t=>{
 const {post,client,h,path,close}=await service()
 t.after(close)
 const stranger=client()
 await stranger({type:'restore'})
 await post({type:'restore'})
 const start=first('观潮。'),a=(await post(start)).data
 const old=next(a,'向东。')
 h.chat=stream('REMOTE_DETAIL',{done:false})
 assert.equal((await post(old)).status,503)
 h.chat='天色尚早。'
 const winner=next(a,'向西。')
 await post(winner)
 const other=(await post(first('别处。'))).data
 const before=h.calls.length
 const check={type:'restore',id:a.id,ticket:old.ticket}
 const back=(await post(check)).data
 assert.ok(back.id===a.id&&back.rev===2&&!back.saved&&back.superseded.input===old.action)
 assert.equal((await post(winner)).data.rev,2)
 assert.equal((await post({...check,ticket:winner.ticket})).data.saved,true)
 assert.equal((await stranger(check)).status,409)
 assert.equal((await post({...check,id:other.id})).status,409)
 assert.equal((await post(old)).status,409)
 assert.equal(h.calls.length,before)
 assert.equal(n(path,'messages'),3)
})

test('E6 两个连接抢最后一次，网络等待释放写锁，重启不重置，仍允许读档',async t=>{
 const a=fixture(t,{cap:5}),{path,h}=a
 const u=await a.begin('江南。','a'),v=await a.begin('海北。','b')
 const b=fixture(t,{path,cap:5,group:'B'})
 const entered=Promise.withResolvers(),gate=Promise.withResolvers()
 h.chat=()=>{entered.resolve();return gate.promise}
 const firstJob=a.send(u,'乘船。','a')
 await entered.promise
 const pending=report(path)
 assert.equal(pending.reserved,5)
 assert.equal(pending.groups.find(g=>g.stage==='chat').unfinished,1)
 await assert.rejects(b.send(v,'离开。','b'),e=>e.status===429&&e.reason==='limit')
 assert.equal(b.h.calls.length,0)
 gate.resolve({status:503})
 await assert.rejects(firstJob,/服务暂不可用/)
 a.close()
 b.close()
 assert.throws(()=>fixture(null,{path,cap:6}),/上限/)
 const again=fixture(t,{path,cap:5})
 assert.equal((await again.restore(u.id,'a')).rev,1)
 await assert.rejects(again.send(u,'乘船。','a'),/上限/)
 assert.equal(again.h.calls.length,0)
 const g=report(path,'fixture'),sum=key=>g.groups.reduce((v,row)=>v+row[key],0)
 assert.equal(sum('attempts'),7)
 assert.equal(sum('dispatched'),h.calls.length)
 assert.equal(g.reserved,5)
 assert.equal(sum('failed'),3)
 assert.equal(sum('ok'),4)
 assert.equal(sum('usagePending'),1)
 assert.equal(sum('knownInput'),4*123)
 assert.equal(sum('knownOutput'),4*18)
 assert.equal(sum('knownCached'),4*31)
 assert.ok(g.groups.every(r=>r.actualCny===null&&r.knownEstimateCny===null))
 assert.equal(n(path,'messages'),2)
 const c=fixture(t,{path,batch:'independent',cap:1})
 await c.send(u,'看看。','a')
 assert.equal(report(path,'fixture').reserved,5)
 assert.equal(report(path,'independent').reserved,1)
 assert.equal(report(path).reserved,6)
 assert.ok(!unsafe(JSON.stringify(g)))
})
test('E6 同一调用 ID 仅占一次，保留已派发未知结果',()=>{
 const path=file()
 const store=talkStore(path,{initial:profile('A'),source:'controlled',batch:'fixture',limit:2})
 try{
   const b=first('甲。'),s=store.claim('a',b,b.brief)
   const m={kind:'director',id:'unique',source:'controlled',status:'pending',batch:'fixture'}
   store.reserve(s,m)
   assert.throws(()=>store.reserve(s,m),e=>e.status===409)
   store.release(s)
 }finally{store.close()}
 const g=report(path)
 assert.equal(g.reserved,1)
 assert.equal(g.groups[0].usagePending,1)
 assert.equal(g.groups[0].unfinished,1)
 assert.equal(n(path,'calls'),1)
})
test('E6 派发前容量不足、保存失败、原票补开场和可见计时分别核对',async t=>{
 const a=fixture(t,{cap:3}),{path,h}=a
 await assert.rejects(a.begin('云'.repeat(26000),'x'),e=>e.status===413)
 assert.equal(report(path).reserved,0)
 assert.equal(h.calls.length,0)
 write(path,d=>d.exec("CREATE TRIGGER fail BEFORE INSERT ON messages BEGIN SELECT RAISE(ABORT,'REMOTE_DETAIL'); END"))
 const b=first('河岸。')
 await assert.rejects(a.act(b),/设定已保存/)
 assert.equal(metrics(path).at(-1).error,'storage')
 assert.equal(n(path,'messages'),0)
 write(path,d=>d.exec('DROP TRIGGER fail'))
 const s=await a.act(b)
 assert.ok(s.measure&&!(await a.act(b)).measure)
 const tick={type:'visible',id:s.id,ticket:b.ticket,ms:654}
 for(const [fields,owner] of [[{},'wrong'],[{ticket:'other'}],[{ms:-1}],[{ms:1.5}]])await a.act({...tick,...fields},owner)
 const open=()=>report(path).groups.find(g=>g.stage==='open')
 assert.equal(open().times.visibleMs,undefined)
 await a.act(tick)
 await a.act({...tick,ms:12})
 assert.deepEqual(open().times.visibleMs,{samples:1,mean:654})
 assert.equal(open().times.firstMs.samples,2)
 assert.equal(open().times.inputError.samples,2)
 assert.equal(open().ok,1)
 assert.equal(open().failed,1)
 assert.equal(n(path,'messages'),1)
 assert.equal(n(path,'calls'),4)
 assert.equal(report(path).reserved,3)
 assert.deepEqual(kinds(h),['director','open','open'])
 assert.ok(!unsafe(JSON.stringify(metrics(path))))
})

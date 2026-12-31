// A reproducible length comparison. Both worlds have the same evidence.
// Padding sizes exercise input accounting only, not model behaviour.
import assert from 'node:assert/strict'
import {fixture,summary,metrics} from './v25-0-fixture.mjs'
import {instruction} from './v25-2-check.mjs'
import {estimate} from '../cloud-config.mjs'
const rule='西岸库房的钥匙由值班员保管。'
const wait='等我决定再开渡。'
export async function trajectory(t,long,{manual=long?6200:700,panel=long?3600:400,handoff=0}={}){
 const crossing='东岸只有一艘渡船可以使用。'
 const fact=crossing.padEnd(handoff,'河')
 const a=fixture(t,{group:'deepseek'})
 const {h,path}=a
 h.director=rule.padEnd(manual,'图')
 h.open=(crossing+'\n### 渡船\n船已系好。\n### 河面\n风平。\n---\n清晨，').padEnd(panel,'雾')
 h.chat='岸'.repeat(1100)
 h.compress=body=>{
   const {previous,turns}=JSON.parse(body.messages[1].content)
   if(previous)assert.ok(previous.summary===fact&&previous.pending[0].quote===wait)
   else assert.ok(turns[0].reply===h.open&&turns[0].player===wait)
   return summary(fact,{changes:previous?[]:[{kind:'待续',key:'开渡',source:1,quote:wait,ref:0}]})
 }
 try{
   let s=await a.begin(wait),cutoff=0
   instruction(h.calls[0].body.messages,'director',wait)
   instruction(h.calls[1].body.messages,'open',h.director)
   for(let i=2;i<=18;i++){
     const question='观察第'+i+'处。'
     const start=h.calls.length
     const previous=s.turns
     s=await a.send(s,question)
     const calls=h.calls.slice(start)
     assert.ok(calls.length===1||calls.length===2&&calls[0].kind==='compress')
     const last=calls.at(-1)
     assert.ok(last.kind==='chat')
     const m=last.body.messages
     instruction(m,'chat',h.director)
     assert.ok(m.at(-1).role==='user'&&m.at(-1).content===question)
     if(calls.length===2||cutoff){
       const memory=JSON.parse(m[0].content.split('之后的完整对话优先）\n')[1])
       assert.ok(memory.summary===fact&&memory.pending[0].quote===wait&&memory.pending[0].source===1)
       cutoff=memory.cutoff
     }
     assert.equal(m.length,2+(previous.length-cutoff)*2)
     for(const [j,row] of previous.slice(cutoff).entries()){
       assert.ok(m[1+j*2].role==='user'&&m[2+j*2].role==='assistant')
       assert.ok(m[1+j*2].content===row.player&&m[2+j*2].content===row.reply)
     }
   }
   const log=metrics(path)
   assert.equal(log.length,h.calls.length)
   for(const [i,m] of log.entries()){
     const messages=h.calls[i].body.messages
     assert.ok(m.dispatched&&m.status==='ok'&&m.source==='controlled'&&m.kind===h.calls[i].kind)
     assert.equal(m.inputEstimate,estimate(messages.map(r=>r.content).join('\n'))+messages.length*12)
   }
   return {calls:log.length,total:log.reduce((n,x)=>n+x.inputEstimate,0),
     stages:['director','open','chat','compress'].map(k=>log.filter(m=>m.kind===k).length),
     first:log.slice(0,3).map(m=>m.inputEstimate),
     summaries:log.filter(m=>m.kind==='compress').map(m=>[m.round,m.cutoff,m.before,m.after])}
 }finally{a.close()}
}

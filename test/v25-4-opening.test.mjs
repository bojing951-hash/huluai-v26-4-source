import test from 'node:test'
import assert from 'node:assert/strict'
import {estimate} from '../cloud-config.mjs'
import {fingerprint} from '../talk-store.mjs'
import {fixture,metrics,summary,stream,first,unsafe} from './v25-0-fixture.mjs'
import {instruction,comparable} from './v25-2-check.mjs'

// Captured with de6d9e5, including both summary formats. The digest covers
// all four bodies after masking only the verified, position-specific guides.
const old={
 deepseek:['28d1cf1e18c4835e268b08cd209c00433827e026e760aa0ff24d6214cf05f0e7','a2916cfcb926ce7b1a7aacdd78e7f3458d9adc6c5a6ade6d4d78a58015b660eb'],
 A:['4946ce7fae175e313ee48c53910517a2bbb2130e10f978f5d80366d95fe2ceb8','f7b72000c22a023ab8bdc26f75362f215988df28933cf45963fc6cfd6d4a7013'],
 B:['36804e527fdb8f01ea2d63cb956d18fb9c34cc9a8120eda948a128633a6704cc','587fe4fc20abf850005b930e38ec0d74b6e5deb8c25e0f4b9b7525b310935fff'],
 qwen37:['f8f957ccec389d7921e4226d675688546d9f6ccf90c02ca85e372b4fd5349fab','c06c78a51d4227b465d2609f303ab04a24471ea4a0b7063e5f7845befee5bf03'],
}
const firstText='  全部随机。\r\n不提示行动方向。  ',query='  我现在还剩什么？\n'
const manual='  路上可以向旧识问路。\r\n秘密代号：霜灯。  '
const caps=['--max-director=14376','--max-open=23040','--max-chat=22932']
async function envelopes(t,group,short){
 const a=fixture(t,{group,extra:short?caps:[]})
 const {h}=a
 h.director=manual
 h.open='第一幕。'.padEnd(19000,'山')
 h.compress=summary('在路上，还没花钱。')
 h.chat='手上没变。'
 try{
   const s=await a.begin(firstText)
   const r=await a.send(s,query)
   assert.ok(r.rev===2&&h.calls.map(c=>c.kind).join('/')==='director/open/compress/chat')
   const log=metrics(a.path)
   assert.equal(log.length,4)
   const bodies=h.calls.map(({kind,body,secure},i)=>{
     const copy=comparable(body,kind,i?manual:firstText,short),m=body.messages
     assert.ok(secure&&log[i].source==='controlled'&&log[i].status==='ok'&&log[i].dispatched&&log[i].kind===kind)
     assert.equal(estimate(m.map(v=>v.content).join('\n'))+m.length*12,log[i].inputEstimate)
     if(kind==='compress'){
       assert.ok(JSON.parse(m[1].content).turns[0].reply===h.open)
       return copy
     }
     const part=instruction(m,kind,i?manual:firstText,short)
     if(kind==='director'&&short){
       assert.equal(body.max_tokens,14376)
       copy.max_tokens=14200 // de6d9e5 only reserved this much for its short director test
     }
     if(kind==='open'){
       assert.equal(estimate(part),short?228:947)
       if(short){
         assert.equal(body.max_tokens,23040)
         copy.max_tokens=23152 // restore only the synthetic V25.4 open reserve
       }
       assert.ok(m[1].role==='user'&&m[1].content===firstText)
       const changed=part.split('\n')[short?0:2]
       assert.equal(m[0].content.split(changed).length,2)
     }
     if(kind==='chat')assert.ok(m.at(-1).content===query&&m[0].content.includes(h.compress.summary))
     return copy
   })
   return fingerprint(JSON.stringify(bodies))
 }finally{a.close()}
}

for(const group of Object.keys(old)){
 for(const short of [false,true]){
   test('E9 '+group+' '+(short?'短版':'完整版')+' 四阶段除指定指引外与 V25.4 一致',async t=>{
     assert.ok(await envelopes(t,group,short)===old[group][Number(short)],'四阶段请求对照')
   })
 }
}
for(const short of [false,true]){
 test('E9/E10 '+(short?'短版':'完整版')+' 开场断流只补原票，私有指引不回显，普通词可保存',async t=>{
   const opts={group:'deepseek',extra:short?caps:[]}
   const a=fixture(t,opts),job=first(firstText)
   a.h.director=manual
   a.h.open=stream('REMOTE_DETAIL',{done:false})
   await assert.rejects(a.act(job),e=>e.status===503)
   const m=a.h.calls[1].body.messages
   const line=instruction(m,'open',manual,short).split('\n')[short?0:2]
   assert.ok(unsafe(line))
   const saved=await a.restore()
   assert.ok(saved.rev===0&&!unsafe(JSON.stringify(saved)))
   a.close()
   const b=fixture(t,{...opts,path:a.path})
   b.h.open=line
   await assert.rejects(b.act(job),e=>e.status===503)
   assert.ok(metrics(b.path).at(-1).protection==='instructions')
   const reply='你的个人面板没有列出能力值。'
   b.h.open=reply
   const s=await b.act(job)
   const replay=await b.act(job)
   assert.ok(s.rev===1&&s.turns[0].reply===reply&&replay.turns[0].reply===reply)
   assert.ok(b.h.calls.length===2&&b.h.calls.every(c=>c.kind==='open'&&JSON.stringify(c.body.messages)===JSON.stringify(m)))
   assert.ok(!unsafe(JSON.stringify([s,replay,metrics(b.path)])))
 })
}

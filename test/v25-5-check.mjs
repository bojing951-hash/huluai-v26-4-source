// Synthetic V25.5 runs. Report positions and counts only, never the messages.
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {estimate} from '../cloud-config.mjs'
import {memorySchema} from '../talk-memory.mjs'
import {read,metrics,unsafe} from './v25-0-fixture.mjs'
import {comparable,instruction} from './v25-2-check.mjs'

export const same=(a,b,label)=>assert.ok(isDeepStrictEqual(a,b,true),label)
export const kinds=h=>h.calls.map(c=>c.kind)
export const wire=(h,i=-1)=>h.calls.at(i).body.messages
export const small=['--threshold=.20','--keep=1']
export const stored=(path,world)=>read(path,d=>d.prepare(
 'SELECT turn,player,reply FROM messages WHERE world=? ORDER BY turn').all(world))
export const memories=(path,world)=>read(path,d=>d.prepare(
 'SELECT start,cutoff,edition,body FROM memories WHERE world=? ORDER BY cutoff').all(world))
export const previous=row=>({cutoff:row.cutoff,...JSON.parse(row.body)})
export const plain=(cutoff,summary)=>({cutoff,summary,aliases:[],corrections:[],revisions:[],pending:[]})
export function history(messages,manual,turns,input,f=null,short=false,revision='25.10'){
 const part=instruction(messages,'chat',manual,short,'explore',revision)
 const [system,...rest]=messages
 const suffix=f?'\n\n内部交接（截至第'+f.cutoff+'轮，之后的完整对话优先）\n'+JSON.stringify(f):''
 assert.ok(system.content.endsWith(part+suffix),'仅最新交接')
 const pairs=turns.slice(f?.cutoff??0).flatMap(row=>[
   {role:'user',content:row.player},{role:'assistant',content:row.reply}])
 same(rest,[...pairs,{role:'user',content:input}],'未覆盖整轮与当前原话')
 return part
}
export function packet(call,prior,turns,segment){
 const {body,kind}=call
 assert.equal(kind,'compress')
 comparable(body,kind)
 const [system,material]=body.messages
 const format=body.response_format
 if(body.model==='deepseek-flash'){
   same(format,{type:'json_object'})
   assert.ok(system.content.includes('结构示例 ')&&system.content.endsWith(JSON.stringify(memorySchema)))
 }else same(format,{type:'json_schema',json_schema:{name:'memory',strict:true,schema:memorySchema}})
 assert.ok(material.content===JSON.stringify({previous:prior,turns,...segment}),'整理只含原交接、本批材料及分段信息')
}
export function meter(path,calls){
 const log=metrics(path)
 assert.ok(!unsafe(JSON.stringify(log)))
 const sent=log.filter(m=>m.dispatched)
 assert.equal(sent.length,calls.length)
 for(const [i,{kind,body,secure}] of calls.entries()){
   const {messages}=body,m=sent[i]
   assert.ok(secure&&kind===m.kind&&m.source==='controlled'&&m.config.max_tokens===body.max_tokens)
   assert.equal(estimate(messages.map(x=>x.content).join('\n'))+messages.length*12,m.inputEstimate)
   assert.equal(Object.hasOwn(body,'response_format'),kind==='compress')
 }
 return log
}

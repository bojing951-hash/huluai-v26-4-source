// Run from the private review directory with bd142f4 and f719722 archives.
// Compare serialized requests in memory. Print counts and estimates only.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {fingerprint} from '../talk-store.mjs'
import {fullMeta,fullMeta258} from '../meta.mjs'
import {instruction} from './v25-2-check.mjs'
import * as current from './v25-0-fixture.mjs'
import {trajectory} from './v25-2-load.mjs'
import {memories,same,kinds,small,stored} from './v25-5-check.mjs'

const base=pathToFileURL(resolve('bd142f4')+'/')
const actual=new URL('../',import.meta.url)
const read=(root,name)=>readFileSync(new URL(name+'.mjs',root))
assert.equal(fingerprint(read(base,'talk-context')),'444294f7d47d432c62ca201ce8626fb4450a1812b12de7f4d8c6c8e5d9a7f08e')
for(const name of ['talk-memory','talk-store','cloud-config','cloud-chat','cloud-cost','model-providers','server']){
 assert.ok(read(base,name).equals(read(actual,name)),name)
}
const frozen=root=>read(root,'talk-context').toString().split('function compose(')[1]
assert.ok(frozen(base)===frozen(actual))
const before=await import(new URL('test/v25-0-fixture.mjs',base))
const oldLoad=await import(new URL('test/v25-2-load.mjs',base))
const previous=await import(pathToFileURL(resolve('f719722/test/v25-0-fixture.mjs')))
const delta=9009-2621
// Keep all serialized model parameters identical. To reach the same short
// director branch in both versions, shift only the synthetic local window.
async function capture(api,group,mode){
 const h=api.peer(),bodies=[],inspect=h.inspectBody
 h.inspectBody=(kind,raw)=>{bodies.push(raw);inspect(kind,raw)}
 const extra=mode==='director'?['--window='+(11936+(api===current?delta:0))]:
   mode==='hosting'?['--max-open=23152','--max-chat=22932']:[]
 const a=api.fixture(null,{group,h,extra})
 const idea='  渡口。\r\n先等一等。  '
 try{
   h.open='岸边。'
   await a.send(await a.begin(idea),'  谁还在？\n')
   same(kinds(h),['director','open','chat'])
   if(api===current){
     instruction(h.calls[0].body.messages,'director',idea,mode==='director')
     for(const i of [1,2])instruction(h.calls[i].body.messages,h.calls[i].kind,h.director,mode==='hosting')
   }
   return bodies
 }finally{a.close()}
}
for(const group of ['deepseek','A','B','qwen37']){
 for(const mode of ['default','director','hosting']){
   const [initial,...rest]=await capture(previous,group,mode)
   const [changed,...next]=await capture(current,group,mode)
   const expected=JSON.parse(initial)
   assert.ok(expected.messages[0].role==='system'&&expected.messages[0].content===fullMeta258())
   expected.messages[0].content=fullMeta()
   assert.ok(JSON.stringify(expected)===changed)
   same(rest,next,'开场及续聊的序列化请求完全相同')
 }
 console.log('B',group,'f719722: 3 director replacements, 6 identical hosting bodies')
}
const ordinary=[5,9,13,17],quick=[5,7,9,11,13,15,17]
for(const [name,options,total,calls,when] of [
 ['短',{},132759,20,[12]],['长',{},217987,23,ordinary],
 ['仅 C',{manual:7800},237169,26,quick],['仅面板',{panel:5100},223987,23,ordinary],
 ['仅 F',{handoff:900},228483,24,[5,8,11,14,17]],
 ['三项',{manual:7800,panel:5100,handoff:900},260909,26,quick]
]){
 const old=await oldLoad.trajectory(null,name!=='短',options)
 const result=await trajectory(null,name!=='短',options)
 same(result,{...old,total:old.total+delta,first:[old.first[0]+delta,...old.first.slice(1)]},name)
 same([result.total,result.calls,result.summaries.map(s=>s[0])],[total+delta,calls,when])
 console.log('E6',name,JSON.stringify(result))
}

async function run(api,group){
 const h=api.peer(),packets=[]
 const capture=h.inspectBody
 h.inspectBody=(kind,raw)=>{
   if(kind==='compress')packets.push(raw)
   capture(kind,raw)
 }
 const opts={h,group,extra:small}
 const a=api.fixture(null,opts)
 const {path}=a
 const order='每周交接改到周三。',pending='还有两天。'
 const prior=api.summary('周三交接。',{changes:[
   {key:'交接',kind:'规则',source:2,quote:order,ref:0},
   {key:'余时',kind:'待续',source:3,quote:pending,ref:0}],corrections:[{earlier:1,source:2}]})
 let s,job
 try{
   h.compress=prior
   for(const [i,input] of ['在小岛上周二交接。',order,'还剩多久？','借听筒。','还给他。'].entries()){
     h[i?'chat':'open']=i<3?(i===2?pending:'知道了。').padEnd(1350,'沙'):i===3?'借到了。':'🪶'.repeat(7800)+'已归还。'
     s=i?await a.send(s,input):await a.begin(input)
   }
   same(memories(path,s.id).map(m=>m.cutoff),[3])
   job=api.next(s,'接下来呢？')
   const draft=api.summary('听筒尚在借用中。')
   const compact=final=>body=>JSON.parse(body.messages[1].content).part===2?api.summary(final):draft
   h.compress=compact('')
   await assert.rejects(a.act(job),{status:503})
   same(memories(path,s.id).map(m=>m.cutoff),[3])
   h.compress=compact('听筒已归还。')
   h.chat=api.stream('中断。',{done:false})
   await assert.rejects(a.act(job),{status:503})
   same(memories(path,s.id).map(m=>m.cutoff),[3,5])
   same(stored(path,s.id),s.turns)
 }finally{a.close()}
 const b=api.fixture(null,{...opts,path})
 try{
   h.chat='还有两天。'
   const n=h.calls.length
   assert.equal((await b.act(job)).rev,6)
   assert.equal((await b.act(job)).rev,6)
   assert.equal(h.calls.length,n+1)
   const calls=api.metrics(path).map(({kind,round,part,draft,start,cutoff,before,after,inputEstimate,status,dispatched,retry})=>
     [kind,round,part,draft,start,cutoff,before,after,inputEstimate,status,dispatched,retry])
   same(kinds(h).slice(-6),['compress','compress','compress','compress','chat','chat'])
   assert.equal(packets.length,5)
   assert.ok(packets[1]===packets[3]&&packets[2]===packets[4])
   return {packets,calls,rows:stored(path,s.id),snapshots:memories(path,s.id)}
 }finally{b.close()}
}
for(const group of ['deepseek','A','B','qwen37']){
 const original=await run(before,group)
 const next=await run(current,group)
 assert.equal(original.calls[0][0],'director')
 original.calls[0][8]+=delta // Only the director input estimate changes.
 same(original,next,group+' 整理报文、分段、故障恢复及快照')
 console.log('E7',group,'identical bodies',next.packets.length,'calls',next.calls.length,'cutoffs',next.snapshots.map(m=>m.cutoff))
}

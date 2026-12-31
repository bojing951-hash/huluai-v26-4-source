// Run in the review tree only. Baseline and candidate use independent imports
// and SQLite stores. Compare private messages only in memory.
import assert from 'node:assert/strict'
import {readFileSync,copyFileSync,constants} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import * as now from './v25-0-fixture.mjs'
import {fingerprint} from '../talk-store.mjs'
import {instruction} from './v25-2-check.mjs'
import {trajectory} from './v25-2-load.mjs'
import {kinds,same,wire,memories,stored,small} from './v25-5-check.mjs'
const base=pathToFileURL(resolve('ea1c627')+'/'),current=new URL('../',import.meta.url)
const source=(root,name)=>readFileSync(new URL(name+'.mjs',root),'utf8')
assert.equal(fingerprint(source(base,'talk-context')),'6968bdce98e50cba43b5a31a1081b562821a3438b92cf48c427222f399f2f8dd')
for(const name of ['talk-memory','cloud-config','cloud-chat','cloud-cost','model-providers'])
 assert.ok(source(base,name)===source(current,name),name)
for(const [name,boundary] of [['talk-context','function compose('],['talk-store',' function verifyManual(']]){
 const part=root=>source(root,name).split(boundary)[1]
 assert.ok(part(base)&&part(base)===part(current),name)
}
assert.ok(source(current,'meta').startsWith(source(base,'meta')))
const prev=await import(new URL('test/v25-0-fixture.mjs',base))
const baseline=await import(new URL('test/v25-2-load.mjs',base))
const groups=['deepseek','A','B','qwen37']
function state(path){
 return now.read(path,d=>['sessions','requests','messages','profiles','memories','batches','calls','dispatch'].map(table=>
   d.prepare('SELECT * FROM '+table+' ORDER BY rowid').all()))
}
const countModes=path=>now.read(path,d=>d.prepare('SELECT count(*) n FROM world_modes').get().n)
for(const group of groups){
 const a=prev.fixture(null,{group,extra:small}),{path,h}=a
 const start=prev.first('我是北岸的摆渡人。'),one=prev.first('先看旧桥。'),two=prev.first('海上。')
 const rule='  船只在北岸。\r\n  '
 let s
 try{
   h.director=rule
   h.open='有船。'.padEnd(1350,'岸')
   h.chat='风起。'.padEnd(1350,'风')
   h.compress=prev.summary('船在北岸。')
   s=await a.act(start)
   for(const x of ['看潮。','听钟。','坐下。','再看。'])s=await a.send(s,x)
   assert.equal(memories(path,s.id).length,1)
   h.open=prev.stream('中断。',{done:false})
   await assert.rejects(a.act(one),{status:503})
   h.director=prev.stream('中断。',{done:false})
   await assert.rejects(a.act(two),{status:503})
 }finally{a.close()}
 const prior=state(path),hash=fingerprint(readFileSync(path))
 const copy=now.file()
 copyFileSync(path,copy,constants.COPYFILE_EXCL)
 const opts={group,path:copy,extra:small}
 const b=now.fixture(null,opts)
 try{
   same(state(copy),prior)
   assert.equal(countModes(copy),0)
   for(const job of [one,two]){
     const pending=await b.act({type:'restore',ticket:job.ticket})
     assert.ok(!('worldMode' in pending.pending)&&pending.pending.input===job.brief)
   }
   for(const job of [one,two,start])for(const worldMode of ['explore','create'])
     await assert.rejects(b.act({...job,worldMode}),{status:409})
   same((await b.act(start)).turns,s.turns)
   same(state(copy),prior)
   assert.equal(b.h.calls.length,0)
   await b.act(one)
   instruction(wire(b.h),'open',rule,false,'legacy')
   await b.act(two)
   instruction(wire(b.h,1),'director',two.brief,false,'legacy')
   instruction(wire(b.h,2),'open',b.h.director,false,'legacy')
   await b.send(s,'看海。')
   instruction(wire(b.h),'chat',rule)
   same(kinds(b.h),['open','director','open','chat'])
   same(stored(copy,s.id).slice(0,s.rev),s.turns)
   same(memories(copy,s.id),memories(path,s.id))
   same(state(copy)[3],prior[3])
   assert.equal(countModes(copy),0)
 }finally{b.close()}
 const again=now.fixture(null,opts)
 try{
   for(const job of [one,two,start])await again.act(job)
   assert.equal(again.h.calls.length,0)
   assert.equal(countModes(copy),0)
   await again.begin('另开。')
   assert.equal(countModes(copy),1)
   assert.equal(fingerprint(readFileSync(path)),hash)
 }finally{again.close()}
 console.log('E6 ea1c627',group,'pending 2, snapshot 1, migrated rows 0, replay 0')
}
for(const [name,options] of [['短',{}],['长',{}],['仅 C',{manual:7800}],['仅面板',{panel:5100}],
 ['仅 F',{handoff:900}],['三项',{manual:7800,panel:5100,handoff:900}]]){
 const old=await baseline.trajectory(null,name!=='短',options)
 const result=await trajectory(null,name!=='短',options)
 same(result,{...old,first:[old.first[0]+314,old.first[1]+180,old.first[2]],total:old.total+494})
 console.log('E10',name,result.total,result.calls,result.summaries.map(x=>x[0]).join(','))
}
async function run(api,group,mode,length){
 const h=api.peer(),packets=[],inspect=h.inspectBody
 h.inspectBody=(kind,raw)=>{
   if(kind==='chat'||kind==='compress')packets.push(raw)
   inspect(kind,raw)
 }
 const f=api.fixture(null,{h,group})
 const rule='渡船由值班员保管。'.padEnd(1200,'山')
 h.director=rule
 h.open='还在北岸。'.padEnd(length,'水')
 h.chat='风平。'.padEnd(900,'波')
 h.compress=api.summary('渡船在北岸。')
 let s
 try{
   s=await f.act({...api.first('从北岸走。'),...mode&&{worldMode:mode}})
   for(let i=2;i<=18;i++)s=await f.send(s,'看第'+i+'艘船。')
 }finally{f.close()}
 const b=api.fixture(null,{h,group,path:f.path})
 try{
   const restored=await b.restore(s.id)
   same(restored.turns,s.turns)
   const job=api.next(restored,'回头。')
   h.chat=api.stream('风大。',{done:false})
   await assert.rejects(b.act(job),{status:503})
   h.chat='回到北岸。'
   const result=await b.act(job),n=h.calls.length
   same((await b.act(job)).turns,result.turns)
   assert.equal(h.calls.length,n)
   const log=api.metrics(f.path)
   return {packets,turns:stored(f.path,s.id),snapshots:memories(f.path,s.id),
     calls:log.map(({kind,round,status,inputEstimate,retry,dispatched,cutoff})=>[kind,round,status,inputEstimate,retry,dispatched,cutoff])}
 }finally{b.close()}
}
for(const group of groups)for(const length of [400,12800]){
 const original=await run(prev,group,null,length)
 for(const mode of ['explore','create']){
   const tested=await run(now,group,mode,length)
   const reference=structuredClone(original.calls)
   reference[0][3]+=mode==='explore'?314:302
   reference[1][3]+=mode==='explore'?180:188
   same(tested.calls,reference)
   same(tested.packets,original.packets)
   same(tested.snapshots,original.snapshots)
   same(tested.turns,original.turns)
   console.log('E10',group,mode,length,'total',tested.calls.length,'identical',tested.packets.length,
     'compress',tested.calls.filter(x=>x[0]==='compress').map(x=>x[1]).join(','))
 }
}

// Run --before on fcd6ce0, bd142f4 (--v25-8) or f719722 (--original-b). Retain the originals for
// read-only comparisons. All newer requests use fresh copies of those stores.
import assert from 'node:assert/strict'
import {constants,copyFileSync,mkdirSync,readFileSync} from 'node:fs'
import {fingerprint} from '../talk-store.mjs'
import {fixture,first,next,summary,stream,read,file,unsafe} from './v25-0-fixture.mjs'
import {history,small,same,wire,kinds,plain} from './v25-5-check.mjs'
import {instruction} from './v25-2-check.mjs'

const before=process.argv.includes('--before')
const rollback=process.argv.includes('--original-b')
const upgrade=rollback||process.argv.includes('--v25-8')
const base=rollback?'f719722':upgrade?'bd142f4':'fcd6ce0'
const dir=rollback?'.build/v25-8/compat-original-b':upgrade?'.build/v25-8/compat':'.build/v25-7/compat'
mkdirSync(dir,{recursive:true})
const hash=path=>fingerprint(readFileSync(path))
if(before)assert.equal(hash(new URL('../talk-context.mjs',import.meta.url)),
 rollback?'3f9372385d88dfc4c0069cc5af302da55fc005d6859d50e00f0b11c5dd7b84d2':
 upgrade?'444294f7d47d432c62ca201ce8626fb4450a1812b12de7f4d8c6c8e5d9a7f08e':'1c4c2fb5cbadbce02711085ddeec5ee17ae466437bf20d00550e9740422c55d9')
const job=first('在旧渡口醒来。','waiting')
const pending='  配置菜单，等待开始口令。\r\n只在岸边行走。  '
const old='  河岸最初朝东。\r\n秘密代号：霜灯。  '
const fixes=['更正，渡口朝北。','再更正，渡口朝南。']
const corrections=[{earlier:1,source:2},{earlier:2,source:3}]
const fact='渡口朝南。'
const question='现在渡口朝哪儿？'
const state=path=>read(path,d=>['SELECT world,manual,checksum FROM sessions','SELECT * FROM profiles',
 'SELECT * FROM memories','SELECT * FROM messages'].map(sql=>d.prepare(sql+' ORDER BY rowid').all()))
async function prepare(path,group){
 const a=fixture(null,{path,group,extra:small}),{h}=a
 try{
   h.director=old
   h.open='河岸风小。'.padEnd(1350,'风')
   h.chat='记下了。'.padEnd(1350,'水')
   let s=await a.begin('我在东边。')
   for(const text of [...fixes,'水深吗？'])s=await a.send(s,text)
   h.compress=summary(fact,{corrections,changes:[{kind:'规则',key:'方向',source:3,quote:fixes[1],ref:0}]})
   s=await a.send(s,'有人吗？')
   assert.equal(state(path)[2][0].cutoff,3)
   h.chat=stream('REMOTE_DETAIL',{done:false})
   await assert.rejects(a.act(next(s,question,'interrupted')),{status:503})
   h.director=pending
   h.open=stream('REMOTE_DETAIL',{done:false})
   await assert.rejects(a.act(job),{status:503})
   h.director='旧城拱桥下有条小路。'
   h.open='桥下的船尚未离岸。'
   await a.begin('沿桥下的小路去码头。','c0ffee00-0000-4000-8000-000000000257')
   same(kinds(h),['director','open','chat','chat','chat','compress','chat','chat','director','open','director','open'])
   return h.calls.length
 }finally{a.close()}
}
async function check(source,group){
 const digest=hash(source),path=file(),initial=state(source)
 copyFileSync(source,path,constants.COPYFILE_EXCL)
 const opts={path,group,extra:small}
 const id=initial[0][0].world
 if(upgrade){
   const other=fixture(null,{path,group:group==='deepseek'?'A':'deepseek'})
   try{
     const r=await other.restore(id)
     assert.ok(r.rev===5)
     await assert.rejects(other.act(next(r,question,'interrupted')),{status:503})
     await assert.rejects(other.act(job),{status:503})
     assert.equal(other.h.calls.length,0)
     same(state(path),initial)
   }finally{other.close()}
   if(group!=='deepseek')opts.group=group==='A'?'B':'A'
 }
 const a=fixture(null,opts)
 let s,r,ticket
 try{
   s=await a.restore(id)
   assert.ok(s.rev===5&&s.pending.input===question&&!unsafe(JSON.stringify(s)))
   const waiting=await a.restore(initial[0][1].world)
   assert.ok(waiting.rev===0&&waiting.pending.input===job.brief)
   same(state(path),initial)
   assert.equal(a.h.calls.length,0)
   ticket=next(s,question,'interrupted')
   a.h.chat=stream('REMOTE_DETAIL',{done:false})
   await assert.rejects(a.act(ticket),{status:503})
   same(state(path),initial)
   a.h.chat=fact
   r=await a.act(ticket)
   same(wire(a.h),wire(a.h,0))
   history(wire(a.h),old,s.turns,question,{...plain(3,fact),corrections,revisions:[{source:3,quote:fixes[1]}]},false,'25.8')
   assert.ok(r.rev===6&&r.turns.at(-1).reply===fact)
   a.h.open='岸上无人。'
   const opened=await a.act(job)
   assert.equal(opened.rev,1)
   instruction(wire(a.h),'open',pending,false,'legacy')
   assert.ok(wire(a.h)[1].content===job.brief)
   same(kinds(a.h),['chat','chat','open'])
   if(upgrade){
     await assert.rejects(a.act(next(s,'旧标签提交。','stale')),{status:409})
     assert.ok(a.h.calls.every(c=>c.body.model===JSON.parse(initial[1][0].doc).models[c.kind]))
     assert.equal(a.h.calls.length,3)
   }
 }finally{a.close()}
 const b=fixture(null,opts)
 try{
   same((await b.restore(id)).turns,r.turns)
   same((await b.act(ticket)).turns,r.turns)
   assert.equal((await b.act(job)).rev,1)
   same(kinds(b.h),[])
   const current=state(path)
   same(current.slice(0,3),initial.slice(0,3))
   same(current[3].slice(0,-2),initial[3])
   assert.equal(hash(source),digest)
   return a.h.calls.length
 }finally{b.close()}
}
for(const group of ['deepseek','A','B','qwen37']){
 const path=dir+'/'+group+'.sqlite'
 if(before)assert.throws(()=>readFileSync(path),{code:'ENOENT'})
 const n=await (before?prepare:check)(path,group)
 console.log('E5',group,before?base:'V25.8','controlled',n)
}

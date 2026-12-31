// Run from the fresh review tree. All worlds are synthetic. A reference
// executable only ever reopens a copy of a database it created itself.
import assert from 'node:assert/strict'
import {readFileSync,copyFileSync,constants} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import * as now from './v25-0-fixture.mjs'
import {instruction} from './v25-2-check.mjs'
import {trajectory} from './v25-2-load.mjs'
import {kinds,same,memories,stored,small,packet} from './v25-5-check.mjs'
import {fingerprint} from '../talk-store.mjs'
import {guides258,guides2510} from '../meta.mjs'
import {budget} from '../talk-context.mjs'
import {profile,estimate} from '../cloud-config.mjs'

const current=new URL('../',import.meta.url)
const release=id=>pathToFileURL(resolve(id)+'/')
const base=release('752e9c6'),early=release('ea1c627')
const source=(dir,file)=>readFileSync(new URL(file,dir),'utf8')
const code=(dir,unit)=>source(dir,unit+'.mjs')
assert.equal(fingerprint(code(base,'talk-context')),'ae82111f4bbd7788a5aeaf629f591f4a15b39ad5a294bf4b95eb8d8ac4b9de05')
assert.equal(fingerprint(code(early,'talk-context')),'6968bdce98e50cba43b5a31a1081b562821a3438b92cf48c427222f399f2f8dd')
for(const unit of ['talk-memory','cloud-config','cloud-chat','cloud-cost','model-providers','server'])
 assert.ok(code(base,unit)===code(current,unit),unit)
for(const file of ['talk.html','talk.js','talk.css','talk-view.js','talk-sync.js','rich.js'])
 assert.ok(source(base,'public/'+file)===source(current,'public/'+file),file)
assert.ok(code(current,'meta').startsWith(code(base,'meta')))
function tail(dir,unit,key){
 const parts=code(dir,unit).split(key)
 assert.equal(parts.length,2,key)
 return parts[1]
}
for(const [unit,key] of [['talk-store',' function current(s)'],['talk-context','function hosting(']]){
 const a=tail(base,unit,key),b=tail(current,unit,key)
 if(unit==='talk-store')assert.ok(a===b)
 else{
   assert.equal(a.split('(s.guide??local).chat').length,2)
   assert.ok(a.replace('(s.guide??local).chat','chatFor(s)')===b,'冻结 K、整段上下文与整理算法')
 }
}
const prev=await import(new URL('test/v25-0-fixture.mjs',base))
const legacy=await import(new URL('test/v25-0-fixture.mjs',early))
const original=await import(new URL('test/v25-2-load.mjs',base))
const groups=['deepseek','A','B','qwen37']
const modes=['explore','create']
const copy=path=>{
 const dir=now.file()
 copyFileSync(path,dir,constants.COPYFILE_EXCL)
 return dir
}
const rows=(path,table)=>now.read(path,d=>d.prepare('SELECT * FROM '+table+' ORDER BY rowid').all())
const state=(path,mode)=>['sessions','requests','messages','profiles','memories','batches','calls','dispatch',...mode?['world_modes']:[]].map(t=>rows(path,t))
function peer(api){
 const h=api.peer(),inspect=h.inspectBody
 h.packets=[]
 h.inspectBody=(kind,raw)=>{h.packets.push({kind,raw});inspect(kind,raw)}
 return h
}
const calls=(api,path)=>api.metrics(path).map(({kind,round,status,inputEstimate,retry,dispatched,cutoff,before,after})=>
 ({kind,round,status,inputEstimate,retry,dispatched,cutoff,before,after}))

// Migrate one copy, keep one native. Both see the same inputs, receipt IDs,
// saved profile, checkpoint, snapshot and synthetic transport results.
async function migrate(api,group,mode){
 const seed=api.fixture(null,{group,extra:small}),{path,h}=seed
 const job=brief=>({...api.first(brief),...mode&&{worldMode:mode}})
 const start=job('  北岸。\r\n '),open=job('看潮。'),design=job('站在码头。')
 const rule='  下一班船会在北岸靠泊。\r\n '
 let s
 try{
   h.director=rule
   h.open=h.chat='等候。'.padEnd(1350,'海')
   h.compress=api.summary('船尚未到。')
   s=await seed.act(start)
   for(const input of ['看海。','等风。','靠近。','停。'])s=await seed.send(s,input)
   assert.equal(memories(path,s.id).length,1)
   h.open=api.stream('中断',{done:false})
   await assert.rejects(seed.act(open),{status:503})
   h.director=api.stream('中断',{done:false})
   await assert.rejects(seed.act(design),{status:503})
 }finally{seed.close()}
 const frozen=state(path,mode),hash=fingerprint(readFileSync(path))
 const next=api.next(s,'现在呢？')
 async function resume(lib){
   const path2=copy(path),h=peer(lib),options={group,path:path2,h,extra:small}
   const f=lib.fixture(null,options)
   try{
     same(state(path2,mode),frozen)
     if(lib===now){
       same(rows(path2,'world_guide_versions'),[])
       assert.equal(rows(path2,'world_modes').length,mode?3:0)
     }
     for(const b of [start,open,design]){
       await assert.rejects(f.act({...b,brief:b.brief+' '}),{status:409})
       await assert.rejects(f.act({...b,worldMode:mode==='explore'?'create':'explore'}),{status:lib===legacy?400:409})
       await assert.rejects(f.act({type:'restore',ticket:b.ticket},'alien'),{status:409})
       if(b!==start){
         const restore=await f.act({type:'restore',ticket:b.ticket})
         assert.ok(restore.pending.input===b.brief&&restore.pending.worldMode===mode)
       }
     }
     same((await f.act(start)).turns,s.turns)
     same(state(path2,mode),frozen)
     assert.equal(h.calls.length,0)
     h.director=rule
     await f.act(open)
     await f.act(design)
   }finally{f.close()}
   const g=lib.fixture(null,options)
   try{
     same((await g.restore(s.id)).turns,s.turns)
     await g.act(next)
     for(const b of [start,open,design,next])await g.act(b)
     same(kinds(h),['open','director','open','chat'])
     if(lib===now){
       for(const [i,kind] of kinds(h).entries())
         instruction(h.calls[i].body.messages,kind,kind==='director'?design.brief:rule,false,mode??'legacy',mode?'25.9':'25.8')
       same(rows(path2,'world_guide_versions'),[])
       assert.equal(rows(path2,'world_modes').length,mode?3:0)
     }
     same(rows(path2,'profiles'),frozen[3])
     return {packets:h.packets,log:calls(lib,path2),turns:stored(path2,s.id),f:memories(path2,s.id)}
   }finally{g.close()}
 }
 const a=await resume(api),b=await resume(now)
 same(a,b,'旧票接续报文或计量不一致')
 assert.equal(fingerprint(readFileSync(path)),hash)
 console.log('E4',mode?'752e9c6':'ea1c627',group,mode??'legacy','exact',a.packets.length,'backfill 0')
}
for(const group of groups){
 for(const mode of modes)await migrate(prev,group,mode)
 await migrate(legacy,group)
}
for(const [name,options] of [['短',{}],['长',{}],['仅 C',{manual:7800}],['仅面板',{panel:5100}],
 ['仅 F',{handoff:900}],['三项',{manual:7800,panel:5100,handoff:900}]]){
 const old=await original.trajectory(null,name!=='短',options)
 const result=await trajectory(null,name!=='短',options)
 const [d,o,c]=old.first
 same(result,{...old,first:[d+426,o+114,c+54],total:old.total+540+17*54,
   summaries:old.summaries.map(([r,k,b,a])=>[r,k,b+54,a+54])},name)
 console.log('E6',name,old.total,result.total,result.calls,result.summaries.map(x=>x[0]).join(','))
}

// Replay an identical transcript with each release. Only the verified guide
// span may change in chat. Compare the raw JSON including model options and
// the whole summary request (no masking of evidence or message boundaries).
const intro='从北岸走。',rule='  船在北岸。\r\n'.padEnd(1200,'山')
async function run(api,group,mode,length,short=false){
 const h=peer(api)
 const extra=short?['--max-chat=22932']:[]
 const f=api.fixture(null,{h,group,extra})
 h.director=short?'  船。\n':rule
 h.open='还在北岸。'.padEnd(length,'水')
 h.chat='风平。'.padEnd(short?24:900,'波')
 h.compress=api.summary('渡船在北岸。')
 let s
 try{
   s=await f.act({...api.first(intro),worldMode:mode})
   for(let i=2;i<=(short?2:18);i++)s=await f.send(s,'看第'+i+'艘船。')
 }finally{f.close()}
 const b=api.fixture(null,{h,group,extra,path:f.path})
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
   return {packets:h.packets,manual:h.director,turns:stored(f.path,s.id),snapshots:memories(f.path,s.id),log:calls(api,f.path)}
 }finally{b.close()}
}
const display='\n'+guides258().display
for(const group of groups)for(const mode of modes)for(const length of [100,400,12800]){
 const short=length===100
 const a=await run(prev,group,mode,length,short),b=await run(now,group,mode,length,short)
 same(b.turns,a.turns)
 same(b.snapshots,a.snapshots)
 assert.equal(a.packets.length,b.packets.length)
 const expected=structuredClone(a.log)
 const [director,open]=mode==='explore'?[426,114]:[354,104]
 expected[0].inputEstimate+=director
 expected[1].inputEstimate+=open
 let chats=0,summaries=0
 for(const [i,{kind,raw}] of a.packets.entries()){
   const actual=b.packets[i]
   assert.equal(kind,actual.kind)
   const m=expected[i]
   if(kind==='compress'){
     assert.ok(raw===actual.raw,'整理整包变化')
     summaries++
     m.before+=54
     m.after+=54
     continue
   }
   const ref=JSON.parse(raw),tested=JSON.parse(actual.raw)
   const manual=kind==='director'?intro:a.manual
   const old=instruction(ref.messages,kind,manual,short&&kind==='chat',mode,'25.9')
   const fresh=instruction(tested.messages,kind,manual,short&&kind==='chat',mode)
   const msg=ref.messages[kind==='director'?1:0]
   const offset=msg.content.indexOf(old)
   assert.ok(offset>=0&&msg.content.indexOf(old,offset+1)===-1)
   msg.content=msg.content.slice(0,offset)+fresh+msg.content.slice(offset+old.length)
   assert.ok(JSON.stringify(ref)===actual.raw,'除核准位置外请求发生变化')
   if(kind==='chat'){
     assert.ok(old===(short?guides258().briefChat:guides258().chat+display))
     assert.ok(fresh===(short?guides2510().briefChat:guides2510().chat+display))
     m.inputEstimate+=short?0:54
     chats++
   }
 }
 same(b.log,expected,'计量、切点或档位变化')
 console.log('E6 packets',group,mode,length,'chat',chats,'compress',summaries,'rounds',b.log.filter(x=>x.kind==='compress').map(x=>x.round).join(','))
}

// Straddle the soft threshold with the same first four turns. Increase only
// C, the first reply, or D. Check both sides of the transition and whether
// the result is actually removable by a whole-turn summary.
const profileBudget=profile('deepseek').budget
const meter=budget(estimate,profileBudget)
const trigger=meter.limit('chat')*meter.threshold
async function sample(api,{manual=400,opening=2600,latest=20}={}){
 const f=api.fixture(null,{group:'deepseek'}),{h}=f
 h.director='岸'.repeat(manual)
 h.open='山'.repeat(opening)
 h.chat='水'.repeat(2600)
 h.compress=api.summary('仍在北岸。')
 try{
   let s=await f.begin('看潮。')
   for(let i=0;i<3;i++)s=await f.send(s,'等。')
   assert.equal(h.calls.length,5)
   const prior=s.turns,input='望'.repeat(latest)
   s=await f.send(s,input)
   const events=calls(api,f.path),did=h.calls.length===7
   const chat=h.calls.at(-1).body.messages
   const h0=chat[0].content.split('\n\n内部交接（')[0]
   const system={role:'system',content:h0}
   const history=prior.flatMap(row=>[{role:'user',content:row.player},{role:'assistant',content:row.reply}])
   const last={role:'user',content:input}
   const before=await meter.size([system,...history,last])
   const fixed=await meter.size([system,last])
   const removable=before-await meter.size([system,...history.slice(-4),last])
   assert.ok(before<=meter.limit('chat')&&removable>=Math.max(256,(meter.limit('chat')-fixed)*.18))
   assert.equal(did,before>trigger)
   assert.equal(events.at(-1).inputEstimate,await meter.size(chat))
   if(did){
     const step=events.at(-2)
     assert.deepEqual([step.kind,step.cutoff,step.before,step.after],['compress',2,before,events.at(-1).inputEstimate])
     packet(h.calls.at(-2),null,prior.slice(0,2))
   }else assert.equal(events.at(-1).inputEstimate,before)
   same(chat.slice(1),[...history.slice(did?4:0),last])
   return {before,did,after:events.at(-1).inputEstimate,payload:did?JSON.stringify(h.calls.at(-2).body):null}
 }finally{f.close()}
}
const baseSize=(await sample(prev)).before
for(const [field,n] of [['manual',400],['opening',2600],['latest',20]]){
 for(const delta of [-54,0,1]){
   const target=Math.floor(trigger)+delta
   const value=n+target-baseSize
   assert.ok(value>=n)
   const old=await sample(prev,{[field]:value}),fresh=await sample(now,{[field]:value})
   assert.deepEqual([old.before,fresh.before],[target,target+54])
   if(old.did)assert.ok(fresh.payload===old.payload)
   if(old.did===fresh.did)assert.equal(fresh.after-old.after,54)
   console.log('E6 soft',field,value,'threshold',trigger,'V9',old.before,old.did,old.after,'V10',fresh.before,fresh.did,fresh.after)
 }
}

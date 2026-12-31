// Run --before with de6d9e5 in a new working directory, then run HEAD
// from that same directory. Only synthetic, local stores are ever opened.
import assert from 'node:assert/strict'
import {copyFileSync,mkdirSync,readFileSync,constants} from 'node:fs'
import {isDeepStrictEqual} from 'node:util'
import {createHash} from 'node:crypto'
import {fingerprint} from '../talk-store.mjs'
import {fixture,summary,first,stream,file,read,write,unsafe} from './v25-0-fixture.mjs'
import {instruction} from './v25-2-check.mjs'

const folder='.build/v25-5/compat'
mkdirSync(folder,{recursive:true})
const original=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
const same=(a,b)=>assert.ok(isDeepStrictEqual(a,b,true))
const job=first('到山里看看。','781a560d-67e4-4d5e-8cd0-601da67c0233')
const old='  山上只认钟声，问路要去林边。\r\n秘密代号：霜灯。  '
const one='  溪水已经漫过小路。  ',other='  只在后院交接钥匙。\n'
const snap='钟已敲过，仍在林边。',prefer='往后请简答。'
const identity=path=>read(path,d=>d.prepare('SELECT world,manual,sessions.checksum,doc,profiles.checksum AS profileHash FROM sessions JOIN profiles USING(world) ORDER BY world').all())
const rows=path=>read(path,d=>d.prepare('SELECT world,turn,player,reply FROM messages ORDER BY rowid').all())
const memories=path=>read(path,d=>d.prepare('SELECT * FROM memories ORDER BY rowid').all())
async function prepare(source,opts){
 const a=fixture(null,opts),{h,path}=a
 try{
   h.director=old
   h.open='山雾仍在。'.padEnd(4100,'山')
   h.chat='路还很长。'
   h.compress=summary(snap)
   let s=await a.begin('我在山脚。')
   for(const text of ['听钟。','看看林边。','现在呢？'])s=await a.send(s,text)
   assert.equal(memories(path).length,1)
   h.director=one
   h.open='水在上涨。'
   const v=await a.send(await a.begin(prefer),'先等。')
   // Edition 1 is read-only in V25.4. Seed its original format explicitly.
   const body=JSON.stringify({summary:'溪边。',requirements:[{source:1,quote:prefer,kind:'偏好',key:'篇幅'}]})
   write(path,d=>d.prepare('INSERT INTO memories VALUES(?,1,1,1,?,?)')
     .run(v.id,body,fingerprint(JSON.stringify([v.id,1,1,1,body]))))
   h.director=other
   h.open=stream('中断。',{done:false})
   await assert.rejects(a.act(job),{status:503})
   assert.ok(h.calls.at(-1).kind==='open')
   instruction(h.calls.at(-1).body.messages,'open',other,opts.extra.length>2)
 }finally{a.close()}
 copyFileSync(path,source,constants.COPYFILE_EXCL)
 return h.calls.length
}
async function check(source,opts){
 const digest=original(source),path=file()
 copyFileSync(source,path,constants.COPYFILE_EXCL)
 const start=identity(path),messages=rows(path),prior=memories(path)
 const a=fixture(null,{...opts,path}),{h}=a
 try{
   const find=manual=>start.find(r=>r.manual===manual).world
   const state=await a.restore(find(old)),v=await a.restore(find(one))
   assert.ok(!unsafe(JSON.stringify([state,v]))&&state.rev===4&&v.rev===2)
   assert.equal(h.calls.length,0)
   h.open='后院有人。'
   const saved=await a.act(job)
   same((await a.act(job)).turns,saved.turns)
   assert.equal(h.calls.length,1)
   instruction(h.calls[0].body.messages,'open',other,opts.extra.length>2,'legacy')
   h.chat='仍在等待。'
   for(const [s,manual,cutoff] of [[state,old,2],[v,one,1]]){
     await a.send(s,'接着看。')
     const m=h.calls.at(-1).body.messages
     instruction(m,'chat',manual,false,'legacy')
     const f=JSON.parse(m[0].content.split('之后的完整对话优先）\n')[1])
     assert.equal(f.cutoff,cutoff)
     if(s===state)assert.ok(f.summary===snap&&!JSON.stringify(m).includes(prefer))
     else assert.ok(f.legacy.length===1&&f.legacy[0].player===prefer&&!JSON.stringify(m).includes(snap))
     same(m.slice(1,-1),s.turns.slice(cutoff).flatMap(r=>[{role:'user',content:r.player},{role:'assistant',content:r.reply}]))
     const r=await a.restore(s.id)
     same(r.turns.slice(0,-1),s.turns)
     assert.ok(!unsafe(JSON.stringify(r))&&r.turns.at(-1).reply===h.chat)
   }
   same(h.calls.map(c=>c.kind),['open','chat','chat'])
   same(start,identity(path))
   same(prior,memories(path))
   same(messages,rows(path).slice(0,messages.length))
   assert.equal(original(source),digest)
   return h.calls.length
 }finally{a.close()}
}
const before=process.argv.includes('--before')
if(before){
 // Do not accidentally produce "old" stores with today's engine.
 assert.equal(original(new URL('../talk-context.mjs',import.meta.url)),
   '60361d27cc4be0cf3bb9f6aadd5eb05298e3e8e7abdc9c2261936297a989f35d','--before 需要 de6d9e5 隔离副本')
}
for(const group of ['deepseek','A'])for(const short of [false,true]){
 const opts={group,extra:['--threshold=.20','--keep=1',...short?['--max-open=23152']:[]]}
 const source=folder+'/'+group+'-'+Number(short)+'.sqlite'
 const n=await (before?prepare:check)(source,opts)
 console.log('E8',before?'V25.4':'V25.5',group,short?'短版':'完整','隔离派发',n)
}

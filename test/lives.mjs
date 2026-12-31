import {library} from '../server.mjs'
import assert from 'node:assert/strict'
const lib=library('.data/verification.sqlite',true)
const act=lib.act
const latest=s=>s.turns.at(-1)?.state||s.initial
try{
 const d=await act({type:'draw',world:'ming'})
 console.log('初始生活',d.arrival,d.role,d.opening,d.initial)
 let s=await act({type:'start',world:'ming',draft:d.id})
 for(const [mode,action] of [
  ['do','我花两个小时练习用左手写自己的名字。'],
  ['wait'],['wait'],
  ['say','我对'+d.initial.people[0].name+'说，最近我在学用左手写字，你平时用哪只手？'],
  ['consult','以我现在的能力，能用左手替人抄整本书吗？']]){
   const before=latest(s)
   s=await act({type:mode==='wait'?'wait':'turn',id:s.id,rev:s.rev,mode,action})
   const t=s.turns.at(-1)
   console.log(t.mode,t.story,t.changes,latest(s).clock)
   if(mode==='do')assert.equal(latest(s).clock.now,120)
   if(mode==='consult')assert.deepEqual(before,latest(s))
 }
 assert.deepEqual(await act({type:'read',id:s.id}),s)
 console.log('调用',(await act({type:'metrics',id:s.id})).map(m=>m.status))
}finally{lib.close()}

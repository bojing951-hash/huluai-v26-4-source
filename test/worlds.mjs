// Local inference only. Inspect the two requests in memory, never print instructions.
import {library} from '../server.mjs'
import {generate} from '../engine.mjs'
import {contactName} from '../snapshots.mjs'
import {verifyMeta} from '../meta.mjs'
import {validateDesign} from '../director.mjs'
import assert from 'node:assert/strict'
const cases=[
 ['我想进入火影世界，随机开局',/忍村|查克拉|木叶|忍术|忍者/,[
   ['act',p=>'我把今天手头的物资登记在自己的账本上，并请'+p.contact+'帮忙核对。'],
   ['talk',p=>'我问'+p.contact+'，刚才我请你核对的是什么？你愿不愿意帮这个忙？'],
   ['pass',()=> '我不干预，等一个小时，看看周围人会做什么。']
 ]],
 ['我想进入潮汐城世界。城市在海底，居民凭氧气券换取呼吸时间。我是修泵工，只有三张氧气券，没有出城许可。想体验物资经营。',/氧气|供氧|换气/,[
   ['act',p=>'我把手中三张氧气券的一张交给'+p.contact+'。'],
   ['act',()=> '我把剩余氧气券放在桌上数一遍。'],
   ['ask',()=> '我手里现在有几张氧气券，有出城许可吗？']
 ]]
]
for(const [brief,terms,steps] of cases){
 let rules,requests=0
 const lib=library('.data/verification.sqlite',true,generate,(messages,m,raw)=>{
   requests++
   if(m.kind==='guided'){
     assert.ok(messages[0].content.startsWith(rules))
     assert.ok(messages[1].content.includes(brief))
   }
   if(m.kind==='director'){
     verifyMeta(messages[0].content)
     rules=validateDesign(raw).document
     assert.ok(terms.test(rules))
     console.log('专属文档字符数',rules.length)
   }
 })
 try{
   let s=await lib.act({type:'guide',brief})
   const start=s.turns[0].profile
   console.log(s.id,s.turns[0].story)
   assert.equal(requests,2)
   const show=async()=>{
     assert.ok(!('host' in s)&&!JSON.stringify(s).includes(rules))
     assert.deepEqual(await lib.act({type:'read',id:s.id}),s)
   }
   await show()
   const available=contactName(start.contact)?steps:[
     ['act',()=> '我在心里清点手头的物资，不移动也不出声。'],
     ['ask',()=> '我现在有什么，附近有什么已知的风险？'],
     ['pass',()=> '我不干预，等一分钟，留意周围的动静。']
   ]
   for(const [mode,action] of available){
     const n=requests,prior=s.state,clock=s.progress
     s=await lib.act({type:'step',id:s.id,rev:s.rev,mode,action:action(start)})
     assert.equal(requests,n+1)
     await show()
     assert.deepEqual(s.turns[0].profile,start)
     if(mode==='ask'){assert.deepEqual(s.state,prior);assert.deepEqual(s.progress,clock)}
     else assert.equal(s.progress.tick,clock.tick+1)
     console.log(mode,s.turns.at(-1).story,s.state.map(u=>[u.name,u.value]))
   }
   const calls=await lib.act({type:'metrics',id:s.id})
   assert.equal(calls.filter(x=>x.kind==='director').length,1)
   console.log('调用数、累计毫秒、输入、输出',requests,...['ms','input','output'].map(k=>calls.reduce((n,x)=>n+x[k],0)))
 }catch(e){console.error('验证中断',e.name,e.status||e.code);process.exitCode=1}
 finally{lib.close()}
}

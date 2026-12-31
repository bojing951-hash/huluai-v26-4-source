import {library} from '../server.mjs'
import assert from 'node:assert/strict'
const lib=library('.data/verification.sqlite',true)
try{
 let s=await lib.act({type:'guide',world:'ming',brief:'我是万历年间苏州的一名小书商，有三两银子。我想知道能不能靠给学堂供书养活自己。'})
 const send=async(type,opts={})=>s=await lib.act({type,id:s.id,rev:s.rev,...opts})
 console.log('方式',s.style)
 for(const [mode,pace,action] of [
  ['open','auto',''],
  ['talk','close','我只问附近学堂的先生，平日如何采买书本。'],
  ['ask','auto','如果要赊账，我这三两银子够周转吗？'],
  ['pass','fast','等一个月，不接新生意，遇到需要我同意的事就停。']
 ]){
  if(mode!=='open')await send('step',{mode,pace,action})
  console.log(mode,s.turns.at(-1).story)
 }
 assert.deepEqual(await lib.act({type:'read',id:s.id}),s)
 const calls=await lib.act({type:'metrics',id:s.id})
 assert.equal(calls.length,5)
 assert.equal(calls.filter(m=>m.kind==='director').length,1)
 assert.ok(calls.every(m=>m.status==='ok'))
 console.log('调用',calls.length,'输入',calls.reduce((n,m)=>n+m.input,0),'输出',calls.reduce((n,m)=>n+m.output,0))
}finally{lib.close()}

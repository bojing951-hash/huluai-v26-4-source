// Create two NEW branches only in the fixed-example store. No model access.
import {fixtureApp} from './strategy-fixture.mjs'
import {observe,scenes} from './dialogue.mjs'
import {mkdirSync} from 'node:fs'
import assert from 'node:assert/strict'

mkdirSync('.build',{recursive:true})
const lib=fixtureApp('.build/strategy-fixture.sqlite')
const {act}=lib
const read=id=>act({type:'read',id})
async function send(s,action){
 const r=await act({type:'chat',id:s.id,rev:s.rev,action})
 return r.review?act({type:'confirm',id:s.id,rev:s.rev,token:r.review.token}):r
}
try{
 const w=scenes[1]
 const template=(await act({type:'list'})).templates.find(t=>t.name===w.name)
 const origin=await act({type:'begin',brief:w.brief})
 const branch=await act({type:'branch',id:origin.id,rev:origin.rev,index:0,label:'书店 · 不追加投入'})
 let control=await read(branch.id)
 for(const span of ['15天','2小时','15天','14天22小时','1小时','15天1小时','180天'])
   control=await send(control,observe(span))
 let active=origin
 for(const line of template.lines)active=await send(active,line)
 await act({type:'rename',id:active.id,rev:active.rev,label:'书店 · 改约与长期变化'})
 const tracks=await act({type:'compare',id:active.id,at:control.progress.elapsed})
 assert.equal(tracks.length,2)
 assert.equal(active.progress.elapsed,control.progress.elapsed)
 assert.deepEqual(active.progress.accounts.map(a=>a.amount),[3100,12,7])
 assert.equal(control.progress.accounts[0].amount,4000)
 console.log(JSON.stringify({id:active.id,days:active.progress.elapsed/1440,passive:control.progress.accounts.map(a=>a.amount),
   actions:control.progress.factions.map(f=>f.count)}))
}finally{lib.close()}

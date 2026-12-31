// Two real local generations, using only the verification database.
// Keep both the world document and the player's reply off the console.
import assert from 'node:assert/strict'
import {library} from '../server.mjs'
import {generate,model} from '../engine.mjs'
import {DatabaseSync} from 'node:sqlite'
import {fullMeta} from '../meta.mjs'
import {templates} from './dialogue.mjs'
import {randomUUID} from 'node:crypto'

let manual
const brief=templates[1].brief
const path='.data/verification.sqlite'
const resume=process.argv.includes('--resume')
let ticket=randomUUID()
if(resume){
 const db=new DatabaseSync(path,{readOnly:true})
 try{
   const cached=db.prepare(`SELECT ticket,manual FROM opening_cache
     WHERE manual IS NOT NULL AND created>? AND json_extract(settings,'$[0]')=?
     AND json_extract(settings,'$[1].world')='free' AND json_extract(settings,'$[1].brief')=?
     AND json_extract(settings,'$[1].style')='auto' AND json_extract(settings,'$[1].pace')='auto'
     AND json_extract(settings,'$[1].period')='auto' ORDER BY created DESC LIMIT 1`)
     .get(Date.now()-86400000,model,brief)
   if(!cached)throw Error('没有可恢复的相同验证局，本次未发起推理')
   ticket=cached.ticket
   manual=cached.manual
 }finally{db.close()}
}
const lib=library(path,true,generate,([system,user],m,raw)=>{
 if(m.kind==='director'){
   assert.ok(system.content===fullMeta())
   assert.ok(user.content.includes(brief))
   manual=raw
   console.log('原文核对一致，生成专属文档字符数',raw.length)
 }else{
   assert.ok(m.mode==='open'&&manual&&system.content.startsWith(manual+'\n'))
   console.log('开局请求包含完整专属文档')
 }
})
try{
 const phases=[]
 const s=await lib.act({type:'begin',brief,ticket},phase=>phases.push(phase))
 assert.deepEqual(phases,resume?['opening']:['world','opening'])
 const metrics=await lib.act({type:'metrics',id:s.id})
 assert.deepEqual(metrics.filter(m=>m.status==='ok').map(m=>m.kind),['guided','director'])
 assert.equal(metrics.filter(m=>m.kind==='director').length,1)
 assert.ok(resume?metrics.length>=3:metrics.length===2)
 assert.ok(s.progress.accounts&&s.role&&s.turns.length===1&&s.progress.elapsed===0)
 assert.ok(!JSON.stringify(s).includes(manual))
 assert.deepEqual(await lib.act({type:'read',id:s.id}),s)
 console.log('开局读回一致，本局累计请求',metrics.length,'可见账项',s.progress.accounts.length)
}catch(e){
 console.log('完整新局未通过',e.status||e.name)
 process.exitCode=1
}finally{lib.close()}

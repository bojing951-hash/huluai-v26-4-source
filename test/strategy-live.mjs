// Protocol smoke test. Clone a verification opening, never use the player's DB.
// Two local calls: execute the existing private manual and advance one period.
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {library} from '../server.mjs'
import {digest} from '../meta.mjs'
import {generate} from '../engine.mjs'
import {validateDesign} from '../director.mjs'

const path='.data/verification.sqlite'
const db=new DatabaseSync(path)
const source=db.prepare(`SELECT s.doc AS log,b.doc AS bible FROM stories s
  JOIN world_bibles b ON b.story=s.id
  WHERE s.id=? AND json_extract(b.doc,'$.edition')=2`).get(process.argv[2]||'')
if(!source)throw Error('请指定验证库中拥有完整文档的存档编号')
const original=JSON.parse(source.log)
const bible=JSON.parse(source.bible)
assert.equal(bible.sourceHash,digest)
assert.ok(validateDesign(bible.manual).document===bible.manual)
const seed={...original,id:randomUUID(),rev:1,updated:Date.now(),turns:original.turns.slice(0,1),period:'day'}
const lib=library(path,true,generate,([sys],m,raw)=>{
 assert.equal(m.kind,'guided')
 assert.ok(sys.content.startsWith(bible.manual+'\n'))
 if(m.mode==='open')console.log('开局返回账目、势力、事务数量',raw.board?.accounts?.length,raw.board?.factions?.length,raw.board?.ongoing?.length)
})
try{
 db.exec('BEGIN')
 db.prepare('INSERT INTO stories VALUES(?,?,?)').run(seed.id,seed.updated,JSON.stringify(seed))
 db.prepare('INSERT INTO world_bibles VALUES(?,?)').run(seed.id,source.bible)
 db.exec('COMMIT')
 console.log('测试副本',seed.id)
 let s=await lib.act({type:'step',id:seed.id,rev:1,retry:true})
 assert.ok(s.progress.board&&s.progress.accounts&&s.progress.factions)
 assert.ok(s.progress.accounts.every(a=>a.owner&&a.access&&a.available>=0))
 console.log('登记权属及独立势力数',s.progress.accounts.length,s.progress.factions.length)
 console.log('隔离项数',s.progress.board.notices?.length||0)
 console.log('开局账目与事务数',s.progress.assets.length,s.progress.board.ongoing.length)
 s=await lib.act({type:'step',id:seed.id,rev:s.rev,mode:'hold',period:'day'})
 const report=s.turns.at(-1).report
 assert.equal(report.cycle,1)
 assert.equal(s.progress.elapsed,report.minutes)
 assert.ok(report.minutes<=1440&&report.external)
 assert.ok(!JSON.stringify(s).includes(bible.manual))
 assert.ok(JSON.stringify(await lib.act({type:'read',id:s.id}))===JSON.stringify(s))
 console.log('经过分钟、变动数、完成期数',report.minutes,report.changes.length,s.progress.board.cycles)
}finally{lib.close();db.close()}

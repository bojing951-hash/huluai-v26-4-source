// One opt-in local replay. Keep the actual world document and all text private.
// Only the synthetic V24 verification history is eligible. No new opening.
import {DatabaseSync} from 'node:sqlite'
import {existsSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {library} from '../server.mjs'
import {generate,verifyLocalModel} from '../engine.mjs'
import {fingerprint} from '../talk-store.mjs'
import {rich} from '../public/rich.js'
import {dialogue} from './v24-scenarios.mjs'

const path='.data/v24-recheck.sqlite'
function previous(){
 const db=new DatabaseSync('.data/v24-live.sqlite',{readOnly:true})
 try{
   const {world,manual,checksum}=db.prepare('SELECT * FROM sessions WHERE rev=12').get()
   const turns=db.prepare('SELECT turn,player,reply FROM messages WHERE world=? ORDER BY turn').all(world)
   if(fingerprint(manual)!==checksum||turns.length!==12||turns[11].player!==dialogue[11][0]||
     !turns.slice(1,11).every(({turn,player,reply})=>player===dialogue[turn-1][0]&&reply===dialogue[turn-1][1].split('\n\n')[0]))throw Error('测试前史不匹配')
   return {manual,checksum,history:turns.slice(0,11)}
 }finally{db.close()}
}
async function replay(){
 if(existsSync(path))throw Error('已有复测库，仅可读取报告')
 const {manual,checksum,history}=previous()
 await verifyLocalModel()
 const lib=library(path,true,generate,undefined,{newVersion:24,budget:{context:9000,threshold:.55}})
 const id=randomUUID()
 try{
   const db=new DatabaseSync(path)
   try{
     db.exec('BEGIN IMMEDIATE')
     db.prepare('INSERT INTO sessions VALUES(?,?,24,11,?,?,?)').run(id,'local',manual,checksum,Date.now())
     const write=db.prepare('INSERT INTO messages VALUES(?,?,?,?,?)')
     for(const {turn,player,reply} of history)write.run(id,turn,randomUUID(),player,reply)
     db.exec('COMMIT')
   }finally{db.close()}
   await lib.act({type:'chat',id,rev:11,ticket:randomUUID(),action:dialogue[11][0]})
 }finally{lib.close()}
}
function report(){
 const db=new DatabaseSync(path,{readOnly:true})
 try{
   const rows=db.prepare('SELECT doc FROM calls ORDER BY rowid').all()
   for(const row of rows){
     const {kind,status,dispatched,error,input,output,cached,ms,computeMs,apiFeeCny,start,cutoff,before,after}=JSON.parse(row.doc)
     console.log({kind,status,dispatched,error,input,output,cached,ms,computeMs,apiFeeCny,start,cutoff,before,after})
   }
   const stored=db.prepare('SELECT body FROM memories ORDER BY cutoff DESC LIMIT 1').get()
   if(stored){
     const {summary,requirements,pending}=JSON.parse(stored.body)
     const retained=[summary,...pending.map(p=>p.quote)].join(' ')
     console.log('记忆核对',{remaining:/10\s*天|十天/.test(retained),global:retained.includes('全局'),
       oldRestriction:requirements.some(p=>p.quote.includes('别给行动建议')),
       newPreference:requirements.some(p=>p.quote.includes('可以提建议')),
       openSources:pending.map(p=>p.source)})
   }
   const saved=db.prepare('SELECT reply FROM messages WHERE turn=12').get()
   if(saved){
     const {reply}=saved
     console.log('回复核对',{amount:/1,?120|一千一百二十/.test(reply),place:reply.includes('西岸书院'),
       due:/下个?月初/.test(reply),table:rich(reply).includes('<table>')})
   }
 }finally{db.close()}
}
if(process.argv[2]==='--live'){
 try{await replay()}catch{console.error('复测未完成，请核对本机测试库与模型状态。');process.exitCode=1}
}
if(existsSync(path))report()
else console.log('暂无隔离复测库。')

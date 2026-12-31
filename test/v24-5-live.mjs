// Explicit one-shot local acceptance only. Never put user text, identifiers,
// private prompts, cookies, screenshots or exception strings in the report.
import {openSync,closeSync} from 'node:fs'
import {createRequire} from 'node:module'
import {DatabaseSync} from 'node:sqlite'
import {once} from 'node:events'
import {library,web} from '../server.mjs'
import {generate,verifyLocalModel,model} from '../engine.mjs'
import {fullMeta,originalMeta} from '../meta.mjs'
import {fingerprint} from '../talk-store.mjs'
const path='.data/v24-5-live.sqlite'
const ensure=ok=>{if(!ok)throw Error()}
function source(){
 const db=new DatabaseSync('.data/v24-check.sqlite',{readOnly:true})
 try{
   const rows=db.prepare("SELECT r.* FROM requests r JOIN sessions s USING(world,owner) WHERE s.version=24 AND s.rev=0 AND s.manual IS NULL AND r.base=0 AND r.state='failed' AND length(r.input)=34 AND instr(r.input,'武则天')>0").all()
   const matches=rows.filter(r=>{
     const calls=db.prepare('SELECT doc FROM calls WHERE world=? ORDER BY rowid').all(r.world).map(x=>JSON.parse(x.doc))
     return calls.length===2&&calls.every((m,i)=>m.kind==='director'&&m.stage==='validation'&&m.error==='format'&&
       m.dispatched&&new Date(m.started+8*3600000).toISOString().slice(0,16)==='2026-12-27T17:'+(i?'18':'08'))
   })
   ensure(matches.length===1)
   return matches[0]
 }finally{db.close()}
}
function report(db){
 const rows=db.prepare('SELECT doc FROM calls ORDER BY rowid').all().map(r=>JSON.parse(r.doc))
 for(const {kind,status,stage,error,protection,dispatched,input,output,cached,ms,computeMs,firstMs} of rows){
   console.log({kind,status,stage,error,protection,dispatched,input,output,cached,ms,computeMs,firstMs})
 }
 return rows
}
async function run(){
 let phase='source',lib,server,browser,db
 try{
   const original=source()
   ensure(fullMeta()===originalMeta())
   console.log('原请求唯一，34 字，同票两次失败，元提示与本机原件一致。')
   if(process.argv[2]==='--check-source')return
   ensure(process.argv[2]==='--run-once')
   phase='local'
   await verifyLocalModel()
   const {chromium}=createRequire(import.meta.url)('playwright')
   browser=await chromium.launch()
   const context=await browser.newContext({viewport:{width:1366,height:850}})
   phase='isolation'
   closeSync(openSync(path,'wx',0o600))
   lib=library(path,true,generate,undefined,{newVersion:24})
   db=new DatabaseSync(path,{readOnly:true})
   server=web(lib,{verification:true})
   server.listen(0,'127.0.0.1')
   await once(server,'listening')
   const base='http://127.0.0.1:'+server.address().port
   let sends=0
   context.on('request',r=>{
     if(r.url()===base+'/api'&&['begin','chat'].includes(r.postDataJSON().type))sends++
   })
   const visit=async()=>{
     const p=await context.newPage()
     await p.goto(base)
     await p.waitForSelector('textarea:enabled')
     return p
   }
   phase='opening'
   const p=await visit()
   ensure(await p.locator('article').count()===0)
   await p.fill('textarea',original.input)
   ensure(await p.inputValue('textarea')===original.input)
   console.log('隔离页已就绪，开始一次真实开局。')
   await p.click('form [type=submit]')
   const visible=async page=>{
     await page.waitForSelector('.reply,#status.error',{timeout:0})
     ensure(await page.locator('.reply').count()===1&&await page.isVisible('.reply'))
     const text=await page.innerText('.reply')
     ensure(text.trim().length>0)
     return text
   }
   const first=await visible(p)
   const check=()=>{
     const row=db.prepare('SELECT * FROM sessions').get()
     const turn=db.prepare('SELECT * FROM messages').get()
     ensure(row.owner!==original.owner&&row.world!==original.world&&turn.ticket!==original.ticket)
     ensure(row.rev===1&&row.manual.trim()&&fingerprint(row.manual)===row.checksum)
     ensure(turn.turn===1&&turn.player===original.input&&turn.reply.trim())
     ensure(['sessions','messages','requests'].every(table=>db.prepare('SELECT count(*) n FROM '+table).get().n===1))
     ensure(sends===1&&db.prepare('SELECT count(*) n FROM calls').get().n===2)
     return row.world
   }
   const id=check()
   phase='reopen'
   await p.close()
   const again=await visit()
   ensure(await visible(again)===first&&await again.getAttribute('article','data-world')===id&&check()===id)
   const calls=db.prepare('SELECT doc FROM calls ORDER BY rowid').all().map(r=>JSON.parse(r.doc))
   ensure(calls.every(m=>m.dispatched&&m.status==='ok'&&m.model===model)&&calls.map(m=>m.kind).join(',')==='director,open')
   ensure(JSON.stringify(source())===JSON.stringify(original))
   console.log('真实开局第一幕可见，重开同一局一致，rev=1，新增派发 0，原请求不变。')
 }catch{
   console.log('真实验证未通过',phase)
   process.exitCode=1
 }finally{
   if(db){report(db);db.close()}
   await browser?.close()
   server?.closeAllConnections()
   server?.close()
   lib?.close()
 }
}
if(process.argv[2]==='--run-once'||process.argv[2]==='--check-source')await run()

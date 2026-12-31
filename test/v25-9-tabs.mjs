// Two tabs share only the test service cookie. Corrupt one *response* on
// the observer, and require a read-only full check before releasing open.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {service,stream,unsafe} from './v25-0-fixture.mjs'
import {same,kinds,wire} from './v25-5-check.mjs'
import {instruction} from './v25-2-check.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const browser=await chromium.launch()
const {h,url,close}=await service({group:'deepseek'})
const ctx=await browser.newContext({serviceWorkers:'block'})
ctx.setDefaultTimeout(11000)
const jobs=[],reads=[],gate=Promise.withResolvers()
let issue=false,inject=true
ctx.on('weberror',()=>{issue=true})
ctx.on('console',m=>{if(unsafe(m.text()))issue=true})
const text='群岛的水路由我设定。\n  其余留白。  '
const ready=async(p,n)=>p.waitForFunction(n=>!document.querySelector('textarea').disabled&&document.querySelectorAll('.reply').length===n,n)
try{
 const main=await ctx.newPage(),other=await ctx.newPage()
 await ctx.route('**/*',async r=>{
   const req=r.request()
   if(!req.url().startsWith(url)){issue=true;return r.abort()}
   if(req.url()!==url+'api')return r.continue()
   const body=req.postDataJSON()
   if(body.type==='begin')jobs.push(body)
   if(body.type!=='restore'||req.frame().page()!==other)return r.continue()
   const response=await r.fetch(),data=await response.json()
   const delta=req.headers()['x-qianjing-after']
   if(unsafe(JSON.stringify(data)))issue=true
   reads.push([delta,data.pending?.worldMode,data.pending?.ticket])
   if(inject&&delta==='0'&&data.pending?.state==='busy'){
     inject=false
     data.pending.worldMode='explore'
   }
   await r.fulfill({response,json:data})
 })
 h.open=async()=>{await gate.promise;return stream('断流。',{done:false})}
 await main.goto(url)
 await ready(main,0)
 await main.check('input[value=create]')
 await main.fill('textarea',text)
 await main.click('button[type=submit]')
 await main.waitForFunction(()=>document.querySelector('#status').innerText.includes('开场'))
 await other.goto(url)
 await other.waitForSelector('article.pending')
 await other.waitForFunction(()=>document.querySelector('textarea').disabled)
 await new Promise((resolve,reject)=>{
   const until=Date.now()+10000
   const check=()=>{
     if(reads.length>=3)return resolve()
     if(Date.now()>=until)return reject(Error('missing full restore'))
     setTimeout(check,40)
   }
   check()
 })
 assert.equal(inject,false)
 const ticket=jobs[0].ticket
 same(reads.slice(0,3),[undefined,'0',undefined].map(after=>[after,'create',ticket]))
 assert.equal(jobs.length,1)
 same(kinds(h),['director','open'])
 gate.resolve()
 for(const p of [main,other]){
   await ready(p,0)
   assert.ok(await p.isChecked('input[value=create]')&&await p.inputValue('textarea')===text)
 }
 assert.equal(jobs.length,1)
 h.open='风停了。'
 for(const p of [other,main]){
   await p.click('button[type=submit]')
   await ready(p,1)
   assert.equal(await p.locator('.reply').innerText(),h.open)
   assert.ok(!unsafe(await p.locator('body').textContent()))
 }
 assert.ok(jobs.length===3&&jobs.every(j=>j.worldMode==='create'&&j.ticket===ticket&&j.brief===text))
 same(kinds(h),['director','open','open'])
 instruction(wire(h),'open',h.director,false,'create')
 same(wire(h,1),wire(h,2))
 await other.reload()
 await ready(other,1)
 assert.equal(h.calls.length,3)
 h.chat='另一边有一条船。'
 await other.fill('textarea','往对岸望。')
 await other.click('button[type=submit]')
 await ready(other,2)
 instruction(wire(h),'chat',h.director)
 same(kinds(h),['director','open','open','chat'])
 await main.reload()
 await ready(main,2)
 assert.equal(await main.locator('.reply').last().innerText(),h.chat)
 assert.equal(h.calls.length,4)
 assert.ok(!issue)
 console.log('E5 Chromium two tabs: full / inconsistent delta / full, no auto resend, one open retry, replay 0')
}finally{
 gate.resolve()
 await ctx.close()
 await browser.close()
 await close()
}

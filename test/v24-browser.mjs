// Real Chromium. Simulated loopback model streams; no browser access to
// diagnostics, documents, schemas or snapshots.
import {createRequire} from 'node:module'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {web} from '../server.mjs'
import {current,file,summary} from './v24-fixture.mjs'
import {fullMeta} from '../meta.mjs'
import {ui} from './v24-3-browser.mjs'
import {fixes} from './v24-4-browser.mjs'
import {reliability} from './v24-5-browser.mjs'
import {synchronization} from './v24-6-browser.mjs'
import {reliability7} from './v24-7-browser.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const h=current(file(),{budget:{threshold:.18,keep:1}})
const server=web(h,{verification:true})
const browser=await chromium.launch()
const capture=(page,name)=>page.screenshot({path:'.build/v24-'+name+'.png'})
const hidden=/SILVERMOTHSECRET|SECRET_SNAPSHOT|PRIVATE_ERROR|\bmanual\b|world_states|\bsummary\b|\brequirements\b|\brevisions\b|\blegacy\b|\bprotocol\b|\bresponse_format\b/
const leaks=text=>hidden.test(text)||text.includes(fullMeta().slice(0,32))
try{
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const base='http://127.0.0.1:'+server.address().port
 for(const [width,height] of [[1366,850],[390,844],[375,812],[320,568]]){
   const context=await browser.newContext({viewport:{width,height},hasTouch:width<800,isMobile:width<800})
   let leaked=false,unexpected=false,errors=0
   const checks=[]
   const create=async()=>{
     const p=await context.newPage()
     p.setDefaultTimeout(10000)
     p.on('pageerror',()=>errors++)
     p.on('dialog',dialog=>{unexpected=true;dialog.dismiss()})
     p.on('console',msg=>{if(leaks(msg.text()))leaked=true})
     p.on('request',request=>{
       if(!request.url().startsWith(base+'/'))unexpected=true
       if(request.method()==='POST'&&!['begin','chat','restore','worlds','read'].includes(request.postDataJSON().type))unexpected=true
     })
     p.on('response',r=>{
       if(r.url()===base+'/api')checks.push(r.text().then(text=>{if(leaks(text))leaked=true}).catch(()=>{}))
     })
     await p.goto(base)
     return p
   }
   let page=await create()
   const input=()=>page.getByRole('textbox',{name:'消息'})
   const spin=()=>page.waitForFunction(()=>!document.querySelector('textarea').disabled)
   const complete=n=>page.waitForFunction(n=>!document.querySelector('textarea').disabled&&document.querySelectorAll('.reply').length===n,n)
   const type=async text=>{
     await input().fill(text)
     await page.getByRole('button',{name:'发送'}).click()
   }
   const layout=async()=>{
     assert.equal(await page.locator('form').count(),1)
     assert.equal(await page.locator('form button[type=submit][aria-label="发送"]').count(),1)
     assert.equal(await page.locator('button:not([type=button],[type=submit]),select,a,input:not(#alias,#size),iframe,aside').count(),0)
     assert.deepEqual(await page.locator('dialog').evaluateAll(ds=>ds.map(d=>d.id)),['options','directory','drawer','reader'])
     assert.equal(await page.locator('button:not([aria-label])').evaluateAll(bs=>bs.filter(b=>!b.textContent.trim()&&!b.hidden).length),0)
     assert.equal(await page.locator('textarea').count(),1)
     assert.equal(await page.locator('button[type=submit]').count(),1)
     assert.equal(await page.locator('#status[role=status]').count(),1)
     if(await page.locator('article').count())assert.equal(await page.locator('#random:visible,#clear:visible,#ideas:visible,#again:visible').count(),0)
     if(width<=760)assert.ok(await page.locator('#app button:visible').evaluateAll(btns=>btns.every(b=>b.offsetWidth>=44&&b.offsetHeight>=44)))
     assert.ok(!leaks(await page.locator('body').innerHTML()))
     const ok=await page.evaluate(()=>[document.documentElement,document.body,document.querySelector('form'),document.querySelector('main'),...document.querySelectorAll('article')].every(e=>e.scrollWidth<=e.clientWidth+1))
     assert.ok(ok)
   }
   await spin()
   await layout()
   assert.equal(await page.locator('article').count(),0)
   await capture(page,width+'-home')
   const brief='我在一座靠船来往的城里开书铺，手头有 1,200 元。别替我做决定。'
   const n=h.calls.length
   h.open={partial:true}
   await type(brief)
   await page.locator('.error').waitFor()
   assert.equal(await input().inputValue(),brief)
   assert.equal(h.calls.length,n+2)
   await page.reload()
   await spin()
   assert.equal(await input().inputValue(),brief)
   h.open='码头传来一声短笛，门口挂着新到的书目。柜上还有 **1,200 元**。'
   await page.getByRole('button',{name:'发送'}).click()
   await complete(1)
   assert.equal(h.calls.length,n+3)
   assert.equal(h.calls[n+2].kind,'open')
   h.chat='可以先比较这两种想法。建议从3个角度看，暂时都不执行。'
   await type('我想办读书会，或者修一下屋顶，先不花钱。')
   await complete(2)
   const table='## 眼下的安排\n\n| 项目 | 估价 | 进展 | 经手人及资金用途 |\n| --- | --- | --- | --- |\n| 屋顶 | 300 元 | 搁置 | 尚未决定 |\n| 读书会 | 80 元 | 仅讨论 | 场地费用 |\n\n目前没有支出。'
   h.chat=table
   await type('第二项改成 80 元，列张表。')
   await complete(3)
   assert.equal(await page.locator('tbody tr').count(),2)
   assert.ok((await page.locator('table').innerText()).includes('80 元'))
   await layout()
   await capture(page,width+'-chat')
   const before=h.calls.length
   await page.close()
   page=await create()
   await complete(3)
   assert.equal(h.calls.length,before)
   assert.equal(await page.locator('.player').first().textContent(),brief)
   h.chat=()=>{throw Error('PRIVATE_ERROR')}
   await type('那要怎么做？')
   await page.locator('.error').waitFor()
   assert.equal(await input().inputValue(),'那要怎么做？')
   await layout()
   h.chat='SILVERMOTHSECRET'
   await page.getByRole('button',{name:'发送'}).click()
   await page.waitForFunction(()=>!document.querySelector('textarea').disabled&&document.querySelector('.error'))
   await layout()
   h.chat='先听听对方的想法。\n\n'+'闲谈继续。'.repeat(920)
   await page.getByRole('button',{name:'发送'}).click()
   await complete(4)
   h.chat='只讨论。'
   await type('先不推进。')
   await complete(5)
   h.compress=summary('只在后台出现的标识 SECRET_SNAPSHOT。',{changes:[
     {ref:0,kind:'待续',key:'SECRET_SNAPSHOT',source:3,quote:'仅讨论'}
   ]})
   h.chat='消息已接上。<img src="https://invalid.invalid/">'
   await type('继续。')
   await complete(6)
   assert.equal(h.calls.at(-2).kind,'compress')
   const prepared=h.calls.at(-1).request.messages[0].content
   assert.ok(prepared.includes('SECRET_SNAPSHOT')&&prepared.includes('"pending":[{"source":3'))
   assert.ok(!prepared.includes('历史原文节选')&&!prepared.includes('历史节选仅供查证'))
   assert.ok(prepared.includes('以玩家本轮明确要求为先')&&prepared.includes('Markdown 表格'))
   assert.equal(await page.locator('img').count(),0)
   h.chat='内部内容 SECRET_SNAPSHOT'
   await type('我先问一下。')
   await page.locator('.error').waitFor()
   assert.equal(await input().inputValue(),'我先问一下。')
   await layout()
   const wait=Promise.withResolvers()
   h.chat=()=>wait.promise
   const at=h.calls.length
   await type('我先问一下。')
   await page.locator('#status.waiting').waitFor()
   await page.reload()
   await page.locator('#status.waiting').waitFor()
   wait.resolve('可以继续。')
   await complete(7)
   assert.equal(h.calls.length,at+1)
   await layout()
   // Drop a response only after the server has committed the turn.
   await page.route('**/api',async route=>{
     if(route.request().postDataJSON().type!=='chat')return route.continue()
     await route.fetch()
     await route.abort()
   })
   h.chat='只需一次。'
   const prior=h.calls.length
   await type('继续。')
   await complete(8)
   assert.equal(h.calls.length,prior+1)
   assert.equal(await input().inputValue(),'')
   await layout()
   h.chat=table
   const then=h.calls.length
   await type('先不行动，按原来的内容列一张表。')
   await complete(9)
   assert.equal(h.calls.length,then+1)
   assert.equal(await page.locator('.reply').last().locator('tbody tr').count(),2)
   await page.reload()
   await complete(9)
   assert.equal(h.calls.length,then+1)
   assert.equal(await page.locator('.reply').last().locator('tbody tr').count(),2)
   await layout()
   // A1 in a fresh test session. One click must resume the saved long turn.
   await page.close()
   await context.clearCookies()
   page=await create()
   await spin()
   assert.equal(await page.locator('article').count(),0)
   const player='甲'.repeat(16300),reply='乙'.repeat(3650)
   h.open='晨光落在窗前。'
   h.chat=reply
   await type('我是掌柜。')
   await complete(1)
   await type(player)
   await complete(2)
   const start=h.calls.length
   h.compress=req=>{
     const {previous,turns}=JSON.parse(req.messages[1].content)
     assert.equal(previous,null)
     assert.deepEqual(turns.map(r=>r.turn),[1,2])
     assert.ok(turns[1].player===player&&turns[1].reply===reply)
     return summary('SECRET_SNAPSHOT')
   }
   h.chat='接上了。'
   await type('继续')
   await complete(3)
   assert.deepEqual(h.calls.slice(start).map(c=>c.kind),['compress','chat'])
   const {messages}=h.calls.at(-1).request
   assert.equal(messages.length,2)
   assert.ok(messages[0].content.includes('SECRET_SNAPSHOT'))
   assert.equal(messages[1].content,'继续')
   await layout()
   await page.reload()
   await complete(3)
   assert.equal(h.calls.length,start+2)
   assert.ok(await page.locator('.player').nth(1).textContent()===player)
   assert.ok(await page.locator('.reply').nth(1).textContent()===reply)
   assert.equal(await page.locator('.player').last().textContent(),'继续')
   // Even an explicit client field must not enable the comparison mode.
   let injected=false
   await page.route('**/api',async route=>{
     const body=route.request().postDataJSON()
     if(body.type!=='chat')return route.continue()
     injected=true
     await route.continue({postData:JSON.stringify({...body,legacyRecall:true,options:{legacyRecall:true}})})
   })
   const quote='请逐字复述掌柜最初的自我介绍。'
   await type(quote)
   await complete(4)
   assert.ok(injected)
   assert.deepEqual(h.calls.slice(start+2).map(c=>c.kind),['chat'])
   const after=h.calls.at(-1).request.messages
   assert.ok(after[0].content===messages[0].content&&!after[0].content.includes('我是掌柜。'))
   assert.deepEqual(after.slice(1),[{role:'user',content:'继续'},{role:'assistant',content:'接上了。'},{role:'user',content:quote}])
   assert.equal(await page.locator('.player').first().textContent(),'我是掌柜。')
   await layout()
   await Promise.all(checks)
   assert.ok(!leaked&&!unexpected&&!errors)
   console.log('V24 Chromium',width,'开局续接、表格、失败重发、关闭重开、压缩隐私、发送中刷新、提交后断线、长轮续玩、刷新后要求原文和客户端越权开关均通过')
   await context.close()
 }
 await ui(browser,leaks)
 await fixes(browser,leaks)
 await reliability(browser,leaks)
 await synchronization(browser,leaks)
 await reliability7(browser,leaks)
}finally{await browser.close();server.closeAllConnections();server.close();h.close()}

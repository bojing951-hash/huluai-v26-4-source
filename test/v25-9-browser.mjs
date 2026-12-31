// Run only in the private review tree. Real Chromium, synthetic worlds.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdirSync} from 'node:fs'
import {service,unsafe,stream} from './v25-0-fixture.mjs'
import {instruction} from './v25-2-check.mjs'
import {kinds,same,stored,wire} from './v25-5-check.mjs'
import {guides259,guides2510} from '../meta.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const dir='.build/v25-9/shots'
mkdirSync(dir,{recursive:true})
const intro='雾港以潮汐排班。你是看守灯塔的学徒，潮水退到石级下才有机会过堤。'
const answer=intro+'\n### 塔里的钥匙\n| 物件 | 用途 |\n| --- | --- |\n| 铜钥匙 | 打开底层库房 |\n### 岸边的习惯\n'+
 '清晨的第一班船从南岸启航。守灯人要在它出港前挂出潮旗，告诉船家今天走哪条水道。\n\n'+
 '昨夜的雨冲走了半截木梯。旧灯还亮着，玻璃上蒙着一层薄盐，窗台上留着一只干净的铜壶。\n\n'+
 '远处传来桨声。'.padEnd(46,'…')+'\n\n'+Array.from({length:20},(_,i)=>'第 '+(i+1)+' 班的潮位记录还在塔下。').join('\n\n')+
 '\n---\n有人轻轻敲了门。'
const short='在海岸守灯。'
const long='给我一座海边的灯塔。\n'+'沿海岸向北，风里有松脂味。\n'.repeat(95)+'  其余自行补全。  '
async function exercise(browser,width,height,mode){
 const phone=width<=760,creating=mode==='create'
 const api=await service({group:phone?'A':'deepseek'}),{url,h,path}=api
 const ctx=await browser.newContext({viewport:{width,height},isMobile:phone,hasTouch:phone,serviceWorkers:'block'})
 ctx.setDefaultTimeout(6000)
 let step='首页',remote=0,issue=false
 const jobs=[]
 const audit=value=>{if(unsafe(value)||value.includes('私有样本标记'))issue=true}
 ctx.on('console',m=>{if(m.type()==='error')issue=true;audit(m.text())})
 ctx.on('weberror',()=>{issue=true})
 await ctx.route('**/*',r=>{
   const req=r.request()
   if(!req.url().startsWith(url)){remote++;return r.abort()}
   if(req.url()===url+'api'){
     const body=req.postDataJSON()
     if(body.type==='chat'||body.type==='begin')jobs.push(body)
     else if('worldMode' in body)issue=true
   }
   return r.continue()
 })
 const p=await ctx.newPage()
 const box=p.locator('textarea'),send=p.locator('form [type=submit]')
 const selector=p.locator('#worldModes'),choice=value=>p.locator('input[value='+value+']')
 const tap=async x=>{const item=typeof x==='string'?p.locator(x):x;await (phone?item.tap():item.click())}
 const ready=async n=>{
   await p.waitForFunction(n=>!document.querySelector('textarea').disabled&&document.querySelectorAll('.reply').length===n,n)
   audit(await p.locator('body').textContent())
   assert.ok(!issue&&!remote)
 }
 const layout=async()=>assert.ok(await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('footer,.column,#log,form,article,.reply,#worldModes,.actions')].every(e=>e.scrollWidth<=e.clientWidth+1)))
 const shot=async name=>{await layout();await p.screenshot({path:dir+'/'+width+'-'+mode+'-'+name+'.png',animations:'disabled'})}
 const home=async()=>{if(phone){await tap('#shelf');await tap('#create')}else await tap('#new');await ready(0)}
 const theme=async name=>{
   await tap('#read')
   await tap('#reader button[data-paper='+name+']')
   if(name==='green')await p.locator('#size').press('End')
   await p.keyboard.press('Escape')
 }
 try{
   await p.goto(url)
   await ready(0)
   assert.ok(await p.locator('html[data-world-modes][data-section-breaks]').count()===1&&await choice('explore').isChecked())
   await box.fill('   ')
   assert.ok(await send.isDisabled())
   await box.fill('')
   if(creating){
     await tap(choice('create'))
     await box.fill('手写内容')
     await tap(choice('explore'))
     await tap(choice('create'))
     if(phone){
       await tap('#random')
       assert.equal(await box.inputValue(),'手写内容')
       await tap('#clear')
       await tap('#topics button:first-child')
       const suggestion=await box.inputValue()
       await tap('#random')
       assert.ok(suggestion&&(await box.inputValue())!==suggestion)
       await tap('#clear')
     }
     await box.fill('第一行')
     await box.press('Enter')
     await box.press('Shift+Enter')
     assert.equal(await box.inputValue(),'第一行\n\n')
     assert.equal(await send.innerText(),'开始推演')
     await box.fill('')
   }
   await shot('entry')
   const input=creating?long:short
   await box.fill(input)
   await box.dispatchEvent('keydown',{key:'Enter',isComposing:true})
   await box.dispatchEvent('keydown',{key:'Enter',keyCode:229})
   assert.equal(h.calls.length,0)
   if(phone){
     await p.setViewportSize({width,height:340})
     await send.scrollIntoViewIfNeeded()
     await layout()
     assert.ok((await send.boundingBox()).y<340)
     await p.setViewportSize({width,height})
   }
   step='首屏'
   h.open=answer
   if(!phone&&!creating)await box.press('Enter')
   else if(!phone){await send.focus();await send.press('Enter')}
   else await tap(send)
   await ready(1)
   same(kinds(h),['director','open'])
   assert.ok(jobs.length===1&&jobs[0].id===null&&jobs[0].worldMode===mode&&jobs[0].brief===input)
   assert.ok(!await selector.isVisible()&&await p.locator('.player').textContent()===input)
   instruction(wire(h,0),'director',input,false,mode)
   instruction(wire(h,1),'open',h.director,false,mode)
   const id=await p.locator('article').getAttribute('data-world')
   same(stored(path,id),[{turn:1,player:input,reply:answer}])
   await shot('opening')
   const first=p.locator('.reply > p').first()
   const inView=()=>first.evaluate(el=>{
     const r=el.getBoundingClientRect(),log=document.querySelector('#log').getBoundingClientRect()
     return r.top>=log.top-1&&r.bottom<=log.bottom+1
   })
   assert.ok(await inView()&&await first.textContent()===intro)
   assert.ok(creating||await p.locator('.player').evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('#log').getBoundingClientRect().top-1))
   assert.equal(await p.locator('.reply details[open]').count(),2)
   assert.equal(await p.locator('.reply details table').count(),1)
   step='折叠和阅读设置'
   await tap(p.locator('summary').first())
   assert.equal(await p.locator('details[open]').count(),1)
   await tap(p.locator('summary').last())
   assert.ok(await inView()&&await p.locator('.reply > p').last().isVisible())
   assert.equal(await p.locator('.reply > p').last().textContent(),'有人轻轻敲了门。')
   await theme('green')
   await shot('fold')
   await theme('dark')
   if(width===320){console.log('E2/E7',width,height,mode,h.calls.length,'remote',remote);return}
   step='续聊与回看'
   h.chat='### 一段近况\n潮水渐渐上涨。'
   await box.fill('现在呢？')
   await tap(send)
   await ready(2)
   assert.ok(jobs.length===2&&!('worldMode' in jobs[1])&&h.calls.length===3)
   instruction(wire(h),'chat',h.director)
   assert.equal(await p.locator('article:last-child details').count(),0)
   if(phone){await tap('#shelf');await tap('#tree .entry[data-turn="1"]')}
   else{await tap('#index');await tap('#chapters .entry[data-turn="1"]')}
   await p.locator('#review').waitFor({state:'visible'})
   assert.ok(await p.locator('.player').first().evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('#log').getBoundingClientRect().top-1))
   await tap('#resume')
   await home()
   assert.ok(await choice('explore').isChecked())
   await tap(choice('create'))
   await box.fill('保留这份草稿。')
   if(phone)await tap('#again')
   else await tap('#story')
   await ready(2)
   await home()
   assert.ok(await choice('create').isChecked()&&await box.inputValue()==='保留这份草稿。')
   assert.equal(h.calls.length,3)
   await shot('draft')
   step='断流与刷新'
   await tap(choice(mode))
   await box.fill(long)
   h.open=stream('中断。',{done:false})
   await tap(send)
   await ready(0)
   assert.ok(await choice(mode).isChecked()&&await box.inputValue()===long)
   await p.reload()
   await ready(0)
   assert.ok(await choice(mode).isChecked()&&await box.inputValue()===long)
   assert.equal(h.calls.length,5)
   h.open=creating?guides2510().createStart:guides259().createStart
   await tap(send)
   await ready(0)
   assert.equal(h.calls.length,6)
   assert.ok(await choice(mode).isChecked())
   const ticket=jobs[2].ticket
   assert.equal(jobs[3].ticket,ticket)
   step='改模式与重试'
   if(creating){
     await tap(choice('explore'))
     assert.ok((await p.locator('#status').innerText()).includes('新开世界'))
     await box.fill(short)
     h.open='**没写标准标题**\n天亮了。'
     await tap(send)
     await ready(1)
     assert.ok(jobs[4].ticket!==ticket&&jobs[4].worldMode==='explore'&&h.calls.length===8)
     if(phone)await tap('#shelf')
     else{await tap('#more');await tap('#worlds')}
     await tap(p.locator('#tree .folder').filter({hasText:'开局未完成'}))
     await tap(p.locator('#tree .entry').filter({hasText:'恢复未完成开局'}))
     await ready(0)
     assert.ok(await choice('create').isChecked()&&await box.inputValue()===long)
   }
   h.open='退潮了。'
   await tap(send)
   await ready(1)
   assert.ok(jobs.at(-1).ticket===ticket&&jobs.at(-1).worldMode===mode)
   same(kinds(h).slice(3),creating?['director','open','open','director','open','open']:['director','open','open','open'])
   assert.ok(await inView()&&await first.textContent()===h.open)
   const n=h.calls.length
   await p.reload()
   await ready(1)
   assert.equal(h.calls.length,n)
   assert.equal(await p.locator('.player').evaluate(e=>Math.round(e.getBoundingClientRect().top-document.querySelector('#log').getBoundingClientRect().top)),12)
   await shot('restored')
   step='同名标题、长表、自由叙事'
   const rows=Array.from({length:32},(_,i)=>['第'+(i+1)+'层','远处回声'.repeat(12)])
   const free='旧钟的余音只在影子相接时沿墙传递。'
   const table='### 回声\n| 层 | 现象 |\n| --- | --- |\n'+rows.map(row=>'| '+row.join(' | ')+' |').join('\n')
   for(const [i,reply] of [table+'\n### 回声\n'+free,free,'啊？'].entries()){
     h.chat=reply
     await box.fill('再听听。')
     await tap(send)
     await ready(2+i)
     const last=p.locator('.reply').last()
     if(!i){
       same(await last.locator('summary').allTextContents(),['回声','回声'])
       same(await last.locator('td').allTextContents(),rows.flat())
       assert.ok((await last.innerText()).includes(free))
     }else{
       assert.equal(await last.locator('details,table').count(),0)
       assert.equal(await last.innerText(),reply)
     }
     const world=await p.locator('article').first().getAttribute('data-world')
     assert.equal(stored(path,world).at(-1).reply,reply)
     assert.equal(h.calls.length,n+i+1)
     await layout()
   }
 }catch(e){
   const line=e.stack?.match(/v25-9-browser\.mjs:(\d+):/)?.[1]
   throw Error([width,mode,step,e.name,line,h.calls.length,issue,remote].join(' '))
 }finally{await ctx.close();await api.close()}
 console.log('E2/E7/E8',width,height,mode,h.calls.length,'remote',remote)
}
async function following(browser,legacy){
 const api=await service({group:'deepseek'}),{url,h}=api
 const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true})
 ctx.setDefaultTimeout(7000)
 const gate=Promise.withResolvers()
 try{
   const p=await ctx.newPage()
   if(legacy)await ctx.route(url,async r=>{
     const response=await r.fetch()
     await r.fulfill({response,body:(await response.text()).replace(' data-world-modes','')})
   })
   const jobs=[]
   p.on('request',r=>{
     if(r.url()===url+'api'&&r.postDataJSON().type==='begin')jobs.push(r.postDataJSON())
   })
   await p.goto(url)
   await p.waitForSelector('textarea:enabled')
   assert.equal(await p.locator('#worldModes').isVisible(),!legacy)
   assert.equal(await p.locator('input[name=worldMode]').count(),legacy?0:2)
   h.open=async()=>{await gate.promise;return answer}
   await p.fill('textarea',long)
   await p.locator('form [type=submit]').tap()
   await p.waitForSelector('.pending')
   assert.ok(await p.locator('textarea').isDisabled()&&await p.locator('#worldModes input:enabled').count()===0)
   if(!legacy){
     await p.locator('#log').evaluate(e=>{e.scrollTop=230})
     await p.waitForFunction(()=>document.querySelector('#log').scrollTop===230)
   }
   gate.resolve()
   await p.waitForSelector('.reply')
   assert.equal(jobs.length,1)
   assert.equal(jobs[0].worldMode,legacy?undefined:'explore')
   const top=await p.locator('#log').evaluate(e=>e.scrollTop)
   assert.ok(legacy?top===1:Math.abs(top-230)<2)
   assert.equal(h.calls.length,2)
   console.log('E2/E7',legacy?'unmarked':'manual reading',top)
 }finally{gate.resolve();await ctx.close();await api.close()}
}
const browser=await chromium.launch()
try{
 for(const legacy of [false,true])await following(browser,legacy)
 for(const [w,h] of [[1366,850],[390,844],[320,690]])for(const mode of ['explore','create'])await exercise(browser,w,h,mode)
}finally{await browser.close()}

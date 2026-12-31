// Optional local UI regression. Use an existing Playwright and Chromium only.
// The loopback server uses the fixture adapter and an in-memory database.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {once} from 'node:events'
import {web} from '../server.mjs'
import {fixtureApp} from './strategy-fixture.mjs'
import {templates,scenes,continuation,longRun,network} from './dialogue.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const lib=fixtureApp()
let interrupt=false,showSettings=false
const server=web({act(body,phase){
 if(interrupt&&body.type==='chat'){
   interrupt=false
   throw Error('private test diagnostic')
 }
 if(showSettings&&body.type==='list')return lib.act(body,phase).then(({templates,...rest})=>rest)
 return lib.act(body,phase)
}})
const browser=await chromium.launch()
try{
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const url='http://127.0.0.1:'+server.address().port
 for(const [index,width,height] of [[1,1366,900],[3,375,812],[2,320,670],[0,820,920]]){
   const template=templates[index]
   const page=await browser.newPage({viewport:{width,height},hasTouch:width<=820})
   page.setDefaultTimeout(6000)
   const errors=[]
   page.on('pageerror',e=>errors.push(e.message))
   const at=s=>page.locator(s)
   const button=name=>page.getByRole('button',{name,exact:true})
   const click=name=>button(name).click()
   const layout=async()=>{
     const overflow=await page.evaluate(()=>[document.documentElement,document.querySelector('dialog[open]'),
       document.querySelector('#header'),document.querySelector('#conversation'),document.querySelector('.writeBox')]
       .filter(e=>e&&e.scrollWidth>e.clientWidth+1).map(e=>e.id||e.tagName))
     assert.deepEqual(overflow,[])
   }
   const count=n=>page.waitForFunction(n=>document.querySelectorAll('.exchange:not(.pending)').length===n,n)
   await page.goto(url)
   await button('开始推演').waitFor()
   const screenshot=phase=>process.argv.includes('--screenshots')&&page.screenshot({path:'.build/v20-'+width+'-'+phase+'.png'})
   await screenshot('home')
   await page.getByText(template.name,{exact:true}).first().click()
   await layout()
   if(width>820){await click('收起历史');await click('展开历史')}
   await click('开始推演')
   await count(1)
   const original=page.url()
   const input=at('#step textarea')
   for(let i=0;i<9;i++){
     await click('试一句')
     assert.equal(await input.inputValue(),template.lines[i])
     if(i===2){
       interrupt=true
       await click('发送')
       await at('.chatError').waitFor()
       assert.doesNotMatch(await at('.chatError').innerText(),/private/)
       assert.equal(await input.inputValue(),template.lines[i])
       assert.equal(await at('.exchange').count(),i+1)
     }
     if(width>820)await input.press('Enter')
     else await click('发送')
     if([3,4,5,7,8].includes(i)){
       await button('确认执行').waitFor()
       await layout()
       if(i===3)await screenshot('review')
       if(i===3){
         assert.match(await at('.review').innerText(),/300/)
         await click('返回修改')
         await page.waitForFunction(()=>!document.querySelector('#step textarea').disabled)
         assert.equal(await input.inputValue(),template.lines[i])
         await click('发送')
       }
       if(i===5)assert.match(await at('.review').innerText(),/15天/)
       await click('确认执行')
     }
     await count(i+2)
     await layout()
     if(i===0)await screenshot('discussion')
     if(i===0){
       assert.equal(await at('.tableScroll tbody tr').count(),2)
       assert.ok(await at('.tableScroll').evaluate(e=>e.scrollWidth<=e.clientWidth+1))
     }
     if(i===3){
       const details=at('.exchange').last().locator('.settled:not(.versions)')
       await details.locator('summary').click()
       assert.match(await details.innerText(),/采用的讨论稿.*300/)
     }
     if(i===5)assert.match(await at('.elapsed').innerText(),/15天/)
   }
   await screenshot('chat')
   await page.reload()
   await count(10)
   assert.match(await at('.elapsed').innerText(),/30天2小时/)
   await click('局势')
   assert.match(await at('.stateSheet').innerText(),/2400/)
   await layout()
   await click('关闭')
   await input.fill('尚未发送的内容')
   await at('.exchange').nth(1).getByRole('button',{name:'另存分支'}).click()
   await at('#branch input[name=label]').fill('修改前的副本')
   await click('另存并进入')
   await count(2)
   assert.equal(await input.inputValue(),'')
   await click('局势')
   const earlier=await at('.stateSheet').innerText()
   assert.match(earlier,/3200/)
   assert.match(earlier,/400/)
   assert.doesNotMatch(earlier,/300元|300枚|300两/)
   await click('关闭')
   if(width<=820)await click('展开历史')
   await page.locator('.resume:visible').getByText(template.name,{exact:true}).click()
   await count(10)
   assert.equal(page.url(),original)
   assert.equal(await input.inputValue(),'尚未发送的内容')
   await click('重新推演')
   await click('确认执行')
   await page.waitForFunction(()=>!document.querySelector('#step textarea').disabled)
   await count(10)
   assert.equal(await input.inputValue(),'尚未发送的内容')
   assert.match(await at('.elapsed').innerText(),/30天2小时/)
   await click('局势')
   assert.match(await at('.stateSheet').innerText(),/2400/)
   await click('关闭')
   await click('回顾')
   await at('#recallQuery').fill('400')
   await layout()
   await at('#recallRows article').last().getByText('查看原文').click()
   await click('回顾')
   await at('#recallQuery').fill('400')
   await at('#recallRows article').last().getByText('引用这轮').click()
   assert.match(await at('#quoted').innerText(),/第 1 轮/)
   await at('#quoted button').click()
   await input.fill('')
   for(const [n,line] of continuation(scenes[index]).entries()){
     await click('试一句')
     assert.equal(await input.inputValue(),line)
     await click('发送')
     if(n!==2){
       await button('确认执行').waitFor()
       if(n===0)assert.match(await at('.review').innerText(),/改约/)
       if(n===1)assert.match(await at('.review').innerText(),/最多 30天/)
       await click('确认执行')
     }
     await count(11+n)
     await layout()
     if(n===1)assert.match(await at('.elapsed').innerText(),/45天/)
     if(n===2){
       await page.reload()
       await count(13)
       assert.match(await at('#step .focusHint').innerText(),/验收/)
     }
   }
   assert.equal(await at('#step .focusHint').count(),0)
   assert.match(await at('.elapsed').innerText(),/60天2小时/)
   await click('局势')
   assert.match(await at('.stateSheet').innerText(),/覆盖国内外/)
   await layout()
   await click('关闭')
   await click('试一句')
   assert.equal(await input.inputValue(),longRun)
   await click('发送')
   await button('确认执行').waitFor()
   assert.match(await at('.review').innerText(),/180天/)
   await click('确认执行')
   await count(16)
   await page.reload()
   await count(16)
   assert.match(await at('.elapsed').innerText(),/240天2小时/)
   await click('局势')
   const networkView=network(scenes[index])
   assert.equal(await at('.readings h3').first().innerText(),networkView.panels[0].name)
   assert.equal(await at('.readingLine svg').count(),3)
   assert.match(await at('.stateSheet').innerText(),/3100/)
   assert.equal(await at('.actorHistory').count(),3)
   await layout()
   await screenshot('panels')
   await at('.actorHistory summary').first().click()
   assert.ok((await at('.actorHistory').first().innerText()).includes(networkView.factions[0].alternatives[0].activity))
   assert.ok(!(await at('.stateSheet').innerText()).includes(networkView.pools[0].name))
   await layout()
   await screenshot('actors')
   await at('.sourceTurn').last().click()
   assert.equal(await at('dialog[open]').count(),0)
   assert.deepEqual(errors,[])
   console.log(template.tag,width,height,'十五轮、分支、改约、聚焦、世界面板、累计活动和追溯通过')
   await page.close()
 }
 showSettings=true
 const page=await browser.newPage({viewport:{width:375,height:812}})
 page.setDefaultTimeout(6000)
 const click=name=>page.getByRole('button',{name,exact:true}).click()
 for(const value of ['偏好短句','偏好短句','']){
   await page.goto(url)
   await click('开局设置')
   await page.locator('[name=preference]').fill(value)
   await click('完成')
   await page.reload()
   await page.locator('#quick textarea').fill(templates[1].brief)
   await click('开始推演')
   await click('局势')
   assert.equal((await page.locator('.stateSheet').innerText()).includes('偏好短句'),!!value)
   await click('关闭')
 }
 await page.close()
 console.log('通用偏好跨新局及清除通过')
}finally{
 await browser.close()
 server.close()
 lib.close()
}

// Chromium, real UI and HTTP flow. The model peer is local and synthetic.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {service,read,metrics,unsafe} from './v25-0-fixture.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const facts=[
 ['渡船','一艘可用，另一艘还在检修。'],
 ['水位','潮水仍在上涨，石阶已淹了两级。'],
 ['人手','两名船夫到了，掌舵的还没来。'],
 ['候船的客人','北岸有六人等着过河。'],
 ['天色','雾还没散，看不清对岸的旗子。']
]
const headings=facts.map(([name,text])=>'### '+name+'\n'+text).join('\n\n')
const bullets=facts.map(([name,text])=>'- **'+name+'** '+text).join('\n')
const dialogue='船夫抬起头，压低了声音。\n\n“夜里听见过两声船铃。雾太大，我没看见是谁靠的岸。”'
const sample='天刚亮，渡口的雾还没有散。船夫正在等你开口。\n\n'+
 '### 今日能用的船\n两艘渡船中，一艘停在船坞检修。另一艘可以使用。\n\n'+
 '### 账房交接\n| 项目 | 金额 |\n| --- | --- |\n| 可动用现银 | 50 两 |\n| 尚未收回 | 15 两 |'
const literal='<img src="https://example.invalid/blocked" onerror="window.executed=1">'
const malformed=literal+'\n<script>window.executed=2</script>\n\n**没写完\n| 未完的表格 |'
const title='从清晨到傍晚两岸候渡者与渡船检修进度的交接记录，含尚待核实的水位和靠岸时间'
const wide='### '+title+'\n> 只列已核实的记录。\n\n1. 天亮查船\n2. 午后复查\n\n### 两岸交班对照\n'+
 '| 船名 | 船夫 | 东岸 | 西岸 | 木料 | 绳索 | 工钱 | 修理 | 下水 | 试航 | 复核 | 交接 |\n'+
 '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n'+
 '| 清江 | 两人 | 晨 | 午 | 已齐 | 三捆 | 未付 | 进行中 | 待定 | 待定 | 待定 | 未交 |\n\n**留意** 河水还在上涨。'
const ready=(p,n)=>p.waitForFunction(n=>!document.querySelector('textarea').disabled&&
 !document.querySelector('.pending')&&document.querySelectorAll('article .reply').length===n,n)
const turn=(p,n)=>p.locator('article[data-turn="'+n+'"] .reply')
const settle=p=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))
const shotDir='.build/v25-1/'
async function exercise(browser,width,height){
 const phone=width===390
 const {url,server,h,path,close}=await service({group:'deepseek'})
 const ctx=await browser.newContext({viewport:{width,height},isMobile:phone,hasTouch:phone,serviceWorkers:'block'})
 ctx.setDefaultTimeout(6000)
 let bad=false,remote=0,stage='启动'
 const audit=text=>{if(unsafe(text)||/response_format|DEEPSEEK_API_KEY/.test(text))bad=true}
 const check=()=>assert.ok(!bad&&!remote,'隐私与同源')
 server.prependListener('request',(req,res)=>{
   if(req.url!=='/api')return
   let data=''
   for(const method of ['write','end']){
     const original=res[method]
     res[method]=function(chunk,...args){
       data+=chunk??''
       if(method==='end')audit(data)
       return original.call(this,chunk,...args)
     }
   }
 })
 await ctx.route('**/*',route=>{
   if(route.request().url().startsWith(url))return route.continue()
   remote++
   return route.abort()
 })
 ctx.on('console',msg=>audit(msg.text()))
 ctx.on('weberror',()=>{bad=true})
 const p=await ctx.newPage()
 const observed=[]
 let fromSends=0
 const tap=async target=>{
   const item=typeof target==='string'?p.locator(target):target
   if(phone)await item.tap()
   else await item.click()
 }
 const layout=async()=>{
   await settle(p)
   audit(await p.locator('body').innerHTML())
   check()
   assert.ok(await p.evaluate(()=>{
     const area=document.querySelector('textarea'),r=area.getBoundingClientRect()
     return !area.disabled&&r.bottom<=innerHeight+1&&r.top>=0&&
       document.elementFromPoint(r.left+8,r.top+8)===area&&
       [document.documentElement,document.body,...document.querySelectorAll('main,#log,article,.reply,details,summary,form')]
         .every(el=>el.scrollWidth<=el.clientWidth+1)
   }),'页面宽度与输入框')
 }
 const shot=async name=>{
   if(!phone)await p.mouse.click(width-20,120)
   await layout()
   await p.screenshot({path:shotDir+width+'-'+name+'.png',animations:'disabled'})
 }
 const send=async(n,text,reply,cards)=>{
   stage='第 '+n+' 轮'
   const before=h.calls.length
   h[n===1?'open':'chat']=reply
   await p.fill('textarea',text)
   await tap('form [type=submit]')
   await ready(p,n)
   await layout()
   assert.equal(h.calls.length-before,n===1?2:1)
   fromSends+=h.calls.length-before
   const a=turn(p,n)
   observed.push(await a.locator('details').count())
   assert.equal(observed.at(-1),cards)
   assert.equal(await a.locator('details[open]').count(),cards)
   const stored=read(path,d=>d.prepare('SELECT player,reply FROM messages ORDER BY rowid DESC LIMIT 1').get())
   assert.ok(stored.reply===reply&&stored.player===text)
   return a
 }
 const drawer=async()=>{
   if(phone)await tap('#shelf')
   else{await tap('#more');await tap('#worlds')}
   await p.waitForSelector('#tree .folder')
 }
 const toggle=async node=>{
   if(phone)await node.tap()
   else await node.press('Enter')
   await settle(p)
 }
 const checkFacts=async()=>{
   const cards=turn(p,1).locator('details'),list=turn(p,2).locator('li')
   assert.equal(await cards.count(),5)
   assert.equal(await list.count(),5)
   for(const [i,[name,text]] of facts.entries()){
     const card=cards.nth(i),li=list.nth(i)
     assert.ok(await card.locator('summary h4').innerText()===name&&await card.locator('p').innerText()===text)
     assert.ok(await li.locator('strong').innerText()===name&&await li.innerText()===name+' '+text)
   }
 }
 try{
   await p.goto(url)
   await ready(p,0)
   assert.equal(h.calls.length,0)
   const a=await send(1,'清晨接手渡口',headings,5)
   const id=await p.locator('article').getAttribute('data-world')
   await shot('sections')
   const cards=a.locator('details')
   for(let i=0;i<5;i++)await toggle(cards.nth(i).locator('summary'))
   assert.equal(await a.locator('details[open]').count(),0)
   await shot('folded')
   for(let i=4;i>=0;i--)await toggle(cards.nth(i).locator('summary'))
   assert.equal(await a.locator('details[open]').count(),5)
   assert.equal(h.calls.length,2)
   await send(2,'把刚才的情况列成清单。',bullets,0)
   await checkFacts()
   for(let i=0;i<5;i++)await toggle(cards.nth(i).locator('summary'))
   if(await p.isVisible('#resume'))await tap('#resume')
   await shot('list')
   const line=await send(3,'我问船夫：“昨晚你听见什么了？”',dialogue,0)
   assert.deepEqual(await line.locator('p').allInnerTexts(),dialogue.split('\n\n'))
   await shot('dialogue')
   const mixed=await send(4,'交班时的船和账目是什么情况？',sample,2)
   assert.deepEqual(await mixed.evaluate(e=>Array.from(e.children,x=>x.localName)),['p','details','details'])
   assert.ok(await mixed.locator(':scope > p').innerText()===sample.split('\n')[0])
   const sections=mixed.locator('details')
   assert.deepEqual(await sections.locator('h4').allInnerTexts(),['今日能用的船','账房交接'])
   assert.ok(await sections.first().locator('p').innerText()===sample.split('\n')[3])
   assert.deepEqual(await sections.last().locator('th,td').allInnerTexts(),['项目','金额','可动用现银','50 两','尚未收回','15 两'])
   await shot('mixed')
   await toggle(sections.first().locator('summary'))
   assert.ok(!await sections.first().locator('p').isVisible()&&await sections.last().locator('table').isVisible())
   await toggle(sections.first().locator('summary'))
   assert.equal(h.calls.length,5)
   const one=await send(5,'只看船坞。','### 船坞\n修理仍未完工。',0)
   assert.deepEqual(await one.locator('h4,p').allInnerTexts(),['船坞','修理仍未完工。'])
   const empty=await send(6,'确认一下记录。','### 无记录\n### 值夜\n船夫在场。',0)
   assert.deepEqual(await empty.locator('h4,p').allInnerTexts(),['无记录','值夜','船夫在场。'])
   const basic=await send(7,'核对工具。','- 木槌\n- 绳索',0)
   assert.deepEqual(await basic.locator('li').allInnerTexts(),['木槌','绳索'])
   const html=await send(8,'看看那张残稿。',malformed,0)
   assert.equal(await html.locator('script,img,iframe,a,style').count(),0)
   assert.ok(await html.evaluate((e,s)=>!window.executed&&e.innerText.includes(s)&&e.innerText.includes('**没写完'),literal))
   const detail=await send(9,'按时序对照。',wide,2)
   assert.deepEqual(await detail.locator('summary h4,blockquote p,li').allInnerTexts(),[title,'只列已核实的记录。','天亮查船','午后复查','两岸交班对照'])
   assert.ok(await detail.locator('details').last().evaluate(e=>e.lastElementChild.innerText==='留意 河水还在上涨。'))
   const count=h.calls.length
   stage='大字号和宽表'
   await tap('#read')
   await p.press('#size','End')
   await tap(phone?'#done':'#close-reader')
   await layout()
   assert.ok(await detail.evaluate(e=>getComputedStyle(e).fontSize==='26px'))
   const table=detail.locator('.tableScroll')
   await table.evaluate(e=>e.scrollIntoView({block:'center'}))
   await settle(p)
   assert.ok(await table.evaluate(e=>e.scrollWidth>e.clientWidth))
   if(phone){
     // Use a visible hit inside the table after reflow. Pace the drag over
     // animation frames so Chromium has time to dispatch the move events.
     const {x,y,w,inside}=await table.evaluate(e=>{
       const r=e.getBoundingClientRect(),log=document.querySelector('#log').getBoundingClientRect()
       const y=(Math.max(r.top,log.top)+Math.min(r.bottom,log.bottom))/2
       const x=r.left+r.width*.82
       return {x,y,w:r.width,inside:e.contains(document.elementFromPoint(x,y))}
     })
     assert.ok(inside)
     const session=await ctx.newCDPSession(p)
     try{
       for(let i=0;i<=6;i++){
         await session.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[{x:x-w*.1*i,y}]})
         await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(true))))
       }
       await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
       await settle(p)
     }finally{await session.detach()}
   }else await table.press('ArrowRight')
   await p.waitForFunction(()=>document.querySelector('article:last-child .tableScroll').scrollLeft>0)
   await layout()
   await tap('#read')
   await p.press('#size','Home')
   for(let i=0;i<3;i++)await p.press('#size','ArrowRight')
   await tap(phone?'#done':'#close-reader')
   stage='回看与双标签恢复'
   await tap(phone?'#shelf':'#index')
   const entries=p.locator((phone?'#tree':'#chapters')+' .entry')
   await entries.first().waitFor()
   assert.equal(await entries.count(),9)
   await tap(entries.nth(3))
   await p.waitForFunction(()=>document.querySelector('#review').innerText.includes('第 4 轮'))
   assert.ok(await turn(p,4).evaluate(e=>Math.abs(e.parentElement.getBoundingClientRect().top-document.querySelector('#log').getBoundingClientRect().top)<20))
   await tap('#resume')
   await p.reload()
   await ready(p,9)
   await checkFacts()
   assert.equal(await turn(p,4).locator('details[open]').count(),2)
   const other=await ctx.newPage()
   await other.goto(url)
   await ready(other,9)
   assert.equal(await turn(other,1).locator('details').count(),5)
   assert.equal(await turn(other,4).locator('details table').count(),1)
   assert.equal(h.calls.length,count)
   stage='另一标签推进后刷新原页'
   h.chat=sample
   await other.fill('textarea','翻到交班的那一页。')
   await tap(other.locator('form [type=submit]'))
   await ready(other,10)
   assert.equal(h.calls.length,count+1)
   fromSends++
   await other.close()
   await p.bringToFront()
   await p.reload()
   await ready(p,10)
   assert.equal(await turn(p,10).locator('details[open]').count(),2)
   assert.equal(await turn(p,10).locator('table').count(),1)
   assert.equal(h.calls.length,count+1)
   stage='切换世界'
   if(phone){await drawer();await tap('#create')}
   else await tap('#new')
   await ready(p,0)
   const answer='他停下手里的活，侧耳听了片刻。\n\n“往村里去的那条还能走。要是过桥，得等水退了。”'
   const second=await send(1,'山间夜雨刚停。我问守夜人：“路还能走吗？”',answer,0)
   assert.deepEqual(await second.locator('p').allInnerTexts(),answer.split('\n\n'))
   await shot('plain')
   const after=h.calls.length
   stage='返回原世界'
   await drawer()
   await tap('#tree .folder[data-world="'+id+'"]')
   await tap('#tree .entry[data-world="'+id+'"][data-turn="4"]')
   await ready(p,10)
   assert.ok(await p.locator('article').first().getAttribute('data-world')===id)
   await checkFacts()
   await layout()
   assert.equal(h.calls.length,after)
   const records=metrics(path)
   audit(JSON.stringify(records))
   check()
   assert.ok(records.every(m=>m.dispatched&&m.status==='ok'&&m.source==='controlled'))
   const totals=['director','open','chat','compress'].map(k=>records.filter(m=>m.kind===k).length)
   assert.deepEqual(totals,[2,2,9,0])
   assert.equal(h.calls.length,fromSends)
   console.log('通过 E3/E4/E6/E7',width,height,{cards:observed.slice(0,9),totals,readsAndToggles:h.calls.length-fromSends,remote})
 }catch(e){
   // A Playwright trace or an assertion with response data can contain
   // private materials. Only report the failed stage and source location.
   const line=e.stack?.match(/v25-1-browser\.mjs:(\d+):/)?.[1]
   throw Error([width,stage,e.name,line,'派发',h.calls.length,'越界请求',remote,'隐私异常',bad].join(' '))
 }finally{await ctx.close();await close()}
}
const browser=await chromium.launch()
try{
 for(const [w,h] of [[1366,850],[390,844]])await exercise(browser,w,h)
}finally{await browser.close()}

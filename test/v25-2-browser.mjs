// Local HTTP, production UI, isolated stores. --before is for the V25.1 checkout only.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {once} from 'node:events'
import {web} from '../server.mjs'
import {current} from './v24-fixture.mjs'
import {service,metrics,read,unsafe} from './v25-0-fixture.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const before=process.argv.includes('--before')
const example=`你在东岸值班，今天还没有下令开渡。

### 渡船
一艘可用，另一艘仍在检修。

### 河面
上游来雾，对岸的灯标看不清。

---

【时间】清晨
【位置】东岸渡口

船夫放下缆绳，等你开口。`
const ready=(page,n)=>page.waitForFunction(count=>!document.querySelector('textarea').disabled&&
 !document.querySelector('.pending')&&document.querySelectorAll('article .reply').length===count,n)
const turn=(page,n)=>page.locator('article[data-turn="'+n+'"] .reply')
const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))
async function local24(){
 const h=current(),server=web(h,{verification:true})
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 return {h,server,url:'http://127.0.0.1:'+server.address().port+'/',close:async()=>{
   const end=once(server,'close')
   server.close()
   server.closeAllConnections()
   await end
   h.close()
 }}
}
async function exercise(browser,width,height,v24=false){
 const phone=width===390,legacy=before||v24
 const {url,h,path,close,server}=v24?await local24():await service({group:'deepseek'})
 const ctx=await browser.newContext({viewport:{width,height},isMobile:phone,hasTouch:phone,serviceWorkers:'block'})
 ctx.setDefaultTimeout(7000)
 let stage='首页',remote=0,bad=false,expected=0
 const audit=s=>{
   if(unsafe(s)||/response_format|DEEPSEEK_API_KEY/.test(s))bad=true
 }
 server.prependListener('request',(req,res)=>{
   if(req.url!=='/api')return
   let data=''
   for(const key of ['write','end']){
     const send=res[key]
     res[key]=function(value,...args){
       data+=value??''
       if(key==='end')audit(data)
       return send.call(this,value,...args)
     }
   }
 })
 ctx.on('console',msg=>audit(msg.text()))
 ctx.on('weberror',()=>{bad=true})
 await ctx.route('**/*',r=>{
   if(r.request().url().startsWith(url))return r.continue()
   remote++
   return r.abort()
 })
 const p=await ctx.newPage()
 const tap=target=>{
   const node=typeof target==='string'?p.locator(target):target
   return phone?node.tap():node.click()
 }
 const layout=async(page=p)=>{
   await settle(page)
   audit(await page.locator('body').innerHTML())
   assert.ok(!bad&&!remote)
   assert.ok(await page.evaluate(()=>{
     const area=document.querySelector('textarea'),rect=area.getBoundingClientRect()
     return !area.disabled&&rect.bottom<=innerHeight+1&&rect.top>=0&&
       document.elementFromPoint(rect.left+8,rect.top+8)===area&&
       document.querySelector('#log').getBoundingClientRect().bottom<=rect.top+1&&
       [document.documentElement,document.body,...document.querySelectorAll('main,#log,article,.reply,details,summary,form')]
         .every(el=>el.scrollWidth<=el.clientWidth+1)
   }))
 }
 const shot=async name=>{
   if(!phone)await p.mouse.click(width-23,120)
   await layout()
   await p.screenshot({path:'.build/v25-2/'+(before?'before':'after')+'/'+width+'-'+name+'.png',animations:'disabled'})
 }
 const send=async(n,input,text,cards,page=p)=>{
   stage='第'+n+'轮'
   assert.equal(h.calls.length,expected)
   h[n===1?'open':'chat']=text
   await page.fill('textarea',input)
   await tap(page.locator('form [type=submit]'))
   await ready(page,n)
   await layout(page)
   expected+=n===1?2:1
   assert.equal(h.calls.length,expected)
   const a=turn(page,n)
   assert.equal(await a.locator('details').count(),cards)
   assert.equal(await a.locator('details[open]').count(),cards)
   if(!v24){
     const row=read(path,d=>d.prepare('SELECT player,reply FROM messages ORDER BY rowid DESC LIMIT 1').get())
     assert.ok(row.reply===text&&row.player===input)
   }
   return a
 }
 const toggle=async(a,i)=>{
   const summary=a.locator('summary').nth(i)
   if(phone)await summary.tap()
   else await summary.press('Enter')
   await settle(p)
 }
 try{
   const response=await p.goto(url)
   await ready(p,0)
   assert.ok(response.headers()['content-security-policy'].includes("default-src 'self'"))
   assert.equal(await p.locator('html[data-section-breaks]').count(),legacy?0:1)
   const a=await send(1,'清晨接手东岸渡口。',example,2)
   stage='分隔线对照'
   assert.equal(await a.locator(':scope > hr').count(),legacy?0:1)
   assert.equal((await a.innerText()).includes('---'),legacy)
   const ending=a.locator('p').filter({hasText:'船夫放下缆绳'})
   assert.ok(await ending.isVisible())
   const outside=async(node,lines)=>{
     assert.ok(await node.evaluate((reply,lines)=>lines.every(text=>{
       const matches=[...reply.querySelectorAll('p')].filter(p=>p.innerText.includes(text))
       return matches.length===1&&matches[0].parentElement===reply&&!!matches[0].getClientRects().length&&
         reply.innerText.split(text).length===2
     }),lines))
   }
   const common=['你在东岸值班，今天还没有下令开渡。','【时间】清晨','【位置】东岸渡口','船夫放下缆绳，等你开口。']
   const verifySample=async node=>{
     assert.deepEqual(await node.evaluate(e=>Array.from(e.children,x=>x.localName)),['p','details','details','hr','p','p'])
     assert.deepEqual(await node.locator('h4').allTextContents(),['渡船','河面'])
     assert.deepEqual(await node.locator('details p').allTextContents(),['一艘可用，另一艘仍在检修。','上游来雾，对岸的灯标看不清。'])
     await outside(node,common)
     assert.ok(!(await node.textContent()).includes('---'))
   }
   if(!legacy)await verifySample(a)
   if(!v24)await shot('open')
   await toggle(a,1)
   assert.equal(await ending.isVisible(),!legacy)
   assert.equal(await a.locator('details[open]').count(),1)
   if(!legacy)await verifySample(a)
   if(!v24)await shot('last')
   await toggle(a,0)
   assert.equal(await ending.isVisible(),!legacy)
   assert.equal(await a.locator('details[open]').count(),0)
   if(!v24)await shot('folded')
   console.log(width,v24?'V24':before?'V25.1':'V25.2','收起后可见',await ending.isVisible(),'派发',h.calls.length)
   assert.equal(h.calls.length,2)
   if(legacy)return
   const id=await p.locator('article').getAttribute('data-world')
   await verifySample(a)
   for(const index of [1,0,1,1]){
     await toggle(a,index)
     await verifySample(a)
   }
   assert.equal(await a.locator('details[open]').count(),2)
   assert.equal(h.calls.length,2)

   const fold=async(node,count,lines)=>{
     stage='逐节收展'
     await outside(node,lines)
     for(const order of [[...Array(count).keys()],[...Array(count).keys()].reverse()]){
       for(const i of order){
         await toggle(node,i)
         await outside(node,lines)
       }
       assert.equal(await node.locator('details[open]').count(),order[0]===0?0:count)
     }
     await layout()
   }
   const dense=example.replaceAll('\n\n','\n').replace('---','  ---  ').replaceAll('\n','\r\n')
   const b=await send(2,'再核对一次。',dense,2)
   assert.equal(await b.locator(':scope > hr').count(),1)
   await fold(b,2,common)
   const columns=['航段','船名','东岸','西岸','早班','午班','晚班','所需人手','水位','码头','缆绳','航灯']
   const table=[columns,columns.map(()=>'---'),columns.map((_,i)=>'记录'+(i+1))].map(row=>'| '+row.join(' | ')+' |').join('\n')
   const withTable='交班人还没到。\n### 航线\n按原航线。\n### 排班\n'+table+'\n---\n天色渐亮。'
   const c=await send(3,'看看排班表。',withTable,2)
   assert.equal(await c.locator('details').last().locator('table').count(),1)
   assert.equal(await c.locator(':scope > hr').count(),1)
   assert.deepEqual(await c.locator('th').allTextContents(),columns)
   assert.ok(!(await c.innerText()).includes('---'))
   const scroll=c.locator('.tableScroll')
   await scroll.evaluate(e=>e.scrollIntoView({block:'center'}))
   assert.ok(await scroll.evaluate(e=>{
     const larger=e.scrollWidth>e.clientWidth
     e.scrollLeft=80
     return larger&&e.scrollLeft>0
   }))
   await fold(c,2,['交班人还没到。','天色渐亮。'])
   const both='清晨。\n### 东岸\n无风。\n### 西岸\n有雾。\n---\n岸边的灯亮了。\n### 木船\n靠岸。\n### 铁船\n未归。\n---\n船夫还在等。'
   const d=await send(4,'两岸的情况如何？',both,4)
   assert.deepEqual(await d.evaluate(e=>Array.from(e.children,x=>x.localName)),
     ['p','details','details','hr','p','details','details','hr','p'])
   assert.deepEqual(await d.locator('details p').allTextContents(),['无风。','有雾。','靠岸。','未归。'])
   await fold(d,4,['清晨。','岸边的灯亮了。','船夫还在等。'])

   const adjacent=await send(5,'复核相邻小节。','### 东岸\n无风。\n---\n### 西岸\n无雨。',2)
   assert.deepEqual(await adjacent.evaluate(e=>Array.from(e.children,x=>x.localName)),['details','hr','details'])
   await fold(adjacent,2,[])
   const negative=[
     ['公共段隔开','### 东岸\n无风。\n---\n天亮了。\n### 西岸\n无雨。',0,1],
     ['单节','### 记录\n尚未开渡。',0,0],
     ['空节','### 交接\n### 值班\n有人。\n### 缺项\n---\n无变更。',0,1],
     ['嵌套标题','## 概况\n清晨。\n### 天色\n下雨了。\n## 后记\n风停了。',0,0],
     ['纯列表','- 绳子\n- 船桨',0,0],
     ['对话','“听到了吗？”\n\n“嗯。”',0,0],
     ['无分隔线','### 晨雾\n看不清。\n### 河岸\n无人。\n\n【时间】早晨\n【位置】东岸',2,0],
     ['表格和引文','### 记录\n人---船。\n> ---\n### 清单\n'+table+'\n尾句。',2,0],
     ['代码围栏','### 记录\n```md\n---\n### 伪标题\n```\n### 说明\n~~~\n---\n~~~\n末句。',2,0],
     ['HTML','### 文稿\n<hr class="sectionBreak">\n### 摘要\n<script>window.executed=1</script>\n<img src="/bad">',2,0],
     ['普通正文','雾散。\n---\n船来。',0,1]
   ]
   let n=5
   for(const [label,reply,cards,lines] of negative){
     const node=await send(++n,'复核'+label+'。',reply,cards)
     stage=label
     assert.equal(await node.locator(':scope > hr').count(),lines)
     assert.equal(await node.locator('script,img,iframe,style,a,details hr').count(),0)
     if(label==='无分隔线'){
       const last=node.locator('details').last()
       assert.ok((await last.innerText()).includes('【位置】东岸'))
       await toggle(node,1)
       assert.ok(!(await node.innerText()).includes('【时间】早晨'))
       await toggle(node,1)
     }
     if(label==='表格和引文'){
       assert.equal(await node.locator('blockquote').innerText(),'---')
       assert.equal(await node.locator('details table').count(),1)
       assert.ok((await node.innerText()).includes('人---船'))
     }
     if(label==='代码围栏'){
       assert.equal(await node.locator('h4').count(),2)
       assert.equal((await node.innerText()).split('---').length,3)
     }
     if(label==='HTML')assert.ok(await node.evaluate(e=>e.innerText.includes('<hr')&&!window.executed))
   }
   const drawer=async()=>{
     if(phone)await tap('#shelf')
     else{await tap('#more');await tap('#worlds')}
     await p.waitForSelector('#tree .folder')
   }
   const goFirst=async(count,title)=>{
     await tap(phone?'#shelf':'#index')
     const entries=p.locator((phone?'#tree':'#chapters')+' .entry')
     await entries.first().waitFor()
     assert.equal(await entries.count(),count)
     assert.equal(await entries.first().locator('span').innerText(),title)
     assert.ok(!(await entries.allInnerTexts()).join('').includes('---'))
     await tap(entries.first())
     await p.waitForFunction(()=>document.querySelector('#review').innerText.includes('第 1 轮'))
     assert.ok(await turn(p,1).evaluate(e=>Math.abs(e.parentElement.getBoundingClientRect().top-
       document.querySelector('#log').getBoundingClientRect().top)<20))
   }
   stage='目录和刷新恢复'
   await goFirst(n,'渡船')
   await verifySample(a)
   await tap('#resume')
   await p.reload()
   await ready(p,n)
   await verifySample(a)
   assert.equal(await a.locator('details[open]').count(),2)
   const other=await ctx.newPage()
   await other.goto(url)
   await ready(other,n)
   await verifySample(turn(other,1))
   const compact=example.replaceAll('\n\n---\n\n','\n---\n')
   await send(++n,'让另一班复核。',compact,2,other)
   await other.close()
   await p.bringToFront()
   await p.reload()
   await ready(p,n)
   await verifySample(turn(p,n))
   await fold(turn(p,n),2,common)
   assert.equal(h.calls.length,expected)
   assert.ok(h.calls.at(-1).body.messages[2].content===example)
   assert.ok(h.calls.at(-1).body.messages[4].content===dense)

   stage='新世界长开场'
   if(phone){await drawer();await tap('#create')}
   else await tap('#new')
   await ready(p,0)
   const notes=Array.from({length:40},(_,j)=>'第'+(j+1)+'号灯标在北堤第'+(j+2)+'段。'+
     (j%2?'值夜人核过灯芯和玻璃罩，换班后可以去库房看登记册。':'退潮时可以沿石阶走到灯座，涨潮后只能从堤顶观察。')+
     '昨夜记录由上一班签字，你能看原件，但无权代签。').join('\n\n')
   const long='你在海湾的北堤看守灯塔。退潮时，堤下的石路能通到鱼市。\n\n'+
     '### 堤岸巡查手册\n'+notes+'\n\n### 值班室的交接\n账册在桌上，铜钥匙仍归值班员保管。\n---\n'+
     '【时间】日出前\n【位置】灯塔下\n\n有人轻轻敲了两下门。'
   assert.ok(long.length>2500)
   const longNode=await send(1,'在海湾接班。',long,2)
   const reachEnd=async()=>{
     await p.locator('#log').evaluate(e=>{e.scrollTop=e.scrollHeight})
     await layout()
     assert.ok(await longNode.locator(':scope > p').last().evaluate(e=>{
       const r=e.getBoundingClientRect(),area=document.querySelector('#log').getBoundingClientRect()
       return r.top>=area.top&&r.bottom<=area.bottom+1&&r.bottom<document.querySelector('textarea').getBoundingClientRect().top
     }))
   }
   stage='长开局、夜间和大字号'
   await reachEnd()
   await tap('#read')
   await p.press('#size','End')
   await tap('#reader [data-paper=dark]')
   await tap(phone?'#done':'#close-reader')
   await reachEnd()
   assert.ok(await longNode.evaluate(e=>document.documentElement.dataset.paper==='dark'&&getComputedStyle(e).fontSize==='26px'))
   await toggle(longNode,1)
   await toggle(longNode,0)
   await outside(longNode,['【时间】日出前','【位置】灯塔下','有人轻轻敲了两下门。'])
   await reachEnd()
   await shot('night')
   await toggle(longNode,0)
   await toggle(longNode,1)
   await reachEnd()
   await p.reload()
   await ready(p,1)
   await reachEnd()
   assert.equal(await longNode.locator('details[open]').count(),2)
   assert.ok(await longNode.evaluate(e=>document.documentElement.dataset.paper==='dark'&&getComputedStyle(e).fontSize==='26px'))
   await send(2,'我问：“是谁？”','“来换班的。”',0)
   assert.ok(h.calls.at(-1).body.messages[2].content===long)
   await goFirst(2,'堤岸巡查手册')
   await tap('#read')
   await p.press('#size','Home')
   for(let i=0;i<3;i++)await p.press('#size','ArrowRight')
   await tap('#reader [data-paper=white]')
   await tap(phone?'#done':'#close-reader')
   await layout()
   assert.ok(await p.locator('#review').isVisible())
   stage='返回第一局，从旧轮接续最新进度'
   await drawer()
   await tap('#tree .folder[data-world="'+id+'"]')
   await tap('#tree .entry[data-world="'+id+'"][data-turn="1"]')
   await ready(p,n)
   await verifySample(a)
   assert.ok(await p.locator('article').first().getAttribute('data-world')===id)
   await send(++n,'岸上的船夫还在等吗？','他还在等。',0)
   const last=h.calls.at(-1).body.messages
   assert.ok(last.at(-2).content===compact&&!last.some(m=>m.content===long))
   const logs=metrics(path)
   audit(JSON.stringify(logs))
   assert.ok(!bad&&!remote&&logs.every(m=>m.source==='controlled'&&m.dispatched&&m.status==='ok'))
   assert.equal(h.calls.length,expected)
   assert.equal(logs.length,expected)
   const totals=['director','open','chat','compress'].map(k=>logs.filter(m=>m.kind===k).length)
   assert.deepEqual(totals,[2,2,n,0])
   console.log('通过 E5–E8',width,height,{turns:n+2,long:long.length,totals,reading:h.calls.length-expected,remote})

 }catch(e){
   const line=e.stack?.match(/v25-2-browser\.mjs:(\d+):/)?.[1]
   throw Error([width,stage,e.name,line,'派发',h.calls.length,'越界',remote,'隐私异常',bad].join(' '))
 }finally{await ctx.close();await close()}
}
const browser=await chromium.launch()
try{
 for(const [w,h] of [[1366,850],[390,844]]){
   await exercise(browser,w,h)
   if(!before)await exercise(browser,w,h,true)
 }
}finally{await browser.close()}

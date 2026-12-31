// V24.3 acceptance. Real UI, isolated SQLite, controlled model transport only.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {web} from '../server.mjs'
import {current,file,summary,read} from './v24-fixture.mjs'

const brief='我在群岛最北端的观测站值班。先看看今晨的海况和交接记录。'
export const opening=[
 '# 风停在天亮之前',
 '清晨六点，海面只剩一道道很浅的褶皱。你推开值班室的窗，盐雾已经散去，北边三座小岛的轮廓从灰蓝色的水面上浮出来。',
 '长桌上压着一张手写的交接单。纸角有些潮，最后一行墨水还没干透。',
 '## 近岸海况',
 '**东北风，二级。** 外礁仍有长涌，内湾水面平稳。潮位在缓慢上升，预计八点前后抵达今天的第一次高潮。',
 '## 昨夜记录',
 '凌晨两点，北侧浮标的信号中断了七分钟。恢复后读数平稳，值班员在记录旁画了一个小圈。',
 '## 交班留言',
 '“备用电池放在窗边的铁柜里。巡测船还泊在南码头，船长说等雾完全散了再来电话。”',
 '你抬起头。远处传来一声短促的汽笛，桌上的电台仍然安静。'
].join('\n\n')
const long=[
 '# 外海巡测笔记','- 风向变化\n- 潮位记录\n- 设备巡检','> 时间均按站内时钟记录。',
 '| 观测地点 | 清晨水温 | 近岸潮位 | 风向风力 | 设备读数 | 记录时间 | 核验进展 | 交接意见 |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n| 东侧灯塔 | 15.1 | 1.3 | 二级 | 正常 | 06:15 | 已复查 | 留观 |',
 'z'.repeat(350),
 ...Array.from({length:66},(_,i)=>'记录 '+(i+1)+'。离开港口时，船尾划过一片银灰色的潮水。远处的小岛逐渐清晰，风向也和交班时有了不同。')
].join('\n\n')
const px=(width,height)=>({width,height})
const shot=(p,name)=>p.screenshot({path:'.build/v24-3/'+name+'.png',animations:'disabled'})
const ready=(p,n)=>p.waitForFunction(n=>!document.querySelector('textarea').disabled&&
 (n==null||document.querySelectorAll('.reply').length===n),n)
const value=p=>p.locator('textarea').inputValue()
async function send(p,text){
 await p.fill('textarea',text)
 await p.click('[type=submit]')
}
async function rename(p,text){
 await p.click('#rename')
 await p.fill('#alias',text)
 await p.press('#alias','Enter')
}
async function drawer(p){
 if(p.viewportSize().width<=760)await p.click('#shelf')
 else{await p.click('#more');await p.click('#worlds')}
 await p.waitForSelector('#tree .folder')
}
const folder=id=>'#tree .folder[data-world="'+id+'"]'
const entry=(id,n)=>'#tree .entry[data-world="'+id+'"][data-turn="'+n+'"]'
async function select(p,id,n){
 if(!await p.isVisible(entry(id,n)))await p.click(folder(id))
 await p.click(entry(id,n))
}
async function layout(p){
 const failures=await p.evaluate(()=>{
   const checks=[document.documentElement,document.body,...document.querySelectorAll('main,form,article,.reply,dialog[open],#log,.scroll')]
   const bad=checks.filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>x.id||x.className||x.tagName)
   if(innerWidth<=760){
     for(const b of document.querySelectorAll('button,summary')){
       if(b.getClientRects().length&&(b.offsetWidth<44||b.offsetHeight<44))bad.push(b.id||b.outerHTML.slice(0,38))
     }
   }
   return bad
 })
 assert.deepEqual(failures,[])
}
async function trap(p,dialog){
 assert.equal(await p.locator('dialog[open]').count(),1)
 await p.locator(dialog+' button:visible:enabled').first().focus()
 for(const key of ['Shift+Tab','Tab','Tab']){
   await p.keyboard.press(key)
   assert.ok(await p.locator(dialog).evaluate(d=>d.contains(document.activeElement)))
 }
}
async function settings(p,phone){
 await p.click('#read')
 await trap(p,'#reader')
 const pick=async(k,v)=>{
   const selector='#reader [data-'+k+'="'+v+'"]'
   await p.click(selector)
   assert.equal(await p.getAttribute(selector,'aria-pressed'),'true')
   assert.equal(await p.getAttribute('html','data-'+k),v)
 }
 for(const v of ['song','kai','hei'])await pick('font',v)
 for(const v of ['loose','tight','normal'])await pick('line',v)
 for(const v of ['green','dark','white','rice'])await pick('paper',v)
 await p.press('#size','Home')
 assert.ok(await p.isDisabled('#smaller'))
 assert.equal(await p.textContent('output'),'14')
 await p.press('#size','End')
 assert.ok(await p.isDisabled('#larger'))
 assert.equal(await p.textContent('output'),'26')
 assert.equal(await p.locator('.reply').first().evaluate(e=>getComputedStyle(e).fontSize),'26px')
 await p.press('#size','Home')
 for(let i=0;i<3;i++)await p.click('#larger')
 await p.click('#smaller')
 await p.press('#size','ArrowRight')
 await p.click('#reader .cap',{position:{x:12,y:12}})
 assert.equal(await p.textContent('output'),'17')
 await layout(p)
 await shot(p,phone?'mobile-reader':'desktop-reader')
 await p.keyboard.press('Escape')
 assert.equal(await p.evaluate(()=>document.activeElement.id),'read')
 await p.reload()
 await ready(p,1)
 assert.equal(await p.getAttribute('html','data-paper'),'rice')
 assert.equal(await p.textContent('#rename span'),'潮汐观测站')
 await p.evaluate(()=>localStorage.setItem('qj24.reading','{"font":true,"line":"bad","paper":"bad","size":27}'))
 await p.reload()
 await ready(p,1)
 assert.equal(await p.getAttribute('html','data-paper'),'white')
 assert.equal(await p.textContent('output'),'17')
 await p.evaluate(()=>localStorage.setItem('qj24.reading','bad-json'))
 await p.reload()
 await ready(p,1)
 assert.equal(await p.getAttribute('html','data-font'),'hei')
}
async function swipe(p,x,y,endX,endY=y){
 const session=await p.context().newCDPSession(p)
 const touch=(type,x,y)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]})
 await touch('touchStart',x,y)
 await touch('touchMove',endX,endY)
 await touch('touchEnd')
 await session.detach()
}

export async function ui(browser,leaks){
 const db=file(),h=current(db,{budget:{threshold:.18,keep:1}})
 const server=web(h,{verification:true})
 const errors=[],checks=[],posts=[]
 const counts=()=>read(db,c=>['sessions','messages','calls'].map(t=>c.prepare('select count(*) n from '+t).get().n))
 try{
   server.listen(0,'127.0.0.1')
   await once(server,'listening')
   const base='http://127.0.0.1:'+server.address().port
   const context=phone=>browser.newContext({viewport:phone?px(390,844):px(1366,850),hasTouch:phone,isMobile:phone})
   const open=async ctx=>{
     const p=await ctx.newPage()
     p.setDefaultTimeout(6000)
     p.on('pageerror',e=>errors.push(e.name))
     p.on('dialog',d=>{errors.push('modal');d.dismiss()})
     p.on('console',m=>{if(leaks(m.text()))errors.push('console')})
     await p.route('**/*',route=>{
       const req=route.request()
       if(!req.url().startsWith(base+'/')){errors.push('outside');return route.abort()}
       if(req.method()==='POST'){
         const body=req.postDataJSON()
         posts.push(body)
         if(!['restore','worlds','read','begin','chat'].includes(body.type)){errors.push('api');return route.abort()}
       }
       return route.continue()
     })
     p.on('response',r=>{
       if(r.url()===base+'/api')checks.push(r.text().then(s=>{if(leaks(s))errors.push('response')}).catch(()=>{}))
     })
     await p.goto(base)
     await ready(p)
     return p
   }
   const identity=async ctx=>(await ctx.cookies()).find(c=>c.name.startsWith('qj24_')).value
   const desktop=await context(false),mobile=await context(true)
   const desk=await open(desktop),phone=await open(mobile)
   const aOwner=await identity(desktop),bOwner=await identity(mobile)
   assert.notEqual(aOwner,bOwner)
   const readWorld=(id,owner=aOwner)=>h.act({type:'read',id},undefined,owner)
   const call=(p,data)=>p.evaluate(async data=>{
     const r=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
     return [r.status,await r.json()]
   },data)
   for(const p of [desk,phone]){
     await layout(p)
     assert.ok(!await p.isVisible('#again'))
     assert.ok(await p.isDisabled('[type=submit]'))
   }
   await shot(desk,'desktop-home')
   await shot(phone,'mobile-home')
   await phone.click('#shelf')
   await phone.getByText('暂无世界').waitFor()
   await phone.click('#close-drawer')
   assert.deepEqual(await phone.locator('#topics button').allTextContents(),['历史','修仙','奇幻','星际','都市','武侠','影视','动漫'])
   const fills=new Set()
   for(const button of await phone.locator('#topics button').all()){
     await button.click()
     fills.add(await value(phone))
   }
   assert.equal(fills.size,8)
   await phone.click('#random')
   assert.ok(fills.has(await value(phone)))
   await phone.fill('textarea','保留我写的开头')
   await phone.click('#random')
   assert.equal(await value(phone),'保留我写的开头')
   assert.match(await phone.textContent('#status'),/清空/)
   await phone.click('#clear')
   await phone.click('#toggle')
   assert.ok(!await phone.isVisible('#topics'))
   await phone.click('#toggle')
   await phone.fill('textarea','   \n ')
   assert.ok(await phone.isDisabled('[type=submit]'))
   await phone.press('textarea','Enter')
   assert.ok((await value(phone)).endsWith('\n'))
   assert.deepEqual(counts(),[0,0,0])
   assert.ok(posts.every(b=>['restore','worlds'].includes(b.type)))

   h.open=opening
   await desk.fill('textarea','   '+brief)
   await desk.press('textarea','Shift+Enter')
   await desk.keyboard.insertText('  暂时不出海。  ')
   await desk.dispatchEvent('textarea','keydown',{key:'Enter',isComposing:true})
   assert.equal(h.calls.length,0)
   const original=await value(desk)
   await desk.press('textarea','Enter')
   await ready(desk,1)
   assert.equal(posts.find(b=>b.type==='begin').id,null)
   assert.equal(await desk.textContent('.player'),original)
   await send(phone,brief)
   await ready(phone,1)
   const a=await h.restore(aOwner),m=await h.restore(bOwner)
   assert.deepEqual(counts(),[2,2,4])
   for(const p of [desk,phone]){
     assert.equal(await p.locator('details[open]').count(),3)
     await p.locator('summary').first().click()
     assert.equal(await p.locator('details[open]').count(),2)
     await rename(p,'潮汐观测站')
     await p.click('#rename')
     await p.fill('#alias','不保存')
     await p.dispatchEvent('#alias','keydown',{key:'Enter',isComposing:true})
     assert.ok(await p.isVisible('#alias'))
     await p.press('#alias','Escape')
     assert.equal(await p.textContent('#rename span'),'潮汐观测站')
     await p.fill('textarea','先听听电台里有没有回音。')
     await p.mouse.move(12,218)
     await layout(p)
     await shot(p,p===desk?'desktop-story':'mobile-story')
     await settings(p,p===phone)
   }
   const col=await desk.evaluate(()=>['article','form'].map(s=>{
     const {x,width}=document.querySelector(s).getBoundingClientRect()
     return [x,width]
   }))
   assert.deepEqual(col[0],col[1])
   assert.equal(col[0][1],740)
   await desk.click('#rename')
   await desk.fill('#alias','长'.repeat(50))
   await desk.press('#alias','Tab')
   assert.equal(await desk.textContent('#rename span'),'长'.repeat(36))
   await rename(desk,'')
   assert.equal(await desk.textContent('#rename span'),original.trim().slice(0,14))
   await rename(desk,'潮汐观测站')
   await desk.click('#read')
   await desk.click('[data-paper=rice]')
   await desk.mouse.click(400,400)
   assert.ok(!await desk.isVisible('#reader'))
   await desk.click('#night')
   assert.equal(await desk.getAttribute('html','data-paper'),'dark')
   await desk.click('#night')
   assert.equal(await desk.getAttribute('html','data-paper'),'rice')
   await desk.click('#fold')
   assert.ok(!await desk.isVisible('#rail'))
   await desk.click('#fold')
   await desk.fill('textarea','桌面草稿')
   await desk.click('#more')
   await desk.click('#focus')
   assert.ok(!await desk.isVisible('form')&&!await desk.isVisible('#rail'))
   await shot(desk,'desktop-focus')
   await desk.click('#read')
   await desk.keyboard.press('Escape')
   assert.ok(await desk.isVisible('#exit'))
   await desk.keyboard.press('Escape')
   assert.equal(await value(desk),'桌面草稿')
   await desk.click('#home')
   await desk.fill('textarea','新局草稿')
   await desk.click('#story')
   await ready(desk,1)
   assert.equal(await value(desk),'桌面草稿')
   await desk.click('#back')
   assert.equal(await value(desk),'新局草稿')
   await phone.fill('textarea','海岛草稿')
   await drawer(phone)
   await phone.click('#create')
   assert.equal(await value(phone),'')
   await phone.click('#again')
   await ready(phone,1)
   assert.equal(await value(phone),'海岛草稿')
   assert.deepEqual(counts(),[2,2,4])
   console.log('D1/D2 M1 R1/R3 双端开局、灵感、可编辑标题、阅读、键盘、专注及独立草稿通过，界面操作增加 0 次生成')

   // Same prefix, different IDs. Never transfer an ID, revision or ticket into a new world.
   h.open='在南港，纸船顺流漂向湾口。'
   await send(desk,original)
   await ready(desk,1)
   const create=posts.filter(b=>b.type==='begin').at(-1)
   assert.deepEqual(Object.keys(create).sort(),['brief','ticket','type'])
   const b=await h.restore(aOwner)
   assert.notEqual(b.id,a.id)
   const [,list]=await call(desk,{type:'worlds'})
   assert.equal(list.items[0].label,list.items[1].label)
   assert.deepEqual(list.items.map(i=>i.id),[b.id,a.id])
   assert.equal((await call(phone,{type:'worlds'}))[1].items.length,1)
   for(const body of [{type:'read',id:a.id},{type:'restore',id:a.id},{type:'restore',ticket:create.ticket},{type:'restore',id:'forged'}]){
     const [code,response]=await call(phone,body)
     assert.ok(code===409&&!JSON.stringify(response).includes('南港'))
   }
   await desk.fill('textarea','南港草稿')
   await drawer(desk)
   await select(desk,a.id,1)
   await ready(desk,1)
   assert.equal(await value(desk),'桌面草稿')
   const restored=Promise.withResolvers()
   const hold=async route=>{
     await restored.promise
     await route.fallback()
   }
   await desk.route('**/api',hold)
   await desk.reload()
   await desk.getByText('正在接上对话…').waitFor()
   assert.ok(await desk.isDisabled('textarea')&&!await desk.isVisible('form'))
   restored.resolve()
   await ready(desk,1)
   await desk.unroute('**/api',hold)
   assert.equal(await desk.getAttribute('article','data-world'),a.id)
   assert.equal(await desk.textContent('#rename span'),'潮汐观测站')

   // Seed 30 turns through the same library. The first user message and
   // opening remain readable but must not come back as retrieved context.
   h.compress=summary('SECRET_SNAPSHOT')
   let progress=a
   const before=h.calls.length
   for(let i=2;i<=30;i++){
     h.chat=i===2?long:i===4?'# 海鸟归航\n\n岸边的海鸟飞回了巢。':'今晨海面平静。'
     progress=await h.send(progress,'第 '+i+' 次测量',aOwner)
   }
   await desk.reload()
   await ready(desk,30)
   await desk.click('#index')
   await trap(desk,'#directory')
   assert.equal(await desk.locator('#chapters button').count(),30)
   assert.match(await desk.textContent('#chapters [data-turn="4"]'),/海鸟归航/)
   await desk.click('#chapters [data-turn="4"]')
   assert.match(await desk.textContent('#review'),/回看第 4 轮/)
   assert.ok(Math.abs((await desk.locator('article[data-turn="4"]').boundingBox()).y-69)<3)
   await desk.click('#more')
   await desk.click('#first')
   assert.ok((await desk.locator('article').first().boundingBox()).y>=57)
   await desk.click('#more')
   await desk.click('#end')
   assert.ok(!await desk.isVisible('#review'))
   await desk.click('#index')
   await desk.click('#chapters [data-turn="4"]')
   await desk.fill('textarea','检查草稿')
   await desk.click('#home')
   await desk.click('#story')
   await ready(desk,30)
   assert.equal(await value(desk),'检查草稿')
   assert.match(await desk.textContent('#review'),/第 4 轮/)
   const originalRows=progress.turns
   h.chat='海风刚刚转向。'
   await send(desk,'从现在继续。')
   await ready(desk,31)
   const sent=posts.filter(b=>b.type==='chat').at(-1)
   assert.equal(sent.rev,30)
   assert.equal(sent.id,a.id)
   const at31=await readWorld(a.id)
   assert.deepEqual(at31.turns.slice(0,30),originalRows)
   assert.deepEqual(await readWorld(b.id),b)
   const k=h.calls.slice(before).filter(c=>c.kind==='compress').length
   assert.ok(k>0)
   assert.equal(h.calls.length-before,30+k)
   const messages=JSON.stringify(h.calls.at(-1).request.messages)
   assert.ok(messages.includes('SECRET_SNAPSHOT')&&!/潮汐观测站|风停在天亮之前|历史原文节选|检查草稿/.test(messages))
   console.log('S1/S2/S5/S6 同名世界、旧轮定位、30→31、完整原文与压缩隔离通过。单局开局 2、续聊 30、压缩',k,'合计',32+k)

   // Ignore a delayed read after a later selection. Intercept after both
   // folders are populated to delay just the row action, not the preview.
   await drawer(desk)
   await desk.click(folder(b.id))
   await desk.waitForSelector(entry(b.id,1))
   const slow=Promise.withResolvers(),started=Promise.withResolvers(),returned=Promise.withResolvers()
   const delay=async route=>{
     const q=route.request().postDataJSON()
     if(q.type!=='read'||q.id!==a.id)return route.fallback()
     const res=await route.fetch()
     started.resolve()
     await slow.promise
     await route.fulfill({response:res})
     returned.resolve()
   }
   await desk.route('**/api',delay)
   await select(desk,a.id,4)
   await started.promise
   await select(desk,b.id,1)
   await ready(desk,1)
   slow.resolve()
   await returned.promise
   await desk.unroute('**/api',delay)
   assert.equal(await desk.getAttribute('article','data-world'),b.id)
   assert.equal(await desk.textContent('.reply'),b.turns[0].reply)
   assert.ok(!await desk.isVisible('#review'))

   // Mobile drawer reads, retry and touch. Only actual row selection changes worlds.
   const other=await h.begin('海岸灯塔的守望者',bOwner)
   h.chat='# 南港的来信\n\n等船靠岸。'
   await h.send(other,'看看来信',bOwner)
   await h.send(m,'看看外海',bOwner)
   await phone.reload()
   await ready(phone,2)
   await phone.fill('textarea','留在本站')
   const noWrites=counts()
   const outage=async route=>{
     if(route.request().postDataJSON().type==='worlds')return route.abort()
     await route.fallback()
   }
   await phone.route('**/api',outage)
   await phone.click('#shelf')
   await phone.getByText(/列表读取失败/).waitFor()
   await phone.unroute('**/api',outage)
   await phone.getByText(/列表读取失败/).click()
   await phone.waitForSelector(folder(m.id))
   await phone.click(folder(other.id))
   await phone.waitForSelector(entry(other.id,2))
   assert.equal(await value(phone),'留在本站')
   assert.match(await phone.textContent('#tree [aria-current]'),/南港的来信/)
   await layout(phone)
   await shot(phone,'mobile-drawer')
   await phone.mouse.click(376,187)
   assert.ok(!await phone.isVisible('#drawer'))
   await swipe(phone,22,205,180)
   await phone.waitForSelector('#drawer[open]')
   await swipe(phone,200,210,45)
   await phone.waitForSelector('#drawer',{state:'hidden'})
   await drawer(phone)
   await phone.click('#settings')
   await trap(phone,'#reader')
   await phone.click('#done')
   assert.equal(await phone.evaluate(()=>document.activeElement.id),'shelf')
   await drawer(phone)
   await select(phone,other.id,1)
   await ready(phone,2)
   assert.match(await phone.textContent('#review'),/第 1 轮/)
   assert.equal(await value(phone),'')
   assert.equal(await phone.getAttribute('article:first-child','data-world'),other.id)
   await phone.fill('textarea','留在灯塔')
   await drawer(phone)
   await select(phone,m.id,1)
   await ready(phone,2)
   assert.equal(await value(phone),'留在本站')
   await phone.click('#resume')
   assert.deepEqual(counts(),noWrites)
   console.log('M2/S2 抽屉、两世界、侧滑、遮罩、阅读互斥、列表断网重试和读档乱序通过')

   // Viewport resizing (not a system keyboard). Check both sides of the
   // breakpoint without a reload or a change to touch Enter behavior.
   const paste='一段文字\n'.repeat(9)+'X'.repeat(2000)
   await phone.fill('textarea',paste)
   await phone.press('textarea','ControlOrMeta+End')
   const postsBefore=posts.length
   for(const size of [px(320,568),px(320,276),px(760,345),px(761,345),px(844,390),px(760,310),px(390,844)]){
     await phone.setViewportSize(size)
     await phone.waitForFunction(w=>innerWidth===w&&document.querySelector('#app').clientHeight===Math.round(visualViewport.height),size.width)
     await layout(phone)
     assert.equal(await value(phone),paste)
     const box=await phone.locator('form').boundingBox(),key=await phone.locator('[type=submit]').boundingBox()
     assert.ok(box.height<=(size.width>760?126:116)&&key.y+key.height<=size.height&&key.y>=0)
     assert.ok(await phone.isVisible(size.width>760?'#rail':'#shelf'))
     assert.ok(await phone.locator('textarea').evaluate(e=>e.scrollTop+e.clientHeight>=e.scrollHeight-1))
   }
   assert.equal(posts.length,postsBefore)
   await phone.fill('textarea','请列出巡测记录。')
   h.chat=long
   await phone.click('[type=submit]')
   await ready(phone,3)
   await phone.reload()
   await ready(phone,3)
   assert.ok(Math.abs((await phone.locator('article').last().boundingBox()).y-62)<3)
   assert.ok(await phone.isVisible('#latest'))
   const paragraph='article:last-child .reply > p:nth-last-of-type(37)'
   await phone.locator(paragraph).evaluate(p=>p.scrollIntoView({block:'start'}))
   const aligned=async (p,sel=paragraph)=>{
     await p.waitForFunction(sel=>{
       const log=document.querySelector('#log').getBoundingClientRect()
       const r=document.querySelector(sel).getBoundingClientRect()
       return r.bottom>log.top&&r.top<log.bottom
     },sel,{timeout:2000})
   }
   await phone.click('#read')
   await phone.press('#size','End')
   await phone.click('[data-font=song]')
   await phone.click('[data-line=loose]')
   await phone.click('[data-paper=dark]')
   await phone.click('#done')
   await aligned(phone)
   await phone.setViewportSize(px(320,568))
   await aligned(phone)
   await layout(phone)
   assert.ok(await phone.locator('.tableScroll').evaluate(t=>t.scrollWidth>t.clientWidth))
   assert.ok(await phone.locator(paragraph).evaluate(node=>{
     const selection=getSelection()
     selection.selectAllChildren(node)
     const copied=selection.toString()
     selection.removeAllRanges()
     return copied===node.textContent
   }))
   await phone.locator('.tableScroll').evaluate(t=>{t.scrollLeft=90;t.scrollIntoView({block:'center'})})
   assert.ok(await phone.locator('.tableScroll').evaluate(t=>t.scrollLeft>0))
   await phone.click('#read')
   assert.ok(await phone.locator('#reader').evaluate(e=>getComputedStyle(e).backgroundColor!=='rgb(255, 255, 255)'))
   await layout(phone)
   await phone.click('#done')
   await phone.locator('article').last().evaluate(e=>e.scrollIntoView({block:'start'}))
   await shot(phone,'mobile-large')
   await phone.click('#latest')
   await phone.waitForSelector('#latest',{state:'hidden'})
   await phone.click('#read')
   await phone.press('#size','Home')
   await phone.click('[data-line=normal]')
   await phone.click('#done')
   const gate=Promise.withResolvers()
   h.chat=()=>gate.promise
   const at=h.calls.length
   await send(phone,'继续观测。')
   await phone.waitForSelector('#status.waiting')
   assert.ok(await phone.isDisabled('#shelf')&&await phone.isDisabled('[type=submit]'))
   await phone.evaluate(()=>document.querySelector('form').requestSubmit())
   await phone.click('#read')
   await phone.click('[data-paper=green]')
   await phone.click('#done')
   const middle='article[data-turn="3"] .reply > p:nth-last-of-type(37)'
   await phone.locator(middle).evaluate(p=>p.scrollIntoView({block:'start'}))
   await phone.waitForFunction(()=>document.querySelector('#latest').offsetWidth>0)
   gate.resolve('记录已完成。')
   await ready(phone,4)
   await aligned(phone,middle)
   assert.equal(h.calls.slice(at).filter(c=>c.kind==='chat').length,1)
   await phone.click('#latest')
   await phone.waitForSelector('#latest',{state:'hidden'})
   assert.equal(await phone.locator('.pending').count(),0)
   console.log('M3/R2 320、390、760↔761、横屏和 276 高度，26 px 宽表、长串、段落保持、异步返回及防双发通过')

   // Stale tab: advancing B must never send the old input to A or begin.
   const second=await open(desktop)
   assert.equal(await second.locator('article').first().getAttribute('data-world'),a.id)
   await drawer(second)
   await select(second,b.id,1)
   await ready(second,1)
   h.chat='只有一条。'
   await send(second,'另一标签页先发。')
   await ready(second,2)
   const prior=h.calls.length
   await send(desk,'我的旧页输入')
   await desk.waitForSelector('#status.error')
   await ready(desk,2)
   assert.equal(await value(desk),'我的旧页输入')
   assert.equal(h.calls.length,prior)
   assert.equal(await desk.locator('article').last().getAttribute('data-world'),b.id)
   assert.equal((await readWorld(a.id)).rev,31)
   await desk.click('[type=submit]')
   await ready(desk,3)
   assert.equal(h.calls.length,prior+1)
   // On a lost response a different world becomes the newest before lookup.
   const lose=async route=>{
     if(route.request().postDataJSON().type!=='chat')return route.fallback()
     await route.fetch()
     await h.send(at31,'别处有新进展。',aOwner)
     await route.abort()
   }
   await desk.route('**/api',lose)
   await send(desk,'应只出现一次。')
   await ready(desk,4)
   await desk.unroute('**/api',lose)
   assert.equal((await h.restore(aOwner)).id,a.id)
   assert.equal((await readWorld(b.id)).rev,4)
   assert.equal(await desk.getByText('应只出现一次。',{exact:true}).count(),1)
   assert.equal(await desk.locator('article').last().getAttribute('data-world'),b.id)
   assert.equal(await value(desk),'')
   // Non-latest failure and editing switch tickets. No automatic dispatch.
   h.chat={partial:true}
   await send(desk,'原样重试。')
   await desk.waitForSelector('#status.error')
   const ticket=posts.filter(b=>b.type==='chat').at(-1).ticket
   const failedAt=h.calls.length
   await desk.reload()
   await ready(desk,4)
   assert.equal(await value(desk),'原样重试。')
   assert.equal(h.calls.length,failedAt)
   await desk.click('[type=submit]')
   await desk.waitForFunction(()=>!document.querySelector('textarea').disabled&&document.querySelector('#status.error'))
   assert.equal(posts.filter(b=>b.type==='chat').at(-1).ticket,ticket)
   h.chat='<img src="https://invalid.invalid/"><script>throw 1</script>'
   await send(desk,'编辑后重发。')
   await ready(desk,5)
   assert.notEqual(posts.filter(b=>b.type==='chat').at(-1).ticket,ticket)
   assert.equal(await desk.locator('#log img,#log script').count(),0)
   assert.match(await desk.locator('.reply').last().textContent(),/<img/)
   // A forged ID and an unknown ticket must terminate lookup, even with another successful world.
   await second.evaluate(()=>sessionStorage.setItem('qj24.target',JSON.stringify({id:'missing'})))
   await second.reload()
   await second.waitForSelector('#status.error')
   assert.equal(await second.locator('article').count(),0)
   assert.equal(await second.evaluate(()=>sessionStorage.getItem('qj24.target')),null)
   await second.evaluate(()=>sessionStorage.setItem('qj24.target',JSON.stringify({ticket:'missing',type:'begin'})))
   await second.reload()
   await second.waitForSelector('#status.error')
   assert.equal(await second.locator('article').count(),0)
   await second.close()
   const reject=async route=>route.request().postDataJSON().type==='chat'?route.abort():route.fallback()
   await desk.route('**/api',reject)
   await send(desk,'网络未送达。')
   await desk.waitForSelector('#status.error')
   await ready(desk,5)
   await desk.unroute('**/api',reject)
   assert.equal(await value(desk),'网络未送达。')
   // Zero-turn recovery via the folder after another world becomes latest.
   await desk.click('#new')
   h.open={partial:true}
   await send(desk,'保留未完成的输入。')
   await desk.waitForSelector('#status.error')
   const openingJob=posts.filter(b=>b.type==='begin').at(-1)
   const incomplete=await h.restore(aOwner)
   assert.equal(incomplete.rev,0)
   await drawer(desk)
   await select(desk,b.id,1)
   await ready(desk,5)
   await drawer(desk)
   await desk.click(folder(incomplete.id))
   await desk.getByText('恢复未完成开局').click()
   await ready(desk,0)
   assert.equal(await value(desk),openingJob.brief)
   h.open='现在可以继续。'
   const retry=h.calls.length
   await desk.click('[type=submit]')
   await ready(desk,1)
   assert.deepEqual(h.calls.slice(retry).map(c=>c.kind),['open'])
   assert.equal(posts.filter(b=>b.type==='begin').at(-1).ticket,openingJob.ticket)
   for(const p of [desk,phone]){
     const storage=await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))
     assert.ok(!leaks(storage)&&!/我在群岛|保留未完成|风停在天亮之前|网络未送达|巡测记录|留在本站/.test(storage))
     assert.ok(!leaks(await p.textContent('body')))
     assert.equal(await p.evaluate(()=>document.cookie),'')
   }
   const blocked=await context(false)
   await blocked.addInitScript(()=>{
     for(const k of ['localStorage','sessionStorage'])Object.defineProperty(window,k,{get(){throw Error('blocked')}})
   })
   const offline=await open(blocked)
   await send(offline,'关闭浏览器存储')
   await ready(offline,1)
   await rename(offline,'内存中的名字')
   await offline.click('#night')
   assert.equal(await offline.textContent('#rename span'),'内存中的名字')
   await blocked.close()
   await Promise.all(checks)
   assert.deepEqual(errors,[])
   console.log('S3/S4 跨身份与伪造请求、阻止存储、冲突保留、跨局丢包、手动重试、未完成开局恢复和隐私检查通过')
   await desktop.close()
   await mobile.close()
 }finally{server.closeAllConnections();server.close();h.close()}
}

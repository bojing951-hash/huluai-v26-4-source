// Real Chromium + the V24 HTTP handler. Every case starts with a fresh
// identity and database. Never print a request, cookie, or stored ticket.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {web} from '../server.mjs'
import {opening as cardSample} from './v24-3-browser.mjs'
import {current,file,read} from './v24-fixture.mjs'

const brief='  我是守林站的新值班员。\n先读昨夜的记录。  '
const opening='# 雨后的林道\n\n一阵细雨刚停。窗外，湿漉漉的松枝在风里轻轻摇动。\n\n桌上有一张交班记录，最后一行写着清晨的水位。'
const ready=(p,n)=>p.waitForFunction(n=>!document.querySelector('textarea').disabled&&
 document.querySelectorAll('.reply').length===n,n)
const target=p=>p.evaluate(()=>JSON.parse(sessionStorage.getItem('qj24.target')))
const setTarget=(p,t)=>p.evaluate(t=>sessionStorage.setItem('qj24.target',JSON.stringify(t)),t)
const keys=value=>Object.keys(value).sort().join(',')
const send=async(p,text=brief)=>{
 await p.fill('textarea',text)
 await p.click('form [type=submit]')
}
const frame=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))))
const shot=(p,name)=>p.screenshot({path:'.build/v24-4/'+(p.viewportSize().width>760?'desktop':'mobile')+'-'+name+'.png'})
const turnText=i=>'观测记录 '+i+'。林间的云层渐渐散开，远处可以看到浅蓝色的山脊。'
const article=n=>'#log article[data-turn="'+n+'"]'
const row=n=>'.entry[data-turn="'+n+'"]'

export async function fixture(browser,leaks,phone,check){
 const db=file(),h=current(db)
 h.open=opening
 const server=web(h,{verification:true})
 const context=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1366,height:850},isMobile:phone,hasTouch:phone})
 const posts=[],checks=[],issues=[],releases=[]
 try{
   server.listen(0,'127.0.0.1')
   await once(server,'listening')
   const base='http://127.0.0.1:'+server.address().port
   const p=await context.newPage()
   p.setDefaultTimeout(6500)
   const byType=type=>posts.filter(b=>b.type===type)
   const audit=s=>{if(leaks(s))issues.push('privacy')}
   p.on('pageerror',()=>issues.push('pageerror'))
   p.on('console',msg=>audit(msg.text()))
   // Navigation can cancel a stream after the first phase. Its response
   // body may never resolve in Playwright. Audit every outbound write (also
   // on interrupted streams), plus the complete bodies of finished requests.
   server.prependListener('request',(req,res)=>{
     if(req.url!=='/api')return
     for(const key of ['write','end']){
       const original=res[key]
       res[key]=function(chunk,...args){
         if(chunk!=null)audit(String(chunk))
         return original.call(this,chunk,...args)
       }
     }
   })
   p.on('requestfinished',req=>{
     if(req.url()===base+'/api')checks.push(req.response().then(r=>r.text()).then(audit).catch(()=>{}))
   })
   await p.route('**/*',route=>{
     if(!route.request().url().startsWith(base+'/')){
       issues.push('external')
       return route.abort()
     }
     return route.continue()
   })
   p.on('request',r=>{
     if(r.method()!=='POST')return
     const b=r.postDataJSON()
     if(!['restore','read','worlds','begin','chat'].includes(b.type))issues.push('unexpected')
     posts.push(b)
   })
   await p.goto(base)
   await ready(p,0)
   const owner=(await context.cookies()).find(c=>c.name.startsWith('qj24_')).value
   const counts=()=>read(db,c=>['sessions','messages','requests','calls'].map(name=>c.prepare('select count(*) n from '+name).get().n))
   const load=id=>h.act({type:'read',id},undefined,owner)
   const kinds=()=>h.calls.map(c=>c.kind).join(',')
   function pause(kind,answer){
     const start=Promise.withResolvers(),gate=Promise.withResolvers()
     h[kind]=()=>{start.resolve();return gate.promise}
     const release=()=>gate.resolve(answer)
     releases.push(release)
     return {started:start.promise,release}
   }
   await check({p,h,phone,owner,load,counts,kinds,posts,byType,pause,db,server})
   await Promise.all(checks)
   audit(await p.textContent('body'))
   audit(await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage])))
   assert.deepEqual(issues,[])
 }finally{
   for(const release of releases)release()
   await context.close()
   server.closeAllConnections()
   server.close()
   h.close()
 }
}

function firstCheck(byType){
 const [first]=byType('begin')
 assert.equal(first.id,null)
 assert.equal(first.brief,brief)
 assert.equal(byType('begin').length,1)
 const query=byType('restore')[1]
 assert.ok(query.ticket===first.ticket)
 assert.equal(keys(query),'ticket,type')
}
async function completed({p,h,owner,byType,counts,kinds}){
 await ready(p,1)
 const s=await h.restore(owner)
 assert.deepEqual(counts(),[1,1,1,2])
 assert.equal(kinds(),'director,open')
 assert.equal(s.rev,1)
 assert.equal(await p.locator('.pending,#status.error').count(),0)
 assert.equal(await p.locator('.player').count(),1)
 assert.equal(await p.textContent('.player'),brief)
 assert.equal(await p.getAttribute('article','data-world'),s.id)
 assert.equal(await p.textContent('.reply h2'),'雨后的林道')
 const marker=await target(p)
 assert.ok(keys(marker)==='id'&&marker.id===s.id)
 assert.equal(byType('begin').length,1)
 assert.equal(byType('chat').length,0)
 return s
}
async function firstRefresh(f,legacy=false){
 const {p,h,owner,byType,pause}=f
 const gate=pause('open',opening)
 await send(p)
 await gate.started
 const before=await target(p)
 const s=await h.restore(owner)
 assert.equal(s.pending.state,'busy')
 if(legacy)await setTarget(p,{type:'begin',id:null,ticket:before.ticket})
 for(let i=0;i<2;i++){
   const response=p.waitForResponse(r=>r.url().endsWith('/api')&&r.request().postDataJSON().type==='restore')
   await p.reload()
   const code=(await response).status()
   await p.waitForSelector('#status.waiting,#status.error')
   if(i===0){
     console.log('  首次刷新核对',code,keys(byType('restore')[1]),await p.isVisible('#status.waiting')?'等待':'错误')
     firstCheck(byType)
     assert.equal(keys(before),'ticket,type')
   }
   assert.equal(code,200)
   assert.ok(await p.isVisible('#status.waiting'))
   for(const sel of ['textarea','form [type=submit]','#home','#shelf','#create'])assert.ok(await p.isDisabled(sel))
   assert.equal(await p.locator('.pending').count(),1)
   const current=await target(p)
   assert.ok(keys(current)==='id,ticket,type'&&current.id===s.id&&current.ticket===before.ticket)
 }
 gate.release()
 const saved=await completed(f)
 assert.ok(saved.id===s.id)
 assert.ok(byType('restore').slice(2).every(q=>q.id===s.id&&q.ticket===before.ticket))
 if(!legacy)await shot(p,'recovered')
}
async function firstLoss(f){
 const {p,byType,counts}=f
 await p.route('**/api',async route=>{
   if(route.request().postDataJSON().type!=='begin')return route.fallback()
   await route.fetch()
   assert.deepEqual(counts(),[1,1,1,2])
   await route.abort()
 })
 const response=p.waitForResponse(r=>r.url().endsWith('/api')&&r.request().postDataJSON().type==='restore')
 await send(p)
 const code=(await response).status()
 await p.waitForSelector('.reply,#status.error')
 console.log('  落库后丢包核对',code,keys(byType('restore')[1]),'完成轮数',counts()[1],'可见轮数',await p.locator('.reply').count())
 firstCheck(byType)
 assert.equal(code,200)
 const s=await completed(f)
 await p.reload()
 await completed(f)
 const final=byType('restore').at(-1)
 assert.ok(keys(final)==='id,type'&&final.id===s.id)
}

const long=Array.from({length:27},(_,i)=>'林区小记 '+(i+1)+'。小路沿溪流转了个弯，昨夜的风把松针吹进了水里。风向和水位都记在当日的表格上。').join('\n\n')
async function seed({h,p,owner},end=30,lastLong=false){
 h.open='海边的灯塔。'
 const b=await h.begin('另一局，灯塔',owner)
 h.open='林业站的第一天。'
 let a=await h.begin('森林观测站',owner)
 for(let i=2;i<=end;i++){
   h.chat=i===12||lastLong&&i===end?long:turnText(i)
   a=await h.send(a,'查看第 '+i+' 次记录。',owner)
 }
 await p.reload()
 await ready(p,end)
 assert.ok((await p.getAttribute('article:first-child','data-world'))===a.id)
 return {a,b}
}
async function view(p){
 return p.evaluate(()=>{
   const log=document.querySelector('#log'),top=log.getBoundingClientRect().top
   const first=[...log.querySelectorAll('article:not(.pending)')].find(a=>a.getBoundingClientRect().bottom>top)
   return {top:Number(first?.dataset.turn),offset:log.scrollTop,remain:log.scrollHeight-log.clientHeight-log.scrollTop,
     highlighted:document.querySelector('#review').hidden?0:Number(document.querySelector('#review span').textContent.match(/\d+/)[0]),
     arrow:!document.querySelector('#latest').hidden}
 })
}
// Real compositor gestures. No synthetic scroll events or scrollTop writes.
async function manual({p,posts,phone},turn,selector=article(turn)){
 const count=posts.length
 const session=phone?await p.context().newCDPSession(p):null
 try{
   for(let attempt=0;attempt<6;attempt++){
     const box=await p.locator('#log').boundingBox()
     const {remain}=await view(p)
     const delta=turn?(await p.locator(selector).boundingBox()).y-box.y-10:remain
     if(Math.abs(delta)<3)break
     const x=Math.round(box.x+box.width/2),y=Math.round(box.y+box.height/2)
     if(phone){
       await session.send('Input.synthesizeScrollGesture',{x,y,yDistance:-Math.round(delta),gestureSourceType:'touch',speed:15000,preventFling:true})
     }else{
       await p.mouse.move(x,y)
       await p.mouse.wheel(0,Math.round(delta))
     }
     await frame(p)
     if(turn&&(await view(p)).top===turn)break
   }
 }finally{await session?.detach()}
 await frame(p)
 assert.equal(posts.length,count)
 const v=await view(p)
 if(turn)assert.equal(v.top,turn)
 else assert.ok(v.remain<2)
 return v
}
async function list({p,phone},world,expected,choose){
 const root=phone?'#tree':'#chapters'
 await p.click(phone?'#shelf':'#index')
 await p.waitForSelector(root+' .entry')
 const current=p.locator(root+' [aria-current]')
 assert.equal(await current.count(),1)
 assert.ok(await current.getAttribute('data-world')===world.id)
 assert.equal(Number(await current.getAttribute('data-turn')),expected)
 if(choose){
   await p.click(root+' '+row(choose))
   await p.waitForSelector('dialog[open]',{state:'hidden'})
   await ready(p,world.rev)
 }else await p.keyboard.press('Escape')
 await frame(p)
}
async function manualUp(f){
 const {a,b}=await seed(f)
 const v=await manual(f,4)
 console.log('  手动上翻，顶部',v.top,'提示',v.highlighted)
 assert.equal(v.highlighted,4)
 assert.equal(await f.p.textContent('#review span'),'正在回看第 4 轮，发送将接着最新进度')
 await shot(f.p,'review')
 await list(f,a,4)
 await tree(f,a,4)
 await shot(f.p,'tree')
 await f.p.click('#tree .folder[data-world="'+b.id+'"]')
 await f.p.waitForSelector('#tree .entry[data-world="'+b.id+'"]')
 assert.equal(await f.p.locator('#tree [aria-current]').count(),1)
 assert.ok(await f.p.getAttribute('#tree [aria-current]','data-world')===a.id)
 await f.p.keyboard.press('Escape')
}
async function manualDown(f){
 const {a}=await seed(f)
 await list(f,a,30,4)
 const chosen=await view(f.p)
 const middle=await manual(f,8)
 await list(f,a,8)
 const end=await manual(f)
 console.log('  选择后继续滚动，提示',chosen.highlighted,middle.highlighted,end.highlighted,'文末顶部',end.top)
 assert.deepEqual([chosen.highlighted,middle.highlighted,end.highlighted],[4,8,0])
 assert.ok(!end.arrow&&end.top<30)
 await shot(f.p,'latest')
 await list(f,a,30)
}

async function legacySaved(f){
 const {p,h,owner,byType,kinds}=f
 await send(p)
 const a=await completed(f)
 const ticket=byType('begin')[0].ticket
 h.open='第二局的开场。'
 const b=await h.begin('更晚更新的另一局',owner)
 assert.ok((await h.restore(owner)).id===b.id)
 await setTarget(p,{type:'begin',id:null,ticket})
 await p.reload()
 await ready(p,1)
 firstCheck(byType)
 const t=await target(p)
 assert.ok(keys(t)==='id'&&t.id===a.id)
 assert.ok(await p.getAttribute('article','data-world')===a.id)
 assert.equal(await p.textContent('.reply h2'),'雨后的林道')
 assert.equal(kinds(),'director,open,director,open')
}
async function retryOpening(f,edited=false){
 const {p,h,owner,byType,counts,kinds}=f
 h.open={partial:true}
 await send(p)
 await p.waitForSelector('#status.error')
 firstCheck(byType)
 assert.deepEqual(counts(),[1,0,1,2])
 const a=await h.restore(owner)
 assert.ok(a.pending.state==='failed'&&a.rev===0)
 await p.reload()
 await ready(p,0)
 await p.waitForSelector('#status.error')
 assert.equal(await p.inputValue('textarea'),brief)
 assert.equal(byType('begin').length,1)
 assert.equal(kinds(),'director,open')
 h.open=opening
 if(edited)await p.fill('textarea',brief+'再看水位。')
 await p.click('form [type=submit]')
 await ready(p,1)
 const [original,retry]=byType('begin')
 assert.equal(byType('begin').length,2)
 assert.equal(original.ticket!==retry.ticket,edited)
 assert.equal(kinds(),edited?'director,open,director,open':'director,open,open')
 assert.deepEqual(counts(),edited?[2,1,2,4]:[1,1,1,3])
 assert.equal((await h.restore(owner)).id===a.id,!edited)
}
async function undelivered({p,byType,counts}){
 const stop=async route=>route.request().postDataJSON().type==='begin'?route.abort():route.fallback()
 await p.route('**/api',stop)
 await send(p)
 await p.waitForSelector('#status.error')
 firstCheck(byType)
 assert.equal(await p.inputValue('textarea'),brief)
 assert.deepEqual(counts(),[0,0,0,0])
 assert.equal(await target(p),null)
 await p.reload()
 await ready(p,0)
 assert.equal(await p.inputValue('textarea'),'')
 assert.equal(byType('begin').length,1)
 assert.deepEqual(counts(),[0,0,0,0])
}
async function interruptedCheck(f){
 const {p,byType}=f
 let dropped=false
 await p.route('**/api',async route=>{
   const {type}=route.request().postDataJSON()
   if(type==='begin'){
     await route.fetch()
     return route.abort()
   }
   if(type==='restore'&&!dropped){
     dropped=true
     return route.abort()
   }
   await route.fallback()
 })
 await send(p)
 await p.waitForSelector('#status.error')
 assert.ok(await p.isDisabled('textarea'))
 const marker=await target(p)
 assert.ok(keys(marker)==='ticket,type'&&marker.ticket===byType('begin')[0].ticket)
 await completed(f)
 firstCheck(byType)
 const [,lost,found]=byType('restore')
 assert.ok(lost.ticket===found.ticket&&keys(found)==='ticket,type')
}
async function boundaries(f){
 const {p,h,owner,byType,kinds}=f
 await send(p)
 const a=await completed(f)
 await p.click(f.phone?'#shelf':'#new')
 if(f.phone)await p.click('#create')
 h.open='同身份的第二局。'
 await send(p,'另一个观察点。')
 await ready(p,1)
 const b=await h.restore(owner)
 const [original,other]=byType('begin')
 assert.equal(keys(other),'brief,ticket,type')
 assert.ok(a.id!==b.id)
 await send(p,'继续。')
 await ready(p,2)
 const chat=byType('chat')[0]
 assert.ok(chat.id===b.id&&chat.rev===1)
 const foreign=await h.begin('来自隔离身份的另一局','separate')
 const cross=await h.act({type:'chat',id:foreign.id,rev:1,ticket:'foreign_ticket',action:'在另一身份下继续。'},undefined,'separate')
 assert.equal(cross.rev,2)
 const calls=kinds()
 for(const marker of [
   {type:'begin',id:null,ticket:'unknown'}, {type:'begin',ticket:'foreign_ticket'},
   {type:'chat',id:null,ticket:original.ticket}, {type:'begin',id:null,ticket:''},
   {type:'begin'}, {id:foreign.id,ticket:'foreign_ticket'}
 ]){
   const n=byType('restore').length
   await setTarget(p,marker)
   await p.reload()
   await p.waitForSelector('#status.error')
   assert.equal(await p.locator('article').count(),0)
   assert.equal(await target(p),null)
   assert.ok(byType('restore').slice(n).every(q=>'ticket' in q||'id' in q))
 }
 const from=byType('restore').length
 await p.evaluate(()=>sessionStorage.setItem('qj24.target','broken-json'))
 await p.reload()
 await p.waitForSelector('#status.error')
 assert.equal(await target(p),null)
 assert.equal(byType('restore').length,from)
 await setTarget(p,{type:'begin',id:a.id,ticket:other.ticket})
 await p.reload()
 await p.waitForSelector('#status.error')
 await ready(p,1)
 const queries=byType('restore').slice(from)
 assert.ok(queries.length===2&&queries.every(q=>q.id===a.id)&&queries[0].ticket===other.ticket&&!('ticket' in queries[1]))
 assert.ok(await p.getAttribute('article','data-world')===a.id)
 assert.equal(await p.textContent('.reply h2'),'雨后的林道')
 assert.equal(kinds(),calls)
 assert.equal(byType('begin').length,2)
 assert.equal(byType('chat').length,1)
}

async function shortChoice(f,fit=false){
 const {p}=f,{a}=await seed(f,fit?2:30)
 const pick=a.rev-1
 await list(f,a,a.rev,pick)
 const v=await view(p)
 assert.equal(v.highlighted,pick)
 assert.ok(v.remain<2&&!v.arrow)
 if(fit)assert.equal(v.offset,0)
 await list(f,a,pick)
 await p.click('#resume')
 await frame(p)
 assert.equal((await view(p)).highlighted,0)
 await list(f,a,a.rev)
}
async function longEnd(f){
 const {p}=f,{a}=await seed(f,30,true)
 await list(f,a,30,29)
 assert.equal((await view(p)).highlighted,29)
 const start=async()=>{
   await frame(p)
   const v=await view(p)
   assert.ok(v.top===30&&v.highlighted===0&&v.arrow)
   assert.ok(Math.abs((await p.locator(article(30)).boundingBox()).y-(await p.locator('#log').boundingBox()).y-12)<2)
 }
 await p.click('#resume')
 await start()
 if(!f.phone){
   await list(f,a,30,4)
   await p.click('#more')
   await p.click('#end')
   await start()
 }
 await list(f,a,30,29)
 await p.click('#latest')
 await frame(p)
 const v=await view(p)
 assert.ok(v.remain<2&&!v.arrow&&!v.highlighted)
 await list(f,a,30)
}
async function continueFromHistory(f){
 const {p,h,owner,load,kinds,byType}=f
 const {a,b}=await seed(f)
 const before=kinds()
 const at=await manual(f,4)
 await p.fill('textarea','  接着最新进度继续。  ')
 if(f.phone){
   await p.click('#shelf')
   await p.click('#create')
 }else await p.click('#home')
 await p.click(f.phone?'#again':'#story')
 await ready(p,30)
 await frame(p)
 const back=await view(p)
 assert.ok(back.highlighted===4&&back.top===4&&Math.abs(at.offset-back.offset)<2)
 assert.equal(await p.inputValue('textarea'),'  接着最新进度继续。  ')
 assert.equal(kinds(),before)
 await list(f,a,4)
 h.chat='新一轮的林区记录。'
 await p.click('form [type=submit]')
 await ready(p,31)
 const [q]=byType('chat')
 assert.equal(byType('chat').length,1)
 assert.ok(q.id===a.id&&q.rev===30&&q.action==='  接着最新进度继续。  ')
 const after=await load(a.id)
 assert.equal(after.rev,31)
 assert.deepEqual(after.turns.slice(0,30),a.turns)
 assert.deepEqual(await load(b.id),b)
 assert.equal((await h.act({type:'worlds'},undefined,owner)).items.length,2)
 assert.equal(kinds(),before+',chat')
 assert.equal((await view(p)).highlighted,0)
}
async function checkParagraph(p,selector){
 await frame(p)
 const box=await p.locator(selector).boundingBox(),log=await p.locator('#log').boundingBox()
 assert.ok(box.y+box.height>log.y&&box.y<log.y+log.height)
 const v=await view(p)
 assert.equal(v.top,12)
 assert.equal(v.highlighted,12)
 assert.ok(await p.evaluate(()=>[document.documentElement,document.body,document.querySelector('#log')].every(n=>n.scrollWidth<=n.clientWidth+1)))
}
async function readingWhileBusy(f,failed=false){
 const {p,h,phone,pause,load,posts}=f
 const {a,b}=await seed(f)
 const gate=pause('chat',failed?{partial:true}:'接到新的观测记录。')
 await send(p,'新一轮记录。')
 await gate.started
 await p.waitForSelector('#status.waiting')
 await p.focus('#log')
 const mid=article(12)+' .reply p:nth-child(14)'
 const v=await manual(f,12,mid)
 assert.equal(v.highlighted,0)
 assert.ok(await p.evaluate(()=>document.activeElement.id==='log'))
 gate.release()
 await ready(p,failed?30:31)
 await checkParagraph(p,mid)
 assert.ok(await p.evaluate(()=>document.activeElement.id==='log'))
 if(failed){
   assert.equal(await p.inputValue('textarea'),'新一轮记录。')
   assert.ok(await p.isVisible('#status.error'))
   assert.equal((await load(a.id)).rev,30)
   return
 }
 const done=await load(a.id)
 assert.equal(done.rev,31)
 const base=h.calls.length
 await list(f,done,12)
 await p.fill('textarea','未发的林区笔记')
 const count=posts.length
 for(const key of ['Home','End']){
   await p.click('#read')
   await p.press('#size',key)
   assert.equal(await p.textContent('output'),key==='Home'?'14':'26')
   await p.keyboard.press('Escape')
   await checkParagraph(p,mid)
 }
 for(const [width,height] of [[760,390],[761,390],[390,844],[844,390],[760,390],phone?[390,844]:[1366,850]]){
   await p.setViewportSize({width,height})
   await p.waitForFunction(w=>innerWidth===w,width)
   await checkParagraph(p,mid)
 }
 assert.equal(posts.length,count)
 assert.equal(await p.inputValue('textarea'),'未发的林区笔记')
 if(phone){
   await p.fill('textarea','未发的多行笔记\n'.repeat(14))
   await p.setViewportSize({width:320,height:276})
   await p.waitForFunction(()=>document.querySelector('#app').clientHeight===276)
   await frame(p)
   const key=await p.locator('form [type=submit]').boundingBox()
   assert.ok(key.y+key.height<=276&&key.y>=0)
   assert.ok(await p.isVisible('#review')&&await p.isVisible('#latest'))
   assert.equal((await view(p)).highlighted,12)
   await p.setViewportSize({width:390,height:844})
   await p.fill('textarea','未发的林区笔记')
   await frame(p)
 }
 await p.focus('textarea')
 await manual(f,4)
 assert.ok(await p.evaluate(()=>document.activeElement.tagName==='TEXTAREA'))
 await tree(f,a,4)
 await p.click('#tree .folder[data-world="'+b.id+'"]')
 await p.click('#tree '+row(1)+'[data-world="'+b.id+'"]')
 await ready(p,1)
 await frame(p)
 assert.equal(await p.inputValue('textarea'),'')
 assert.ok((await p.getAttribute('article','data-world'))===b.id)
 assert.equal((await view(p)).highlighted,0)
 await tree(f,b,1)
 await p.click('#tree .folder[data-world="'+a.id+'"]')
 await p.click('#tree '+row(4)+'[data-world="'+a.id+'"]')
 await ready(p,31)
 assert.equal((await view(p)).highlighted,4)
 assert.equal(await p.inputValue('textarea'),'未发的林区笔记')
 assert.equal(h.calls.length,base)
}
async function tree({p,phone},world,expected){
 if(phone)await p.click('#shelf')
 else{
   await p.click('#more')
   await p.click('#worlds')
 }
 const current=p.locator('#tree .entry[aria-current]')
 await current.waitFor()
 assert.equal(await current.count(),1)
 assert.ok(await current.getAttribute('data-world')===world.id)
 assert.equal(Number(await current.getAttribute('data-turn')),expected)
}
async function cards(f){
 const {p,h,owner,posts,counts,load}=f
 h.open=cardSample
 const start=await h.begin('请看观测站的交接记录。',owner)
 h.chat=long
 const middle=await h.send(start,'查看巡测长文。',owner)
 h.chat='一段普通正文。'
 const a=await h.send(middle,'继续。',owner)
 await p.reload()
 await ready(p,3)
 const before=counts()
 const groups=p.locator(article(1)+' details')
 assert.equal(await p.locator(article(3)+' details').count(),0)
 assert.equal(await groups.count(),3)
 assert.equal(await p.locator('details[open]').count(),3)
 assert.match(await groups.last().textContent(),/桌上的电台仍然安静/)
 const initial=await groups.allTextContents()
 await manual(f,1)
 const sent=posts.length
 const first=groups.first().locator('summary')
 await first.click()
 await frame(p)
 assert.deepEqual(await groups.evaluateAll(ds=>ds.map(d=>d.open)),[false,true,true])
 assert.equal((await view(p)).highlighted,1)
 await shot(p,'cards')
 await first.click()
 await frame(p)
 assert.deepEqual(await groups.allTextContents(),initial)
 assert.equal(await p.locator('details[open]').count(),3)
 assert.equal(posts.length,sent)
 await list(f,a,1)
 assert.equal((await manual(f,2)).highlighted,2)
 await list(f,a,2)
 assert.deepEqual(counts(),before)
 assert.deepEqual(await load(a.id),a)
}

export async function fixes(browser,leaks){
 const failures=[]
 const cases={
   A1:firstRefresh,A2:firstLoss,'A3-busy':f=>firstRefresh(f,true),'A3-saved':legacySaved,
   'A4-same':retryOpening,'A4-edit':f=>retryOpening(f,true),
   'A5-before':undelivered,'A5-offline':interruptedCheck,'A5-invalid':boundaries,
   B1:manualUp,B2:manualDown,'B3-short':shortChoice,'B3-fit':f=>shortChoice(f,true),'B3-long':longEnd,
   B4:continueFromHistory,B5:readingWhileBusy,'B5-failed':f=>readingWhileBusy(f,true),'C1/C2':cards
 }
 for(const phone of [false,true]){
   for(const [name,check] of Object.entries(cases)){
     const label=(phone?'390 ':'1366 ')+name
     try{
       await fixture(browser,leaks,phone,check)
       console.log('通过',label)
     }catch(e){
       failures.push(label)
       const line=e.stack?.split('\n').find(l=>l.includes('v24-4-browser.mjs:'))?.match(/mjs:(\d+)/)?.[1]
       console.log('失败',label,e.name,'测试行',line)
     }
   }
 }
 assert.equal(failures.length,0,failures.join(', '))
}

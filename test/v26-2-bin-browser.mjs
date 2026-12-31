import {randomBytes} from 'node:crypto'
import {createRequire} from 'node:module'
import {lstatSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'

const root=fileURLToPath(new URL('../',import.meta.url)),home=process.env.HOME
process.chdir(root)
process.umask(0o077)
mkdirSync('.build',{recursive:true})
if(!lstatSync('.build').isDirectory())throw Error('测试目录无效')
const evidence=mkdtempSync(join(root,'.build','v26-2-bin-')),tmp=join(evidence,'tmp')
mkdirSync(tmp,{mode:0o700})
process.env={HOME:tmp,TMPDIR:tmp,PATH:process.env.PATH,LANG:'en_US.UTF-8',
 PLAYWRIGHT_BROWSERS_PATH:join(home,'Library/Caches/ms-playwright')}
const chromium=createRequire(import.meta.url)(join(home,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')).chromium
const {peer,unsafe,read}=await import('./v25-0-fixture.mjs')
const {stored,kinds}=await import('./v25-5-check.mjs')
const {startV26}=await import('../tools/v26-local.mjs')
import {setTimeout as delay} from 'node:timers/promises'

// Real Chromium, clean login contexts, artificial faults only on actual
// server responses. No timer overrides or synthetic account/world responses.
const h=peer(),secrets=new Set(),devices=new Map()
const input='#compose textarea',send='#compose [type=submit]'
const idea={explore:'在山间看守一座旧桥。',create:'这是一个树上的镇子。\n村民出门依靠吊桥。'}
const initial='桥边还留着几包木料。\n### 桥上的人\n一位木匠站在桥边。\n### 天色\n天刚亮。'
const alice={name:'河湾木匠',pass:secret(randomBytes(24).toString('base64url'))}
const bob={name:'水面船家',pass:secret(randomBytes(24).toString('base64url'))}
let server,browser,origin,stage='启动',issue=false,blocked=0
function check(value){if(!value)throw Error('验证失败')}
function secret(value){check(value?.length>=16);secrets.add(value);return value}
function audit(value){
 if(unsafe(value)||value.includes('guideRevision')||[...secrets].some(s=>value.includes(s)))issue=true
}
const world=(id,query)=>read(server.path,d=>d.prepare(query).get(id))
const state=id=>world(id,'SELECT s.rev,s.manual,s.checksum,s.updated,m.title,m.meta_rev,m.deleted_at FROM sessions s JOIN world_meta m USING(world) WHERE s.world=?')
const log=p=>devices.get(p.context()).events
const records=(p,from,types)=>log(p).slice(from).filter(e=>types.includes(e.type))
const reads=(p,from)=>records(p,from,['read','restore'])
const writes=(p,from)=>records(p,from,['begin','chat'])
const requestOf=(r,type)=>r.url()===origin+'/v26/api'&&r.request().postDataJSON().type===type
function tap(p,selector){
 const target=p.locator(selector)
 return devices.get(p.context()).phone?target.tap():target.click()
}
async function inspect(p){
 const [content,storage,fit]=await p.evaluate(()=>[
   document.body.textContent,JSON.stringify([localStorage,sessionStorage,location.href,document.cookie]),
   document.documentElement.scrollWidth<=innerWidth+1])
 audit(content)
 audit(storage)
 check(!issue&&!blocked&&fit)
}
async function shot(p,name){
 await inspect(p)
 check(!await p.locator('#recoveryCode').isVisible()&&!await p.locator('input[type=password]:visible').count())
 await p.screenshot({path:join(evidence,name+'.png'),animations:'disabled'})
}
async function device(phone=false){
 const ctx=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1366,height:850},
   isMobile:phone,hasTouch:phone,serviceWorkers:'block'})
 const d={events:[],phone}
 devices.set(ctx,d)
 ctx.setDefaultTimeout(11000)
 ctx.on('console',msg=>audit(msg.text()))
 ctx.on('weberror',()=>{issue=true})
 await ctx.routeWebSocket('**/*',socket=>{blocked++;return socket.close()})
 await ctx.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url())
   if(url.origin!==origin){blocked++;return route.abort()}
   audit(req.url())
   if(url.pathname!=='/v26/api')return route.continue()
   const body=req.postDataJSON(),headers=req.headers()
   const {type,id,rev,meta_rev}=body
   audit(JSON.stringify(body))
   if(!headers['x-qianjing-page']||headers['x-qianjing-client']!=='v26')issue=true
   else secrets.add(headers['x-qianjing-page'])
   const evt={type,id,rev,meta_rev,after:headers['x-qianjing-after'],at:performance.now()}
   d.events.push(evt)
   if(d.intercept&&await d.intercept(route,evt))return
   await route.continue()
 })
 ctx.on('response',async res=>{
   if(res.url()!==origin+'/v26/api'||!res.ok())return
   const {type}=res.request().postDataJSON()
   if(type!=='syncHead')return
   try{
     const value=await res.json()
     audit(JSON.stringify(value))
     if(['turns','items','pending','input','reply','manual','ticket'].some(key=>key in value))issue=true
   }catch{} // An account switch may abort an in-flight check.
 })
 const p=await ctx.newPage()
 await p.goto(server.url)
 return p
}
async function ready(p,n,timeout=11000){
 await p.waitForFunction(n=>{
   const field=document.querySelector('#compose textarea')
   return field?.getClientRects().length&&!field.disabled&&document.querySelectorAll('article .reply').length===n
 },n,{timeout})
}
async function verify(p,id,n){
 await ready(p,n)
 const rows=stored(server.path,id)
 check(rows.length===n&&await p.locator('article').evaluateAll((list,id)=>list.every(v=>v.dataset.world===id),id))
 check(isDeepStrictEqual(rows.map(r=>r.player),await p.locator('.player').allTextContents()))
 if(n===1)check(await p.locator('.reply details').count()===2)
 else check(await p.locator('.reply').last().innerText()===rows.at(-1).reply)
 await inspect(p)
}
async function auth(p,person,register=false){
 await p.locator('#authForm[data-type=login]').waitFor()
 if(register){
   await tap(p,'#register')
   await p.fill('#authForm input[name=invite]',secret(server.invite()))
 }
 await p.fill('#authForm input[name=username]',person.name)
 await p.fill('#authForm input[name=password]',person.pass)
 await tap(p,'#authForm [type=submit]')
 if(register){
   secret((await p.locator('#recoveryCode').innerText()).trim())
   await tap(p,'#savedRecovery')
 }
}
async function drawer(p){
 if(await p.locator('#drawer').isVisible())return
 if(devices.get(p.context()).phone)await tap(p,'#shelf')
 else{await tap(p,'#more');await tap(p,'#worlds')}
 await p.locator('#drawer').waitFor()
}
async function choose(p,id,n,turn=n){
 await drawer(p)
 const selector='#tree .folder[data-world="'+id+'"]'
 await p.locator(selector).waitFor()
 if(await p.locator(selector).getAttribute('aria-expanded')!=='true')await tap(p,selector)
 await tap(p,'#tree .entry[data-world="'+id+'"][data-turn="'+turn+'"]')
 await p.locator('#drawer').waitFor({state:'hidden'})
 await verify(p,id,n)
}
async function logout(p){
 await drawer(p)
 await tap(p,'#accountSettings')
 await tap(p,'#logout')
 await p.locator('#authForm[data-type=login]').waitFor()
 check(!await p.locator(input).isVisible()&&!await p.locator('article').count())
}
async function begin(p,mode){
 await ready(p,0)
 if(mode==='create')await tap(p,'#worldModes input[value=create]')
 h.open=initial
 await p.fill(input,idea[mode])
 await tap(p,send)
 await ready(p,1)
 check(await p.locator('details[open]').count()===2)
 await tap(p,'summary >> nth=0')
 check(await p.locator('details[open]').count()===1)
 const id=await p.locator('article').getAttribute('data-world')
 const row=world(id,'SELECT world_mode,guide_version FROM world_modes JOIN world_guide_versions USING(world) WHERE world=?')
 check(row.world_mode===mode&&row.guide_version==='25.10'&&state(id).manual===h.director)
 return id
}
async function advance(p,n){
 h.chat='第 '+n+' 轮，岸边木料都在原处。'
 await p.fill(input,'再看看第 '+n+' 块木板。')
 await tap(p,send)
 await ready(p,n)
}
// Headless Chromium keeps independent tabs visible even in the background.
// Inject the visibility event only, without advancing time or changing timers.
async function hide(p){
 await p.evaluate(()=>{
   Object.defineProperty(document,'hidden',{configurable:true,value:true})
   Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'})
   document.dispatchEvent(new Event('visibilitychange'))
 })
}
async function show(p){
 const t=performance.now()
 const head=p.waitForResponse(r=>requestOf(r,'syncHead'),{timeout:5000})
 await p.evaluate(()=>{
   delete document.hidden
   delete document.visibilityState
   document.dispatchEvent(new Event('visibilitychange'))
 })
 await head
 check(performance.now()-t<5000)
}
const before=process.argv.includes('--before')
check(!process.argv.slice(2).some(x=>x!=='--before'))
const alias='北岸渡口'
const active=id=>'#tree .folder[data-world="'+id+'"]'
const recycled=id=>'#bin .trashItem[data-world="'+id+'"]'
const action=id=>recycled(id)+' .untrash'
let offset=0
async function make(p,mode){
 const id=await begin(p,mode)
 await tap(p,'#rename')
 await p.fill('#worldTitle',alias)
 await tap(p,'#saveTitle')
 await p.locator('#worldDialog').waitFor({state:'hidden'})
 check(state(id).title===alias)
 return id
}
async function bin(p,id){
 await drawer(p)
 await tap(p,'#trashList')
 await p.locator(id?action(id):'#bin').waitFor()
}
async function trash(p,id){
 if(await p.locator('#bin').isVisible())await tap(p,'#closeBin')
 await drawer(p)
 await tap(p,'#tree .editWorld[data-world="'+id+'"]')
 await tap(p,'#trashWorld')
 await tap(p,'#confirmTrash')
 await p.locator('#worldDialog').waitFor({state:'hidden'})
 check(!!state(id).deleted_at)
}
async function restore(p,id){
 await tap(p,action(id))
 await p.locator(recycled(id)).waitFor({state:'hidden'})
 check(!state(id).deleted_at)
}
const changes=(p,i)=>['syncHead','worlds','trashList','restore','read','untrash'].map(t=>t+'='+records(p,i,[t]).length).join(' ')
async function r1(desk,phone,x,y){
 const start=log(desk).length
 await trash(desk,x)
 check(!count(desk,start,'trashList'))
 await bin(desk,x)
 await bin(phone,x)
 check(state(x).title===state(y).title&&x!==y)
 const at=log(desk).length
 await restore(phone,x)
 const t=performance.now()
 await desk.locator(active(x)).waitFor({timeout:17500})
 if(before){
   await delay(200)
   check(await desk.locator(action(x)).isEnabled())
   check(!records(desk,at,['trashList']).length)
   await shot(desk,'before-stale')
   check(h.calls.length===4&&stored(server.path,x).length===1&&stored(server.path,y).length===1)
   console.log('R1 已复现，同一 ID 在有效目录和回收站同时可用，恢复按钮仍可点，2 局 2 轮，受控派发 4，管理 0',changes(desk,at),evidence)
   return
 }
 await desk.locator(recycled(x)).waitFor({state:'hidden',timeout:2200})
 check(!await desk.locator('#treeNotice').isVisible())
 check(await desk.locator('#bin').isVisible()&&await phone.locator('#bin').isVisible())
 const restoredMs=performance.now()-t
 check(restoredMs<16000&&records(desk,at,['trashList']).length===1)
 await shot(desk,'after-restore')
 console.log('R1 另一端恢复同步毫秒',Math.round(restoredMs),changes(desk,at))
 const pos=log(desk).length
 await trash(phone,y)
 const t2=performance.now()
 await bin(phone,y)
 await desk.locator(action(y)).waitFor({timeout:17500})
 await desk.locator(active(y)).waitFor({state:'detached'})
 check(await desk.locator(active(x)).count()===1&&await desk.locator(recycled(x)).count()===0)
 const movedMs=performance.now()-t2
 check(movedMs<16000&&records(desk,pos,['trashList']).length===1)
 await shot(desk,'after-move')
 check(!reads(desk,start).length&&h.calls.length===4)
 console.log('R1 同名另一局移入同步毫秒',Math.round(movedMs),changes(desk,pos))
}
async function run(){
 server=await startV26({testStore:true,request:h.request,inspectBody:h.inspectBody,now:()=>Date.now()+offset})
 const url=new URL(server.url)
 origin=url.origin
 check(url.protocol==='http:'&&url.hostname==='127.0.0.1'&&url.port&&!['4177','4178','4179','4181','18672'].includes(url.port))
 browser=await chromium.launch({env:process.env,args:['--disable-background-networking','--no-proxy-server',
   '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 stage='R1 建立同名世界'
 const desk=await device()
 await auth(desk,alice,true)
 const x=await make(desk,'explore')
 await tap(desk,'#new')
 const y=await make(desk,'create')
 const phone=await device(true)
 await auth(phone,alice)
 await ready(phone,1)
 check(await phone.locator("article").getAttribute("data-world")===y)
 stage='R1 自然轮询'
 const original=[x,y].map(snapshot)
 await r1(desk,phone,x,y)
 if(!before)await more(desk,phone,x,y,original)
}

// Read only the fresh store returned by this run. Keep comparisons private.
function snapshot(id){
 const {rev,manual,checksum,updated,title}=state(id)
 return {id,rev,manual,checksum,updated,title,turns:stored(server.path,id)}
}
const count=(p,from,type)=>records(p,from,[type]).length
const position=p=>log(p).length
const sleepFrame=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
async function foreground(p){
 await hide(p)
 await show(p)
 await sleepFrame(p)
}
async function until(fn){
 const deadline=performance.now()+4000
 while(!await fn()){
   check(performance.now()<deadline)
   await delay(30)
 }
}
// Match rows by world ID even when two titles are identical.
async function listed(p,id,deleted){
 await until(async()=>await p.locator('#bin').isVisible()&&
   await p.locator(active(id)).count()===(deleted?0:1)&&
   await p.locator(recycled(id)).count()===(deleted?1:0)&&
   (!deleted||await p.locator(action(id)).isEnabled()))
}
async function place(phone,desk,id){
 await trash(phone,id)
 await bin(phone,id)
 await foreground(desk)
 await listed(desk,id,true)
 await listed(phone,id,true)
}
function oneRequest(p,type,fn){
 const d=devices.get(p.context())
 check(!d.intercept)
 d.intercept=async(route,evt)=>{
   if(evt.type!==type)return false
   d.intercept=null
   return fn(route,evt)
 }
}
function failOne(p,type){
 oneRequest(p,type,async route=>{await route.abort('failed');return true})
}
async function hold(p,type){
 // Buffer only the original successful response. Release the same bytes
 // after the UI has advanced, even if its old AbortSignal was cancelled.
 await p.evaluate(type=>{
   const original=window.fetch
   const wait=new Promise(resolve=>{window.releaseBin=resolve})
   window.hasReply=false
   window.fetch=async(...args)=>{
     if(!String(args[0]).endsWith('/v26/api')||JSON.parse(args[1].body).type!==type)return original(...args)
     window.fetch=original
     const r=await original(...args),payload=await r.arrayBuffer()
     window.hasReply=r.ok
     await wait
     return new Response(payload,{status:r.status,headers:r.headers})
   }
 },type)
}
const held=p=>p.waitForFunction(()=>window.hasReply===true)
async function release(p){
 await p.evaluate(()=>window.releaseBin())
 await sleepFrame(p)
}
async function quiet(desk,phone){
 stage='R3 关闭、打开无变化、隐藏和恢复'
 const guest=await device()
 await auth(guest,bob,true)
 await ready(guest,0)
 await hide(guest)
 await tap(phone,'#closeBin')
 await sleepFrame(phone)
 const open=position(desk),closed=position(phone),hidden=position(guest)
 // An actual 15 s cycle. Neither application timers nor the browser clock
 // are shortened. Playwright makes pages visible, so inject only visibility.
 await delay(15600)
 check(count(desk,open,'syncHead')>0&&count(phone,closed,'syncHead')>0)
 check(!records(desk,open,['worlds','trashList','restore','read']).length)
 check(!count(phone,closed,'trashList')&&!log(guest).slice(hidden).length)
 console.log('R3 实时 15 秒，回收站打开',changes(desk,open),'关闭',changes(phone,closed),'隐藏请求 0')
 await show(guest)
 await foreground(desk)
 const resumed=position(desk)
 await desk.context().setOffline(true)
 await desk.waitForFunction(()=>!navigator.onLine)
 const head=desk.waitForResponse(r=>requestOf(r,'syncHead'),{timeout:5000})
 await desk.context().setOffline(false)
 await head
 await sleepFrame(desk)
 check(count(desk,resumed,'syncHead')>0&&!records(desk,open,['worlds','trashList','read','restore']).length)
 console.log('R3 恢复可见和联网均主动核对，重复列表与正文下载 0')
 return guest
}
async function focusCheck(desk,phone,x,y){
 stage='R2 后台更新保留回收站焦点及滚动'
 // Constrain available height as with an onscreen keyboard. Native dialog
 // overflow is checked before and after the next ordinary timer tick.
 await desk.setViewportSize({width:1366,height:145})
 await sleepFrame(desk)
 await desk.locator(action(y)).focus()
 const scroll=adjust=>desk.evaluate(adjust=>{
   const pane=[document.querySelector('#bin .scroll'),document.querySelector('#bin')]
     .find(node=>node.scrollHeight>node.clientHeight+5)
   if(!pane)return -1
   if(adjust)pane.scrollTop=5
   return pane.scrollTop
 },adjust)
 await until(async()=>await scroll(true)===5)
 const version=state(x).meta_rev
 await tap(phone,'#tree .editWorld[data-world="'+x+'"]')
 const refreshed=desk.waitForResponse(r=>requestOf(r,'trashList'),{timeout:17500})
 await tap(phone,'#saveTitle')
 await phone.locator('#worldDialog').waitFor({state:'hidden'})
 check(state(x).meta_rev===version+1)
 await refreshed
 await sleepFrame(desk)
 check(await scroll(false)===5&&await desk.locator(action(y)).evaluate(e=>e===document.activeElement))
 await desk.setViewportSize({width:1366,height:850})
 console.log('R2 后台核对保持回收站焦点与原生滚动位置')
}
async function concurrent(desk,phone,id){
 stage='R2 两端相同版本同时恢复'
 await bin(phone,id)
 const rev=state(id).meta_rev
 const both=[desk,phone],marks=both.map(position),gate=Promise.withResolvers()
 const replies=both.map(p=>{
   oneRequest(p,'untrash',async()=>{await gate.promise;return false})
   return p.waitForResponse(r=>requestOf(r,'untrash'))
 })
 try{
   await Promise.all(both.map(p=>tap(p,action(id))))
   await until(()=>both.every((p,i)=>count(p,marks[i],'untrash')===1))
   for(const p of both)check(await p.locator(action(id)).isDisabled())
 }finally{gate.resolve()}
 const codes=(await Promise.all(replies)).map(r=>r.status())
 check(isDeepStrictEqual([...codes].sort(),[200,404]))
 await Promise.all(both.map(p=>listed(p,id,false)))
 for(const [i,p] of both.entries()){
   check(count(p,marks[i],'untrash')===1)
   check(records(p,marks[i],['untrash'])[0].meta_rev===rev)
   if(codes[i]===404)check(count(p,marks[i],'worlds')&&count(p,marks[i],'trashList'))
 }
 check(state(id).meta_rev===rev+1)
 console.log('R2 两端同版同时恢复，仅一次 200，另一次 404 后只读重查两表')
}
async function conflict(desk,phone,id){
 stage='R2 迟到的原恢复遇到再次移入'
 await place(phone,desk,id)
 const rev=state(id).meta_rev,mark=position(desk)
 const gate=Promise.withResolvers()
 oneRequest(desk,'untrash',async()=>{await gate.promise;return false})
 const response=desk.waitForResponse(r=>requestOf(r,'untrash'))
 try{
   await tap(desk,action(id))
   await until(()=>count(desk,mark,'untrash')===1)
   await restore(phone,id)
   await trash(phone,id)
   await bin(phone,id)
 }finally{gate.resolve()}
 check((await response).status()===409)
 await until(()=>count(desk,mark,'worlds')&&count(desk,mark,'trashList'))
 await listed(desk,id,true)
 check(count(desk,mark,'untrash')===1&&state(id).meta_rev===rev+2)
 // Force a background refresh while the successful result is in transit.
 const at=position(desk)
 await hold(desk,'untrash')
 await tap(desk,action(id))
 await held(desk)
 check(await desk.locator(action(id)).isDisabled())
 await foreground(desk)
 await release(desk)
 await listed(desk,id,false)
 check(count(desk,at,'untrash')===1&&records(desk,at,['untrash'])[0].meta_rev===rev+2)
 await foreground(phone)
 await listed(phone,id,false)
 console.log('R2 旧代次恢复 409，重读两表后人工恢复，后台核对与恢复回包交错，零重写')
}
async function failures(desk,phone,id){
 stage='R2 首次打开失败和手动重试'
 await place(phone,desk,id)
 await tap(desk,'#closeBin')
 failOne(desk,'trashList')
 const index=position(desk)
 await bin(desk)
 await tap(desk,'#bin .accountLink')
 await listed(desk,id,true)
 check(count(desk,index,'trashList')===2)

 stage='R2 目录已恢复时回收站刷新失败'
 const at=position(desk)
 failOne(desk,'trashList')
 await restore(phone,id)
 await foreground(desk)
 await desk.locator(active(id)).waitFor()
 await until(()=>count(desk,at,'trashList')===1)
 await sleepFrame(desk)
 check(!await desk.locator(action(id)+':enabled').count())
 await shot(desk,'bin-retry')
 await foreground(desk)
 await listed(desk,id,false)
 check(count(desk,at,'trashList')===2&&count(desk,at,'worlds')===1)
 console.log('R2 打开失败后可重试，目录已确认恢复时旧行不可用，失败列表独立补查',changes(desk,at))

 stage='R2 回收站成功而目录更新失败'
 const mark=position(desk)
 failOne(desk,'worlds')
 await trash(phone,id)
 await bin(phone,id)
 await foreground(desk)
 await desk.locator(action(id)).waitFor()
 await foreground(desk)
 await listed(desk,id,true)
 check(count(desk,mark,'worlds')===2&&count(desk,mark,'trashList')===1)
 console.log('R2 仅补查失败的有效目录',changes(desk,mark))
}
async function delayed(desk,phone,id){
 stage='R2 关闭重开，原弹窗的列表迟到'
 await tap(desk,'#closeBin')
 await hold(desk,'trashList')
 await bin(desk)
 await held(desk)
 await tap(desk,'#closeBin')
 const closed=position(desk)
 await restore(phone,id)
 await foreground(desk)
 await desk.locator(active(id)).waitFor()
 check(!count(desk,closed,'trashList')&&!await desk.locator('#bin').isVisible())
 await bin(desk)
 await desk.locator('#bin').getByText('回收站为空').waitFor()
 await release(desk)
 await listed(desk,id,false)
 await shot(desk,'late-after-reopen')

 stage='R2 已经有更新序号时旧列表才返回'
 await hold(desk,'trashList')
 await trash(phone,id)
 await bin(phone,id)
 await foreground(desk)
 await held(desk)
 await restore(phone,id)
 await foreground(desk)
 await desk.locator(active(id)).waitFor()
 await release(desk)
 await listed(desk,id,false)
 check(!await desk.locator(action(id)).count())
 stage='R2 反向延迟有效目录'
 await tap(desk,'#closeBin')
 await desk.keyboard.press('Escape')
 await desk.locator('#drawer').waitFor({state:'hidden'})
 await hold(desk,'worlds')
 await drawer(desk)
 await held(desk)
 await bin(desk)
 await desk.locator('#bin').getByText('回收站为空').waitFor()
 await trash(phone,id)
 await bin(phone,id)
 await foreground(desk)
 await listed(desk,id,true)
 await release(desk)
 await listed(desk,id,true)
 check(!await desk.locator(active(id)).count())
 await restore(phone,id)
 await foreground(desk)
 await listed(desk,id,false)
 console.log('R2 关闭重开、同一弹窗旧回收行和反向旧目录迟到，均未重新出现旧行')
}
async function changedLogin(desk,phone,id){
 stage='R2 换号后旧列表迟到'
 await place(phone,desk,id)
 const tab=await desk.context().newPage()
 await tab.goto(server.url)
 await ready(tab,1)
 await tap(desk,'#closeBin')
 await hold(desk,'trashList')
 await bin(desk)
 await held(desk)
 await logout(tab)
 await auth(tab,bob)
 await ready(tab,0)
 await tap(desk,'#continueSession')
 await ready(desk,0)
 const at=position(desk)
 await bin(desk)
 await desk.locator('#bin').getByText('回收站为空').waitFor()
 await release(desk)
 await sleepFrame(desk)
 check(!await desk.locator('#bin .untrash').count()&&!count(desk,at,'untrash')&&!!state(id).deleted_at)
 check(!await desk.evaluate(value=>document.body.textContent.includes(value),alias))
 await shot(desk,'other-account')
 console.log('R2 切换账号后旧列表迟到，另一账号无恢复入口或原世界内容')
}
async function more(desk,phone,x,y,original){
 const guest=await quiet(desk,phone)
 const d=position(desk),m=position(phone)
 await focusCheck(desk,phone,x,y)
 await concurrent(desk,phone,y)
 await conflict(desk,phone,y)
 await failures(desk,phone,y)
 stage='R2 恢复请求断开不自动重试'
 const drop=position(desk)
 failOne(desk,'untrash')
 await tap(desk,action(y))
 await until(()=>count(desk,drop,'untrash')===1)
 await sleepFrame(desk)
 check(!!state(y).deleted_at&&count(desk,drop,'untrash')===1)
 await delayed(desk,phone,y)
 check(!reads(desk,d).length&&!reads(phone,m).length)
 check(!writes(desk,d).length&&!writes(phone,m).length)
 await changedLogin(desk,phone,y)
 check(isDeepStrictEqual(original,[x,y].map(snapshot)))
 stage='R2 到期不可恢复'
 const at=position(phone)
 // Advance only the injected server clock past the retention period.
 // The user session remains valid and all browser intervals are unchanged.
 offset=7*86400000+1000
 const denied=phone.waitForResponse(r=>requestOf(r,'untrash'))
 await tap(phone,action(y))
 check((await denied).status()===404)
 await phone.locator(recycled(y)).waitFor({state:'detached'})
 check(count(phone,at,'untrash')===1&&count(phone,at,'trashList')&&count(phone,at,'worlds'))
 check(!state(y)||state(y).deleted_at!=null)
 check(h.calls.length===4&&!issue&&!blocked)
 console.log('R2 注入七天后时钟，过期恢复 404，未回收已用额度。管理派发 0')
 stage='R1 已恢复的原局继续'
 await tap(phone,'#closeBin')
 await choose(phone,x,1)
 await advance(phone,2)
 await verify(phone,x,2)
 check(isDeepStrictEqual(stored(server.path,x)[0],original[0].turns[0]))
 check(state(x).manual===original[0].manual&&state(x).checksum===original[0].checksum)
 check(isDeepStrictEqual(kinds(h),['director','open','director','open','chat']))
 read(server.path,d=>{
   check(d.prepare('SELECT count(*) n FROM dispatch').get().n===5)
   check(d.prepare('PRAGMA quick_check').get().quick_check==='ok')
 })
 check(!blocked&&!issue)
 await shot(phone,'resumed')
 console.log('R1–R3 通过，恢复原局只补一次续聊，受控派发 5，跨源请求 0，证据',evidence)
}

try{await run()}catch(error){
 const lines=Array.from(error.stack?.matchAll(/v26-2-bin-browser\.mjs:(\d+):/g)??[],m=>m[1]).join(',')
 console.error('回收站验证失败',stage,'行',lines,'外联和隐私检查',!blocked&&!issue)
 process.exitCode=1
}finally{
 await browser?.close()
 await server?.close()
 rmSync(tmp,{recursive:true,force:true})
}

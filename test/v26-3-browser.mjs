// Isolation and synthetic transport shared with the V26.2 archive. Do not
// print requests, receipts, login material, server responses or test drafts.
import {createRequire} from 'node:module'
import {mkdirSync,mkdtempSync,lstatSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('../',import.meta.url)))
process.umask(0o077)
mkdirSync('.build',{recursive:true})
if(!lstatSync('.build').isDirectory())throw Error('隔离目录异常')
const before=process.argv.includes('--before'),home=process.env.HOME
const evidence=mkdtempSync(join(process.cwd(),'.build','v26-3-browser-')),tmp=join(evidence,'tmp')
mkdirSync(tmp)
process.env={HOME:tmp,TMPDIR:tmp,PATH:process.env.PATH,LANG:'en_US.UTF-8',
 PLAYWRIGHT_BROWSERS_PATH:join(home,'Library/Caches/ms-playwright')}
const {chromium}=createRequire(import.meta.url)(join(home,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'))
const {sandbox,next,read,same,check,stream,deferred}=await import('./v26-fixture.mjs')
const {unsafe}=await import('./v25-0-fixture.mjs')
const field='#compose textarea',send='#compose [type=submit]'
const draft='  顺着小路往前走。\n我想看看河对岸。  '
let service,browser,stage='准备',issue=false,origin
const events=new WeakMap(),faults=new WeakMap()
let offset=0
const sent=p=>events.get(p).filter(b=>['chat','begin'].includes(b.type))
function once(p,type,run){
 check(!faults.has(p))
 faults.set(p,{type,run})
}
// Buffer the genuine response to allow another operation to win a race.
function hold(p,type){
 const entered=deferred(),release=deferred(),done=deferred()
 const deadline=setTimeout(()=>{entered.resolve(null);release.resolve();done.resolve()},8500)
 deadline.unref()
 once(p,type,async route=>{
   const res=await route.fetch({maxRedirects:0})
   entered.resolve(await res.json())
   await release.promise
   await route.fulfill({response:res})
   clearTimeout(deadline)
   done.resolve()
 })
 return {entered:entered.promise,async release(){release.resolve();await done.promise;await paint(p)}}
}
const paint=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))
const is=(r,type)=>r.url()===origin+'/v26/api'&&r.request().postDataJSON().type===type
const wait=(p,type)=>p.waitForResponse(r=>is(r,type),{timeout:21000})
async function login(p,who){
 if(!before)await p.getByText('本机测试 · 模拟回复',{exact:true}).waitFor()
 await p.fill('#authForm[data-type=login] input[name=username]',who.username)
 await p.fill('#authForm input[name=password]',who.password)
 await Promise.all([wait(p,'syncHead'),p.click('#authForm [type=submit]')])
}
async function device(who,mobile){
 const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1366,height:850},
   isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
 ctx.setDefaultTimeout(9000)
 ctx.on('weberror',()=>{issue=true})
 ctx.on('console',msg=>{if(unsafe(msg.text()))issue=true})
 const p=await ctx.newPage(),log=[]
 events.set(p,log)
 await ctx.routeWebSocket('**/*',socket=>{issue=true;return socket.close()})
 await ctx.route('**/*',async route=>{
   const req=route.request()
   if(new URL(req.url()).origin!==origin){issue=true;return route.abort()}
   if(req.url()===origin+'/v26/api'){
     const body=req.postDataJSON()
     if(unsafe(JSON.stringify(body))||!req.headers()['x-qianjing-page']||req.headers()['x-qianjing-client']!=='v26')issue=true
     log.push(body)
     if(faults.get(p)?.type===body.type){
       const {run}=faults.get(p)
       faults.delete(p)
       return run(route).catch(()=>{issue=true;return route.abort().catch(()=>{})})
     }
   }
   await route.continue()
 })
 await p.goto(service.url)
 await login(p,who)
 return p
}
async function ready(p,n){
 await p.waitForFunction(n=>document.querySelectorAll('article .reply').length===n&&
   document.querySelector('#compose textarea')?.matches(':enabled')&&
   document.querySelector('#compose textarea').getClientRects().length,n)
}
async function sync(p){
 const found=wait(p,'syncHead')
 await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
 return (await found).json()
}
async function shot(p,name){
 check(!issue&&!unsafe(await p.innerText('body'))&&!await p.locator('input[type=password]:visible,#recoveryCode:visible').count())
 check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 await p.screenshot({path:join(evidence,name+'.png'),animations:'disabled',mask:[p.locator('#accountName:visible')]})
}
function counts(){
 return read(service.path,db=>['requests','messages','dispatch'].map(table=>db.prepare('SELECT count(*) n FROM '+table).get().n))
}
async function remove(a,{id,rev,meta_rev}){
 return (await a.act({type:'trash',id,rev,meta_rev})).item
}
async function restore(a,{id,meta_rev}){
 return (await a.act({type:'untrash',id,meta_rev})).item
}
const cycle=async(a,w)=>restore(a,await remove(a,w))
async function notice(p,confirmation,text=draft){
 const key=confirmation?'confirmSend':'showUpdate'
 await p.locator('#'+key).waitFor()
 same(await p.locator('#syncNotice button:visible,#review button:visible').evaluateAll(l=>l.map(b=>b.id)),[key])
 check(await p.inputValue(field)===text&&await p.isDisabled(send))
}
async function review(p,text=draft){
 await notice(p,false,text)
 await p.click('#showUpdate')
 await notice(p,true,text)
}
async function original(){
 stage='D4 双端 31 轮'
 const a=service.client(),who=await a.register()
 let w=await a.begin('在河边巡查。')
 while(w.rev<31)w=await a.act(next(w,'检查第 '+w.rev+' 根桥柱。'))
 const desk=await device(who,false),phone=await device(who,true)
 await Promise.all([ready(phone,31),ready(desk,31)])
 await phone.fill(field,draft)
 stage='D4 第 32 轮已查看'
 await desk.fill(field,'再看看桥下。')
 await desk.click(send)
 await ready(desk,32)
 await sync(phone)
 await ready(phone,32)
 await review(phone)
 check((await phone.innerText('#syncNotice')).includes('将接着第 32 轮发送'))
 w=await a.act({type:'restore',id:w.id})
 check(w.rev===32)
 same(counts(),[32,32,33])
 await shot(phone,'D4-reviewed')
 stage='D4 自然前台同步'
 const start=Date.now(),head=wait(phone,'syncHead'),pending=before&&wait(phone,'worlds')
 w=await cycle(a,w)
 const synced=await (await head).json(),ms=Date.now()-start
 check(synced.world.id===w.id&&synced.world.rev===32&&synced.world.meta_rev===w.meta_rev&&ms<=17500)
 if(before){
   const list=await (await pending).json()
   check(list.items.find(i=>i.id===w.id)?.meta_rev===w.meta_rev)
   await paint(phone)
   await notice(phone,true)
 }else{
   check(w.restore_rev===1&&synced.world.restore_rev===1)
   await touched(phone)
 }
 await shot(phone,'D4-restored')
 if(!before)await review(phone)
 same(counts(),[32,32,33])
 stage='D4 核对写入 33'
 await phone.click('#confirmSend')
 await ready(phone,33)
 await sync(desk)
 await ready(desk,33)
 const writes=events.get(phone).filter(b=>b.type==='chat')
 check(writes.length===1&&writes[0].rev===32&&(before||writes[0].restore_rev===1))
 check(await desk.locator('.player').last().textContent()===draft)
 same(counts(),[33,33,34])
 check(read(service.path,db=>db.prepare('SELECT player FROM messages WHERE world=? AND turn=33').get(w.id).player)===draft)
 await shot(phone,'D4-committed')
 await desk.context().close()
 await phone.context().close()
 console.log('D4',before?'旧确认仍然写入':'撤销后重新查看确认','31 → 32 → 33，两端一致，前台自动核对',ms,'ms，受理 33，存档 33，受控派发 34')
}
const rename=async(a,{id,meta_rev},title)=>(await a.act({type:'rename',id,meta_rev,title})).item
const pair=async(mobile=true)=>{
 const a=service.client(),who=await a.register(),w=await a.begin('在河边巡查。')
 const p=await device(who,mobile)
 await ready(p,1)
 return {a,p,w}
}
async function advance(a,p,w){
 await p.fill(field,draft)
 const ahead=await a.act(next(w,'看一下水位。'))
 await sync(p)
 await ready(p,ahead.rev)
 await review(p)
 return ahead
}
async function touched(p){
 await notice(p,false)
 check(await p.innerText('#syncNotice span')==='这个世界已恢复，草稿已保留。')
 check(await p.innerText('#showUpdate')==='查看最新')
}
async function changed(p,w){
 const r=await sync(p)
 check(r.world.id===w.id&&r.world.restore_rev===w.restore_rev)
 await paint(p)
}
async function confirm(p,w,text=draft){
 const n=sent(p).length,prior=counts()
 await p.locator('#confirmSend').evaluate(b=>{b.click();b.click()})
 await ready(p,w.rev+1)
 const body=sent(p).at(-1)
 check(sent(p).length===n+1&&body.rev===w.rev&&body.restore_rev===w.restore_rev&&body.id===w.id&&body.action===text)
 same(counts(),prior.map(n=>n+1))
 check(!await p.inputValue(field)&&await p.locator('.player').last().textContent()===text)
}
async function variants(){
 stage='D4 同名、改名和连续恢复'
 const {a,p,w}=await pair(false)
 let current=await advance(a,p,w)
 const other=await a.begin('在河边巡查。')
 const snapshot=counts()
 check(current.id!==other.id&&current.label===other.label)
 await cycle(a,other)
 await changed(p,current)
 await notice(p,true)
 current=await rename(a,current,'小径')
 current=await rename(a,current,other.label)
 await changed(p,current)
 await notice(p,true)
 check(current.restore_rev===0&&current.meta_rev===2)
 current=await cycle(a,current)
 current=await rename(a,current,'桥边')
 current=await cycle(a,current)
 check(current.restore_rev===2&&current.meta_rev===7)
 await changed(p,current)
 await touched(p)
 await p.press(field,'Enter')
 await p.evaluate(()=>document.querySelector('#compose').requestSubmit())
 await notice(p,false)
 check(sent(p).length===0)
 await review(p)
 current=await cycle(a,current)
 await changed(p,current)
 await touched(p)
 await review(p)
 same(counts(),snapshot)
 await confirm(p,current)
 await p.context().close()
 console.log('D4/D6 同名异局和两次改名不撤销，夹杂改名的两次恢复、再次恢复均撤销，强制表单和回车零提交，连点仅写一次')
}
async function unsynced(confirmed){
 stage='D5 恢复后抢先提交 '+(confirmed?'已查看，流式':'普通草稿，回车 JSON')
 const {a,p,w}=await pair(confirmed)
 const current=confirmed?await advance(a,p,w):w
 if(!confirmed)await p.fill(field,draft)
 await p.locator(field).evaluate(e=>e.setSelectionRange(2,7,'backward'))
 const baseline=counts()
 let after
 if(confirmed){
   // Keep the old click in flight until the other login has restored.
   once(p,'chat',async route=>{
     after=await cycle(a,current)
     await route.continue()
   })
 }else{
   after=await cycle(a,current)
   once(p,'chat',route=>route.continue({headers:{...route.request().headers(),accept:'application/json'}}))
 }
 const pos=events.get(p).length
 const [response]=await Promise.all([wait(p,'chat'),confirmed?p.click('#confirmSend'):p.press(field,'Enter')])
 if(confirmed)check(response.status()===200&&(await response.json()).status===409)
 else check(response.status()===409)
 await ready(p,current.rev)
 await touched(p)
 same(await p.locator(field).evaluate(e=>[e.selectionStart,e.selectionEnd]),[2,7])
 check(!await p.isVisible('#drawer')&&!await p.isVisible('#treeNotice'))
 const [attempt,lookup,readBack]=events.get(p).slice(pos).filter(b=>['chat','restore'].includes(b.type))
 check(sent(p).length===1&&attempt.restore_rev===current.restore_rev&&attempt.rev===current.rev&&attempt.id===current.id)
 check(lookup.type==='restore'&&lookup.ticket===attempt.ticket&&readBack.type==='restore'&&!readBack.ticket&&readBack.id===current.id)
 same(counts(),baseline)
 await shot(p,confirmed?'D5-stream':'D5-json')
 await review(p)
 same(counts(),baseline)
 await confirm(p,after)
 await p.context().close()
 console.log('D5',confirmed?'确认在途，流式末帧':'普通稿回车，JSON','409，先核原票再读原世界。受理、轮次、派发增量均 0，重新查看后仅写一次')
}
async function drawer(p){
 if(await p.isVisible('#drawer'))return
 if(p.viewportSize().width<500)await p.tap('#shelf')
 else{await p.click('#more');await p.click('#worlds')}
 await p.locator('#drawer').waitFor()
}
const row=w=>'#tree .folder[data-world="'+w.id+'"]'
async function choose(p,w){
 await drawer(p)
 const folder=p.locator(row(w))
 await folder.waitFor()
 if(await folder.getAttribute('aria-expanded')!=='true')await folder.click()
 await p.click('#tree .entry[data-world="'+w.id+'"][data-turn="'+w.rev+'"]')
 await p.locator('#drawer').waitFor({state:'hidden'})
 await ready(p,w.rev)
 check(await p.locator('article').last().getAttribute('data-world')===w.id)
}
async function reverse(){
 stage='D6 列表先到，旧头迟到'
 const {a,p,w}=await pair()
 let current=await advance(a,p,w)
 const baseline=counts(),head=hold(p,'syncHead')
 await p.evaluate(()=>window.dispatchEvent(new Event('focus')))
 check((await head.entered).world.restore_rev===0)
 current=await cycle(a,current)
 await drawer(p)
 await p.locator(row(w)).waitFor()
 // The page must already have retracted the earlier confirmation,
 // before the stale header reaches the browser.
 await notice(p,false)
 await head.release()
 await p.click('#close-drawer')
 await changed(p,current)
 await review(p)
 stage='D6 头先到，旧列表迟到'
 const list=hold(p,'worlds')
 await drawer(p)
 check((await list.entered).items[0].restore_rev===1)
 current=await cycle(a,current)
 await changed(p,current)
 await notice(p,false)
 await list.release()
 await p.locator(row(w)).waitFor()
 await p.click('#close-drawer')
 await review(p)
 same(counts(),baseline)
 stage='D6 增量回包迟到，合并恢复和新进度'
 current=await a.act(next(current,'继续沿河走。'))
 const delta=hold(p,'restore')
 await sync(p)
 const held=await delta.entered
 check(held.mode==='delta'&&held.restore_rev===2&&held.turns.length===1)
 current=await cycle(a,current)
 await drawer(p)
 await p.locator(row(w)).waitFor()
 check(!await p.isVisible('#confirmSend'))
 await delta.release()
 await p.click('#close-drawer')
 await ready(p,current.rev)
 await notice(p,false)
 check((await p.innerText('#syncNotice span')).includes('已更新至第 3 轮'))
 await shot(p,'D6-merged')
 await review(p)
 same(counts(),baseline.map(n=>n+1))
 check(!sent(p).length)
 await confirm(p,current)
 await p.context().close()
 console.log('D6 先目录、先状态头、迟到增量均保留最新恢复版本，同时推进只补缺轮，查看零写入')
}
async function visibleDeletion(){
 stage='D6 先观察删除，再恢复'
 const {a,p,w}=await pair()
 const old=await advance(a,p,w)
 const baseline=counts()
 const inBin=await remove(a,old)
 await sync(p)
 await p.locator('#treeNotice').waitFor()
 check(!await p.inputValue(field)&&!await p.isVisible('#confirmSend'))
 const restored=await restore(a,inBin)
 await sync(p)
 await choose(p,restored)
 await review(p)
 same(counts(),baseline)
 stage='D6 同名新局与过期清除'
 const newer=await a.begin('在河边巡查。')
 check(newer.label===old.label&&newer.id!==old.id)
 const removed=await remove(a,restored)
 await sync(p)
 await p.locator('#treeNotice').waitFor()
 await choose(p,newer)
 check(!await p.inputValue(field)&&!await p.isVisible('#confirmSend'))
 const used=service.count()
 check((await a.request(next(restored,draft))).status===404)
 offset+=7*86400000
 service.lib.cleanExpired()
 check(read(service.path,db=>!db.prepare('SELECT world FROM sessions WHERE world=?').get(old.id)))
 check((await a.request({type:'untrash',id:old.id,meta_rev:removed.meta_rev})).status===404)
 check((await a.request(next(restored,draft))).status===404)
 await changed(p,newer)
 await drawer(p)
 await p.locator(row(newer)).waitFor()
 check(!await p.locator(row(old)).count()&&!await p.inputValue(field))
 check(!sent(p).length&&service.count()===used)
 await p.context().close()
 console.log('D6 看到删除后恢复必须重看，旧稿未带入同名新局，回收及到期清除后写入 404，额外派发 0')
}
async function edits(){
 stage='D7 修改、清空重写'
 const {a,p,w}=await pair(false)
 let current=await advance(a,p,w)
 const other=await a.begin('在码头看守船只。')
 const baseline=counts(),revised=draft+'改成询问。'
 await p.fill(field,revised)
 await review(p,revised)
 await p.fill(field,'')
 check(!await p.isVisible('#confirmSend')&&!await p.isVisible('#showUpdate'))
 await p.fill(field,draft)
 check(await p.isEnabled(send)&&!await p.isVisible('#confirmSend'))
 await p.locator(field).evaluate(e=>e.setSelectionRange(2,7,'backward'))
 current=await cycle(a,current)
 await changed(p,current)
 await touched(p)
 same(await p.locator(field).evaluate(e=>[e.selectionStart,e.selectionEnd,e.selectionDirection]),[2,7,'backward'])
 await review(p)
 stage='D7 切局、离线重连'
 await choose(p,other)
 check(!await p.inputValue(field))
 const second='继续看守。'
 await p.fill(field,second)
 await choose(p,current)
 await review(p)
 await p.context().setOffline(true)
 await p.locator('#checkProgress').waitFor()
 current=await cycle(a,current)
 await Promise.all([wait(p,'syncHead'),p.context().setOffline(false)])
 await touched(p)
 await review(p)
 await choose(p,other)
 check(await p.inputValue(field)===second)
 await choose(p,current)
 await review(p)
 stage='D7 登出换号'
 await drawer(p)
 await p.click('#accountSettings')
 await p.click('#logout')
 const b=service.client(),bob=await b.register()
 await login(p,bob)
 await ready(p,0)
 check(!await p.inputValue(field)&&!await p.isVisible('#confirmSend')&&!await p.isVisible('#showUpdate'))
 check(!await p.locator('article').count()&&!sent(p).length)
 check((await b.request(next(current,draft))).status===404)
 same(counts(),baseline)
 await p.context().close()
 console.log('D7 改稿、清空、选区、切局、离线重连和换号通过，未发送稿未跨局跨号，核对零派发')
}
async function failedOpening(){
 stage='D7 开场断流后的恢复'
 const a=service.client(),who=await a.register(),p=await device(who,true)
 await ready(p,0)
 const start=counts(),from=service.h.calls.length
 await p.click('#worldModes input[value=create]')
 await p.fill(field,draft)
 const original=service.h.open
 service.h.open=stream('未完成',{done:false})
 const [response]=await Promise.all([wait(p,'restore'),p.click(send)])
 service.h.open=original
 const failed=await response.json(),first=sent(p)[0]
 await ready(p,0)
 check(first.id===null&&first.type==='begin'&&!Object.hasOwn(first,'restore_rev')&&first.worldMode==='create')
 check(failed.rev===0&&failed.pending.ticket===first.ticket&&failed.pending.state==='failed')
 const snapshot=()=>read(service.path,db=>db.prepare('SELECT checksum, manual FROM sessions WHERE world=?').get(failed.id))
 const saved=snapshot()
 check(saved.checksum&&saved.manual===service.h.director)
 same(counts(),[start[0]+1,start[1],start[2]+2])
 // Hold the manual retry until the pending world has been restored. Its
 // receipt now exists but no new dispatch is allowed at version zero.
 let current
 once(p,'begin',async route=>{
   current=await cycle(a,failed)
   await route.continue()
 })
 const [stale,rejected]=await Promise.all([wait(p,'begin'),wait(p,'restore'),p.click(send)])
 check((await stale.json()).status===409&&rejected.request().postDataJSON().ticket===first.ticket)
 const retry0=sent(p)[1]
 check(retry0.ticket===first.ticket&&retry0.restore_rev===0)
 await ready(p,0)
 await review(p)
 same(counts(),[start[0]+1,start[1],start[2]+2])
 current=await cycle(a,current)
 await changed(p,current)
 await notice(p,false)
 check(await p.innerText('#showUpdate')==='核对草稿')
 await shot(p,'D7-checkpoint')
 await review(p)
 await p.fill(field,draft+'查验。')
 await p.fill(field,draft)
 await review(p)
 await p.click('#worldModes input[value=explore]')
 await p.click('#worldModes input[value=create]')
 await review(p)
 same(counts(),[start[0]+1,start[1],start[2]+2])
 stage='D7 沿用原票和已存设计，只补开场，保存后丢回包'
 once(p,'begin',async route=>{
   const response=await route.fetch({maxRedirects:0})
   const last=JSON.parse((await response.text()).trim().split('\n').at(-1))
   check(last.result?.id===failed.id&&last.result.rev===1)
   await route.abort('connectionreset')
 })
 const [lookup]=await Promise.all([wait(p,'restore'),p.locator('#confirmSend').evaluate(b=>{b.click();b.click()})])
 check((await lookup.json()).saved&&lookup.request().postDataJSON().ticket===first.ticket)
 await ready(p,1)
 const attempts=sent(p),retry=attempts[2]
 check(attempts.length===3&&retry.ticket===first.ticket&&retry.worldMode===first.worldMode&&retry.brief===first.brief)
 check(retry.restore_rev===2&&await p.locator('.player').textContent()===draft&&!await p.inputValue(field))
 same(snapshot(),saved)
 same(counts(),[start[0]+1,start[1]+1,start[2]+3])
 same(service.h.calls.slice(from).map(c=>c.kind),['director','open','open'])
 await p.context().close()
 console.log('D7 已存设计的开场移入再恢复，过期重试 409 后再恢复。核对后同文同票仅补开场，保存后丢回包只取原结果。1 票、1 轮、3 次受控派发')
}
async function damaged(){
 stage='D6 恢复字段缺失或倒退'
 const {a,p,w}=await pair(false)
 const current=await cycle(a,w),baseline=counts()
 await changed(p,current)
 check(!await p.isVisible('#showUpdate')&&!await p.isVisible('#confirmSend'))
 await p.fill(field,draft)
 for(const version of [undefined,0,current.meta_rev+1]){
   once(p,'syncHead',async route=>{
     const response=await route.fetch({maxRedirects:0}),data=await response.json()
     data.world.restore_rev=version
     await route.fulfill({response,json:data})
   })
   const [full]=await Promise.all([wait(p,'restore'),sync(p)])
   check(!full.request().headers()['x-qianjing-after']&&(await full.json()).restore_rev===1)
   await paint(p)
   check(await p.inputValue(field)===draft&&await p.isEnabled(send))
 }
 stage='D6 全量核对也失败后暂停'
 once(p,'syncHead',async route=>{
   const response=await route.fetch({maxRedirects:0}),data=await response.json()
   delete data.world.restore_rev
   once(p,'restore',async next=>{
     const full=await next.fetch({maxRedirects:0}),json=await full.json()
     delete json.restore_rev
     await next.fulfill({response:full,json})
   })
   await route.fulfill({response,json:data})
 })
 await sync(p)
 await p.locator('#checkProgress').waitFor()
 check(await p.isDisabled(send)&&await p.inputValue(field)===draft)
 await p.press(field,'Enter')
 await p.evaluate(()=>document.querySelector('#compose').requestSubmit())
 const updated=await cycle(a,current)
 const [full]=await Promise.all([wait(p,'restore'),p.click('#checkProgress')])
 check(!full.request().headers()['x-qianjing-after']&&(await full.json()).restore_rev===updated.restore_rev)
 await touched(p)
 same(counts(),baseline)
 check(!sent(p).length)
 await p.context().close()
 console.log('D6 无稿恢复不要求确认。恢复字段缺失、倒退、冲突均回到全量核对，核对失败暂停发送，重新核对后仍须查看')
}
try{
 service=await sandbox(null,{now:()=>Date.now()+offset})
 const url=new URL(service.url)
 check(url.hostname==='127.0.0.1'&&url.protocol==='http:'&&Number(url.port)>0&&![4177,4178,4179,4181,4182,4183].includes(Number(url.port)))
 origin=url.origin
 browser=await chromium.launch({env:process.env,args:['--disable-background-networking','--no-proxy-server',
   '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 await original()
 if(!before){
   await variants()
   await unsynced(true)
   await unsynced(false)
   await reverse()
   await damaged()
   await edits()
   await failedOpening()
   await visibleDeletion()
 }
 check(!issue&&service.count()===service.h.calls.length)
 console.log('最终保留受理、轮次和累计派发',counts(),'跨源 0，合成截图',evidence)
}catch(e){
 const lines=Array.from(e.stack?.matchAll(/v26-3-browser\.mjs:(\d+):/g)??[],m=>m[1])
 console.error('V26.3 浏览器失败',stage,'行',lines.join(','),'隐私与跨源异常',issue)
 process.exitCode=1
}finally{
 await browser?.close()
 await service?.close()
 rmSync(tmp,{recursive:true,force:true})
}

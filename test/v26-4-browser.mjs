// Isolation and synthetic transport shared with the V26.3 archive. Do not
// print requests, receipts, login material, server responses or test drafts.
import {join} from 'node:path'
import {isolatedChromium} from './v26-4-chromium.mjs'

const {evidence,launch}=isolatedChromium()
const {sandbox264}=await import("./v26-4-fixture.mjs")
const {secret,next,read,same,check,stream,deferred}=await import('./v26-fixture.mjs')
const {unsafe}=await import('./v25-0-fixture.mjs')
const field='#compose textarea',send='#compose [type=submit]'
const draft='  顺着小路往前走。\n我想看看河对岸。  '
let service,browser,stage='准备',issue=false,origin
const events=new WeakMap(),faults=new WeakMap()
const json=new WeakSet()
let policyReply=true,offset=0
function within(signal){
 return Promise.race([signal,new Promise((_,reject)=>setTimeout(()=>reject(Error()),10000).unref())])
}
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
 await p.getByText('邀请内测 · 模拟回复',{exact:true}).waitFor()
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
   if(req.url()===origin+'/v26/auth')log.push({type:'auth:'+req.postDataJSON().type})
   if(req.url()===origin+'/v26/api'){
     const body=req.postDataJSON()
     if(unsafe(JSON.stringify(body))||!req.headers()['x-qianjing-page']||req.headers()['x-qianjing-client']!=='v26')issue=true
     log.push(body)
     if(json.has(p)&&['begin','chat'].includes(body.type))return route.continue({headers:{...req.headers(),accept:'application/json'}})
     if(faults.get(p)?.type===body.type){
       const {run}=faults.get(p)
       faults.delete(p)
       return run(route).catch(()=>{issue=true;return route.abort().catch(()=>{})})
     }
   }
   await route.continue()
 })
 await p.goto(service.url)
 if(who)await login(p,who)
 return p
}
async function ready(p,n){
 await p.waitForFunction(n=>document.querySelectorAll('article .reply').length===n&&
   document.querySelector('#quota')?.dataset.state!=='loading'&&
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
async function settings(p){
 if(p.viewportSize().width<500)await p.tap('#shelf')
 else{await p.click('#more');await p.click('#worlds')}
 await p.click('#accountSettings')
}
async function identity(){
 stage='A03 三端并行，注册与协议'
 const a=service.client(),who=await a.register(),w=await a.begin('山脚')
 const desk=await device(who,false),phone=await device(who,true),other=await device(null,true)
 await ready(desk,1)
 await ready(phone,1)
 await other.click('#register')
 await other.click('.betaRules summary')
 const terms=await other.innerText('.betaRules')
 for(const term of ['草案','只使用模拟回复','葫芦积分','读档、刷新','失败或超时','反馈','加密备份','7 天'])check(terms.includes(term))
 check(!terms.includes('本机'))
 await other.click('.betaRules summary')
 const bob={username:'乙端',password:secret()}
 for(const [name,value] of Object.entries({...bob,invite:service.invite()}))await other.fill('input[name='+name+']',value)
 check(!await other.locator('#authForm').evaluate(f=>f.checkValidity()))
 await other.check('input[name=agreement]')
 await other.click('#authForm [type=submit]')
 await other.click('#savedRecovery')
 await ready(other,0)
 await settings(other)
 await other.locator('#myUsage').filter({hasText:'已用 0 积分'}).waitFor()
 check((await other.innerText('#myUsage')).includes('截止'))
 await other.locator('#accountDialog .betaRules summary').last().click()
 await Promise.all([wait(other,'feedback'),other.click('#report-privacy')])
 await other.getByText('已收到反馈',{exact:false}).waitFor()
 same(events.get(other).find(x=>x.type==='feedback'),{type:'feedback',category:'privacy'})
 await other.click('#deleteAccount')
 const detail=await other.innerText('#settingsForm')
 check(detail.includes('业务库')&&detail.includes('加密备份'))
 await other.click('#closeAccount')
 stage='A03 迟到回包和换号'
 await phone.fill(field,draft)
 const delayed=hold(phone,'usage')
 await settings(phone)
 const prior=await delayed.entered
 check(prior.used===2)
 await phone.click('#logout')
 await login(phone,bob)
 await ready(phone,0)
 await delayed.release()
 await settings(phone)
 await phone.getByText('已用 0 积分',{exact:false}).waitFor()
 check(!(await phone.innerText('body')).includes(prior.number)&&!await phone.inputValue(field))
 await phone.click('#closeAccount')
 check(!await phone.locator('.player').count()&&!(await phone.innerText('body')).includes(w.turns[0].player))
 stage='A03 停用、恢复与旧登录'
 await service.admin('disable',prior.number)
 const expired=desk.waitForResponse(r=>r.url()===origin+'/v26/auth'&&r.status()===401)
 await desk.evaluate(()=>window.dispatchEvent(new Event('focus')))
 await expired
 await desk.locator('#authForm[data-type=login]').waitFor()
 await service.admin('enable',prior.number)
 check((await a.request({type:'read',id:w.id})).status===401)
 await login(desk,who)
 await ready(desk,1)
 await Promise.all([desk,phone,other].map(p=>p.context().close()))
 console.log('A03/A08 三个独立环境，协议、首次注册、个人用量、无正文反馈、迟到回包、切号、禁用恢复通过')
}
async function syncDraft(){
 stage='A04 31→32'
 const a=service.client(),who=await a.register()
 let w=await a.begin('在河边巡查。')
 while(w.rev<31)w=await a.act(next(w,'检查第 '+w.rev+' 根桥柱。'))
 const desk=await device(who,false),phone=await device(who,true)
 await ready(phone,31)
 await ready(desk,31)
 await phone.fill(field,draft)
 await desk.fill(field,'再看看桥下。')
 await desk.click(send)
 await ready(desk,32)
 await sync(phone)
 await ready(phone,32)
 await review(phone)
 w=await a.act({type:'restore',id:w.id})
 const initial=counts()
 stage='A04 未同步的旧确认'
 once(phone,'chat',async route=>{
   w=await cycle(a,w)
   await route.continue()
 })
 const [stale]=await Promise.all([wait(phone,'chat'),phone.click('#confirmSend')])
 check((await stale.json()).status===409)
 await ready(phone,32)
 await review(phone)
 same(counts(),initial)
 stage='A04 纯改名'
 w=(await a.act({type:'rename',id:w.id,meta_rev:w.meta_rev,title:'岸边'})).item
 await sync(phone)
 await paint(phone)
 await notice(phone,true)
 await shot(phone,'A04-reviewed')
 stage='A04 自然前台同步'
 const start=Date.now(),head=wait(phone,'syncHead')
 w=await cycle(a,w)
 const synced=await (await head).json(),ms=Date.now()-start
 check(synced.world.id===w.id&&synced.world.rev===32&&synced.world.restore_rev===2&&ms<=17500)
 await notice(phone,false)
 await shot(phone,'A04-restored')
 await review(phone)
 same(counts(),initial)
 stage='A04 重新核对，仅写入一次'
 await phone.locator('#confirmSend').evaluate(b=>{b.click();b.click()})
 await ready(phone,33)
 await sync(desk)
 await ready(desk,33)
 same(counts(),initial.map(n=>n+1))
 check(sent(phone).length===2&&sent(phone)[1].restore_rev===2)
 check(await desk.locator('.player').last().textContent()===draft)
 await shot(desk,'A04-committed')
 await desk.context().close()
 await phone.context().close()
 console.log('A04 桌面和 390px，31 → 32 → 33。旧请求 409，新增受理、落库、派发均 0。改名保留确认，自然同步',ms,'ms，重新查看双击只写一次')
}
async function interrupted(streaming){
 const kind=streaming?'NDJSON':'JSON'
 const a=service.client(),who=await a.register(),p=await device(who,true)
 await ready(p,0)
 const baseline=counts(),h=service.h,from=h.calls.length
 if(!streaming)json.add(p)
 stage='A05 '+kind+' 开局前暂停'
 await service.admin('pause')
 await p.fill(field,draft)
 const [denied]=await Promise.all([wait(p,'begin'),p.click(send)])
 check((streaming?(await denied.json()).status:denied.status())===429)
 await ready(p,0)
 check((await p.innerText('#status')).includes('暂停')&&await p.inputValue(field)===draft)
 await p.waitForSelector('#quota[data-state=paused]')
 check(await p.isDisabled(send))
 await service.admin('resume')
 await p.click('#refreshUsage')
 await p.waitForSelector('#quota[data-state=ready]')
 check(await p.isEnabled(send)&&await p.inputValue(field)===draft)
 same(counts(),baseline)
 stage='A05 '+kind+' 设计完成后开场断流'
 const open=h.open
 h.open=stream('不完整',{done:false})
 const [receipt]=await Promise.all([wait(p,'restore'),p.click(send)])
 const failed=await receipt.json()
 h.open=open
 await ready(p,0)
 check(failed.rev===0&&failed.pending.state==='failed'&&failed.pending.ticket===sent(p).at(-1).ticket)
 check(await p.inputValue(field)===draft&&!(await p.innerText('body')).includes('不完整'))
 same(counts(),[baseline[0]+1,baseline[1],baseline[2]+2])
 stage='A05 '+kind+' 手动重试后保存成功，丢失回包'
 json.delete(p)
 once(p,'begin',async route=>{
   const response=await route.fetch({maxRedirects:0,...!streaming&&{headers:{...route.request().headers(),accept:'application/json'}}})
   const frame=JSON.parse((await response.text()).trim().split('\n').at(-1))
   check((frame.result??frame).rev===1)
   await route.abort('connectionreset')
 })
 const pos=events.get(p).length
 const [saved]=await Promise.all([wait(p,'restore'),p.click(send)])
 await ready(p,1)
 const attempts=sent(p)
 check((await saved.json()).saved&&attempts.length===3&&attempts[1].ticket===attempts[2].ticket)
 same(events.get(p).slice(pos).filter(b=>b.type!=='visible').slice(0,3).map(b=>b.type),['begin','auth:me','restore'])
 check(saved.request().postDataJSON().ticket===failed.pending.ticket)
 same(h.calls.slice(from).map(c=>c.kind),['director','open','open'])
 stage='A05 '+kind+' 断网、切后台再回来'
 if(!streaming)json.add(p)
 await p.fill(field,draft)
 const ctx=p.context()
 await ctx.setOffline(true)
 await p.locator('#syncNotice').getByText('连接中断',{exact:false}).waitFor()
 check(await p.inputValue(field)===draft&&await p.isDisabled(send))
 await Promise.all([wait(p,'syncHead'),ctx.setOffline(false)])
 await p.locator('#compose [type=submit]:enabled').waitFor()
 check(await p.inputValue(field)===draft)
 const started=deferred(),release=deferred(),chat=h.chat,returned=deferred()
 h.chat=()=>stream('核对结束',{after:async()=>{started.resolve();await release.promise}})
 // Break only the browser connection after the first model chunk. The
 // backend keeps ownership until it commits or reports a failed receipt.
 json.delete(p)
 once(p,'chat',async route=>{
   const upstream=route.fetch({maxRedirects:0,...!streaming&&{headers:{...route.request().headers(),accept:'application/json'}}})
   await within(started.promise)
   await route.abort('connectionreset')
   returned.resolve(await upstream)
 })
 const lost=wait(p,'restore'),before=events.get(p).length
 await p.click(send)
 try{
   const current=await (await lost).json()
   check(current.pending.state==='busy'&&current.pending.ticket===sent(p).at(-1).ticket)
   same(events.get(p).slice(before).filter(b=>b.type!=='visible').slice(0,3).map(b=>b.type),['chat','auth:me','restore'])
   const index=events.get(p).length
   const [busy]=await Promise.all([wait(p,'restore'),p.evaluate(()=>{
     Object.defineProperty(document,'hidden',{value:true,configurable:true})
     document.dispatchEvent(new Event('visibilitychange'))
     delete document.hidden
     document.dispatchEvent(new Event('visibilitychange'))
   })])
   const progress=await busy.json()
   check(progress.pending.state==='busy'&&progress.pending.ticket===sent(p).at(-1).ticket)
   same(events.get(p).slice(index,index+2).map(b=>b.type),['auth:me','restore'])
   check((await p.innerText('body')).indexOf('核对结束')===-1)
 }finally{release.resolve();h.chat=chat}
 check((await within(returned.promise)).status()===200)
 await ready(p,2)
 check(sent(p).length===4&&await p.locator('.player').last().textContent()===draft)
 check(!await p.evaluate(value=>JSON.stringify([sessionStorage,localStorage]).includes(value),draft.trim().split('\n')[0]))
 stage='A05 '+kind+' 关闭页面后从服务器读回'
 const hold=deferred(),entered=deferred()
 json.delete(p)
 once(p,'chat',async route=>{
   const response=await route.fetch({maxRedirects:0,...!streaming&&{headers:{...route.request().headers(),accept:'application/json'}}})
   const frame=JSON.parse((await response.text()).trim().split('\n').at(-1))
   check((frame.result??frame).rev===3)
   entered.resolve()
   await hold.promise
 })
 await p.fill(field,'第 3 轮。')
 await p.click(send)
 await within(entered.promise)
 await p.close()
 hold.resolve()
 const reopened=await ctx.newPage()
 await reopened.goto(service.url)
 await ready(reopened,3)
 check(sent(p).length===5&&await reopened.locator('.player').last().textContent()==='第 3 轮。')
 same(h.calls.slice(from).map(c=>c.kind),['director','open','open','chat','chat'])
 await shot(reopened,'A05-'+kind)
 await ctx.close()
 console.log('A05',kind,'暂停保稿、开场失败、存设计补开场、保存后丢包、断网重连、返回前台、关闭重开，3 轮 5 次受控派发')
}
async function compact(){
 stage='A04 窄屏长文、阅读位置、模拟键盘与隐私'
 const a=service.client(),who=await a.register(),h=service.h,original=h.open
 h.open='### 河边\n'+('一排木桩沿着浅滩延伸。'.repeat(80))+'\n### 随身物品\n一张地图。'
 const world=await a.begin('行至河边。')
 h.open=original
 await a.act(next(world,'看看远处。'))
 const phone=await device(who,true)
 await ready(phone,2)
 const baseline=counts()
 await phone.locator('.reply summary').first().tap()
 check(await phone.locator('.reply details[open]').count()===1)
 await phone.locator('.reply summary').first().tap()
 await phone.locator('#log').evaluate(log=>{log.scrollTop=0})
 await phone.locator('#resume').waitFor()
 await phone.tap('#resume')
 await phone.fill(field,draft)
 await phone.setViewportSize({width:390,height:420})
 await paint(phone)
 const visible=await phone.locator(field).boundingBox()
 check(visible.y>=0&&visible.y+visible.height<=420&&await phone.inputValue(field)===draft)
 await shot(phone,'A04-compact')
 same(counts(),baseline)
 await phone.context().close()
 console.log('A04 390px 窄屏长文折叠、回看旧轮、返回最新、缩短视口保稿，零派发')
}
async function refusals(){
 stage='A08 输入拦截和检查超时'
 const a=service.client(),who=await a.register(),p=await device(who,false)
 await ready(p,0)
 const start=counts()
 for(const [status,text,hint] of [[422,'合成检查甲','未通过'],[503,'合成检查乙','暂不可用'],[403,'合成检查丙','阅读']]){
   if(status===403)offset=7*86400000+1
   policyReply=status===503?new Promise(()=>{}):status!==422
   await p.fill(field,text)
   const [sent]=await Promise.all([wait(p,'begin'),p.click(send)])
   check((await sent.json()).status===status)
   await ready(p,0)
   check(await p.inputValue(field)===text&&(await p.innerText('#status')).includes(hint))
   same(counts(),start)
 }
 check(sent(p).length===3)
 await p.context().close()
 console.log('A08 输入 422、审核超时 503、批次结束 403，保稿、无空世界、零派发')
}
try{
 service=await sandbox264(null,{now:()=>Date.now()+offset,moderate:async()=>policyReply})
 const url=new URL(service.url)
 check(url.hostname==='127.0.0.1'&&url.protocol==='http:'&&Number(url.port)>0&&![4177,4178,4179,4181,4182,4183,4184].includes(Number(url.port)))
 origin=url.origin
 browser=await launch()
 await identity()
 await syncDraft()
 await interrupted(false)
 await interrupted(true)
 await compact()
 await refusals()
 check(!issue&&service.count()===service.h.calls.length)
 console.log('跨源和浏览器错误 0，受控请求与账本一致。合成截图',evidence)
}catch(e){
 const lines=Array.from(e.stack?.matchAll(/v26-4-browser\.mjs:(\d+):/g)??[],m=>m[1])
 console.error('V26.4 浏览器失败',stage,'行',lines.join(','),'隐私与跨源异常',issue)
 process.exitCode=1
}finally{
 await browser?.close()
 await service?.close()
}

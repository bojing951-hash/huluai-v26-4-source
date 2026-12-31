/* V26.0. Three isolated Chromium contexts, one additional shared-login tab.
   Preserve only public synthetic screenshots and counts. Never log exceptions
   from Playwright: its locator diagnostics can include filled fields. */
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
const evidence=mkdtempSync(join(root,'.build','v26-browser-')),tmp=join(evidence,'tmp')
mkdirSync(tmp,{mode:0o700})
process.env={HOME:tmp,TMPDIR:tmp,PATH:process.env.PATH,LANG:'en_US.UTF-8',
 PLAYWRIGHT_BROWSERS_PATH:join(home,'Library/Caches/ms-playwright')}
const chromium=createRequire(import.meta.url)(join(home,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')).chromium
const {peer,unsafe,read}=await import('./v25-0-fixture.mjs')
const {stored,kinds}=await import('./v25-5-check.mjs')
const {startV26}=await import('../tools/v26-local.mjs')
const h=peer(),secrets=new Set(),jobs=[],phones=new WeakSet()
let browser,server,origin,stage='启动',events=0,blocked=0,issue=false
function check(ok){if(!ok)throw Error('验证失败')}
function secret(value){
 check(typeof value==='string'&&value.length>=16)
 secrets.add(value)
 return value
}
const password=()=>secret(randomBytes(24).toString('base64url'))
const a={name:'沧洲青鹭',password:password()},b={name:'松林小满',password:password()}
const first='青苔铺满石桥。',second='松林有一间木屋。\n没有钟表。'
const draft='尚未提交的芦苇船草稿',late='雨后浮桥从芦苇间露了出来。'
const forbidden=[first,draft,late,'甲的桥边',a.name]
const contains=(value,list)=>Array.from(list).some(word=>value.includes(word))
function audit(value){
 if(unsafe(value)||contains(value,secrets)||value.includes('guideRevision'))issue=true
}
async function context(phone=false){
 const viewport=phone?{width:390,height:844}:{width:1366,height:850}
 const ctx=await browser.newContext({viewport,isMobile:phone,hasTouch:phone,serviceWorkers:'block'})
 if(phone)phones.add(ctx)
 ctx.setDefaultTimeout(12000)
 ctx.on('console',message=>audit(message.text()))
 ctx.on('weberror',()=>{issue=true})
 await ctx.routeWebSocket('**/*',socket=>{blocked++;return socket.close()})
 await ctx.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url())
   if(url.origin!==origin){blocked++;return route.abort()}
   audit(req.url())
   if(req.method()==='POST'){
     const headers=req.headers()
     if(headers['x-qianjing-client']!=='v26')issue=true
     const path=url.pathname
     if(path==='/v26/api'){
       if(!headers['x-qianjing-page'])issue=true
       else secrets.add(headers['x-qianjing-page'])
       const body=req.postDataJSON()
       audit(JSON.stringify(body))
       if(body.type==='chat'||body.type==='begin')jobs.push(body)
       events++
     }else if(path!=='/v26/auth')issue=true
   }
   await route.continue()
 })
 return ctx
}
const tap=(page,selector)=>phones.has(page.context())?page.locator(selector).tap():page.locator(selector).click()
const input='#compose textarea',send='#compose [type=submit]'
async function ready(p,n){
 await p.waitForFunction(n=>{
   const field=document.querySelector('#compose textarea')
   return field?.getClientRects().length&&!field.disabled&&document.querySelectorAll('article .reply').length===n
 },n)
 await inspect(p)
}
async function inspect(p,absent=[]){
 const {content,storage,fit}=await p.evaluate(()=>({
   content:document.body.textContent+Array.from(document.querySelectorAll('input,textarea'),e=>e.value).join(' '),
   storage:JSON.stringify([localStorage,sessionStorage,document.cookie]),
   fit:document.documentElement.scrollWidth<=innerWidth+1
 }))
 audit(content)
 audit(storage)
 if(contains(content+storage,absent))console.error('界面残留标记序号',absent.map((key,i)=>content.includes(key)?i:-1).filter(i=>i!==-1),'浏览器存储残留标记序号',absent.map((key,i)=>storage.includes(key)?i:-1).filter(i=>i!==-1))
 check(fit&&!issue&&!blocked&&!contains(content+storage,absent))
}
async function shot(p,name){
 await inspect(p)
 check(!await p.locator('#recoveryCode').isVisible())
 await p.screenshot({path:join(evidence,name+'.png'),animations:'disabled'})
}
async function page(ctx){
 const p=await ctx.newPage()
 await p.goto(server.url)
 return p
}
async function gate(p){
 await p.locator('#gate').waitFor({state:'visible'})
 await p.locator('#authForm[data-type=login]').waitFor({state:'visible'})
 check(!await p.locator(input).isVisible())
}
async function auth(p,type,person,extra={}){
 await gate(p)
 if(type!=='login')await tap(p,'#'+type)
 const form='#authForm[data-type='+type+']'
 const fields={username:person.name,...type!=='resetPassword'&&{password:person.password},...extra}
 for(const [name,value] of Object.entries(fields))await p.fill(form+' input[name='+name+']',value)
 await tap(p,form+' [type=submit]')
}
async function code(p){
 const box=p.locator('#recoveryCode')
 await box.waitFor({state:'visible'})
 const value=secret((await box.innerText()).trim())
 const retained=await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage,document.cookie,location.href]))
 check(!contains(retained,secrets))
 await tap(p,'#savedRecovery')
 await box.waitFor({state:'hidden'})
 return value
}
async function register(p,user){
 await auth(p,'register',user,{invite:secret(server.invite())})
 user.recovery=await code(p)
 await ready(p,0)
}
async function login(p,user,n){
 await auth(p,'login',user)
 await ready(p,n)
}
async function drawer(p,user){
 if(!await p.locator('#drawer').isVisible()){
   if(phones.has(p.context()))await tap(p,'#shelf')
   else{await tap(p,'#more');await tap(p,'#worlds')}
 }
 await p.locator('#accountName').waitFor({state:'visible'})
 check((await p.locator('#accountName').innerText()).includes(user.name))
}
async function settings(p,user,op){
 await drawer(p,user)
 await tap(p,'#accountSettings')
 await p.locator('#accountDialog').waitFor({state:'visible'})
 if(op==='rotateRecovery')await shot(p,'mobile-settings')
 await tap(p,'#'+op)
}
async function logout(p,user,op='logout'){
 await settings(p,user,op)
 await gate(p)
}
async function change(p,user,op,newPassword){
 await settings(p,user,op)
 await p.fill('#settingsForm input[name=password]',user.password)
 if(newPassword)await p.fill('#settingsForm input[name=newPassword]',newPassword)
 if(op==='deleteAccount')await p.locator('#settingsForm input[name=confirm]').check()
 await tap(p,'#settingsForm [type=submit]')
}
async function enter(p,mode,idea,reply){
 h.open=reply
 check(await p.locator('#worldModes input[value=explore]').isChecked())
 if(mode==='create')await tap(p,'#worldModes input[value=create]')
 await p.fill(input,idea)
 await tap(p,send)
 await ready(p,1)
 check(jobs.at(-1).worldMode===mode&&jobs.at(-1).brief===idea)
 const id=await p.locator('article').getAttribute('data-world')
 check(id&&await p.locator('.reply').innerText()===reply)
 return id
}
async function storeCheck(p,id,n){
 await ready(p,n)
 const turns=stored(server.path,id)
 check(turns.length===n&&isDeepStrictEqual(turns.map(r=>r.player),await p.locator('.player').allTextContents()))
 check(isDeepStrictEqual(turns.map(r=>r.reply),await p.locator('.reply').allInnerTexts()))
 check(await p.locator('article').evaluateAll((nodes,id)=>nodes.every(el=>el.dataset.world===id),id))
}
async function cookie(ctx){
 const rows=await ctx.cookies(origin+'/v26/api')
 check(rows.length===1&&rows[0].httpOnly&&rows[0].sameSite==='Strict'&&rows[0].path==='/v26/')
 return secret(rows[0].value)
}
async function expectedAccount(p,user,id,n){
 await storeCheck(p,id,n)
 await drawer(p,user)
 const folder=p.locator('#tree .folder')
 await folder.first().waitFor()
 check(await folder.count()===1&&await folder.getAttribute('data-world')===id)
 const title=stored(server.path,id)[0].player.trim().replace(/\s+/g,' ').slice(0,14)
 check((await folder.innerText()).includes(title))
 if(await folder.getAttribute('aria-expanded')!=='true')await folder.click()
 await p.locator('#tree .entry[data-turn="1"]').waitFor()
 await shot(p,phones.has(p.context())?'mobile-list':'desktop-list')
 await tap(p,'#tree .entry[data-turn="1"]')
 await p.locator('#drawer').waitFor({state:'hidden'})
 await storeCheck(p,id,n)
}
async function resumeOther(p,id,n){
 await p.locator('#continueSession').waitFor({state:'visible'})
 await tap(p,'#continueSession')
 await storeCheck(p,id,n)
}
async function empty(p){
 await gate(p)
 await inspect(p,forbidden)
 check(await p.locator('article').count()===0&&await p.inputValue(input)==='')
}
// Delay a real, already committed HTTP result, including its original NDJSON
// bytes. The server and both account transitions run normally. An abort
// cannot retract bytes which have already arrived at the old page.
async function holdResponse(p){
 await p.evaluate(expected=>{
   const original=window.fetch
   const pause=new Promise(done=>{window.releaseDelayed=done})
   window.fetch=async(...args)=>{
     const r=await original(...args)
     if(!r.url.endsWith('/v26/api')||JSON.parse(args[1].body).type!=='chat')return r
     window.fetch=original
     const data=await r.arrayBuffer()
     window.gotLate=r.ok&&new TextDecoder().decode(data).includes(expected)
     await pause
     return new Response(data,{status:r.status,headers:r.headers})
   }
 },late)
}
// Check both a restored document and a fresh document after browser Back.
// Record a boolean only, never body contents or filled credentials.
function watch(words){
 const visible=()=>{
   if(!document.body)return
   const fields=Array.from(document.querySelectorAll('textarea'),e=>e.getClientRects().length?e.value:'')
   const value=document.body.innerText+fields.join('')
   if(words.some(word=>value.includes(word)))window.oldVisible=true
 }
 addEventListener('pageshow',visible)
 const observer=new MutationObserver(visible)
 observer.observe(document,{subtree:true,childList:true,characterData:true,attributes:true})
 window.stopWatch=()=>{observer.disconnect();removeEventListener('pageshow',visible)}
}
try{
 server=await startV26({testStore:true,request:h.request,inspectBody:h.inspectBody})
 const address=new URL(server.url)
 origin=address.origin
 check(address.protocol==='http:'&&address.hostname==='127.0.0.1'&&address.port&&!['4177','4178','4179','18672'].includes(address.port))
 browser=await chromium.launch({env:process.env,ignoreDefaultArgs:['--disable-back-forward-cache'],
   args:['--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 const desk=await context(),phone=await context(true),other=await context()
 stage='A03 未登录和注册'
 let main=await page(desk)
 const mobile=await page(phone),bob=await page(other)
 for(const p of [main,mobile,bob])await gate(p)
 check(events===0&&h.calls.length===0)
 await shot(main,'login')
 await shot(mobile,'mobile-login')
 await register(main,a)
 const deskKey=await cookie(desk)
 await shot(main,'explore')
 const aId=await enter(main,'explore',first,'甲的桥边起了雾。')
 forbidden.push(aId)
 await main.close()
 stage='A03 重开和跨浏览器登录'
 main=await page(desk)
 await expectedAccount(main,a,aId,1)
 await login(mobile,a,1)
 check(await cookie(phone)!==deskKey)
 await expectedAccount(mobile,a,aId,1)
 await shot(mobile,'mobile-open')
 await mobile.fill(input,'低头看看桥面。')
 await tap(mobile,send)
 await storeCheck(mobile,aId,2)
 stage='A03 乙的空列表和创造模式'
 await register(bob,b)
 await drawer(bob,b)
 await bob.locator('#tree').getByText('暂无世界').waitFor()
 await inspect(bob,forbidden)
 await bob.keyboard.press('Escape')
 const bId=await enter(bob,'create',second,'松针落在门前。')
 check(aId!==bId)
 await inspect(bob,forbidden)
 await shot(bob,'create')
 await main.reload()
 await storeCheck(main,aId,2)
 const tab=await page(desk)
 await storeCheck(tab,aId,2)
 check(isDeepStrictEqual(kinds(h),['director','open','chat','director','open']))
 console.log('A03 三个登录上下文，甲电脑重开与手机登录同局，乙空列表，双模式开局通过')

 stage='A06 旧输入清除和独立设备保持登录'
 await main.fill(input,draft)
 await logout(tab,a)
 await empty(main)
 await mobile.reload()
 await storeCheck(mobile,aId,2)
 await login(tab,b,1)
 await resumeOther(main,bId,1)
 await inspect(main,forbidden)
 check(!await main.inputValue(input))
 await main.locator(input).press('Enter')
 await tap(main,'#new')
 await ready(main,0)
 await inspect(main,forbidden)
 check(!await main.inputValue(input)&&h.calls.length===5)
 await logout(tab,b)
 await login(tab,a,2)
 await resumeOther(main,aId,2)

 stage='A06 迟到的旧账号回复'
 await holdResponse(main)
 h.chat=late
 await main.fill(input,'到桥边看看。')
 await tap(main,send)
 await main.waitForFunction(()=>window.gotLate===true)
 check(stored(server.path,aId).at(-1).reply===late)
 await logout(tab,a)
 await empty(main)
 await main.evaluate(watch,forbidden)
 await login(tab,b,1)
 await resumeOther(main,bId,1)
 await main.evaluate(()=>window.releaseDelayed())
 await main.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
 await storeCheck(main,bId,1)
 await inspect(main,forbidden)
 check(!await main.evaluate(()=>window.oldVisible))
 await main.evaluate(()=>window.stopWatch())
 await shot(main,'after-switch')
 check(stored(server.path,aId).length===3&&stored(server.path,bId).length===1&&h.calls.length===6)

 stage='A06 历史返回'
 await logout(tab,b)
 await login(tab,a,3)
 await resumeOther(main,aId,3)
 await main.fill(input,draft)
 await main.evaluate(words=>addEventListener('pageshow',()=>{
   if(words.some(word=>document.body.innerText.includes(word)))window.historyLeak=true
 }),forbidden)
 await main.goto('about:blank')
 await main.addInitScript(watch,forbidden)
 await logout(tab,a)
 await login(tab,b,1)
 await main.goBack()
 await storeCheck(main,bId,1)
 await inspect(main,forbidden)
 check(!await main.evaluate(()=>window.historyLeak||window.oldVisible))
 check(jobs.length===4&&h.calls.length===6)
 await main.close()
 console.log('A06 共享登录双标签，旧输入、迟到的服务端回复和历史返回通过')

 stage='A04 换码和密码找回'
 await mobile.reload()
 await storeCheck(mobile,aId,3)
 await change(mobile,a,'rotateRecovery')
 const rotated=await code(mobile)
 check(rotated!==a.recovery)
 await ready(mobile,3)
 await logout(mobile,a)
 a.password=password()
 await auth(mobile,'resetPassword',a,{recovery:rotated,newPassword:a.password})
 const fresh=await code(mobile)
 check(fresh!==rotated)
 await login(mobile,a,3)
 await logout(tab,b)
 await login(tab,a,3)
 stage='A04 改密与退出所有设备'
 const updated=password()
 await change(mobile,a,'changePassword',updated)
 a.password=updated
 await gate(mobile)
 await tab.reload()
 await empty(tab)
 await login(mobile,a,3)
 await login(tab,a,3)
 await logout(mobile,a,'logoutAll')
 await tab.reload()
 await empty(tab)
 await login(tab,a,3)
 await storeCheck(tab,aId,3)

 stage='A07 注销和同名重新注册'
 await bob.reload()
 await storeCheck(bob,bId,1)
 await change(bob,b,'deleteAccount')
 await gate(bob)
 await register(bob,b)
 await inspect(bob,[...forbidden,second,bId])
 check(stored(server.path,bId).length===0&&stored(server.path,aId).length===3)
 check(jobs.length===4&&isDeepStrictEqual(kinds(h),['director','open','chat','director','open','chat']))
 read(server.path,db=>{
   const row=sql=>db.prepare(sql).get()
   check(row('PRAGMA quick_check').quick_check==='ok')
   check(row('SELECT count(*) n FROM dispatch').n===6)
   check(row('SELECT count(*) n FROM sessions').n===1)
   check(row('SELECT guide_version FROM world_guide_versions').guide_version==='25.10')
 })
 for(const call of h.calls)check(!contains(JSON.stringify(call.body),[a.name,b.name,...secrets]))
 check(!issue&&!blocked)
 console.log('A04/A07 界面流程，换码、找回、改密、退出所有设备、注销及同名空账户通过')
 console.log('受控派发 6，账号操作派发 0，跨来源请求 0。合成截图',evidence)
}catch(error){
 const line=Array.from(error.stack?.matchAll(/v26-browser\.mjs:(\d+):/g)??[],m=>m[1]).join(',')
 console.error('V26.0 浏览器验证失败',stage,'行',line,'网络和隐私检查',!issue&&!blocked)
 process.exitCode=1
}finally{
 await browser?.close()
 await server?.close()
 rmSync(tmp,{recursive:true,force:true})
}

// Two clean logins, one fresh synthetic store per scenario. The browser
// speaks the production protocol; all model results come from peer().
import {createRequire} from 'node:module'
import {join,relative} from 'node:path'
import {fileURLToPath} from 'node:url'
import {lstatSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs'

const root=fileURLToPath(new URL('../',import.meta.url)),home=process.env.HOME
process.chdir(root)
process.umask(0o077)
mkdirSync('.build',{recursive:true})
if(!lstatSync('.build').isDirectory())throw Error('测试目录无效')
const before=process.argv.includes('--before')
const evidence=mkdtempSync(join(root,'.build','v26-2-begin-'+(before?'before-':'after-'))),tmp=join(evidence,'tmp')
mkdirSync(tmp,{mode:0o700})
process.env={HOME:tmp,TMPDIR:tmp,PATH:process.env.PATH,LANG:'en_US.UTF-8',
 PLAYWRIGHT_BROWSERS_PATH:join(home,'Library/Caches/ms-playwright')}
const chromium=createRequire(import.meta.url)(join(home,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')).chromium
const {sandbox,check,same,read,deferred,stream}=await import('./v26-fixture.mjs')
const {unsafe}=await import('./v25-0-fixture.mjs')
const input='#compose textarea',send='#compose [type=submit]',offer='#newAfterConflict'
const text={explore:'  山城的清晨。\n随我去渡口看看。  ',create:'  海边有座灯塔。\n\n从看塔人写起。  '}
const logs=new Map(),contexts=new Set(),faults=new Map()
let server,browser,origin,stage='准备',issue=false,total=0
const tap=(p,s)=>p.viewportSize().width===390?p.tap(s):p.click(s)
const events=(p,...types)=>logs.get(p).filter(b=>types.includes(b.type))
const writes=p=>events(p,'begin','chat')
const wait=(p,type)=>p.waitForResponse(r=>r.url()===origin+'/v26/api'&&r.request().postDataJSON().type===type)
const ready=(p,n=0)=>p.waitForFunction(n=>{
 const f=document.querySelector('#compose textarea')
 return f?.getClientRects().length&&!f.disabled&&document.querySelectorAll('article .reply').length===n
},n)
async function shot(p,name){
 const value=await p.evaluate(()=>document.body.textContent)
 check(!issue&&!unsafe(value)&&!await p.isVisible('#gate')&&!await p.isVisible('#recoveryCode'))
 check(!await p.locator('input[type=password]:visible').count())
 check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
 await p.screenshot({path:join(evidence,name+'.png'),animations:'disabled',mask:[p.locator('#accountName:visible')]})
}
async function login(p,user){
 await p.fill('#authForm input[name=username]',user.username)
 await p.fill('#authForm input[name=password]',user.password)
 await Promise.all([wait(p,'syncHead'),tap(p,'#authForm [type=submit]')])
 await ready(p)
}
async function device(user,phone=false,shared){
 const ctx=shared?.context()??await browser.newContext({viewport:phone?{width:390,height:844}:{width:1366,height:850},
   hasTouch:phone,isMobile:phone,serviceWorkers:'block'})
 if(!shared){
   contexts.add(ctx)
   ctx.setDefaultTimeout(7500)
   ctx.on('weberror',()=>{issue=true})
   await ctx.routeWebSocket('**/*',socket=>{issue=true;return socket.close()})
   await ctx.route('**/*',route=>{
     const req=route.request(),url=new URL(req.url())
     if(url.origin!==origin){issue=true;return route.abort()}
     if(url.pathname==='/v26/api'){
       const h=req.headers()
       if(!h['x-qianjing-page']||h['x-qianjing-client']!=='v26'||unsafe(req.postData()))issue=true
       const p=req.frame().page(),body=req.postDataJSON()
       logs.get(p).push(body)
       if(faults.get(p)?.type===body.type){
         const {apply}=faults.get(p)
         faults.delete(p)
         return apply(route).catch(()=>{issue=true;return route.abort().catch(()=>{})})
       }
     }
     return route.continue()
   })
 }
 const p=await ctx.newPage()
 logs.set(p,[])
 await p.goto(server.url)
 if(shared)await ready(p)
 else await login(p,user)
 return p
}
function once(p,type,apply){
 check(!faults.has(p))
 faults.set(p,{type,apply})
}
async function pair(tabs=false){
 const user=await server.client().register()
 const a=await device(user),b=await device(user,true,tabs?a:null)
 return [a,b]
}
async function fill(p,mode){
 await tap(p,'#worldModes input[value='+mode+']')
 await p.fill(input,text[mode])
}
async function retained(p,mode){
 await ready(p)
 check(await p.inputValue(input)===text[mode]&&await p.isChecked('#worldModes input[value='+mode+']'))
}
async function drawer(p){
 if(p.viewportSize().width===390)await tap(p,'#shelf')
 else{await tap(p,'#more');await tap(p,'#worlds')}
 await p.locator('#drawer').waitFor()
}
async function create(p){
 await drawer(p)
 await tap(p,'#create')
 await p.locator('#drawer').waitFor({state:'hidden'})
}
function snapshot(){
 return read(server.path,db=>db.prepare('SELECT s.world,s.rev,s.checksum,s.updated,w.world_mode AS mode,r.ticket,r.state,m.turn,m.player,m.reply '+
   'FROM sessions s LEFT JOIN world_modes w USING(world) LEFT JOIN requests r USING(world) LEFT JOIN messages m USING(world,ticket) ORDER BY s.rowid').all())
}
function saved(rows,kinds){
 same(snapshot(),rows)
 same(server.h.calls.map(c=>c.kind),kinds)
 check(server.count()===kinds.length&&!issue)
}
const normal=['director','open']
async function verify(p,mode,old=[]){
 await ready(p,1)
 const id=await p.locator('article').getAttribute('data-world')
 const rows=snapshot(),row=rows.at(-1),job=writes(p).at(-1)
 same(rows.slice(0,-1),old)
 check(row.world===id&&!old.some(v=>v.world===id)&&row.rev===1&&row.turn===1&&row.state==='done')
 check(job.type==='begin'&&job.brief===text[mode]&&job.worldMode===mode&&row.ticket===job.ticket&&row.mode===mode&&row.player===text[mode]&&row.reply===server.h.open)
 check(await p.locator('.player').textContent()===row.player&&await p.locator('.reply').innerText()===row.reply)
 return rows
}
async function reject(p,mode,hold=false){
 const [res,restore]=await Promise.all([wait(p,'begin'),wait(p,'restore'),tap(p,send)])
 const data=JSON.parse((await res.text()).trim().split('\n').at(-1))
 check((data.status??res.status())===409&&restore.status()===404)
 const job=writes(p).at(-1),receipt=restore.request().postDataJSON()
 check(job.type==='begin'&&job.id===null&&job.brief===text[mode]&&job.worldMode===mode&&job.ticket===receipt.ticket)
 if(!hold)await retained(p,mode)
 return job
}
const note='这个账号已在别处开局，草稿已保留。'
async function confirmed(p){
 await p.locator(offer).waitFor()
 check((await p.innerText('body')).includes(note)&&await p.innerText(offer)==='新建世界')
 const types=events(p,'begin','restore','worlds','read').map(b=>b.type)
 same(types.slice(types.indexOf('begin'),types.indexOf('begin')+3),['begin','restore','worlds'])
 check(!events(p,'read').length)
}
async function conflict(){
 stage='N1 两端空白'
 const [a,b]=await pair()
 await fill(b,'create')
 await fill(a,'explore')
 saved([],[])
 stage='N1 首局'
 await tap(a,send)
 const first=await verify(a,'explore')
 check(writes(a).length===1&&writes(a)[0].id===null)
 saved(first,normal)
 stage='N1 首次保护'
 const job=await reject(b,'create')
 check(writes(b).length===1)
 saved(first,normal)
 if(!before)await confirmed(b)
 await shot(b,'N1-first')
 stage='N1 侧栏明确新建'
 await create(b)
 await retained(b,'create')
 check(!await b.isVisible(offer)&&!(await b.innerText('body')).includes(note))
 check(writes(b).length===1)
 saved(first,normal)
 stage='N1 新建后手动发送'
 if(before){
   await reject(b,'create')
   check(writes(b).length===2)
   saved(first,normal)
   await shot(b,'N1-again')
   console.log('N1 修复前复现。首次 409 → 原票 404 → 侧栏新建再发 409 → 原票 404，仍带空 ID。仅 1 局 1 轮，受控派发 2')
 }else{
   await tap(b,send)
   const both=await verify(b,'create',first)
   check(writes(b).length===2&&!Object.hasOwn(writes(b)[1],'id')&&writes(b)[1].ticket!==job.ticket)
   saved(both,normal.concat(normal))
   await shot(b,'N1-again')
   console.log('N1 侧栏新建后新票一次成功，原局不变，两局各 1 轮，冲突派发 0，合计 4')
 }
}
// Also exercise a real non-streaming server error. Change its wording so
// a client that matches a Chinese error string cannot pass this branch.
async function reverseConflict(){
 stage='N1 反向 JSON 保护'
 const [a,b]=await pair()
 await fill(a,'explore')
 await fill(b,'create')
 await tap(b,send)
 const first=await verify(b,'create')
 once(a,'begin',async route=>{
   const response=await route.fetch({headers:{...await route.request().allHeaders(),accept:'application/json'},maxRedirects:0})
   check(response.status()===409)
   await route.fulfill({response,json:{error:'受控冲突'}})
 })
 const job=await reject(a,'explore')
 await confirmed(a)
 saved(first,normal)
 await shot(a,'N1-reverse')
 await tap(a,offer)
 await retained(a,'explore')
 check(writes(a).length===1&&!await a.isVisible(offer)&&!(await a.innerText('body')).includes(note))
 saved(first,normal)
 await tap(a,send)
 const both=await verify(a,'explore',first)
 check(writes(a).length===2&&!Object.hasOwn(writes(a)[1],'id')&&writes(a)[1].ticket!==job.ticket)
 saved(both,normal.concat(normal))
 console.log('N1 反向普通 JSON 409 仍按原票核对，提示按钮打开后主动另发，2 局各 1 轮，派发 4')
}
async function visit(p,id){
 await drawer(p)
 const row='#tree .folder[data-world="'+id+'"]'
 await p.locator(row).waitFor()
 if(await p.getAttribute(row,'aria-expanded')!=='true')await tap(p,row)
 await tap(p,'#tree .entry[data-world="'+id+'"][data-turn="1"]')
 await ready(p,1)
 check(await p.locator('article').getAttribute('data-world')===id)
}
async function explicit(reverse=false,tabs=false){
 stage='N2 明确新建 '+(tabs?'双标签':reverse?'桌面':'手机')
 const pairOfPages=await pair(tabs)
 const [firstPage,p]=reverse?pairOfPages.reverse():pairOfPages
 const firstMode=reverse?'create':'explore',mode=reverse?'explore':'create'
 await fill(p,mode)
 await fill(firstPage,firstMode)
 await tap(firstPage,send)
 const first=await verify(firstPage,firstMode)
 check(writes(firstPage).length===1&&writes(firstPage)[0].id===null)
 await create(p)
 await retained(p,mode)
 check(!writes(p).length&&!events(p,'read').length)
 saved(first,normal)
 // Hold the real opening long enough for the second pointer press.
 const entered=deferred(),release=deferred(),reply=server.h.open
 server.h.open=async()=>{entered.resolve();await release.promise;return reply}
 try{
   await tap(p,send)
   await bound(entered.promise)
   check(await p.isDisabled(send))
   const rect=await p.locator(send).boundingBox()
   check(rect)
   const x=rect.x+rect.width/2,y=rect.y+rect.height/2
   if(p.viewportSize().width===390)await p.touchscreen.tap(x,y)
   else await p.mouse.click(x,y)
   await p.locator('#compose').evaluate(form=>form.requestSubmit())
   check(writes(p).length===1&&!Object.hasOwn(writes(p)[0],'id'))
   const interim=snapshot()
   check(interim.length===2&&interim[1].state==='busy'&&!interim[1].rev)
   same(interim.slice(0,1),first)
   saved(interim,normal.concat(normal))
 }finally{server.h.open=reply;release.resolve()}
 const both=await verify(p,mode,first)
 check(!await p.isVisible(offer))
 await visit(p,first[0].world)
 check(!await p.inputValue(input))
 // Neither viewing the other world nor returning to the opening creates
 // anything. A draft prepared inside that world stays with that world.
 const local='这句只留在第一局。'
 await p.fill(input,local)
 if(reverse)await tap(p,'#new')
 else await create(p)
 await ready(p)
 check(!await p.inputValue(input))
 await visit(p,first[0].world)
 check(await p.inputValue(input)===local&&writes(p).length===1)
 saved(both,normal.concat(normal))
 console.log(stage,'两局各 1 轮，连点仅一次提交，查看与切换不写入，派发 4')
}
async function bound(value){
 let timer
 try{return await Promise.race([value,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error()),7000)})])}
 finally{clearTimeout(timer)}
}
// Keep the browser's HTTP path and the server's single-writer lease intact.
// Only the controlled peer pauses. Waiting must never queue a second write.
async function busy(fail=false){
 stage=fail?'N3 忙后尚无完成局':'N3 正忙'
 const [a,b]=await pair()
 await fill(b,'create')
 await fill(a,'explore')
 const entered=deferred(),release=deferred(),reply=server.h.open
 server.h.open=async()=>{
   entered.resolve()
   await release.promise
   return fail?stream('未完',{done:false}):reply
 }
 let job
 try{
   await tap(a,send)
   await bound(entered.promise)
   const [catalog,request]=await Promise.all([wait(b,'worlds'),reject(b,'create',true)])
   job=request
   const rows=(await catalog.json()).items
   check(rows.length===1&&rows[0].busy&&!rows[0].rev)
   const interim=snapshot()
   check(interim.length===1&&interim[0].state==='busy'&&interim[0].ticket!==job.ticket&&!interim[0].rev)
   await b.locator('#status').filter({hasText:'核对开局'}).waitFor()
   check(await b.isDisabled(send)&&!await b.isVisible(offer))
   await b.locator('#compose').evaluate(form=>form.requestSubmit())
   check(writes(b).length===1)
   saved(interim,normal)
   if(!fail)await shot(b,'N3-busy')
 }finally{server.h.open=reply;release.resolve()}
 if(fail)await retained(a,'explore')
 else await verify(a,'explore')
 const finished=snapshot()
 await retained(b,'create')
 check(finished.length===1&&writes(b).length===1&&events(b,'worlds').length>=2)
 check(events(b,'restore').filter(r=>r.ticket===job.ticket).length>=2)
 saved(finished,normal)
 if(!fail){
   await confirmed(b)
   console.log('N3 忙时不排队，解除后只读查原票，仍 1 局 1 轮，派发 2')
   return
 }
 check(!await b.isVisible(offer)&&finished[0].state==='failed'&&!finished[0].rev)
 await create(b)
 await retained(b,'create')
 saved(finished,normal)
 await tap(b,send)
 const both=await verify(b,'create',finished)
 check(writes(b).length===2&&writes(b)[1].id===null&&writes(b)[1].ticket===job.ticket)
 saved(both,normal.concat(normal))
 console.log('N3 仅有未完成局时不开冲突入口，主动重试保留空 ID 和原票，原局 0 轮、新局 1 轮，派发 4')
}
async function offline(){
 stage='N3 原票核对时断线'
 const [a,b]=await pair()
 await fill(b,'create')
 await fill(a,'explore')
 await tap(a,send)
 const first=await verify(a,'explore')
 once(b,'restore',async route=>{
   await b.context().setOffline(true)
   await route.abort('internetdisconnected')
 })
 const [res]=await Promise.all([wait(b,'begin'),tap(b,send)])
 check((await res.json()).status===409)
 await b.waitForFunction(()=>!navigator.onLine)
 await b.locator('#status').filter({hasText:'重新连接'}).waitFor()
 check(!await b.isVisible(offer)&&await b.isDisabled(send))
 await b.locator('#compose').evaluate(form=>form.requestSubmit())
 check(!events(b,'worlds').length&&writes(b).length===1)
 saved(first,normal)
 await shot(b,'N3-offline')
 await b.context().setOffline(false)
 await retained(b,'create')
 await b.locator(offer).waitFor()
 const checks=events(b,'restore').filter(r=>r.ticket)
 check(writes(b).length===1&&checks.length>=2&&checks.every(r=>r.ticket===writes(b)[0].ticket))
 saved(first,normal)
 console.log('N3 核对时断网禁发，重连只查原票并恢复多行稿，仍 1 局 1 轮，派发 2')
}
// Reload during a genuinely pending opening. The new document has no
// in-memory job, so its first full restore must rebuild the observer from
// the tab's ticket. A second read sees a busy delta without player text.
async function observeOpening(){
 stage='N3 刷新后观察原票'
 const [,b]=await pair()
 await fill(b,'create')
 const entered=deferred(),release=deferred(),reply=server.h.open
 server.h.open=async()=>{entered.resolve();await release.promise;return reply}
 let initial,job
 try{
   await tap(b,send)
   await bound(entered.promise)
   job=writes(b)[0]
   initial=snapshot()
   check(job.id===null&&initial.length===1&&initial[0].state==='busy'&&initial[0].ticket===job.ticket)
   check(initial[0].checksum&&!initial[0].turn&&!initial[0].rev)
   const [response]=await Promise.all([wait(b,'restore'),b.reload()])
   const full=await response.json()
   check(response.request().postDataJSON().ticket===job.ticket&&full.id===initial[0].world)
   check(full.pending?.ticket===job.ticket&&full.pending.state==='busy'&&full.pending.phase==='open')
   check(full.pending.input===text.create&&full.pending.worldMode==='create')
   await b.locator('article.pending .player').waitFor()
   check(await b.locator('.player').textContent()===text.create&&await b.isDisabled(send)&&!await b.isVisible(offer))
   await b.locator('#compose').evaluate(form=>form.requestSubmit())
   await shot(b,'N3-observe')
   const follow=await wait(b,'restore'),delta=await follow.json()
   check(follow.request().postDataJSON().id===full.id&&delta.mode==='delta'&&delta.fromRev===0)
   check(delta.pending?.ticket===job.ticket&&delta.pending.state==='busy'&&!Object.hasOwn(delta.pending,'input'))
   saved(initial,normal)
 }finally{server.h.open=reply;release.resolve()}
 const done=await verify(b,'create')
 const receipts=events(b,'restore').filter(r=>r.ticket)
 check(receipts.length>=3&&receipts.every(r=>r.ticket===job.ticket))
 check(!await b.inputValue(input)&&!await b.isVisible(offer)&&writes(b).length===1)
 check(done[0].world===initial[0].world&&done[0].checksum===initial[0].checksum)
 saved(done,normal)
 console.log('N3 开场处理中刷新，原票全量和增量核对后恢复，1 次提交、1 局 1 轮，设计 1、开场 1')
}
async function storedDesign(){
 stage='N3 保存设计后开场失败'
 const [,b]=await pair()
 await fill(b,'create')
 const reply=server.h.open
 server.h.open=stream('未完',{done:false})
 const [restore]=await Promise.all([wait(b,'restore'),tap(b,send)])
 const pending=await restore.json()
 await retained(b,'create')
 const initial=snapshot(),job=writes(b)[0]
 check(initial.length===1&&initial[0].state==='failed'&&!initial[0].rev&&!initial[0].turn&&initial[0].checksum)
 check(job.id===null&&pending.pending?.ticket===job.ticket&&pending.pending.state==='failed'&&!await b.isVisible(offer))
 saved(initial,normal)
 await shot(b,'N3-incomplete')
 server.h.open=reply
 await tap(b,send)
 const done=await verify(b,'create')
 check(writes(b).length===2&&writes(b)[1].ticket===job.ticket&&done[0].world===initial[0].world)
 check(done[0].checksum===initial[0].checksum)
 saved(done,normal.concat('open'))
 console.log('N3 已存 C 后开场中断，原票重试复用原设计，1 局 1 轮，设计 1、开场 2')
}
async function lost(){
 stage='N3 已提交回包丢失'
 const [,b]=await pair()
 await fill(b,'create')
 let committed
 once(b,'begin',async route=>{
   const response=await route.fetch({maxRedirects:0})
   check(response.ok())
   committed=snapshot()
   check(committed.length===1&&committed[0].rev===1&&committed[0].state==='done')
   await route.abort('connectionreset')
 })
 const [res]=await Promise.all([wait(b,'restore'),tap(b,send)])
 const result=await res.json()
 check(result.saved&&result.rev===1&&res.request().postDataJSON().ticket===writes(b)[0].ticket)
 await verify(b,'create')
 check(writes(b).length===1&&!await b.inputValue(input)&&!await b.isVisible(offer))
 saved(committed,normal)
 console.log('N3 提交成功后丢回包，只查原票恢复原局，1 次提交、1 局 1 轮，派发 2')
}
async function logout(p){
 await drawer(p)
 await tap(p,'#accountSettings')
 await tap(p,'#logout')
 await p.locator('#authForm[data-type=login]').waitFor()
 check(!await p.isVisible(input)&&!await p.isVisible(offer))
}
async function late(){
 stage='N3 核对列表时退出和换号'
 const [a,b]=await pair()
 const other=server.client(),user=await other.register()
 await fill(b,'create')
 await fill(a,'explore')
 await tap(a,send)
 const first=await verify(a,'explore')
 const entered=deferred(),release=deferred(),sent=deferred()
 once(b,'worlds',async route=>{
   const response=await route.fetch({maxRedirects:0})
   check((await response.json()).items[0].id===first[0].world)
   entered.resolve()
   await release.promise
   // A login change can cancel the browser request before the late reply.
   try{await route.fulfill({response})}finally{sent.resolve()}
 })
 const job=await reject(b,'create',true)
 try{
   await bound(entered.promise)
   await logout(b)
   check(!await b.inputValue(input)&&!await b.locator('article').count())
   await login(b,user)
 }finally{release.resolve()}
 await bound(sent.promise)
 await b.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
 await ready(b)
 const exposed=await b.evaluate(()=>[document.body.textContent,document.querySelector('textarea').value,
   JSON.stringify([sessionStorage,localStorage])].join(' '))
 for(const key of [note,first[0].world,job.ticket,text.create.trim().split('\n')[0],text.explore.trim().split('\n')[0]])
   check(!exposed.includes(key))
 check(!await b.isVisible(offer)&&!await b.inputValue(input)&&writes(b).length===1)
 check(!(await other.act({type:'worlds'})).items.length)
 saved(first,normal)
 await shot(b,'N3-other-login')
 await fill(b,'explore')
 await tap(b,send)
 const both=await verify(b,'explore',first)
 check(writes(b).length===2&&writes(b)[1].id===null&&writes(b)[1].ticket!==job.ticket)
 const visible=(await other.act({type:'worlds'})).items
 check(visible.length===1&&visible[0].id===both[1].world)
 saved(both,normal.concat(normal))
 console.log('N3 核对时退出换号，迟到结果无效，新账号首次仍有保护，两账号各 1 局 1 轮，派发 4')
}
async function run(test){
 server=await sandbox()
 const url=new URL(server.url)
 check(url.hostname==='127.0.0.1'&&!['4177','4178','4179','4181','18672'].includes(url.port))
 origin=url.origin
 try{
   await test()
   check(!faults.size)
   total+=server.count()
 }finally{
   for(const ctx of contexts)await ctx.close()
   contexts.clear()
   logs.clear()
   faults.clear()
   await server.close()
 }
}
try{
 console.log('开局浏览器脱敏截图',relative(root,evidence))
 browser=await chromium.launch({env:process.env,args:['--disable-background-networking','--no-proxy-server',
   '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 await run(conflict)
 if(!before){
   await run(observeOpening)
   await run(reverseConflict)
   await run(explicit)
   await run(()=>explicit(true))
   await run(()=>explicit(false,true))
   await run(busy)
   await run(()=>busy(true))
   await run(offline)
   await run(storedDesign)
   await run(lost)
   await run(late)
 }
 check(!issue)
 console.log('受控派发',total,'外联 0')
}catch(e){
 const lines=[...e.stack?.matchAll(/v26-2-begin-browser\.mjs:(\d+):/g)??[]].map(m=>m[1]).join(',')
 console.error('V26.2 开局浏览器未通过',stage,lines,['EPERM','EACCES'].includes(e.code)?e.code:'')
 process.exitCode=1
}finally{
 await browser?.close()
 rmSync(tmp,{recursive:true,force:true})
}

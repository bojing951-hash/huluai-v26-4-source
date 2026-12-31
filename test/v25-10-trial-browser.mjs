// Run with Node and the project's existing Chromium. No live launcher, browser
// profile, shared database, or provider credential is used.
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {lstatSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {createRequire} from 'node:module'
import {isAbsolute,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=resolve(fileURLToPath(new URL('../',import.meta.url)))
const build=join(root,'.build'),home=process.env.HOME
const candidate=process.env.QJ2510_TEST_CANDIDATE??join(build,'v25-10-lab','10')
assert.ok(isAbsolute(candidate)&&lstatSync(candidate).isDirectory())
process.chdir(root)
process.umask(0o077)
assert.ok(lstatSync(build).isDirectory())
const workspace=mkdtempSync(join(build,'trial2510-')),tmp=join(workspace,'tmp')
mkdirSync(tmp,{mode:0o700})
process.env={PATH:process.env.PATH,HOME:workspace,LANG:'en_US.UTF-8',TMPDIR:tmp,
 PLAYWRIGHT_BROWSERS_PATH:join(home,'Library/Caches/ms-playwright')}
let browser,server
try{
 const {chromium}=createRequire(import.meta.url)(join(home,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'))
 const {controlledTrial}=await import('../tools/v25-10-trial.mjs')
 const {peer,unsafe,read}=await import('./v25-0-fixture.mjs')
 const {same,kinds,stored}=await import('./v25-5-check.mjs')
 const h=peer(),db=join(workspace,'v25-10-trial','trial.sqlite')
 server=await controlledTrial({candidate,workspace,limit:12,request:h.request,inspectBody:h.inspectBody})
 const {address,port}=server.address()
 assert.ok(address==='127.0.0.1'&&port>0&&![4177,4178,4179,18672].includes(port))
 const origin='http://127.0.0.1:'+port
 browser=await chromium.launch({env:process.env,args:['--disable-background-networking','--no-proxy-server',
   '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 const worlds=new Set()
 let remote=0
 for(const [width,height,phone] of [[1366,850,false],[390,844,true]])for(const mode of ['explore','create']){
   const ctx=await browser.newContext({viewport:{width,height},isMobile:phone,hasTouch:phone,serviceWorkers:'block'})
   ctx.setDefaultTimeout(10000)
   const jobs=[],initial=h.calls.length
   let issue=false
   const audit=value=>{if(unsafe(value)||value.includes('guideRevision'))issue=true}
   ctx.on('console',m=>{if(m.type()==='error')issue=true;audit(m.text())})
   ctx.on('weberror',()=>{issue=true})
   await ctx.routeWebSocket('**/*',socket=>{remote++;return socket.close()})
   await ctx.route('**/*',route=>{
     const req=route.request(),url=new URL(req.url())
     if(url.origin!==origin){remote++;return route.abort()}
     if(url.pathname==='/api'){
       const body=req.postDataJSON()
       audit(JSON.stringify(body))
       if(body.type==='begin'||body.type==='chat')jobs.push(body)
     }
     return route.continue()
   })
   const p=await ctx.newPage(),box=p.locator('textarea'),submit=p.locator('form [type=submit]')
   const tap=locator=>phone?locator.tap():locator.click()
   const ready=async count=>{
     await p.waitForFunction(n=>!document.querySelector('textarea').disabled&&document.querySelectorAll('.reply').length===n,count)
     audit(await p.locator('body').textContent())
     assert.ok(!issue&&!remote)
     assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
   }
   try{
     await p.goto(origin+'/')
     await ready(0)
     assert.ok(await p.locator('#worldModes input[value=explore]').isChecked())
     const brief=mode==='create'?'给我一座灯塔。\n其余自行补全。':'到河口走一走。'
     if(mode==='create')await tap(p.locator('#worldModes input[value=create]'))
     await box.fill(brief)
     assert.equal(h.calls.length,initial)
     if(!phone&&mode==='explore')await box.press('Enter')
     else await tap(submit)
     await ready(1)
     assert.ok(jobs.length===1&&jobs[0].brief===brief&&jobs[0].worldMode===mode)
     assert.ok(await p.locator('.reply').innerText()===h.open)
     const id=await p.locator('article').getAttribute('data-world')
     assert.ok(id&&!worlds.has(id))
     worlds.add(id)
     const action='低头看看石阶。'
     await box.fill(action)
     await tap(submit)
     await ready(2)
     assert.ok(jobs.length===2&&jobs[1].id===id&&jobs[1].action===action&&!('worldMode' in jobs[1]))
     same(kinds(h).slice(initial),['director','open','chat'])
     await p.reload()
     await ready(2)
     assert.equal(h.calls.length,initial+3)
     assert.equal(jobs.length,2)
     same(await p.locator('.player').allTextContents(),[brief,action])
     same(await p.locator('.reply').allInnerTexts(),[h.open,h.chat])
     same(stored(db,id),[{turn:1,player:brief,reply:h.open},{turn:2,player:action,reply:h.chat}])
     const row=read(db,d=>d.prepare('SELECT world_mode,guide_version FROM world_modes JOIN world_guide_versions USING(world) WHERE world=?').get(id))
     same(row,{world_mode:mode,guide_version:'25.10'})
     same((await ctx.cookies()).map(c=>c.name),['qj24_'+port])
     console.log(width+'×'+height,mode,'开局、续聊、刷新通过，刷新派发 0')
   }finally{await ctx.close()}
 }
 assert.equal(remote,0)
 assert.equal(worlds.size,4)
 read(db,d=>{
   assert.equal(d.prepare('SELECT count(*) AS n FROM dispatch').get().n,12)
   assert.equal(d.prepare('SELECT source FROM batches').get().source,'controlled')
   assert.equal(d.prepare('PRAGMA quick_check').get().quick_check,'ok')
 })
 console.log('Chromium 4/4，受控派发 12，浏览器非本次来源请求 0，真实模型调用 0')
}finally{
 await browser?.close()
 if(server?.listening){
   const closed=once(server,'close')
   server.close()
   server.closeAllConnections()
   await closed
 }
 rmSync(workspace,{recursive:true,force:true})
}

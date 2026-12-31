// M4. Each case starts a fresh account database. Observe the real 429 from
// reserve(), including the terminal NDJSON frame after a saved design.
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {lstatSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs'

const root=fileURLToPath(new URL('../',import.meta.url)),home=process.env.HOME
process.chdir(root)
process.umask(0o077)
mkdirSync('.build',{recursive:true})
if(!lstatSync('.build').isDirectory())throw Error('测试目录无效')
const tmp=mkdtempSync(join(root,'.build','v26-limit-'))
process.env={HOME:tmp,TMPDIR:tmp,LANG:'en_US.UTF-8',PATH:process.env.PATH,
 PLAYWRIGHT_BROWSERS_PATH:join(home,'Library/Caches/ms-playwright')}
const {chromium}=createRequire(import.meta.url)(join(home,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'))
const {sandbox,read,check,same}=await import('./v26-fixture.mjs')
const {unsafe}=await import('./v25-0-fixture.mjs')
const input='#compose textarea',send='#compose [type=submit]',draft='沿河走。\n先看一下桥下。'
let browser
async function exhausted(opening){
 const limit=opening?1:2,rev=opening?0:1,type=opening?'begin':'chat'
 const server=await sandbox(null,{limit})
 let ctx
 try{
   const {origin,hostname,port}=new URL(server.url)
   check(hostname==='127.0.0.1'&&Number(port)>0&&![4177,4178,4179,4181,4182,4183].includes(Number(port)))
   const client=server.client(),who=await client.register()
   if(!opening)await client.begin('在河边巡查。')
   ctx=await browser.newContext({serviceWorkers:'block',viewport:opening?{width:390,height:844}:{width:1366,height:850}})
   ctx.setDefaultTimeout(7000)
   let fault=false,writes=0
   ctx.on('weberror',()=>{fault=true})
   await ctx.routeWebSocket('**/*',socket=>{fault=true;return socket.close()})
   await ctx.route('**/*',route=>{
     const req=route.request(),url=new URL(req.url())
     if(url.origin!==origin){fault=true;return route.abort()}
     if(url.pathname==='/v26/api'&&['begin','chat'].includes(req.postDataJSON().type))writes++
     return route.continue()
   })
   const p=await ctx.newPage()
   const wait=action=>p.waitForResponse(r=>r.url()===origin+'/v26/api'&&r.request().postDataJSON().type===action)
   await p.goto(server.url)
   await p.fill('#authForm input[name=username]',who.username)
   await p.fill('#authForm input[name=password]',who.password)
   await Promise.all([wait('syncHead'),p.click('#authForm [type=submit]')])
   await p.fill(input,draft)
   const [response,lookup]=await Promise.all([wait(type),wait('restore'),p.click(send)])
   const message=JSON.parse((await response.text()).trim().split('\n').at(-1))
   check((message.status??response.status())===429&&message.error.includes('请求已达上限'))
   const receipt=(await lookup.json()).pending
   check(receipt.state==='failed'&&receipt.input===draft&&receipt.ticket===response.request().postDataJSON().ticket)
   await p.locator('#status.error').waitFor()
   await Promise.all([wait('syncHead'),p.evaluate(()=>window.dispatchEvent(new Event('focus')))])
   await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
   check(await p.innerText('#status')===message.error&&await p.isEditable(input)&&await p.inputValue(input)===draft)
   check(await p.locator('#log .reply').count()===rev&&!unsafe(await p.innerText('body')))
   if(!opening)check(await p.locator('#log .reply').innerText()===server.h.open)
   check(!fault&&writes===1&&server.count()===limit)
   same(server.h.calls.map(c=>c.kind),opening?['director']:['director','open'])
   read(server.path,db=>{
     const saved=db.prepare('SELECT rev,manual FROM sessions').all()
     check(saved.length===1&&saved[0].rev===rev&&saved[0].manual===server.h.director)
     check(db.prepare('SELECT count(*) n FROM messages').get().n===rev)
     check(db.prepare("SELECT count(*) n FROM requests WHERE state='failed'").get().n===1)
   })
   console.log('M4',opening?'开场达限':'续聊达限','429 可见，原文和已存进度保留，焦点核对无重发，受控派发',limit)
 }finally{
   await ctx?.close()
   await server.close()
 }
}
try{
 browser=await chromium.launch({env:process.env,args:['--disable-background-networking','--no-proxy-server',
   '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 await exhausted(true)
 await exhausted(false)
}catch(e){
 const lines=[...e.stack?.matchAll(/v26-3-limit-browser\.mjs:(\d+):/g)??[]].map(m=>m[1]).join(',')
 console.error('M4 达限浏览器未通过',lines)
 process.exitCode=1
}finally{
 await browser?.close()
 rmSync(tmp,{recursive:true,force:true})
}

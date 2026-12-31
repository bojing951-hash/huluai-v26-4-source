// Two logins against a fresh controlled server. No auth fields, receipts,
// generated text or Playwright diagnostics may be written to the report.
import {createRequire} from 'node:module'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {lstatSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs'

const root=fileURLToPath(new URL('../',import.meta.url)),home=process.env.HOME
process.chdir(root)
process.umask(0o077)
mkdirSync('.build',{recursive:true})
if(!lstatSync('.build').isDirectory())throw Error('测试目录无效')
const tmp=mkdtempSync(join(root,'.build','v26-failure-'))
process.env={HOME:tmp,TMPDIR:tmp,LANG:'en_US.UTF-8',PATH:process.env.PATH,
 PLAYWRIGHT_BROWSERS_PATH:join(home,'Library/Caches/ms-playwright')}
const {chromium}=createRequire(import.meta.url)(join(home,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'))
const {sandbox,next,secret,stream,check,read,deferred}=await import('./v26-fixture.mjs')
let server,browser,stage='准备',unsafe=false
try{
 server=await sandbox()
 const {origin,hostname,port}=new URL(server.url)
 check(hostname==='127.0.0.1'&&!['4177','4178','4179','4181','18672'].includes(port))
 stage='合成登录'
 const client=server.client(),{username,password}=await client.register()
 const state=await client.begin('在城里当学徒。')
 stage='启动隔离浏览器'
 browser=await chromium.launch({env:process.env,args:['--disable-background-networking','--no-proxy-server',
   '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
 const ctx=await browser.newContext({serviceWorkers:'block'}),sent=[]
 ctx.setDefaultTimeout(7000)
 ctx.on('weberror',()=>{unsafe=true})
 await ctx.routeWebSocket('**/*',socket=>{unsafe=true;return socket.close()})
 await ctx.route('**/*',route=>{
   const req=route.request(),url=new URL(req.url())
   if(url.origin!==origin){unsafe=true;return route.abort()}
   if(url.pathname==='/v26/api'){
     const data=req.postDataJSON()
     if(data.type==='chat'||data.type==='begin')sent.push(data)
   }
   return route.continue()
 })
 stage='浏览器登录'
 const page=await ctx.newPage(),input='#compose textarea',submit='#compose [type=submit]'
 const wait=type=>page.waitForResponse(r=>r.url()===origin+'/v26/api'&&r.request().postDataJSON().type===type)
 const focus=()=>page.evaluate(()=>window.dispatchEvent(new Event('focus')))
 const ready=rev=>page.waitForFunction(n=>document.querySelectorAll('#log .reply').length===n&&
   !document.querySelector('#compose textarea').disabled,rev)
 await page.goto(server.url)
 await page.fill('#authForm input[name=username]',username)
 await page.fill('#authForm input[name=password]',password)
 await Promise.all([wait('syncHead'),page.click('#authForm [type=submit]')])
 await ready(1)
 stage='核对当前密码'
 for(const id of ['more','worlds','accountSettings','rotateRecovery'])await page.click('#'+id)
 await page.fill('#settingsForm input[name=password]',secret())
 await page.click('#settingsForm [type=submit]')
 await page.locator('#settingsError:not(:empty)').waitFor()
 check(await page.isEnabled('#settingsForm input[name=password]')&&!await page.isVisible('#gate'))
 await page.click('#backToAccount')
 await page.click('#closeAccount')
 stage='失联时遮蔽与联网恢复'
 await ctx.setOffline(true)
 await focus()
 await page.locator('#verifyAgain').waitFor()
 check(!await page.isVisible(input)&&!await page.isVisible('#log'))
 await Promise.all([wait('syncHead'),ctx.setOffline(false)])
 await ready(1)
 check(await page.isVisible(input)&&!await page.isVisible('#verifyAgain')&&server.count()===2)
 console.log('A04/S07 错误当前密码不误退，失联核验遮蔽，重连恢复原局')
 async function remoteFailure(s,text){
   const job=next(s,text)
   server.h.chat=stream('未完',{done:false})
   const failed=await client.request(job)
   check(failed.status===503)
   const [restored]=await Promise.all([wait('restore'),focus()])
   const data=await restored.json()
   check(data.mode==='delta'&&data.rev===s.rev&&!data.turns.length&&data.pending?.ticket===job.ticket)
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
   return job
 }
 stage='跨端发现失败与同票重试'
 const first=await remoteFailure(state,'  看看手上的东西。\r\n暂不行动。  ')
 check(!sent.length&&(await page.inputValue(input))===first.action.replace('\r\n','\n'))
 server.h.chat='手边有一件木器。'
 await Promise.all([wait('syncHead'),page.click(submit)])
 await ready(2)
 check(sent.length===1&&sent[0].ticket===first.ticket&&sent[0].action===first.action)
 stage='已有草稿不被远端失败输入覆盖'
 const draft='我正在写的草稿。'
 await page.fill(input,draft)
 const second=await remoteFailure({...state,rev:2},'朝院子里看。')
 check(await page.inputValue(input)===draft&&sent.length===1&&server.count()===5)
 stage='修改失败输入须经明确确认'
 await page.reload()
 await ready(2)
 check(await page.inputValue(input)===second.action)
 await page.fill(input,'改为听外面的动静。')
 await page.click(submit)
 await page.locator('#confirmSend').waitFor()
 check(sent.length===1&&server.count()===5)
 server.h.chat='听见水声。'
 await page.click('#confirmSend')
 await ready(3)
 check(sent.length===2&&sent[1].ticket!==second.ticket&&sent[1].rev===2)
 const count=read(server.path,db=>db.prepare('SELECT count(*) AS n FROM messages WHERE world=?').get(state.id).n)
 check(count===3&&server.count()===6&&!unsafe)
 console.log('S04/S05/D3 远端失败未覆盖本页输入，同文保留原换行和原票，改文经确认仅提交一次')
 stage='同进度并发时保留失败方草稿'
 const losing='我去问问掌柜。',winning='我到门外看看。'
 await page.fill(input,losing)
 const entered=deferred(),release=deferred()
 server.h.chat=async()=>{entered.resolve();await release.promise;return '门外下起小雨。'}
 const other=client.act(next({...state,rev:3},winning))
 try{
   await Promise.race([entered.promise,other.then(()=>check(false))])
   const [response]=await Promise.all([wait('chat'),page.click(submit)])
   check((await response.json()).status===409&&server.count()===7)
 }finally{release.resolve()}
 check((await other).rev===4)
 await ready(4)
 await page.locator('#showUpdate').waitFor()
 check((await page.inputValue(input))===losing&&sent.length===3&&sent[2].rev===3)
 check(await page.innerText('#syncNotice span')==='已更新至第 4 轮，草稿已保留')
 check(await page.innerText('#showUpdate')==='查看最新'&&!await page.isVisible('#confirmSend'))
 check(!await page.isVisible('#review')&&await page.isDisabled(submit)&&await page.isEditable(input))
 read(server.path,db=>{
   const rows=db.prepare('SELECT player FROM messages WHERE world=? AND turn>=4').all(state.id)
   check(rows.length===1&&rows[0].player===winning)
 })
 check(server.count()===7&&!unsafe)
 console.log('S04 同一进度并发仅派发一次，冲突方提示新进度并保留原文，未自动重发。合计受控派发 7，外联 0')
}catch(e){
 const lines=[...e.stack?.matchAll(/v26-1-failure-browser\.mjs:(\d+):/g)??[]].map(m=>m[1]).join(',')
 console.error('V26 异常路径未通过',stage,lines,['EPERM','EACCES'].includes(e.code)?e.code:'')
 process.exitCode=1
}finally{
 await browser?.close()
 await server?.close()
 rmSync(tmp,{recursive:true,force:true})
}

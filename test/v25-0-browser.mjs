// Chromium + real local server. Only the HTTPS peer is replaced.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {setTimeout as delay} from 'node:timers/promises'
import {report} from '../v25-report.mjs'
import {read,metrics,service,privateC,stream,summary,unsafe} from './v25-0-fixture.mjs'

const {chromium}=createRequire(import.meta.url)('playwright')
const ready=p=>p.waitForFunction(()=>!document.querySelector('textarea').disabled&&!document.querySelector('.pending'))
const stage=(p,name)=>p.waitForFunction(name=>document.querySelector('#status .stage')?.textContent===name,name)
const done=(p,n)=>p.waitForFunction(n=>!document.querySelector('textarea').disabled&&document.querySelectorAll('.reply').length===n,n)
const gate=(h,kind)=>{
 const {resolve,promise}=Promise.withResolvers()
 h[kind]=()=>promise
 return resolve
}
async function wait(check){
 for(let n=0;n<120;n++){
   if(check())return
   await delay(30)
 }
 assert.fail('本机落库超时')
}
async function send(p,text){
 await p.bringToFront()
 if(text)await p.fill('textarea',text)
 await p.click('form [type=submit]')
}
async function exercise(browser,width,height,group){
 const phone=width<760
 const {url,server,h,path,close}=await service({group,extra:['--threshold=.15','--keep=1']})
 const ctx=await browser.newContext({viewport:{width,height},isMobile:phone,hasTouch:phone,serviceWorkers:'block'})
 ctx.setDefaultTimeout(8000)
 const posts=[]
 let bad=false,drop=false
 const audit=text=>{if(unsafe(text)||/response_format|DASHSCOPE|qwen3\.|deepseek/i.test(text))bad=true}
 server.prependListener('request',(req,res)=>{
   if(req.url!=='/api')return
   let body=''
   for(const method of ['write','end']){
     const original=res[method]
     res[method]=function(chunk,...args){
       body+=chunk??''
       if(method==='end')audit(body)
       return original.call(this,chunk,...args)
     }
   }
 })
 await ctx.route('**/*',async route=>{
   const r=route.request()
   if(!r.url().startsWith(url)){bad=true;return route.abort()}
   if(r.method()==='POST'){
     const b=r.postDataJSON()
     posts.push(b)
     if(drop&&b.type==='chat'){
       drop=false
       await route.fetch({maxRedirects:0})
       return route.abort()
     }
   }
   await route.continue()
 })
 async function page(){
   const p=await ctx.newPage()
   p.on('console',msg=>audit(msg.text()))
   p.on('pageerror',()=>{bad=true})
   await p.goto(url)
   await ready(p)
   return p
 }
 const counts=table=>read(path,d=>d.prepare('SELECT count(*) n FROM '+table).get().n)
 const visible=kind=>report(path).groups.find(g=>g.stage===kind)?.times.visibleMs?.samples??0
 const shot=(p,key)=>p.screenshot({path:'.build/v25-0/'+(group==='deepseek'?'deepseek-':'')+width+'-'+key+'.png',animations:'disabled'})
 async function layout(p){
   audit(await p.locator('body').innerHTML())
   assert.ok(!bad&&await p.evaluate(()=>{
     const rect=document.querySelector('form').getBoundingClientRect()
     return document.querySelectorAll('textarea').length===1&&document.querySelectorAll('form [type=submit]').length===1&&
       rect.bottom<=innerHeight+1&&rect.top>=0&&[document.documentElement,document.body,document.querySelector('main'),
         ...document.querySelectorAll('article')].every(el=>el.scrollWidth<=el.clientWidth+1)
   }))
 }
 try{
   const p=await page(),brief='沿江边的石阶入城。',draft='我去码头。'
   assert.equal(h.calls.length,0)
   const design=gate(h,'director'),start=gate(h,'open')
   await send(p,brief)
   await stage(p,'正在准备你的世界…')
   await layout(p)
   design(privateC)
   await stage(p,'正在生成开场…')
   start(stream('REMOTE_DETAIL',{done:false}))
   await ready(p)
   assert.ok((await p.textContent('#status')).includes('设定已保存')&&await p.inputValue('textarea')===brief)
   assert.equal(counts('messages'),0)
   h.open='桥上起雾了。'
   await send(p)
   await done(p,1)
   await wait(()=>visible('open')===1)
   assert.equal(counts('sessions'),1)
   const jobs=()=>posts.filter(b=>b.type==='begin'||b.type==='chat')
   assert.ok(jobs()[0].ticket===jobs()[1].ticket)
   const b=await page()
   await done(b,1)
   const fail=gate(h,'chat')
   await send(p,draft)
   await stage(p,'正在推演…')
   await p.goto('about:blank')
   fail(stream('REMOTE_DETAIL',{done:false}))
   await wait(()=>metrics(path).at(-1).status==='failed')
   h.chat='北岸的雾散了。'
   await send(b,'望向北岸。')
   await done(b,2)
   await wait(()=>visible('chat')===1)
   await p.bringToFront()
   await p.goto(url)
   await done(p,2)
   assert.ok((await p.textContent('#status')).includes('已恢复到第 2 轮')&&await p.inputValue('textarea')===draft)
   assert.ok(await p.locator('.reply').last().textContent()===h.chat)
   assert.equal(h.calls.length,5)
   await layout(p)
   await shot(p,'recovered')
   await send(p)
   await done(p,3)
   await wait(()=>visible('chat')===2)
   assert.ok(jobs()[4].rev===2&&jobs()[4].ticket!==jobs()[2].ticket)
   h.chat='岸边的来往记录。\n\n'+'河水缓缓向东流。'.repeat(480)
   await send(p,'翻看旧日记载。'+'水位平稳。'.repeat(480))
   await done(p,4)
   await p.waitForFunction(()=>document.querySelector('article:last-child .reply').getBoundingClientRect().top>
     document.querySelector('#log').getBoundingClientRect().bottom)
   await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
   assert.equal(visible('chat'),2)
   await p.locator('.reply').last().scrollIntoViewIfNeeded()
   await wait(()=>visible('chat')===3)
   h.chat='雨停了。'
   await send(p,'查看天气。')
   await done(p,5)
   const save=gate(h,'compress'),reply=gate(h,'chat')
   await send(p,'接着走。')
   await stage(p,'正在整理之前的对话…')
   await p.reload()
   await stage(p,'正在整理之前的对话…')
   save(summary('ONLY_IN_SNAPSHOT'))
   await stage(p,'正在推演…')
   reply('城门已经开了。')
   await done(p,6)
   assert.equal(counts('memories'),1)
   assert.ok(h.calls.at(-1).body.messages.length===4)
   assert.ok(h.calls.at(-1).body.messages[0].content.includes('ONLY_IN_SNAPSHOT'))
   h.chat='落款是霜灯。'
   await send(p,'再看一眼。')
   await ready(p)
   assert.equal(await p.inputValue('textarea'),'再看一眼。')
   assert.equal(counts('messages'),6)
   assert.equal(metrics(path).at(-1).error,'private')
   h.chat='巷口很安静。'
   drop=true
   await send(p)
   await done(p,7)
   assert.ok(!drop&&await p.inputValue('textarea')==='')
   await p.reload()
   await done(p,7)
   await layout(p)
   assert.ok(await p.locator('.reply').last().textContent()===h.chat)
   await shot(p,'complete')
   await p.click(phone?'#shelf':'#index')
   const list=p.locator(phone?'#tree .entry':'#chapters .entry')
   await list.last().waitFor({state:'attached'})
   assert.equal(await list.count(),7)
   await list.first().click()
   await ready(p)
   assert.equal(counts('messages'),7)
   assert.equal(counts('sessions'),1)
   assert.equal(jobs().length,10)
   assert.ok(posts.every(b=>['chat','begin','read','restore','visible','worlds'].includes(b.type)))
   assert.deepEqual(h.calls.map(c=>c.kind),['director','open','open','chat','chat','chat','chat','chat','compress','chat','chat','chat'])
   assert.ok(metrics(path).every(m=>m.group===group))
   if(group==='deepseek')assert.ok(h.calls.every(c=>c.secure&&c.body.model==='deepseek-flash'&&c.url==='https://api.deepseek.com/chat/completions'))
   assert.ok(!bad&&!unsafe(JSON.stringify(metrics(path))))
   assert.equal(report(path).reserved,h.calls.length)
   console.log('通过 V25 E7',group,width,height,{dispatched:h.calls.length,saved:counts('messages'),memories:counts('memories'),
     visibleOpen:visible('open'),visibleChat:visible('chat')})
 }finally{await ctx.close();await close()}
}
const browser=await chromium.launch()
try{
 for(const [width,height] of [[1366,850],[390,844]]){
   await exercise(browser,width,height,'deepseek')
   await exercise(browser,width,height,width<760?'B':'A')
 }
}finally{await browser.close()}

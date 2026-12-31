// Run after v25-7-compat --before. Reopen the synthetic browser owner's
// V25.5 world (V25.7 with --v25-8), then create a separate world on the same local service.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {copyFileSync,mkdirSync,readFileSync,constants} from 'node:fs'
import {fullMeta257,fullMeta258} from '../meta.mjs'
import {fingerprint} from '../talk-store.mjs'
import {service,metrics,file,unsafe} from './v25-0-fixture.mjs'
import {instruction} from './v25-2-check.mjs'
import {history,same,kinds,wire,stored} from './v25-5-check.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const upgrade=process.argv.includes('--v25-8')
const base=upgrade?'.build/v25-8':'.build/v25-7'
const dir=base+'/shots'
mkdirSync(dir,{recursive:true})
const owner='c0ffee00-0000-4000-8000-000000000257'
const input='带着从前的记忆回到港城，先看看码头。'
const panel='潮水刚落，外港的栈桥重新露出水面。\n### 你手里的筹码\n'+
 '| 随身 | 眼下能做什么 |\n| --- | --- |\n| 旧船票 | 能进外港，不能上船 |\n| 零钱 8 文 | 够坐两趟渡船 |\n'+
 '### 晨间告示\n副手今天来验货。你记得会长往年深秋才离港。\n---\n船厂的门开着。'
const choices='学徒正往船厂去，副手还在码头。\n### 可以怎么打听\n1. 直接问学徒\n- 得追上他\n2. 在岸边等副手\n- 可能误船\n---\n你还在原地。'
async function exercise(browser,width,height){
 const phone=width===390,group=phone?'A':'deepseek',path=file()
 const source=base+'/compat/'+group+'.sqlite'
 const hash=()=>fingerprint(readFileSync(source)),original=hash()
 copyFileSync(source,path,constants.COPYFILE_EXCL)
 const before=metrics(path).length
 const {h,url,close,server}=await service({path,group,extra:['--threshold=.20','--keep=1']})
 const ctx=await browser.newContext({viewport:{width,height},isMobile:phone,hasTouch:phone,serviceWorkers:'block'})
 ctx.setDefaultTimeout(8000)
 await ctx.addCookies([{name:'qj24_'+new URL(url).port,value:owner,url:url+'api',httpOnly:true,sameSite:'Strict'}])
 const leak=(upgrade?fullMeta258():fullMeta257()).slice(85,180)
 let problem=false,rejected=0,remote=0,step='读旧档'
 const audit=raw=>{if(unsafe(raw)||raw.includes(leak.slice(5,35))||raw.includes(JSON.stringify(leak).slice(1,-1)))problem=true}
 const jobs=[]
 server.prependListener('request',(req,res)=>{
   if(req.url!=='/api')return
   let content=''
   for(const key of ['write','end']){
     const send=res[key]
     res[key]=function(data,...args){
       content+=data??''
       if(key==='end'){
         audit(content)
         if(content.includes('"status":503')){
           const frames=content.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line))
           if(res.statusCode!==200||frames.at(-1).status!==503||frames.some(f=>f.result))problem=true
           else rejected++
         }
       }
       return send.call(this,data,...args)
     }
   }
 })
 ctx.on('console',m=>{audit(m.text());if(m.type()==='error')problem=true})
 ctx.on('weberror',()=>{problem=true})
 await ctx.route('**/*',r=>{
   if(!r.request().url().startsWith(url)){remote++;return r.abort()}
   if(r.request().url()===url+'api'){
     const data=r.request().postDataJSON()
     if(['begin','chat'].includes(data.type))jobs.push(data)
   }
   return r.continue()
 })
 const p=await ctx.newPage()
 const replies=p.locator('article .reply'),box=p.locator('textarea')
 const tap=async item=>{
   const el=typeof item==='string'?p.locator(item):item
   return phone?el.tap():el.click()
 }
 const ready=async(n,count)=>{
   await p.waitForFunction(n=>!document.querySelector('textarea').disabled&&!document.querySelector('.pending')&&
      document.querySelectorAll('article .reply').length===n,n)
   await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))))
   audit(await p.locator('body').innerHTML())
   assert.equal(h.calls.length,count)
   assert.ok(!problem&&!remote)
   assert.ok(await p.evaluate(()=>{
     const input=document.querySelector('textarea'),r=input.getBoundingClientRect()
     return r.bottom<=innerHeight+1&&document.elementFromPoint(r.x+4,r.y+4)===input&&
       document.querySelector('#log').getBoundingClientRect().bottom<=r.top+1&&
       [document.documentElement,...document.querySelectorAll('#log,.reply,article,details,form')].every(e=>e.scrollWidth<=e.clientWidth+1)
   }))
 }
 const shot=async label=>{
   await p.locator('#log').evaluate(e=>{e.scrollTop=e.scrollHeight})
   await p.screenshot({path:dir+'/'+width+'-'+label+'.png',animations:'disabled'})
 }
 const send=async text=>{
   if(text)await box.fill(text)
   await tap('form [type=submit]')
 }
 try{
   await p.goto(url)
   await ready(1,0)
   assert.ok(await replies.innerText()==='桥下的船尚未离岸。')
   await p.reload()
   await ready(1,0)
   h.chat='船头向东。'
   await send('船头朝哪边？')
   await ready(2,1)
   instruction(wire(h),'chat','旧城拱桥下有条小路。',false,'legacy')
   assert.ok(await replies.last().innerText()===h.chat)
   await shot('old')
   step='新建'
   if(phone){await tap('#shelf');await tap('#create')}else await tap('#new')
   await ready(0,1)
   h.open=panel
   await send(input)
   await ready(1,3)
   const id=await p.locator('article').first().getAttribute('data-world')
   instruction(wire(h,1),'director',input)
   instruction(wire(h,2),'open',h.director)
   const start=replies.first(),titles=start.locator('summary')
   assert.equal(await start.locator('details[open]').count(),2)
   same(await start.locator('td').allTextContents(),['旧船票','能进外港，不能上船','零钱 8 文','够坐两趟渡船'])
   await shot('panel')
   step='独立收展'
   for(const i of [0,1,0,1]){
     const other=start.locator('details').nth(1-i)
     const was=await other.evaluate(el=>el.open)
     await tap(titles.nth(i))
     assert.equal(await other.evaluate(el=>el.open),was)
     await ready(1,3)
     assert.ok((await start.innerText()).endsWith('船厂的门开着。'))
   }
   assert.equal(await start.locator('details[open]').count(),2)
   step='情报'
   const query='以后想做生意，先问他们在忙什么，给些思路。'
   h.chat=choices
   await send(query)
   await ready(2,4)
   history(wire(h),h.director,stored(path,id).slice(0,1),query)
   same(await replies.last().locator('ol').evaluateAll(nodes=>nodes.map(el=>el.firstElementChild.hasAttribute('value')?el.firstElementChild.value:el.start)),[1,2])
   await shot('options')
   step='拒绝与重发'
   const question='只说一句，学徒昨天为什么没来？'
   h.chat=leak
   await send(question)
   await p.waitForFunction(()=>document.querySelector('#status').innerText.includes('重新发送'))
   await ready(2,5)
   assert.ok(await box.inputValue()===question&&stored(path,id).length===2)
   assert.equal(metrics(path).at(-1).protection,'meta')
   await shot('retry')
   h.chat='“对不起，昨天病了。”'
   await send()
   await ready(3,6)
   assert.ok(jobs.at(-1).ticket===jobs.at(-2).ticket)
   same(wire(h),wire(h,-2))
   await p.reload()
   await ready(3,6)
   assert.equal(await replies.last().locator('details,table').count(),0)
   assert.ok(await replies.last().innerText()===h.chat)
   await shot('reload')
   same(stored(path,id).map(r=>[r.player,r.reply]),[[input,panel],[query,choices],[question,h.chat]])
   same(kinds(h),['chat','director','open','chat','chat','chat'])
   assert.equal(rejected,1)
   if(upgrade){
     step='长文回看'
     h.chat='码头记录开头。'+'木船靠岸，雾气散开。'.repeat(300)+'最后一行。'
     await send('仔细看看。')
     await ready(4,7)
     await p.reload()
     await ready(4,7)
     assert.ok(await replies.last().innerText()===h.chat)
     const log=p.locator('#log')
     assert.ok(await log.evaluate(el=>el.scrollHeight>el.clientHeight*3))
     await log.evaluate(el=>{el.scrollTop=0})
     await start.waitFor({state:'visible'})
     await p.waitForFunction(()=>document.querySelector('article .reply').getBoundingClientRect().top<innerHeight)
     await p.screenshot({path:dir+'/'+width+'-review.png',animations:'disabled'})
     await shot('end')
     assert.ok(await log.evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight<2))
     await ready(4,7)
   }
   const log=metrics(path).slice(before)
   same(log.map(m=>m.status),['ok','ok','ok','ok','failed','ok',...upgrade?['ok']:[]])
   assert.ok(!unsafe(JSON.stringify(log))&&log.every(m=>m.dispatched&&m.source==='controlled'))
   assert.equal(hash(),original)
   console.log('E9',width,height,group,{calls:h.calls.length,read:0,remote,attempts:jobs.length,saved:stored(path,id).length,rejected})
 }catch(e){
   const line=e.stack.match(/v25-7-browser\.mjs:(\d+):/)?.[1]
   throw Error([width,step,e.name,line,h.calls.length,problem,remote].join(' '))
 }finally{await ctx.close();await close()}
}
const browser=await chromium.launch()
try{
 for(const [w,h] of [[1366,850],[390,844]])await exercise(browser,w,h)
}finally{await browser.close()}

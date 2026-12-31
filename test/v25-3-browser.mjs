// Standalone Chromium run. Expectations describe these synthetic messages only.
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
import {createRequire} from 'node:module'
import {isDeepStrictEqual} from 'node:util'
import {estimate} from '../cloud-config.mjs'
import {service,read,metrics,unsafe} from './v25-0-fixture.mjs'
import {instruction} from './v25-2-check.mjs'

const {chromium}=createRequire(import.meta.url)('playwright')
const dir='.build/v25-3/shots'
mkdirSync(dir,{recursive:true})
const same=(a,b,label)=>assert.ok(isDeepStrictEqual(a,b,true),label)
const rain='巷口落雨时，你刚把修伞摊支起来。'
const limit='你有 **十二文钱** 和一卷油纸。摊位借到午后。'
const news='船娘说渡船要停一班，河对岸还没捎来准信。'
const choice='去码头能问清船期，但得请人看摊。留在檐下可以先接活。'
const end='一位客人收了伞，站在雨里等你。'
const check='你把矮凳推到檐下。客人坐下，把伞递给了你。'
const view='伞骨完好，裂口只有指节长。'
const due='她赶着过河，没说愿意等多久。'
const pause='伞还没动过，你也没有报价。'
const notes=Array.from({length:30},(_,i)=>'雨里的第'+(i+1)+'声钟响从河对岸传来。'+
  (i%2?'屋檐滴水，落在油纸上，顺着褶子聚到伞尖。':'街上有人推车经过，车轮在青石上压出两条细细的水痕。')).join('\n\n')
const umbrella={
 manual:'  修伞匠没有特殊系统。用摊位借时和手艺见闻说明处境。\r\n秘密代号：霜灯。  ',
 rows:[
  ['我在渡口修伞。',[rain,'### 摊上的家底',limit,'### 码头的口信','> '+news,'### 雨中的打算',choice,'---',end].join('\n'),
    [rain,'摊上的家底',limit.replaceAll('**',''),'码头的口信',news,'雨中的打算',choice,end],['摊上的家底','码头的口信','雨中的打算']],
  ['都先不做，只给她让个座。',[check,'### 递来的伞',view,'### 她的顾虑',due,'---',pause].join('\n'),
    [check,'递来的伞',view,'她的顾虑',due,pause],['递来的伞','她的顾虑']],
  ['给我看下个人面板，先不提建议。','| 手边 | 可用 |\n| --- | --- |\n| 油纸 | 一卷 |\n| 铜钱 | 十二文 |',
    ['手边','可用','油纸','一卷','铜钱','十二文']],
  ['我问她急不急。','“还好，等雨小些。”',['“还好，等雨小些。”']],
  ['安静听一会儿，详细写写，不给建议。',notes,notes.split('\n\n')],
  ['只说我在哪儿。','在渡口的檐下。',['在渡口的檐下。']]
 ]
}
const ridge={
 manual:'  回声替山里人传信。用远近两种回音认路。秘密代号：霜灯。  ',
 rows:[
  ['我在山里听回声。','风穿过石隙。\n### 贴耳的低鸣\n身后是空洞的岩壁。\n### 谷底的回音\n迟了一拍，听不清词句。\n---\n天还亮着。',
    ['风穿过石隙。','贴耳的低鸣','身后是空洞的岩壁。','谷底的回音','迟了一拍，听不清词句。','天还亮着。'],['贴耳的低鸣','谷底的回音']],
  ['不动。','风慢慢停了。',['风慢慢停了。']]
 ]
}
const ready=(p,n)=>p.waitForFunction(n=>!document.querySelector('textarea').disabled&&
 !document.querySelector('.pending')&&document.querySelectorAll('article .reply').length===n,n)
const settle=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))))

async function checkView(browser,width,height){
 const phone=width===390
 const {h,path,url,close,server}=await service({group:'deepseek'})
 const ctx=await browser.newContext({viewport:{width,height},isMobile:phone,hasTouch:phone,serviceWorkers:'block'})
 ctx.setDefaultTimeout(7000)
 let stage='首页',bad=false,remote=0,expected=0
 const audit=s=>{
   if(unsafe(s)||/response_format|DEEPSEEK_API_KEY/.test(s)||[umbrella,ridge].some(w=>s.includes(w.manual.trim().split('。')[0])))bad=true
 }
 server.prependListener('request',(req,res)=>{
   if(req.url!=='/api')return
   let data=''
   for(const key of ['write','end']){
     const send=res[key]
     res[key]=function(value,...args){
       data+=value??''
       if(key==='end')audit(data)
       return send.call(this,value,...args)
     }
   }
 })
 ctx.on('console',msg=>audit(msg.text()))
 ctx.on('weberror',()=>{bad=true})
 await ctx.route('**/*',r=>{
   if(r.request().url().startsWith(url))return r.continue()
   remote++
   return r.abort()
 })
 const p=await ctx.newPage()
 const tap=async target=>{
   const item=typeof target==='string'?p.locator(target):target
   if(phone)await item.tap()
   else await item.click()
 }
 const layout=async()=>{
   await settle(p)
   audit(await p.locator('body').innerHTML())
   assert.ok(!bad&&!remote)
   assert.equal(h.calls.length,expected)
   assert.ok(await p.evaluate(()=>{
     const area=document.querySelector('textarea'),box=area.getBoundingClientRect()
     return !area.disabled&&box.bottom<=innerHeight+1&&box.top>=0&&
       document.elementFromPoint(box.left+8,box.top+8)===area&&document.querySelector('#log').getBoundingClientRect().bottom<=box.top+1&&
       [...document.querySelectorAll('main,#log,article,.reply,summary,details,form')].every(el=>el.scrollWidth<=el.clientWidth+1)
   }))
 }
 const shot=async name=>{
   await p.locator('#log').evaluate(el=>{el.scrollTop=el.scrollHeight})
   if(!phone)await p.mouse.move(width-5,100)
   await layout()
   assert.ok(await p.locator('.reply').last().evaluate(el=>el.getBoundingClientRect().bottom<=document.querySelector('textarea').getBoundingClientRect().top))
   await p.screenshot({path:dir+'/'+width+'-'+name+'.png',animations:'disabled'})
 }
 const article=i=>p.locator('article').nth(i)
 const reply=i=>article(i).locator('.reply')
 const verify=async rows=>{
   await layout()
   const id=await article(0).getAttribute('data-world')
   const saved=read(path,d=>d.prepare('SELECT player,reply FROM messages WHERE world=? ORDER BY turn').all(id))
   same(saved,rows.map(([player,reply])=>({player,reply})),'原文存档')
   for(const [i,[input,,lines,titles=[]]] of rows.entries()){
     const node=reply(i)
     assert.ok(await article(i).locator('.player').textContent()===input)
     same(await node.locator('summary h4').allTextContents(),titles,'分节 '+i)
     assert.equal(await node.locator('details[open]').count(),titles.length)
     assert.equal(await node.locator('button,a,input,select,nav').count(),0)
     same(await node.evaluate(e=>[...e.querySelectorAll('h2,h3,h4,p,li,th,td')].filter(x=>x.getClientRects().length).map(x=>x.textContent)),lines,'文字顺序 '+i)
   }
 }
 const fold=async(title,last,tail)=>{
   const node=reply(0)
   const outside=async()=>{
     await layout()
     assert.ok(await node.evaluate((e,t)=>e.innerText.split(t).length===2&&[...e.querySelectorAll(':scope > p')].some(x=>x.innerText===t&&x.getClientRects().length),tail))
   }
   await outside()
   for(let i=last;i>=0;i--){
     await tap(node.locator('summary').nth(i))
     await outside()
     assert.equal(await node.locator('details[open]').count(),i)
   }
   await shot(title+'-closed')
   for(let i=0;i<=last;i++){
     await tap(node.locator('summary').nth(i))
     await outside()
   }
   await shot(title)
 }
 try{
   await p.goto(url)
   await ready(p,0)
   for(const [name,{manual,rows}] of [['rain',umbrella],['echo',ridge]]){
     if(name==='echo'){
       if(phone){await tap('#shelf');await tap('#create')}
       else await tap('#new')
       await ready(p,0)
       await layout()
     }
     h.director=manual
     const history=[]
     for(const [i,[input,text,lines,titles]] of rows.entries()){
       stage=name+' 发送 '+(i+1)
       h[i?'chat':'open']=text
       await p.fill('textarea',input)
       await tap('form [type=submit]')
       await ready(p,i+1)
       const calls=h.calls.slice(expected)
       same(calls.map(c=>c.kind),i?['chat']:['director','open'])
       expected+=i?1:2
       if(!i)instruction(calls[0].body.messages,'director',input)
       const m=calls.at(-1).body.messages
       instruction(m,i?'chat':'open',manual)
       same(m.slice(1),[...history,{role:'user',content:input}],'上一轮原文')
       history.push({role:'user',content:input},{role:'assistant',content:text})
       const current=rows.slice(0,i+1)
       await verify(current)
       if(!i){
         stage=name+' 收展'
         await fold(name,titles.length-1,lines.at(-1))
         await verify(current)
       }
       if(i===1&&name==='rain')await shot('change')
       if(i===3)await shot('dialogue')
       stage=name+' 刷新 '+(i+1)
       await p.reload()
       await ready(p,i+1)
       await verify(current)
     }
   }
   stage='计量'
   const log=metrics(path)
   audit(JSON.stringify(log))
   assert.ok(!bad&&!remote&&h.calls.length===expected&&log.length===expected)
   for(const [i,m] of log.entries()){
     const {kind,secure,body:{messages}}=h.calls[i]
     assert.ok(m.status==='ok'&&m.kind===kind&&m.dispatched&&m.source==='controlled'&&secure)
     assert.equal(m.inputEstimate,estimate(messages.map(m=>m.content).join('\n'))+messages.length*12)
   }
   const totals=['director','open','chat','compress'].map(k=>log.filter(m=>m.kind===k).length)
   same(totals,[2,2,6,0])
   console.log('通过',width,height,{totals,reading:h.calls.length-expected,refreshes:8,remote,long:notes.length})
 }catch(e){
   const line=e.stack?.match(/v25-3-browser\.mjs:(\d+):/)?.[1]
   throw Error([width,stage,e.name,line,'派发',h.calls.length,'越界',remote,'隐私异常',bad].join(' '))
 }finally{await ctx.close();await close()}
}
const browser=await chromium.launch()
try{
 for(const [w,h] of [[1366,850],[390,844]])await checkView(browser,w,h)
}finally{await browser.close()}

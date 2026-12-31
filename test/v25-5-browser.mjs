// Exercise the installed browser and real local UI with synthetic SSE only.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdirSync} from 'node:fs'
import {service,summary,unsafe} from './v25-0-fixture.mjs'
import {instruction} from './v25-2-check.mjs'
import {small,stored,wire,kinds,same,history,packet,meter,plain,memories,previous} from './v25-5-check.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const dir='.build/v25-5/shots'
mkdirSync(dir,{recursive:true})

const paper='  学徒私下保管钱袋，柜上钱财由师傅掌管。秘密代号：霜灯。  '
const ridge='  山居靠耳听风。秘密代号：霜灯。  '
const figure='你自己有 14 文，柜上的 40 文归铺子。练了一下午，错了 2 处，合计仍需复核。'
const handoff='ONLY_IN_SNAPSHOT。'+figure
const top='晨光照进纸铺，你刚接过一页抄本。'
const end='柜上的 40 文没有动。'
const start=top+'\n### 你在铺里的分量\n| 手边 | 此刻能用 |\n| --- | --- |\n'+
 '| 私钱 | 17 文，自己支配 |\n| 柜上 | 40 文，归铺子 |\n| 抄账 | 一页错 6 处，需复核 |\n---\n'+
 '### 看看这页账\n错得最多的是合计。练习纸每张 3 文。\n---\n师傅还在等你的想法。'
const notes=Array.from({length:125},(_,i)=>'第 '+(i+1)+' 页，账簿右下角留着一道墨印，旁边依次标了复核日期与签名。').join('\n\n')
const result='你另选了一个办法，自己买纸练了一下午。\n### 这一次的变化\n'+
 '| 对照 | 练习前 | 现在 |\n| --- | --- | --- |\n| 私钱 | 17 文 | 14 文 |\n| 每页错处 | 6 处 | 2 处 |\n---\n'+
 '### 练习底稿\n'+notes+'\n---\n### 下一页怎么核\n两处都错在合计，还不能独自管账。\n'+
 '1. 请师傅示范\n- 得等他忙完\n2. 自己倒推一遍\n- 可能找出漏项\n---\n'+end
const examples=[
 ['我在纸铺学抄账。',start],
 ['先问问纸价，不买。','一张 3 文。钱还在。可以借纸或者请人演示。'],
 ['我用私钱买一张，练一下午，附上底稿。',result],
 ['外面天气如何？','落雨了。'],
 ['门朝哪一边？','朝东。'],
 ['从窗口还能看到什么？','隔着院子能看见一排晾着的账页。\n### 远处的晾架\n'+notes+'\n### 近处的台阶\n屋檐滴着水。'],
 ['台阶上有人吗？','没有。'],
 ['只问当前情况，之前那次不重复计算。',figure]
]
async function exercise(browser,width,height){
 const phone=width===390,group=phone?'A':'deepseek'
 const {url,path,h,server,close}=await service({group,extra:small})
 const context=await browser.newContext({viewport:{width,height},hasTouch:phone,isMobile:phone,serviceWorkers:'block'})
 context.setDefaultTimeout(8000)
 let expected=0,remote=0,problem=false,stage='加载'
 const audit=text=>{
   if(unsafe(text)||[paper,ridge].some(v=>text.includes(v.trim().split('。')[0]))||
     /response_format|DEEPSEEK_API_KEY|DASHSCOPE_API_KEY/.test(text))problem=true
 }
 server.prependListener('request',(req,res)=>{
   if(req.url!=='/api')return
   let raw=''
   for(const method of ['write','end']){
     const original=res[method]
     res[method]=function(value,...args){
       raw+=value??''
       if(method==='end')audit(raw)
       return original.call(this,value,...args)
     }
   }
 })
 context.on('weberror',()=>{problem=true})
 context.on('console',m=>{audit(m.text());if(m.type()==='error')problem=true})
 await context.route('**/*',r=>{
   if(r.request().url().startsWith(url))return r.continue()
   remote++
   return r.abort()
 })
 const p=await context.newPage()
 const turn=n=>p.locator('article[data-turn="'+n+'"] .reply')
 const tap=async target=>{
   const button=typeof target==='string'?p.locator(target):target
   return phone?button.tap():button.click()
 }
 const ready=async n=>{
   await p.waitForFunction(n=>!document.querySelector('textarea').disabled&&!document.querySelector('.pending')&&
     document.querySelectorAll('article .reply').length===n,n)
   await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))))
   audit(await p.locator('body').innerHTML())
   assert.ok(!problem&&!remote)
   assert.equal(h.calls.length,expected)
   assert.ok(await p.evaluate(()=>{
     const box=document.querySelector('textarea'),b=box.getBoundingClientRect()
     return b.bottom<=innerHeight+1&&document.elementFromPoint(b.x+8,b.y+8)===box&&
       document.querySelector('#log').getBoundingClientRect().bottom<=b.top+1&&
       [document.documentElement,...document.querySelectorAll('#log,article,.reply,summary,details,form')]
         .every(e=>e.scrollWidth<=e.clientWidth+1)
   }))
 }
 const send=async(n,input,text,extra=0)=>{
   h[n===1?'open':'chat']=text
   await p.fill('textarea',input)
   await tap('form [type=submit]')
   expected+=(n===1?2:1)+extra
   await ready(n)
   return turn(n)
 }
 const shot=async(label,n)=>{
   await p.locator('#log').evaluate(e=>{e.scrollTop=e.scrollHeight})
   if(!phone)await p.mouse.click(width-18,90)
   await ready(n)
   assert.ok(await turn(n).evaluate(e=>{
     const r=e.lastElementChild.getBoundingClientRect()
     return r.top>=document.querySelector('#log').getBoundingClientRect().top&&
       r.bottom<=document.querySelector('textarea').getBoundingClientRect().top
   }))
   await p.screenshot({path:dir+'/'+width+'-'+label+'.png',animations:'disabled'})
 }
 const reload=async n=>{
   const restore=p.waitForResponse(r=>r.url()===url+'api'&&r.request().postDataJSON().type==='restore')
   await p.reload()
   await ready(n)
   const data=await (await restore).json()
   same(data.turns.map(x=>[x.player,x.reply]),examples.slice(0,n))
 }
 try{
   h.director=paper
   await p.goto(url)
   await ready(0)
   let id,prior=null
   for(const [i,[input,reply]] of examples.entries()){
     const n=i+1
     stage='第 '+n+' 轮'
     if(n===8)await reload(7)
     const previousRows=i?stored(path,id):[]
     const compact=n===5||n===8
     if(compact)h.compress=summary(handoff+(n===8?'外面在下雨。':''))
     const el=await send(n,input,reply,Number(compact))
     if(!i){
       id=await p.locator('article').first().getAttribute('data-world')
       instruction(wire(h,0),'director',input)
       instruction(wire(h),'open',paper)
       assert.equal(await el.locator('details[open]').count(),2)
       assert.equal(await el.locator(':scope > hr.sectionBreak').count(),2)
       assert.equal(await el.locator('details hr').count(),0)
       same(await el.locator('td').allTextContents(),['私钱','17 文，自己支配','柜上','40 文，归铺子','抄账','一页错 6 处，需复核'])
       await shot('opening',1)
       for(const index of [0,1,1,0]){
         await tap(el.locator('summary').nth(index))
         assert.ok((await el.innerText()).includes(top)&&(await el.innerText()).includes('师傅还在等你的想法。'))
       }
     }else{
       if(compact){
         packet(h.calls.at(-2),prior,previousRows.slice(prior?.cutoff??0,n-2))
         prior=previous(memories(path,id).at(-1))
         assert.ok(prior.cutoff===n-2&&prior.summary===h.compress.summary)
       }
       history(wire(h),paper,previousRows,input,prior&&plain(prior.cutoff,prior.summary))
     }
     same(stored(path,id).map(r=>[r.player,r.reply]),examples.slice(0,n))
     if(n===3){
       assert.equal(await el.locator('details[open]').count(),3)
       same(await el.locator('td').allTextContents(),['私钱','17 文','14 文','每页错处','6 处','2 处'])
       const sections=el.locator('summary')
       await tap(sections.nth(1))
       await tap(sections.nth(2))
       assert.ok((await el.innerText()).endsWith(end))
       await tap(sections.nth(2))
       same(await el.locator('ol').evaluateAll(els=>els.map(e=>e.firstElementChild.hasAttribute('value')?
         e.firstElementChild.value:e.start)),[1,2])
       assert.ok(!(await el.innerText()).includes('墨印'))
       await shot('change',n)
     }
   }
   stage='重开'
   await reload(8)
   assert.ok((await turn(8).innerText())===figure)
   await tap(turn(6).locator('summary').first())
   await shot('restored',8)
   stage='换局'
   if(phone){await tap('#shelf');await tap('#create')}else await tap('#new')
   await ready(0)
   h.director=ridge
   const raw='风拂过树梢，你能分清风向，还听不出远近。'
   const plainText=await send(1,'在山里学听风，纯文字，简短些。',raw)
   assert.ok(await plainText.innerText()===raw&&!(await plainText.locator('details,table').count()))
   assert.ok(!JSON.stringify(h.calls.slice(-2)).includes('纸铺'))
   await shot('plain',1)
   if(phone)await tap('#shelf')
   else{await tap('#more');await tap('#worlds')}
   await tap('#tree .folder[data-world="'+id+'"]')
   await tap('#tree .entry[data-world="'+id+'"][data-turn="1"]')
   await ready(8)
   stage='回看后续聊'
   const input='再确认一次，公账用过吗？',reply='没用过。'
   const node=await send(9,input,reply)
   history(wire(h),paper,stored(path,id).slice(0,8),input,plain(6,prior.summary))
   assert.ok(await node.innerText()===reply)
   same(stored(path,id).map(r=>[r.player,r.reply]),[...examples,[input,reply]])
   const log=meter(path,h.calls)
   assert.ok(log.every(m=>m.status==='ok')&&!problem&&!remote)
   const stages=['director','open','chat','compress'].map(k=>kinds(h).filter(x=>x===k).length)
   same(stages,[2,2,8,2])
   console.log('通过',width,height,group,{stages,cutoffs:memories(path,id).map(r=>r.cutoff),
     dispatched:log.length,reading:h.calls.length-expected,remote})
 }catch(e){
   const line=[...e.stack.matchAll(/v25-5-browser\.mjs:(\d+):/g)].map(x=>x[1]).join('/')
   throw Error([width,stage,e.name,line,'派发',h.calls.length,'越界',remote,'隐私或页面异常',problem].join(' '))
 }finally{await context.close();await close()}
}
const browser=await chromium.launch()
try{
 for(const [w,h] of [[1366,850],[390,844]])await exercise(browser,w,h)
}finally{await browser.close()}

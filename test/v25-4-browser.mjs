// Run --before against the V25.3 checkout. All services and owners are local
// to these tests. Reopen only a copy of the corresponding synthetic store.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {copyFileSync,existsSync,mkdirSync,readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {createHash} from 'node:crypto'
import {file,service,read,metrics,unsafe} from './v25-0-fixture.mjs'
import {instruction} from './v25-2-check.mjs'
import {sample,scenes,long,four,parts,risky,mixed,mixedNumbers,crossing,headings,start,end} from './v25-4-cases.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const before=process.argv.includes('--before')
const dir='.build/v25-4/'+(before?'before':'after')
mkdirSync(dir,{recursive:true})
const same=(a,b,label)=>assert.ok(isDeepStrictEqual(a,b,true),label)
const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex')
const manual='  交接要本人签字。\r\n秘密代号：霜灯。  '
const initial=[['我来接班。',sample],['细说雨里的栈桥。',long],['再看看。',four]]
const ordered=(node,values)=>node.evaluate(el=>Array.from(el.querySelectorAll('ol')).flatMap(ol=>{
 let current=ol.start
 return [...ol.children].map(li=>{
   if(li.hasAttribute('value'))current=li.value
   return current++
 })
})).then(actual=>same(actual,values,'有效编号'))
const settle=p=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))))
const ready=(p,n)=>p.waitForFunction(n=>!document.querySelector('textarea').disabled&&
 !document.querySelector('.pending')&&document.querySelectorAll('article .reply').length===n,n)
const oldFile=w=>w+'-control.sqlite'

async function exercise(browser,width,height,mode){
 const phone=width===390,old=mode==='copy'
 const path=file(),saved='.build/v25-4/before/'+oldFile(width)
 const base=existsSync(saved)?saved:fileURLToPath(new URL('../'+saved,import.meta.url))
 let original,owner
 if(old){
   assert.ok(existsSync(base),'需先在 V25.3 隔离副本运行 --before，见 README')
   original=hash(base)
   copyFileSync(base,path)
   owner=read(path,d=>d.prepare('select owner from sessions').get().owner)
 }
 const {url,h,close,server}=await service({group:'deepseek',path})
 const count=metrics(path).length
 const ctx=await browser.newContext({viewport:{width,height},isMobile:phone,hasTouch:phone,serviceWorkers:'block'})
 ctx.setDefaultTimeout(6500)
 if(old)await ctx.addCookies([{name:'qj24_'+new URL(url).port,url:url+'api',value:owner,httpOnly:true,sameSite:'Strict'}])
 let stage='首页',remote=0,bad=false,expected=0,rows=old?[...initial]:[]
 const audit=s=>{if(unsafe(s)||/DEEPSEEK_API_KEY|response_format/.test(s))bad=true}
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
 ctx.on('console',msg=>{audit(msg.text());if(msg.type()==='error')bad=true})
 ctx.on('weberror',()=>{bad=true})
 await ctx.route('**/*',r=>{
   if(r.request().url().startsWith(url))return r.continue()
   remote++
   return r.abort()
 })
 const p=await ctx.newPage()
 const tap=async target=>{
   const node=typeof target==='string'?p.locator(target):target
   if(phone)await node.tap()
   else await node.click()
 }
 const reply=n=>p.locator('article[data-turn="'+n+'"] .reply')
 const layout=async()=>{
   await settle(p)
   audit(await p.locator('body').innerHTML())
   assert.ok(!bad&&!remote)
   assert.equal(h.calls.length,expected)
   assert.ok(await p.evaluate(()=>{
     const input=document.querySelector('textarea'),r=input.getBoundingClientRect()
     return !input.disabled&&r.top>=0&&r.bottom<=innerHeight+1&&
       document.elementFromPoint(r.left+8,r.top+8)===input&&
       document.querySelector('#log').getBoundingClientRect().bottom<=r.top+1&&
       [document.documentElement,document.body,...document.querySelectorAll('main,#log,article,.reply,summary,details,form')]
         .every(e=>e.scrollWidth<=e.clientWidth+1)
   }),'页面布局')
 }
 const shot=async(name,position='bottom')=>{
   await p.locator('#log').evaluate((e,pos)=>{
     if(pos==='top')e.scrollTop=0
     if(pos==='bottom')e.scrollTop=e.scrollHeight
   },position)
   if(!phone)await p.mouse.click(width-20,100)
   await layout()
   await p.screenshot({path:dir+'/'+width+'-'+name+'.png',animations:'disabled'})
 }
 const toggle=async(node,index)=>{
   const summary=node.locator('summary').nth(index)
   if(phone)await summary.tap()
   else await summary.press('Enter')
   await settle(p)
 }
 const outside=async(node,lines)=>{
   assert.ok(await node.evaluate((e,lines)=>lines.every(line=>{
     const matches=[...e.querySelectorAll(':scope > p')].filter(p=>p.innerText===line)
     return matches.length===1&&matches[0].getClientRects().length&&e.innerText.split(line).length===2
   }),lines))
 }
 const store=async()=>{
   const id=await p.locator('article').first().getAttribute('data-world')
   const saved=read(path,d=>d.prepare('SELECT player,reply FROM messages WHERE world=? ORDER BY turn').all(id))
   same(saved,rows.map(([player,reply])=>({player,reply})),'原文存档')
   same(await p.locator('article .player').allTextContents(),rows.map(row=>row[0]),'玩家输入')
   return id
 }
 const send=async(input,raw)=>{
   stage='发送 '+(rows.length+1)
   const first=!rows.length
   h[first?'open':'chat']=raw
   await p.fill('textarea',input)
   await tap('form [type=submit]')
   await ready(p,rows.length+1)
   const calls=h.calls.slice(expected)
   same(calls.map(c=>c.kind),first?['director','open']:['chat'])
   expected+=first?2:1
   if(first)instruction(calls[0].body.messages,'director',input)
   const m=calls.at(-1).body.messages
   instruction(m,first?'open':'chat',h.director,false,old?'legacy':'explore')
   same(m.slice(1),[...rows.flatMap(([player,reply])=>[{role:'user',content:player},{role:'assistant',content:reply}]),
     {role:'user',content:input}],'整对历史与原话')
   rows.push([input,raw])
   await layout()
   await store()
   return reply(rows.length)
 }
 const refresh=async()=>{
   stage='刷新'
   const response=p.waitForResponse(r=>r.url()===url+'api'&&r.request().postDataJSON().type==='restore')
   await p.reload()
   await ready(p,rows.length)
   const view=await (await response).json()
   same(view.turns.map(r=>[r.player,r.reply]),rows,'恢复原文')
   await layout()
   await store()
 }
 const verify=async(node,num=5)=>{
   const actual=before?num-1:num
   assert.equal(await node.locator('details').count(),actual)
   assert.equal(await node.locator('details[open]').count(),actual)
   assert.equal(await node.locator(':scope > hr.sectionBreak').count(),num===5?2:1)
   assert.equal(await node.locator('details hr,button,a').count(),0)
   assert.ok(!(await node.innerText()).includes('---'))
   if(num===5){
     same(await node.locator('h4').allTextContents(),headings)
     const paragraphs=await node.locator('p').allTextContents()
     const scene=paragraphs.length>5?scenes:['你把绳索收好，脚下的船板又响了一声。']
     same(paragraphs,[start,...scene,'换岗的人还没来。','有人说下游起雾了。',end])
     same(await node.locator('li').allTextContents(),['一盏灯',...parts])
     same(await node.locator('details').last().locator('li').allTextContents(),parts)
     await ordered(node,before?[1,1,1,1]:[1,2,3,4])
     await outside(node,[start,end])
   }else same(await node.locator('p').allTextContents(),['鞋底还沾着水。','字迹模糊。','消息未证实。','桥头有人撑起了伞。'])
 }
 const unmarked=async()=>{
   // Serve this isolated page without the opt-in marker, leaving the
   // server, database, browser modules and history otherwise identical.
   await p.route(url,async route=>{
     const response=await route.fetch()
     await route.fulfill({response,body:(await response.text()).replace(' data-section-breaks','')})
   })
   await refresh()
   stage='无标记路径'
   assert.equal(await p.locator('html[data-section-breaks]').count(),0)
   assert.equal(await reply(1).locator('details[open]').count(),5)
   assert.equal(await reply(1).locator('hr').count(),0)
   assert.equal((await reply(1).innerText()).split('---').length,3)
   await ordered(reply(1),[1,1,1,1])
 }
 const checkLog=()=>{
   const log=metrics(path).slice(count)
   audit(JSON.stringify(log))
   assert.ok(!bad&&!remote&&log.length===expected&&h.calls.length===expected)
   for(const [i,m] of log.entries())assert.ok(m.dispatched&&m.status==='ok'&&m.source==='controlled'&&h.calls[i].secure&&m.kind===h.calls[i].kind)
   console.log('通过',width,height,mode,{dispatched:expected,reading:h.calls.length-expected,remote})
 }
 try{
   h.director=manual
   await p.goto(url)
   await ready(p,rows.length)
   if(old){
     await refresh()
     await verify(reply(1))
     await verify(reply(2))
     await verify(reply(3),4)
     await send('我选第 2 个，先解释，不执行。',sample)
     await refresh()
     await verify(reply(4))
     await unmarked()
     assert.equal(expected,1)
     assert.equal(hash(base),original)
     return checkLog()
   }
   const a=await send(...initial[0])
   stage='原样例'
   await verify(a)
   await shot('open','top')
   await shot('end')
   if(before)await tap(a.locator('h4').first())
   else await toggle(a,0)
   assert.equal(await a.locator('details[open]').count(),4)
   await shot('first','top')
   for(let i=before?0:1;i<(before?3:4);i++)await toggle(a,i)
   await outside(a,[start,end])
   await shot('numbers')
   await ordered(a,before?[1,1,1,1]:[1,2,3,4])
   await toggle(a,-1)
   await outside(a,[start,end])
   assert.equal(await a.locator('details[open]').count(),0)
   assert.equal((await a.innerText()).includes('脚下的船板'),before)
   await shot('folded')
   for(let i=0;i<(before?4:5);i++)await toggle(a,i)
   await verify(a)
   await toggle(a,-1)
   await outside(a,[start,end])
   await toggle(a,-1)
   await verify(a)
   const b=await send(...initial[1])
   stage='三屏长文'
   await verify(b)
   const body=b.locator('p').filter({hasText:scenes[0]})
   assert.ok(await b.evaluate(e=>[...e.querySelectorAll('p')].reduce((n,p)=>n+p.getBoundingClientRect().height,0)>3*innerHeight))
   if(before)await tap(b.locator('h4').first())
   else await toggle(b,0)
   assert.equal(await body.isVisible(),before)
   assert.ok(await b.locator('details[open]').first().isVisible())
   if(!before){
     await b.evaluate(e=>e.parentElement.scrollIntoView({block:'start'}))
     await shot('long-folded','current')
     await toggle(b,0)
     same(await b.locator('details').first().locator('p').allTextContents(),scenes)
     await verify(b)
   }
   const c=await send(...initial[2])
   await verify(c,4)
   await refresh()
   await verify(reply(1))
   await verify(reply(2))
   await verify(reply(3),4)
   console.log('首节对照',width,[await a.locator('details').count(),await c.locator('details').count()],before?[1,1,1,1]:[1,2,3,4])
   if(before){
     await unmarked()
     await ctx.close()
     await close()
     copyFileSync(path,dir+'/'+oldFile(width))
     return checkLog()
   }
   stage='目录回看和刷新'
   await toggle(c,0)
   await tap(phone?'#shelf':'#index')
   const entries=p.locator((phone?'#tree':'#chapters')+' .entry')
   await entries.first().waitFor()
   same(await entries.locator('span').allTextContents(),[headings[0],headings[0],'雨歇了'])
   await tap(entries.first())
   await p.waitForFunction(()=>document.querySelector('#review').innerText.includes('第 1 轮'))
   await tap('#resume')
   await refresh()
   await verify(reply(3),4)

   // Same-level adjacency is structural. Preserve the position of each rule
   // and compare every paragraph before, during and after independent folds.
   for(const [titles,prefix,mid,suffix,mark,crlf] of [
     [['石','瓦','木'],'','---\n','','###',false],
     [['泊','雨','潮'],'','','','###',false],
     [['星','月','日'],'---\n','','---\n','###',false],
     [['小径','浅滩','杂货铺'],'','---\n','','##',false],
     [['◇','○','△'],'','  ---  \n\n','','###',true]
   ]){
     const paragraphs=['甲在此。','乙在此。','丙在此。']
     const raw=prefix+titles.map((s,i)=>mark+' '+s+'\n'+paragraphs[i]+'\n').join(mid)+suffix
     const node=await send('依次看。',crlf?raw.replaceAll('\n','\r\n'):raw)
     stage='三节位置'
     const names=await node.evaluate(e=>[...e.children].map(x=>x.localName))
     same(names,[prefix&&'hr','details',mid&&'hr','details',mid&&'hr','details',suffix&&'hr'].filter(Boolean))
     assert.equal(await node.locator('details hr').count(),0)
     assert.ok(!(await node.innerText()).includes('---'))
     same(await node.locator('summary :is(h3,h4)').allTextContents(),titles)
     same(await node.locator('details p').allTextContents(),paragraphs)
     const states=[true,true,true]
     for(const i of [0,2,1,1,0,2]){
       await toggle(node,i)
       states[i]=!states[i]
       same(await node.evaluate(e=>[...e.querySelectorAll('details')].map(x=>x.open)),states)
       const visible=await node.innerText()
       same(paragraphs.map(text=>visible.includes(text)),states)
     }
     same(await node.locator('details p').allTextContents(),paragraphs)
   }
   for(const bridge of ['公共正文。','- 一项','> 口信','| 甲 |\n| --- |\n| 乙 |','---','## 另一层','### 空标题']){
     const node=await send('读两段。','### 甲\n旧文。\n---\n'+bridge+'\n### 乙\n新文。')
     assert.equal(await node.locator('details').count(),0)
     assert.equal(await node.locator(':scope > hr').count(),bridge==='---'?2:1)
     assert.ok((await node.innerText()).includes('旧文。')&&(await node.innerText()).includes('新文。'))
   }
   const separated=await send('分别说。','### 风\n北。\n### 雨\n大。\n---\n正午。\n### 船\n慢。\n### 人\n少。\n---\n天晴了。')
   for(const i of [0,3,1,2,2,1,3,0]){
     await toggle(separated,i)
     await outside(separated,['正午。','天晴了。'])
   }
   const plain=await send('照录。','**第一幕**\n正文。\n**个人面板**\n普通对话。')
   assert.equal(await plain.locator('details,h4').count(),0)
   const checks=await send('核对原号。','### 原记\n'+mixed+'\n### 附页\n'+crossing)
   await checks.evaluate(e=>e.parentElement.scrollIntoView({block:'start'}))
   await shot('mixed','current')
   for(const i of [0,1,0,1]){
     await toggle(checks,i)
     await ordered(checks,[...mixedNumbers,1,2,3,4,5])
   }
   same(await checks.locator('details').last().locator('li,p,td').allTextContents(),['甲','乙','解释乙','丙','解释丙','丁','解释丁','戊'])
   const safe=await send('看看原件。',risky)
   assert.equal(await safe.locator('details[open]').count(),2)
   assert.equal(await safe.locator('script,img,iframe,object,a,style,hr,ol').count(),0)
   assert.ok(await safe.evaluate(e=>!window.executed&&['3.5','2026.12.27','桥---船','<script>','<img','<b>照录</b>','7. 围栏内','2. 仍在围栏内'].every(t=>e.innerText.includes(t))))
   const columns=Array.from({length:12},(_,i)=>'第'+(i+1)+'班')
   const table=[columns,columns.map(()=>'---'),columns.map((_,i)=>'记录'+(i+1))].map(r=>'| '+r.join(' | ')+' |').join('\n')
   const wide=await send('查看整张表。','### 早班\n刚来。\n---\n### 交接\n'+table+'\n---\n窗外有风。')
   stage='字号、夜间、宽表'
   await tap('#read')
   await p.press('#size','End')
   await tap('#reader [data-paper=dark]')
   await tap(phone?'#done':'#close-reader')
   await shot('night')
   assert.ok(await wide.evaluate(e=>document.documentElement.dataset.paper==='dark'&&getComputedStyle(e).fontSize==='26px'))
   assert.ok(await wide.locator('.tableScroll').evaluate(e=>{e.scrollLeft=90;return e.scrollWidth>e.clientWidth&&e.scrollLeft>0}))
   assert.ok(await wide.locator(':scope > p').last().evaluate(el=>{
     const r=el.getBoundingClientRect(),log=document.querySelector('#log').getBoundingClientRect()
     return r.top>=log.top&&r.bottom<=log.bottom+1&&r.bottom<document.querySelector('textarea').getBoundingClientRect().top
   }))
   await tap('#read')
   await p.press('#size','Home')
   for(let i=0;i<3;i++)await p.press('#size','ArrowRight')
   await tap('#reader [data-paper=white]')
   await tap(phone?'#done':'#close-reader')
   await layout()
   await refresh()
   const newWorld=async rules=>{
     if(phone){await tap('#shelf');await tap('#create')}
     else await tap('#new')
     await ready(p,0)
     await layout()
     h.director=rules
     rows=[]
   }
   const workshop='  活字铺按工时付薪，钱匣归东家。秘密代号：霜灯。  '
   await newWorld(workshop)
   const press=await send('我在活字铺当排字工。','晨钟刚响，师傅把一版新稿放在窗边。\n'+
     '### 你在铺里的分量\n| 手边 | 此刻能用 |\n| --- | --- |\n| 私钱 | 17 文 |\n| 排字 | 熟练，每时辰 2 页 |\n| 帮工 | 需师傅同意 |\n---\n'+
     '### 油墨的去处\n昨日剩的墨还够一版。可以问问邻铺的价，也可以先试印。\n---\n你还没有答应接活。')
   assert.equal(await press.locator('details[open]').count(),2)
   same(await press.locator('td').allTextContents(),['私钱','17 文','排字','熟练，每时辰 2 页','帮工','需师傅同意'])
   await shot('press')
   const id=await store()
   await send('只问价，不花钱。','纸要三文，尚未买。')
   await send('我不试印，只用自己的钱买纸。','纸已交到你手里，付了三文。')
   const prior=rows
   await newWorld('  住在山脚的学徒，向舅舅学辨鸟鸣。秘密代号：霜灯。  ')
   const bird=await send('我在山里学认鸟，不提示行动方向。','清晨，头顶的枝叶轻轻动了一下。\n\n### 你听得懂的山林\n'+
     '- **耳力** 能凭短哨辨出画眉，分不清雏鸟的叫声。\n- **舅舅** 愿意教你，今天却要到山外送货。\n- **竹笛** 可以借用，天黑前要还。')
   assert.equal(await bird.locator('details').count(),0)
   assert.equal(await bird.locator('h4').count(),1)
   assert.equal(await bird.locator('li').count(),3)
   await shot('bird')
   await refresh()
   assert.ok((await reply(1).innerText()).includes('分不清雏鸟')&&!(await reply(1).innerText()).includes('私钱'))
   await newWorld('  城外下雪。秘密代号：霜灯。  ')
   const story=await send('我刚睡醒，只写剧情，不要面板。','你推开窗，雪落在袖口。')
   assert.equal(await story.locator('details,table,button,h4').count(),0)
   assert.ok(await story.innerText()==='你推开窗，雪落在袖口。')
   await refresh()
   stage='回到第一份面板'
   if(phone)await tap('#shelf')
   else{await tap('#more');await tap('#worlds')}
   await tap('#tree .folder[data-world="'+id+'"]')
   await tap('#tree .entry[data-world="'+id+'"][data-turn="1"]')
   rows=prior
   h.director=workshop
   await ready(p,rows.length)
   assert.ok(await store()===id)
   await layout()
   const last=await send('现在我还剩什么？','私钱还剩十四文，纸在你手里。铺里的钱匣没动。')
   assert.ok((await last.innerText()).includes('十四文'))
   await refresh()
   assert.ok((await reply(4).innerText()).includes('钱匣没动'))
   const totals=['director','open','chat','compress'].map(k=>h.calls.filter(c=>c.kind===k).length)
   same(totals,[4,4,22,0])
   console.log('四阶段派发',width,totals)
   checkLog()
 }catch(e){
   const line=Array.from(e.stack?.matchAll(/v25-4-browser\.mjs:(\d+):/g)??[],m=>m[1]).join('/')
   throw Error([width,mode,stage,e.name,line,'派发',h.calls.length,'越界',remote,'隐私异常',bad].join(' '))
 }finally{await ctx.close();await close()}
}
const browser=await chromium.launch()
try{
 for(const [w,h] of [[1366,850],[390,844]]){
   await exercise(browser,w,h,before?'before':'after')
   if(!before)await exercise(browser,w,h,'copy')
 }
}finally{await browser.close()}

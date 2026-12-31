// Isolated Chromium clients. Pause the controlled model, not the browser
// connection, so progress must be delivered before the terminal response.
import assert from 'node:assert/strict'
import {fixture} from './v24-4-browser.mjs'
import {summary,metrics} from './v24-fixture.mjs'

const landscape='清晨的巷子里传来流水声石阶旁边的枫叶已经红了小桥那边有两条青色的小船远处的柳树随风晃动水面上泛起细小的涟漪船舱里一只灰色的小猫蜷着尾巴睡得正香'
const manual='  隐藏身份：无。\n'+landscape+'\n秘密代号：寒江。\n '
const brief='我走进城门。'
const opening='巷子里空无一人。'+landscape
const titles={director:'正在准备你的世界…',open:'正在生成开场…',compress:'正在整理之前的对话…',chat:'正在推演…'}
const shot=(p,name)=>p.screenshot({path:'.build/v24-6/'+p.viewportSize().width+'-'+name+'.png',animations:'disabled'})
const ready=(p,n)=>p.waitForFunction(n=>!document.querySelector('textarea').disabled&&
 document.querySelectorAll('.reply').length===n&&!document.querySelector('.pending'),n)
async function send(p,text){
 await p.fill('textarea',text)
 await p.click('form [type=submit]')
}
async function stage(p,kind,n){
 await p.waitForFunction(text=>document.querySelector('#status.waiting .stage')?.textContent===text,titles[kind])
 assert.ok(await p.isVisible('#status .stage')&&await p.isDisabled('textarea'))
 assert.equal(await p.locator('.pending').count(),1)
 assert.equal(await p.locator('.reply').count(),n)
 assert.match(await p.textContent('#status .elapsed'),/已等待 \d+:\d\d/)
 assert.ok(await p.locator('#status').evaluate(el=>el.scrollWidth<=el.clientWidth+1))
}
const readClock=p=>p.locator('#status .elapsed').evaluate(e=>{
 const [,m,s]=e.textContent.match(/(\d+):(\d+)/)
 return Number(m)*60+Number(s)
})
async function failed(p,n,text,pattern){
 await p.waitForSelector('#status.error')
 await ready(p,n)
 assert.equal(await p.inputValue('textarea'),text)
 assert.match(await p.textContent('#status'),pattern)
 assert.equal(await p.locator('#status .elapsed').count(),0)
}
function monitor(p){
 const rows=[]
 p.on('request',r=>{
   if(!r.url().endsWith('/api'))return
   const headers=r.headers()
   rows.push({...r.postDataJSON(),sync:headers['x-qianjing-sync'],after:headers['x-qianjing-after']})
 })
 return rows
}

async function progress({p,h,pause,kinds,counts}){
 const rows=monitor(p)
 h.director=manual
 const gate=Promise.withResolvers()
 h.afterChunk=kind=>kind==='director'?gate.promise:undefined
 const next=pause('open',opening)
 try{
   await send(p,brief)
   await stage(p,'director',0)
   assert.match(await p.textContent('#status'),/等待模型输出/)
   // A real model fragment has arrived at the decoder. The heartbeat will
   // carry its age but no fragment or other content.
   await p.waitForFunction(()=>/模型 \d+ 秒前有输出/.test(document.querySelector('#status').textContent),null,{timeout:26000})
   const elapsed=await readClock(p)
   assert.ok(elapsed>=12)
   assert.equal(rows.length,1)
   assert.ok(rows[0].sync==='1'&&rows[0].after===undefined)
   await shot(p,'director')
   await p.reload()
   await stage(p,'director',0)
   assert.ok(await readClock(p)>=elapsed)
   assert.equal(rows[1].after,undefined)
   await p.waitForRequest(r=>r.url().endsWith('/api')&&r.headers()['x-qianjing-after']==='0')
   assert.ok(rows[2].ticket===rows[0].ticket&&rows[2].id)
   gate.resolve()
   await next.started
   await stage(p,'open',0)
   assert.match(await p.textContent('#status'),/等待模型输出/)
   assert.ok(await readClock(p)>=elapsed)
   assert.deepEqual(counts(),[1,0,1,2])
   await shot(p,'open')
   await p.reload()
   await stage(p,'open',0)
   assert.ok(await readClock(p)>=elapsed)
   next.release()
   await ready(p,1)
   assert.equal(await p.textContent('.reply'),opening)
   assert.equal(await p.textContent('#status'),'')
   assert.equal(kinds(),'director,open')
   assert.equal(rows.filter(x=>x.type==='begin').length,1)
   await p.reload()
   await ready(p,1)
   assert.equal(await p.textContent('.reply'),opening)
 }finally{gate.resolve();next.release()}
}

async function liveStages({p,h,db,kinds,pause}){
 const rows=monitor(p)
 h.director=manual
 const first=pause('director',manual)
 const second=pause('open',{partial:true})
 await send(p,brief)
 await stage(p,'director',0)
 first.release()
 await stage(p,'open',0)
 assert.equal(rows.length,1)
 await shot(p,'opening')
 second.release()
 await failed(p,0,brief,/世界设定已保存/)
 const retry=pause('open','河岸边传来脚步声。')
 await send(p,brief)
 await stage(p,'open',0)
 assert.equal(kinds(),'director,open,open')
 retry.release()
 await ready(p,1)
 const short=pause('chat','你现在无法开门。'+landscape)
 await send(p,'能开门吗？')
 await stage(p,'chat',1)
 assert.equal(rows.at(-1).after,'1')
 await shot(p,'chat')
 short.release()
 await ready(p,2)
 assert.equal(await p.locator('.reply').last().textContent(),'你现在无法开门。'+landscape)
 h.chat=landscape+'寒江'
 await send(p,'现在呢？')
 await failed(p,2,'现在呢？',/本轮回复未完成/)
 assert.ok(!JSON.stringify(metrics(db)).includes('寒江'))
 h.chat='河'.repeat(19300)
 await send(p,'现在呢？')
 await ready(p,3)
 const fail=pause('compress',summary(''))
 await send(p,'继续。')
 await stage(p,'compress',3)
 fail.release()
 await failed(p,3,'继续。',/整理好旧对话/)
 assert.equal(kinds().split(',').at(-1),'compress')
 const comp=pause('compress',summary('晨间。'+landscape+'未起行。'))
 const chat=pause('chat',landscape)
 await send(p,'继续。')
 await stage(p,'compress',3)
 await shot(p,'compress')
 await p.reload()
 await stage(p,'compress',3)
 comp.release()
 await stage(p,'chat',3)
 chat.release()
 await ready(p,4)
 assert.equal(await p.locator('.reply').last().textContent(),landscape)
 assert.equal(kinds(),'director,open,open,chat,chat,chat,compress,compress,chat')
 assert.ok(rows.filter(x=>x.type==='chat').every(x=>Number(x.after)===x.rev))
 assert.ok(rows.every(x=>x.sync==='1'))
}

async function optionalAndSplit({p,h,pause,phone,kinds}){
 h.director=manual
 h.open='风'.repeat(7500)
 await send(p,brief)
 await ready(p,1)
 h.chat='河'.repeat(7100)
 await send(p,'读记录。')
 await ready(p,2)
 h.chat='天色尚早。'
 for(const n of [3,4]){
   await send(p,'等一下。')
   await ready(p,n)
 }
 const optional=pause('compress',summary(''))
 const next=pause('chat','仍可继续。')
 await send(p,'继续。')
 await stage(p,'compress',4)
 optional.release()
 await stage(p,'chat',4)
 next.release()
 await ready(p,5)
 assert.equal(await p.textContent('#status'),'')
 await p.click(phone?'#shelf':'#new')
 if(phone)await p.click('#create')
 h.open='石'.repeat(26000)
 await send(p,'进城。')
 await ready(p,1)
 const head=Promise.withResolvers(),tail=Promise.withResolvers(),second=Promise.withResolvers()
 const chat=pause('chat','已整理。')
 h.compress=req=>{
   if(JSON.parse(req.messages[1].content).part===1)return head.promise
   second.resolve()
   return tail.promise
 }
 try{
   await send(p,'后面呢？')
   await stage(p,'compress',1)
   const label=await p.$('#status .stage')
   head.resolve(summary('一段。'))
   await second.promise
   await stage(p,'compress',1)
   assert.equal(kinds().split(',').slice(-2).join(','),'compress,compress')
   assert.ok(await label.evaluate(node=>node===document.querySelector('#status .stage')))
   tail.resolve(summary('已完成。'))
   await stage(p,'chat',1)
   chat.release()
   await ready(p,2)
   assert.equal(kinds(),'director,open,chat,chat,chat,compress,chat,director,open,compress,compress,chat')
 }finally{head.resolve(summary());tail.resolve(summary())}
}

async function longSession({p,h,owner,pause,load,counts,phone}){
 const rows=monitor(p)
 h.director='城里有一座桥。'
 h.open='初见。'
 let s=await h.begin('进城。',owner)
 h.chat='水'.repeat(1000)
 for(let i=0;i<100;i++)s=await h.send(s,'继续。',owner)
 await p.reload()
 await ready(p,101)
 assert.equal(rows.at(-1).after,undefined)
 const gate=pause('chat','天亮了。')
 await send(p,'再看。')
 await stage(p,'chat',101)
 const before=rows.length
 assert.equal(rows.at(-1).after,'101')
 await p.reload()
 await stage(p,'chat',101)
 assert.equal(rows[before].after,undefined)
 for(let i=0;i<3;i++){
   const req=await p.waitForRequest(r=>r.url().endsWith('/api')&&r.headers()['x-qianjing-after']==='101')
   const body=await (await req.response()).json()
   assert.ok(body.mode==='delta'&&body.fromRev===101&&!body.turns.length&&body.pending.phase==='chat'&&!('input' in body.pending))
 }
 const result=p.waitForResponse(async r=>r.url().endsWith('/api')&&r.request().headers()['x-qianjing-after']==='101'&&(await r.json()).saved)
 gate.release()
 const delta=await (await result).json()
 assert.deepEqual(delta.turns.map(x=>x.turn),[102])
 await ready(p,102)
 assert.equal(await p.locator('.reply').last().textContent(),'天亮了。')
 assert.ok(await p.locator('article').last().evaluate(e=>e.getBoundingClientRect().top<document.querySelector('#log').getBoundingClientRect().bottom))
 const response=p.waitForResponse(r=>r.url().endsWith('/api')&&r.request().postDataJSON().type==='chat')
 await send(p,'再观察一次。')
 await ready(p,103)
 const raw=await (await response).text()
 const end=JSON.parse(raw.trim().split('\n').at(-1)).result
 assert.ok(end.mode==='delta'&&end.fromRev===102&&end.turns.length===1&&!raw.includes('水'))
 assert.equal((await load(s.id)).rev,103)
 assert.equal(counts()[1],103)
 assert.equal(rows.filter(x=>x.type==='chat').length,2)
 await p.click(phone?'#shelf':'#index')
 const list=p.locator(phone?'#tree .entry':'#chapters .entry')
 await list.last().waitFor({state:'attached'})
 assert.equal(await list.count(),103)
 assert.equal(await list.last().getAttribute('aria-current'),'true')
 await p.keyboard.press('Escape')
}

async function interrupted({p,h,server,phone,owner,pause,byType,kinds}){
 const rows=monitor(p)
 const gate=pause('open','天光初现。')
 await send(p,brief)
 await stage(p,'open',0)
 // Tear down the actual streaming socket. Lose the first receipt check too.
 await p.route('**/api',route=>route.abort(),{times:1})
 server.closeAllConnections()
 await p.waitForSelector('#status.error')
 assert.match(await p.textContent('#status'),/重新连接/)
 await stage(p,'open',0)
 assert.ok(rows.slice(1).every(x=>x.type==='restore'&&!x.after&&x.ticket===rows[0].ticket&&!x.id))
 gate.release()
 await ready(p,1)
 assert.equal(kinds(),'director,open')
 assert.equal(rows.at(-1).after,'0')
 // Lose a saved response while a second submission is already busy.
 const next=pause('chat','后来的回复。')
 const hold=h.chat
 h.chat='先前的回复。'
 let second
 await p.route('**/api',async route=>{
   const r=await route.fetch()
   const s=JSON.parse((await r.text()).trim().split('\n').at(-1)).result
   h.chat=hold
   second=h.send(s,'另一条消息。',owner)
   await next.started
   await route.abort()
 },{times:1})
 await send(p,'第一条消息。')
 await stage(p,'chat',2)
 assert.equal(await p.textContent('.pending .player'),'另一条消息。')
 assert.equal(await p.locator('.reply').last().textContent(),'先前的回复。')
 assert.equal(rows.at(-1).after,'1')
 next.release()
 await second
 await ready(p,3)
 assert.equal(rows.at(-1).after,'2')
 assert.equal(await p.locator('.reply').last().textContent(),'后来的回复。')
 assert.equal(await p.inputValue('textarea'),'')
 assert.equal(byType('chat').length,1)
 assert.equal(kinds(),'director,open,chat,chat')
 await p.click(phone?'#shelf':'#new')
 if(phone)await p.click('#create')
 assert.equal(await p.inputValue('textarea'),'')
}

async function malformed({p,h,byType,owner}){
 h.open='第一幕。'
 await send(p,brief)
 await ready(p,1)
 const rows=monitor(p)
 let mode,breakRead=false
 await p.route('**/api',async route=>{
   const request=route.request(),body=request.postDataJSON()
   if(body.type==='restore'&&breakRead){
     breakRead=false
     return route.abort()
   }
   if(body.type!=='chat'||!mode)return route.fallback()
   const r=await route.fetch()
   const raw=await r.text()
   const result=JSON.parse(raw.trim().split('\n').at(-1)).result
   let text
   if(mode==='late')text=raw+'{"phase":"open"}\n'
   else if(mode==='missing')text=raw.split('\n')[0]+'\n'
   else if(mode==='invalid')text='?bad\n'
   else if(mode==='double')text=raw+raw
   else{
     if(mode==='gap')result.turns=[]
     if(mode==='duplicate')result.turns.push(result.turns[0])
     if(mode==='wrong')result.id='foreign'
     if(mode==='base')result.fromRev--
     text=JSON.stringify({result})
   }
   await route.fulfill({response:r,body:text})
 })
 let n=1
 for(mode of ['gap','duplicate','base','wrong','late','missing','invalid','double']){
   const start=rows.length
   h.chat='收到第 '+n+' 条。'
   await send(p,'消息 '+n)
   await ready(p,++n)
   assert.equal(await p.locator('.reply').last().textContent(),h.chat)
   const [job,check]=rows.slice(start)
   assert.equal(rows.length,start+2)
   assert.ok(check.type==='restore'&&check.id===job.id&&check.ticket===job.ticket)
   assert.equal(check.after,['gap','duplicate','base','wrong'].includes(mode)?undefined:String(n-1))
 }
 mode='gap'
 breakRead=true
 const at=rows.length
 await send(p,'校正期间断网。')
 await failed(p,n,'校正期间断网。',/核对/)
 assert.equal(rows.length,at+2)
 assert.equal(rows.at(-1).after,undefined)
 mode=null
 const dispatch=h.calls.length
 await send(p,'校正期间断网。')
 await ready(p,++n)
 assert.equal(h.calls.length,dispatch)
 assert.equal((await h.restore(owner)).rev,n)
 const jobs=byType('chat')
 assert.ok(jobs.at(-1).ticket===jobs.at(-2).ticket)
}

export async function synchronization(browser,leaks){
 for(const phone of [false,true]){
   for(const check of [liveStages,optionalAndSplit,longSession,malformed,interrupted,progress]){
     const name='V24.6 '+(phone?390:1366)+' '+check.name
     try{
       await fixture(browser,s=>leaks(s)||s.includes('寒江'),phone,check)
       console.log('通过',name)
     }catch(e){
       const line=e.stack?.split('\n').find(l=>l.includes('v24-6-browser.mjs:'))?.match(/mjs:(\d+)/)?.[1]
       throw Error(name+' '+e.name+' 测试行 '+line)
     }
   }
 }
}

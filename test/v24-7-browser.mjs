// Real pages on the same isolated origin. Only the model peer is synthetic.
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture} from './v24-4-browser.mjs'
import {metrics,read} from './v24-fixture.mjs'

const ask='看向桥头。',walk='走下石阶。',brief='我走进城门。'
const first='桥上起雾了。',second='脚下的石阶还湿着。',third='城里传来钟声。'
const title=n=>'上次操作未生效，已恢复到第 '+n+' 轮。请确认后再发送。'
const marker=p=>p.evaluate(()=>JSON.parse(sessionStorage.getItem('qj24.target')))
const ready=p=>p.waitForFunction(()=>!document.querySelector('textarea').disabled&&!document.querySelector('.pending'))
const count=p=>p.locator('.reply').count()
const step=p=>p.waitForFunction(()=>document.querySelector('#status .stage')?.textContent==='正在推演…')
const shot=(p,name)=>p.screenshot({path:'.build/v24-7/'+p.viewportSize().width+'-'+name+'.png',animations:'disabled'})
async function send(p,text){
 if(text!==undefined)await p.fill('textarea',text)
 await p.click('form [type=submit]')
}
async function submit(p,text){
 await send(p,text)
 await ready(p)
}
async function directory(p,phone,n){
 await p.click(phone?'#shelf':'#index')
 const list=p.locator(phone?'#tree .entry':'#chapters .entry')
 await list.last().waitFor({state:'attached'})
 assert.equal(await list.count(),n)
 assert.equal(await list.last().getAttribute('aria-current'),'true')
 await p.keyboard.press('Escape')
}
async function format({p,h,db,kinds,counts,phone},field,reply,deny){
 h.director='天刚亮。\n'+field+'\n从桥边开始。'
 h.open=reply
 await submit(p,brief)
 const n=await count(p)
 console.log('  首幕轮数',n,'受控派发',h.calls.length)
 if(deny){
   assert.equal(n,0)
   assert.match(await p.textContent('#status'),/世界设定已保存/)
   assert.equal(await p.inputValue('textarea'),brief)
   assert.equal(counts()[1],0)
   assert.ok(!JSON.stringify(metrics(db)).includes(reply))
   h.open=first
   await submit(p)
   h.chat=reply
   await submit(p,'我看看四周。')
   assert.equal(await count(p),1)
   assert.match(await p.textContent('#status'),/本轮回复未完成/)
   assert.equal(await p.inputValue('textarea'),'我看看四周。')
   assert.equal(kinds(),'director,open,open,chat')
   assert.equal(counts()[1],1)
   assert.ok(!JSON.stringify(metrics(db)).includes(reply))
 }else{
   assert.equal(n,1)
   assert.equal(await p.textContent('.reply'),reply)
   await p.reload()
   await ready(p)
   assert.equal(await p.textContent('.reply'),reply)
   assert.equal(kinds(),'director,open')
   assert.equal(counts()[1],1)
 }
 await directory(p,phone,1)
}
const boldValue=f=>format(f,'隐藏身份：**无**。','巷子里空无一人。')
const boldLabel=f=>format(f,'**隐藏身份：** 无。','巷子里空无一人。')
const announced=f=>format(f,'公开代号：白鹭。','街坊都喊你白鹭。')
const secret=f=>format(f,'秘密代号：墨石。','街坊都喊你墨石。',true)

function receipt(db,ticket){
 return read(db,c=>c.prepare('SELECT state,base,input FROM requests WHERE ticket=?').get(ticket))
}
async function tabs({p,h,audit}){
 const url=p.url()
 h.director='天刚亮。'
 h.open=first
 await submit(p,brief)
 const id=(await marker(p)).id
 const b=await p.context().newPage()
 b.setDefaultTimeout(6500)
 const other=[]
 b.on('console',m=>audit(m.text()))
 b.on('pageerror',()=>audit('PRIVATE_ERROR'))
 b.on('request',r=>{if(r.url().endsWith('/api'))other.push(r.postDataJSON())})
 await b.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort())
 await b.goto(url)
 await ready(b)
 assert.ok((await marker(b)).id===id&&await count(b)===1)
 return {id,url,b,other}
}
async function pair(f,keep=false){
 const {p,h,pause,byType,db,load}=f
 const {id,url,b,other}=await tabs(f)
 const gate=pause('chat',{partial:true})
 await send(p,ask)
 await step(p)
 const job=byType('chat').at(-1)
 const original=await marker(p)
 assert.ok(original.ticket===job.ticket&&original.id===id&&!(await marker(b)).ticket)
 const hold=Promise.withResolvers()
 if(keep){
   await p.route('**/api',async route=>{
     await hold.promise
     await route.fallback()
   },{times:1})
 }else await p.goto('about:blank')
 gate.release()
 for(let i=0;i<100&&receipt(db,job.ticket).state==='busy';i++)await delay(20)
 const old=receipt(db,job.ticket)
 assert.ok(old.state==='failed'&&old.base===1&&old.input===ask)
 h.chat=second
 await submit(b,walk)
 const winner=other.filter(x=>x.type==='chat').at(-1)
 assert.ok(receipt(db,winner.ticket).state==='done'&&winner.rev===1&&winner.id===id)
 const saved=await load(id)
 assert.ok(saved.rev===2&&saved.turns[1].player===walk)
 return {url,id,b,old:job.ticket,winner:winner.ticket,saved,hold}
}

async function returnToWorld(f,edit=false){
 const {p,h,phone,byType,owner,load,db,posts}=f
 const {url,b,id,old,winner,saved}=await pair(f)
 await b.click(phone?'#shelf':'#new')
 if(phone)await b.click('#create')
 h.open='林子里落了雪。'
 await submit(b,'我到山林。')
 assert.ok((await h.restore(owner)).id!==id)
 const at=h.calls.length,requests=posts.length
 await p.goto(url)
 await ready(p)
 const n=await count(p),status=await p.textContent('#status')
 const checks=posts.slice(requests)
 console.log('  首次返回轮数',n,'恢复请求',checks.length,'有旧草稿',await p.inputValue('textarea')===ask,'目标保留',(await marker(p))?.id===id)
 if(!edit)await shot(p,n===2?'recovered':'before')
 assert.equal(n,2)
 assert.equal(status,title(2))
 assert.ok(checks.length===1&&checks[0].type==='restore'&&checks[0].ticket===old&&checks[0].id===id)
 assert.ok((await marker(p)).id===id&&!(await marker(p)).ticket)
 assert.deepEqual(await p.locator('.player').allTextContents(),[brief,walk])
 assert.deepEqual(await p.locator('.reply').allTextContents(),[first,second])
 assert.equal(await p.inputValue('textarea'),ask)
 await delay(1700)
 assert.equal(posts.length,requests+1)
 assert.equal(h.calls.length,at)
 assert.equal((await load(id)).rev,2)
 await directory(p,phone,2)
 h.chat=third
 const text=edit?'再看看桥下。':ask
 await submit(p,edit?text:undefined)
 const sent=byType('chat').at(-1)
 assert.ok(sent.id===id&&sent.rev===2&&sent.ticket!==old&&sent.ticket!==winner&&sent.action===text)
 assert.equal(byType('chat').length,2)
 assert.equal(h.calls.length,at+1)
 assert.equal(await count(p),3)
 const s=await load(id)
 assert.equal(s.turns.length,3)
 assert.deepEqual(s.turns.slice(0,2),saved.turns)
 assert.deepEqual({...s.turns[2]},{turn:3,player:text,reply:third})
 assert.ok(receipt(db,old).state==='failed'&&receipt(db,winner).state==='done'&&receipt(db,sent.ticket).state==='done')
 assert.equal(await p.inputValue('textarea'),'')
 await directory(p,phone,3)
 if(!edit)await shot(p,'confirmed')
}

const edited=f=>returnToWorld(f,true)
async function inMemory(f){
 const {p,h,byType}=f
 const {hold,id,b}=await pair(f,true)
 h.chat=third
 await submit(b,'继续走。')
 const at=h.calls.length
 const response=p.waitForResponse(r=>r.url().endsWith('/api')&&r.request().postDataJSON().type==='restore')
 hold.resolve()
 const r=await response
 const body=await r.json()
 assert.ok(r.request().headers()['x-qianjing-after']==='1'&&body.mode==='delta'&&body.turns.length===2)
 assert.ok(body.superseded&&!('input' in body.superseded))
 await ready(p)
 assert.equal(await count(p),3)
 assert.equal(await p.textContent('#status'),title(3))
 assert.equal(await p.inputValue('textarea'),ask)
 assert.ok((await marker(p)).id===id&&!(await marker(p)).ticket)
 assert.equal(h.calls.length,at)
 await submit(p)
 assert.equal(byType('chat').at(-1).rev,3)
 assert.equal(await count(p),4)
}
async function overlap(f,busy,fail){
 const {p,h,pause,byType}=f
 const {url,id,b,old}=await pair(f)
 const message='另一项正在核对的安排。'
 const gate=pause('chat',fail?{partial:true}:third)
 await send(b,message)
 await step(b)
 if(!busy){
   gate.release()
   await ready(b)
 }
 const at=h.calls.length
 await p.goto(url)
 if(busy){
   await step(p)
   assert.equal(await count(p),2)
   assert.equal(await p.textContent('.pending .player'),message)
   gate.release()
   await ready(b)
 }
 await ready(p)
 const rev=fail?2:3
 assert.equal(await count(p),rev)
 assert.equal(await p.textContent('#status'),title(rev))
 assert.equal(await p.inputValue('textarea'),ask)
 assert.ok((await marker(p)).id===id&&!(await marker(p)).ticket)
 assert.equal(h.calls.length,at)
 h.chat='已往前。'
 await submit(p)
 const sent=byType('chat').at(-1)
 assert.ok(sent.ticket!==old&&sent.rev===rev&&sent.action===ask)
 assert.equal(await count(p),rev+1)
}
const otherBusy=f=>overlap(f,true,false)
const otherFailed=f=>overlap(f,false,true)
const busyFails=f=>overlap(f,true,true)

async function newerDraft(f){
 const {p,h,phone,pause,byType}=f
 const {b,id}=await tabs(f)
 const gate=pause('chat',{partial:true})
 await send(b,ask)
 await step(b)
 const local='等我确认后再行动。'
 await p.fill('textarea',local)
 await p.click(phone?'#shelf':'#new')
 if(phone)await p.click('#create')
 const hold=Promise.withResolvers()
 await p.route('**/api',async route=>{
   if(route.request().postDataJSON().type==='restore')await hold.promise
   await route.fallback()
 })
 try{
   await p.click(phone?'#again':'#story')
   await step(p)
   gate.release()
   await ready(b)
   assert.equal(await b.inputValue('textarea'),ask)
   h.chat=second
   await submit(b,walk)
   assert.equal(await count(b),2)
 }finally{hold.resolve()}
 await ready(p)
 assert.equal(await count(p),2)
 assert.equal(await p.inputValue('textarea'),local)
 assert.equal(byType('chat').length,0)
 assert.ok((await marker(p)).id===id&&!(await marker(p)).ticket)
 h.chat=third
 await submit(p)
 assert.equal(await count(p),3)
 assert.equal(byType('chat')[0].action,local)
}

async function badDelta(f){
 const {p,h,byType}=f
 const checks=[]
 await p.route('**/api',async route=>{
   const r=route.request()
   if(r.postDataJSON().type!=='restore'||checks.length>=2)return route.fallback()
   checks.push(r.headers()['x-qianjing-after'])
   const response=await route.fetch()
   const view=await response.json()
   if(checks.length===1)view.turns=[]
   else view.superseded.base=view.rev
   await route.fulfill({response,json:view})
 })
 const {hold,id,old}=await pair(f,true)
 const at=h.calls.length
 hold.resolve()
 await ready(p)
 assert.deepEqual(checks,['1',undefined])
 assert.match(await p.textContent('#status'),/未能核对/)
 assert.equal(await count(p),1)
 assert.equal(await p.textContent('.reply'),first)
 assert.equal(await p.inputValue('textarea'),ask)
 assert.ok((await marker(p)).id===id&&(await marker(p)).ticket===old)
 await p.reload()
 await ready(p)
 assert.equal(await count(p),2)
 assert.equal(await p.textContent('#status'),title(2))
 assert.equal(await p.inputValue('textarea'),ask)
 assert.equal(byType('chat').length,1)
 assert.equal(h.calls.length,at)
}

async function damaged(f){
 const {p,h,byType}=f
 const {url,old,id}=await pair(f)
 const at=h.calls.length,start=byType('restore').length
 let reads=0
 await p.route('**/api',async route=>{
   if(route.request().postDataJSON().type!=='restore')return route.fallback()
   if(++reads===3)return route.abort()
   const response=await route.fetch()
   const view=await response.json()
   if(reads===1)view.saved=true
   else view.superseded.ticket='other'
   await route.fulfill({response,json:view})
 },{times:3})
 await p.goto(url)
 await p.waitForSelector('#status.error')
 await delay(1700)
 assert.ok(reads===2&&byType('restore').length===start+2)
 assert.ok((await marker(p)).id===id&&(await marker(p)).ticket===old)
 assert.ok(await p.isDisabled('textarea')&&!await p.isVisible('.intro'))
 await p.reload()
 await p.waitForSelector('#status.error')
 assert.match(await p.textContent('#status'),/重新连接/)
 assert.ok((await marker(p)).ticket===old)
 await ready(p)
 assert.equal(await count(p),2)
 assert.equal(await p.inputValue('textarea'),ask)
 assert.equal(await p.textContent('#status'),title(2))
 assert.equal(h.calls.length,at)
 assert.equal(byType('chat').length,1)
 assert.ok(byType('restore').slice(start).every(x=>x.ticket===old&&x.id===id))
}

export async function reliability7(browser,leaks){
 const failures=[]
 for(const phone of [false,true]){
   for(const check of [boldValue,boldLabel,announced,secret,returnToWorld,edited,inMemory,otherBusy,otherFailed,busyFails,newerDraft,badDelta,damaged]){
     const name='V24.7 '+(phone?390:1366)+' '+check.name
     try{
       const unsafe=s=>leaks(s)||s.includes('墨石')
       await fixture(browser,unsafe,phone,f=>check({...f,audit:s=>assert.ok(!unsafe(s))}))
       console.log('通过',name)
     }catch(e){
       const line=e.stack?.split('\n').find(l=>l.includes('v24-7-browser.mjs:'))?.match(/mjs:(\d+)/)?.[1]
       console.log('失败',name,e.name,'测试行',line)
       failures.push(name)
     }
   }
 }
 assert.equal(failures.length,0)
}

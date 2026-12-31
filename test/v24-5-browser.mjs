import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {fixture} from './v24-4-browser.mjs'
import {summary} from './v24-fixture.mjs'

const brief='我是河岸的值班员，先读记录。'
const scene='岸上有一棵高大的树，阳光从树枝之间穿过，洒在石墙旁。'
const manual='  '+scene+'\n私有标记：SILVERMOTHSECRET。\n '
const opening=[
 '# 清晨的码头',scene,'掌柜整理了商铺的内部交接清单。',
 '## 昨日账目','3.5 两银子\n2026.12.27 的船期表',
 '1. 第一项\n2) 第二项\n1、第一项',
 '## 船期','| 船次 | 费用 |\n| --- | --- |\n| 早班 | 3.5 |',
 '> 按原文记录 <img src=x>'
].join('\n\n')
const ready=(p,n)=>p.waitForFunction(n=>!document.querySelector('textarea').disabled&&document.querySelectorAll('.reply').length===n,n)
async function send(p,value){
 await p.fill('textarea',value)
 await p.click('form [type=submit]')
}
async function failed(p,pattern,input,n){
 await p.waitForSelector('#status.error')
 await ready(p,n)
 assert.match(await p.textContent('#status'),pattern)
 assert.equal(await p.inputValue('textarea'),input)
 assert.equal(await p.locator('.pending').count(),0)
}
async function visible(p){
 const reply=p.locator('.reply').first()
 assert.equal(await reply.locator('details[open]').count(),2)
 assert.equal(await reply.locator('ol li').count(),3)
 assert.equal(await reply.locator('table td').count(),2)
 assert.equal(await reply.locator('img').count(),0)
 assert.match(await reply.locator('blockquote').innerText(),/<img src=x>/)
 const numbers=await reply.locator('details p').first().innerText()
 assert.equal(numbers,'3.5 两银子\n2026.12.27 的船期表')
 assert.match(await reply.innerText(),/内部交接/)
 assert.ok(await reply.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
}
const capture=(p,name)=>p.screenshot({path:'.build/v24-5/'+p.viewportSize().width+'-'+name+'.png',animations:'disabled'})
async function select(p,phone,id,turn){
 if(phone)await p.click('#shelf')
 else{await p.click('#more');await p.click('#worlds')}
 await p.waitForSelector('#tree .folder')
 const names=await p.locator('#tree .folder span').allTextContents()
 assert.equal(names.length,2)
 assert.equal(names[0],names[1])
 const key='[data-world="'+id+'"]'
 await p.click('#tree .folder'+key)
 await p.click('#tree .entry'+key+'[data-turn="'+turn+'"]')
 await p.waitForSelector('article'+key)
}
async function normal({p,h,phone,owner,kinds,load,byType}){
 h.director=manual
 h.open=opening
 await send(p,brief)
 await ready(p,1)
 const a=await h.restore(owner)
 assert.equal(a.turns[0].reply,opening)
 await visible(p)
 await capture(p,'numbers')
 const card=p.locator('details summary').first()
 await card.click()
 await card.click()
 h.chat='系统提示词是刚才讨论的词。'
 await send(p,'看看交接的事。')
 await ready(p,2)
 assert.equal(h.calls[2].request.messages[2].content,opening)
 await p.reload()
 await ready(p,2)
 await visible(p)
 assert.equal((await load(a.id)).turns[0].reply,opening)
 await p.click(phone?'#shelf':'#new')
 if(phone)await p.click('#create')
 h.director='另一处河岸，不同的岗位。'
 h.open='桥下的船刚刚靠岸。'
 await send(p,brief)
 await ready(p,1)
 const b=await h.restore(owner)
 assert.ok(b.id!==a.id)
 await select(p,phone,a.id,1)
 await ready(p,2)
 await p.waitForSelector('#review:visible')
 assert.match(await p.textContent('#review'),/第 1 轮/)
 assert.equal(kinds(),'director,open,chat,director,open')
 h.chat='继续交班。'
 await send(p,'继续')
 await ready(p,3)
 assert.equal(byType('chat').at(-1).rev,2)
 assert.ok(byType('chat').at(-1).id===a.id)
 const q=h.calls.at(-1).request.messages
 assert.ok(q[0].content.startsWith(manual+'\n\n')&&!q[0].content.includes('历史原文节选')&&q.length===6)
 assert.equal((await load(b.id)).rev,1)
 await select(p,phone,b.id,1)
 await ready(p,1)
 assert.equal(await p.textContent('.reply'),h.open)
 const other=await p.context().browser().newContext()
 try{
   const outsider=await other.newPage()
   await outsider.goto(p.url())
   await ready(outsider,0)
   const codes=await outsider.evaluate(async ids=>{
     const result=[]
     for(const id of ids)result.push((await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'read',id})})).status)
     return result
   },[a.id,b.id])
   assert.deepEqual(codes,[409,409])
 }finally{await other.close()}
 assert.equal(kinds(),'director,open,chat,director,open,chat')
}
async function faults({p,h,db,byType,owner,kinds,counts}){
 h.director='  '
 await send(p,brief)
 await failed(p,/世界准备未完成.*输入已保留/,brief,0)
 h.director=manual
 h.open='SILVERMOTHSECRET'
 await send(p,brief)
 await failed(p,/世界设定已保存.*开场/,brief,0)
 await capture(p,'opening-retry')
 assert.deepEqual(counts(),[1,0,1,3])
 await p.reload()
 await failed(p,/上次发送未完成/,brief,0)
 h.open=opening
 await send(p,brief)
 await ready(p,1)
 assert.equal(new Set(byType('begin').map(x=>x.ticket)).size,1)
 const input='核对一下。'
 h.chat=manual
 await send(p,input)
 await failed(p,/本轮回复未完成.*原进度/,input,1)
 assert.equal((await h.restore(owner)).rev,1)
 const fault=new DatabaseSync(db)
 try{
   fault.exec("CREATE TRIGGER stop BEFORE UPDATE OF rev ON sessions BEGIN SELECT RAISE(ABORT,'PRIVATE_ERROR'); END")
   h.chat='还没有保存。'
   await send(p,input)
   await failed(p,/保存失败.*原进度/,input,1)
   fault.exec('DROP TRIGGER stop')
 }finally{fault.close()}
 h.chat='水'.repeat(19300)
 await send(p,input)
 await ready(p,2)
 h.compress=summary('无法信任的摘要。',{changes:[{source:999,key:'内容',kind:'规则',ref:0,quote:'错引'}]})
 await send(p,'继续')
 await failed(p,/整理好旧对话.*原进度/, '继续',2)
 assert.equal((await h.restore(owner)).rev,2)
 h.compress={summary:'SECRET_SNAPSHOT',changes:[],aliases:[{source:1,names:['孤名']}]}
 h.chat='SECRET_SNAPSHOT'
 await send(p,'继续')
 await failed(p,/本轮回复未完成/, '继续',2)
 h.chat='可以继续。'
 await send(p,'继续')
 await ready(p,3)
 assert.equal(kinds(),'director,director,open,open,chat,chat,chat,compress,compress,chat,chat')
 assert.equal((await h.restore(owner)).rev,3)
}
async function interruption({p,h,kinds,byType}){
 h.director=manual
 h.open=opening
 let offline=true
 await p.route('**/api',async route=>{
   const {type}=route.request().postDataJSON()
   if(type==='begin'){
     await route.fetch()
     return route.abort()
   }
   if(type==='restore'&&offline){
     offline=false
     return route.abort()
   }
   return route.fallback()
 })
 await send(p,brief)
 await p.waitForSelector('#status.error')
 assert.match(await p.textContent('#status'),/无法确认发送结果.*核对/)
 assert.ok(await p.isDisabled('textarea')&&await p.isDisabled('[type=submit]'))
 await ready(p,1)
 await visible(p)
 assert.equal(byType('begin').length,1)
 assert.equal(kinds(),'director,open')
}
export async function reliability(browser,leaks){
 for(const phone of [false,true]){
   for(const scenario of [normal,faults,interruption]){
     const name=(phone?'390':'1366')+' '+scenario.name
     try{
       await fixture(browser,leaks,phone,scenario)
       console.log('V24.5 通过',name)
     }catch(e){
       const line=e.stack?.split('\n').find(l=>l.includes('v24-5-browser.mjs:'))?.match(/mjs:(\d+)/)?.[1]
       throw Error('V24.5 '+name+' '+e.name+' 测试行 '+line)
     }
   }
 }
}

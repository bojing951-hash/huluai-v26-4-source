// Real Chromium, synthetic players and local controlled responses only.
import {join} from 'node:path'
import {isolatedChromium} from './v26-4-chromium.mjs'

const {evidence,launch}=isolatedChromium('v26-4-quota')
const {sandbox264}=await import('./v26-4-fixture.mjs')
const {next,same,check,stream,deferred}=await import('./v26-fixture.mjs')
const {unsafe}=await import('./v25-0-fixture.mjs')
const field='#compose textarea',send='#compose [type=submit]'
const events=new WeakMap(),filters=new WeakMap()
let browser,stage='准备',issue=false,passed=0

async function scenario(name,policy,run){
 stage=name
 let offset=0
 const s=await sandbox264(null,{policy,now:()=>Date.now()+offset})
 try{
   const url=new URL(s.url)
   check(url.hostname==='127.0.0.1'&&url.protocol==='http:'&&Number(url.port)>0&&
     ![4177,4178,4179,4181,4182,4183,4184].includes(Number(url.port)))
   await run(s,()=>{offset=7*86400000+1})
   check(!issue&&s.count()===s.h.calls.length)
   console.log('通过',name,'派发',s.count())
   passed++
 }finally{
   for(const ctx of browser.contexts())await ctx.close()
   await s.close()
 }
}
function within(signal){
 return Promise.race([signal,new Promise((_,reject)=>setTimeout(()=>reject(Error()),10000).unref())])
}
async function device(s,who,mobile){
 const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1366,height:850},
   isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'})
 ctx.setDefaultTimeout(9000)
 ctx.on('weberror',()=>{issue=true})
 ctx.on('console',msg=>{if(unsafe(msg.text()))issue=true})
 const p=await ctx.newPage()
 const origin=new URL(s.url).origin,log=[]
 events.set(p,log)
 await ctx.routeWebSocket('**/*',socket=>{issue=true;return socket.close()})
 await ctx.route('**/*',async route=>{
   const r=route.request()
   if(new URL(r.url()).origin!==origin){issue=true;return route.abort()}
   if(r.url()===origin+'/v26/api'){
     const b=r.postDataJSON()
     if(unsafe(JSON.stringify(b))||!r.headers()['x-qianjing-page']||r.headers()['x-qianjing-client']!=='v26')issue=true
     if(b.type==='usage'&&Object.keys(b).some(k=>!['type','id','ticket'].includes(k)))issue=true
     log.push(b.type)
     if(filters.get(p)?.type===b.type){
       const action=filters.get(p).action
       filters.delete(p)
       return action(route).catch(()=>{issue=true;return route.abort().catch(()=>{})})
     }
   }
   return route.continue()
 })
 await p.goto(s.url)
 await p.getByText('邀请内测 · 模拟回复',{exact:true}).waitFor()
 await p.fill('#authForm[data-type=login] input[name=username]',who.username)
 await p.fill('#authForm input[name=password]',who.password)
 await p.click('#authForm [type=submit]')
 await p.waitForSelector('#quota[data-state=ready]')
 return p
}
const sent=p=>events.get(p).filter(t=>t==='chat'||t==='begin').length
const foreground=p=>p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')))
function once(p,type,action){
 check(!filters.has(p))
 filters.set(p,{type,action})
}
async function state(p,value,label){
 await p.locator('#quota[data-state='+value+'] #quotaStatus').filter({hasText:label}).waitFor()
 check(!unsafe(await p.innerText('body'))&&await p.isEnabled(field))
 if(value!=='ready')check(await p.isDisabled(send))
 check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&
   ['#quota','#compose'].every(selector=>{
     const r=document.querySelector(selector).getBoundingClientRect()
     return r.left>=-1&&r.right<=innerWidth+1&&r.top>=-1&&r.bottom<=innerHeight+1
   })))
}
async function blocked(p,draft){
 const count=sent(p)
 check(await p.inputValue(field)===draft&&await p.isDisabled(send))
 await p.evaluate(()=>document.querySelector('#compose').requestSubmit())
 check(await p.inputValue(field)===draft&&sent(p)===count&&await p.isEnabled(field))
}
async function shot(p,label){
 check(!issue&&!unsafe(await p.innerText('body'))&&!await p.locator('input[type=password]:visible,#recoveryCode:visible').count())
 await p.screenshot({path:join(evidence,label+'.png'),animations:'disabled',mask:[p.locator('#accountName:visible')]})
}
async function last(s){
 const pages=[],info=[]
 for(const mobile of [false,true]){
   const a=s.client(),who=await a.register()
   await a.begin('合成开场。')
   pages.push(await device(s,who,mobile))
   info.push((await a.act({type:'usage'})).number)
 }
 check(s.count()===4)
 const [desk,phone]=pages
 for(const p of pages){
   await p.click('#chatModels')
   const sheet=p.locator('#modelDialog')
   check(await sheet.isVisible()&&await sheet.locator('li').count()===5)
   same(await sheet.locator('.modelAmount').allTextContents(),['18 分','3 分','7 分','10 分','17 分'])
   await sheet.getByRole('button',{name:'新开局',exact:true}).click()
   same(await sheet.locator('.modelAmount').allTextContents(),['36 分','6 分','14 分','20 分','34 分'])
   await sheet.locator('.apiPreview summary').click()
   check(await sheet.locator('input[type=password], form').count()===0)
   await sheet.getByLabel('接口地址').fill('https://api.example.com/v1')
   await sheet.getByLabel('模型 ID').fill('sample')
   await p.click('#verifyModelFormat')
   check((await sheet.innerText()).includes('尚未连接')&&sent(p)===0)
   await p.click('#closeModels')
   await p.click('#chatModels')
   check(await sheet.getByLabel('接口地址').inputValue()==='')
   await p.click('#closeModels')
 }
 check(s.count()===4)
 await desk.click('#new')
 await state(desk,'opening','开局积分不足')
 await desk.fill(field,'新开局草稿')
 await blocked(desk,'新开局草稿')
 await desk.click('#back')
 await state(desk,'ready','续聊通常 18 积分，整理记忆另计')
 const together=deferred()
 let n=0
 for(const p of pages){
   await p.fill(field,'同时续聊')
   check(await p.isEnabled(send))
   // Hold only outbound chat requests. Both real handlers must contend.
   once(p,'chat',async route=>{
     if(++n===2)together.resolve()
     await within(together.promise)
     return route.continue()
   })
 }
 const replies=await Promise.all(pages.map(async p=>{
   const response=p.waitForResponse(r=>r.url()===s.url+'v26/api'&&r.request().postDataJSON().type==='chat')
   await p.click(send)
   const r=await response
   return JSON.parse((await r.text()).trim().split('\n').at(-1)).status??r.status()
 }))
 same([...replies].sort(),[200,429])
 for(const [i,p] of pages.entries()){
   const won=replies[i]===200,left=won?2:3
   await state(p,'platform','平台额度已耗尽')
   check((await p.innerText('#quotaStatus')).includes('葫芦积分 '+left*18+' / 90'))
   check(await p.locator('#log .reply').count()===(won?2:1)&&sent(p)===1)
   if(won)await p.fill(field,'同时续聊')
   await blocked(p,'同时续聊')
   await shot(p,i?'platform-phone':'platform-desktop')
   if(i)await p.tap('#shelf')
   else{await p.click('#more');await p.click('#worlds')}
   await p.click('#accountSettings')
   await p.locator('#myUsage').filter({hasText:'平台额度已耗尽'}).waitFor()
   const text=await p.innerText('#myUsage')
   check(text.includes('剩余 '+left*18+' / 90')&&text.includes(info[i])&&!text.includes(info[1-i]))
   await p.click('#closeAccount')
   await blocked(p,'同时续聊')
 }
 check(s.count()===5)
 await desk.click('#new')
 await state(desk,'platform','平台额度已耗尽')
 await blocked(desk,'新开局草稿')
 await desk.click('#back')
 await state(desk,'platform','平台额度已耗尽')
 await blocked(desk,'同时续聊')
 check(sent(desk)===1&&sent(phone)===1&&s.count()===5)
}
async function checkpoint(s){
 const a=s.client(),p=await device(s,await a.register(),true)
 const draft='合成开局'
 await state(p,'ready','新开局 36 积分')
 const open=s.h.open
 s.h.open=stream('未完成。',{done:false})
 await p.fill(field,draft)
 await p.click(send)
 await state(p,'ready','补开场 18 积分')
 check(await p.inputValue(field)===draft&&s.count()===2&&await p.isEnabled(send))
 s.h.open=open
 await p.fill(field,draft+'修改')
 await state(p,'opening','开局积分不足')
 await blocked(p,draft+'修改')
 await p.fill(field,draft)
 await state(p,'ready','补开场 18 积分')
 await p.click('#showUpdate')
 await p.click('#confirmSend')
 await state(p,'personal','葫芦积分已用完')
 check((await p.innerText('#quotaStatus')).includes('葫芦积分 0 / 54')&&await p.locator('#log .reply').count()===1)
 same(s.h.calls.map(c=>c.kind),['director','open','open'])
 await shot(p,'personal-phone')
}
async function changes(s,end){
 const a=s.client(),b=s.client(),who=await a.register()
 await b.register()
 const w=await a.begin('风景。')
 const p=await device(s,who,true),draft='保留草稿'
 await p.fill(field,draft)
 const ever=deferred(),released=deferred(),open=s.h.open
 s.h.open=async()=>{ever.resolve();await within(released.promise);return open}
 const pending=b.begin('临时占用。')
 try{
   await within(ever.promise)
   await foreground(p)
   await state(p,'busy','并发已满')
   await blocked(p,draft)
 }finally{released.resolve();await pending}
 s.admin('pause')
 await foreground(p)
 await state(p,'paused','已暂停生成')
 await blocked(p,draft)
 s.admin('resume')
 // No focus event, user action or account version bump here.
 await p.waitForSelector('#quota[data-state=ready]',{timeout:22000})
 check(await p.isEnabled(send))
 once(p,'usage',route=>route.abort())
 await foreground(p)
 await state(p,'unknown','暂时无法确认')
 await blocked(p,draft)
 await p.click('#refreshUsage')
 await state(p,'ready','葫芦积分 108 / 144')
 await a.act(next(w,'另一端继续。'))
 await foreground(p)
 await state(p,'ready','葫芦积分 90 / 144')
 await p.click('#showUpdate')
 await p.waitForSelector('#confirmSend:enabled')
 end()
 await foreground(p)
 await state(p,'ended','内测批次已结束')
 await blocked(p,draft)
 check(await p.isDisabled('#confirmSend')&&await p.locator('#log .reply').count()===2&&sent(p)===0)
 await shot(p,'ended-phone')
}
async function memory(s){
 const a=s.client(),who=await a.register()
 s.h.open=s.h.chat='天晴。'.padEnd(4900,'风')
 let w=await a.begin('晨雾。')
 for(let i=1;i<4;i++)w=await a.act(next(w,'听风。'))
 const p=await device(s,who,false)
 await state(p,'ready','葫芦积分 36 / 126')
 const hold=deferred(),compress=s.h.compress
 s.h.compress=async()=>{await within(hold.promise);return compress}
 try{
   await p.fill(field,'望向远处。')
   await p.click(send)
   await p.locator('#status').filter({hasText:'记忆整理另计'}).waitFor()
 }finally{hold.resolve()}
 await state(p,'personal','葫芦积分已用完')
 same(s.h.calls.map(c=>c.kind),['director','open','chat','chat','chat','compress','chat'])
 check(await p.locator('#log .reply').count()===5&&sent(p)===1)
}
try{
 browser=await launch()
 await scenario('双端争抢、平台耗尽、查看存档、切换世界和保稿',{limit:5,personal:5},last)
 await scenario('设计成功补开场、编辑原稿及个人耗尽',{limit:10,personal:3},checkpoint)
 await scenario('并发、暂停及自然恢复、未知、另一端续聊与到期',{personal:8,concurrency:1},changes)
 await scenario('真实触发受控记忆整理，续聊逐次计量',{personal:7},memory)
 check(!issue&&passed===4)
 console.log('额度浏览器通过',passed,'失败 0 跳过 0，合成截图',evidence)
}catch(e){
 const lines=Array.from(e.stack?.matchAll(/v26-4-quota-browser\.mjs:(\d+):/g)??[],m=>m[1])
 console.error('额度浏览器失败',stage,'行',lines.join(','),'隐私或跨源异常',issue)
 process.exitCode=1
}finally{await browser?.close()}

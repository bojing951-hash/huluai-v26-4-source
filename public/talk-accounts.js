// Loaded only by the account-enabled entry. Credentials and drafts never
// travel on the cross-tab channel. The server verifies the page on each call.
import {$,element,icon,closePanel} from './talk-view.js'

const root=document.documentElement
const {beta,retention,deadline,personal}=root.dataset
const simulated=beta==='controlled'
const plan=beta?JSON.parse(decodeURIComponent(root.dataset.tariff)):null
const currentModel=plan?.items.find(item=>item.id===plan.active)
const rate=currentModel?.points
const allowance=Number(personal)*rate
const agreement='beta-1'
const expires=end=>new Date(Number(end)).toLocaleString('zh-CN',{hour12:false})
const deletion='注销后会退出所有设备，业务库删除账户和全部世界。加密备份按保留周期淘汰，不能用来找回账户。'
const cost='新开局通常用 '+2*rate+' 积分，沿用已保存设定补开场用 '+rate+' 积分。续聊通常用 '+rate+' 积分，自动整理记忆每次另用 '+rate+' 积分。'
const accounting='每实际发出一次生成或整理请求扣 '+rate+' 积分，发出后即使失败或超时也会扣分。重试只扣新请求的积分。读档、刷新、重复读取同一结果不扣分。'
function rules(){
 const details=element('details','betaRules')
 details.append(element('summary','','用户协议、隐私与反馈 · 草案 '+agreement))
 for(const paragraph of [
   '仅限受邀者使用。请勿输入个人隐私或违法内容。AI 生成的虚构内容可能有误，请勿作为现实决策依据。',
   '内测每人有 '+allowance+' 葫芦积分，不能充值或提现。'+cost,
   accounting+'积分余额不会预留，生成还受全站额度和并发限制。',
   '生成截止于 '+expires(deadline)+'（设备时间），之后存档只读保留 '+retention+' 天。移入回收站的世界最多保留 7 天。',
   '服务器保存账户验证信息、游戏输入、世界进度和用量，供登录、安全检查和跨设备同步。未发送的草稿只留在当前页面，关闭后可能丢失。',
   simulated?'本次内测只使用模拟回复，不向外部模型发送内容。':'为生成世界、回复和整理记忆，葫芦AI会将本次输入、相关世界设定、历史对话和记忆摘要等必要内容发送给 DeepSeek 处理。请勿输入敏感信息。',
   deletion+'去关联的批次统计会保留。',
   '投诉或反馈请在账户设置中选择类别，不附对话。也可直接联系发放邀请码的人，自行决定是否提供必要片段。'
 ])details.append(element('p','authHint',paragraph))
 return details
}
const labels={
 login:'登录',register:'邀请码注册',resetPassword:'找回密码',changePassword:'修改密码',
 rotateRecovery:'重新生成恢复码',logout:'退出当前设备',logoutAll:'退出所有设备',deleteAccount:'注销账户'
}
const fields={
 login:['username','password'],register:['invite','username','password'],
 resetPassword:['username','recovery','newPassword'],changePassword:['password','newPassword'],
 rotateRecovery:['password'],deleteAccount:['password','confirm']
}
const hints={
 register:'请妥善保管注册后的恢复码。密码和恢复码都遗失时，无法找回账户。',
 resetPassword:'新密码生效后，所有设备将退出，原恢复码随即失效。',
 changePassword:'修改成功后，所有设备都需要用新密码重新登录。',
 rotateRecovery:'生成后，原恢复码立即失效。请在下一页保存新码。',
 deleteAccount:'注销将永久删除账户及所有世界，包括未完成的开局。所有设备都会退出，数据无法恢复。'
}
// A page may have missed the logout broadcast while navigated away. Only
// remove stale V26 locators from this tab. Leave reader settings and other
// products' keys untouched. Never read from an old locator to restore a world.
function forgetOldTargets(keep){
 try{
   for(let i=sessionStorage.length-1;i>=0;i--){
     const key=sessionStorage.key(i)
     if(/^qj26\.target\.[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(key)&&key!=='qj26.target.'+keep)
       sessionStorage.removeItem(key)
   }
 }catch{} // Reading and sending are still possible with storage disabled.
}
function button(id,label,action,style=''){
 const b=element('button',style,label)
 b.type='button'
 if(id)b.id=id
 b.onclick=action
 return b
}
function message(id){
 const p=element('p','authError')
 p.setAttribute('role','status')
 p.id=id
 return p
}
function field(type,key){
 const label=element('label','accountField')
 const input=element('input')
 input.name=key
 input.required=true
 input.autocomplete='off'
 input.spellcheck=false
 input.autocapitalize='none'
 if(key==='confirm'){
   label.classList.add('accountConfirm')
   input.type='checkbox'
   label.append(input,element('span','','我确认永久删除账户和所有世界'))
   return label
 }
 const name={username:'用户名',invite:'邀请码',password:!['register','login'].includes(type)?'当前密码':'密码',
   newPassword:'新密码',recovery:'恢复码'}[key]
 const fresh=key==='newPassword'||key==='password'&&type==='register'
 if(key==='username')input.autocomplete='username'
 else{
   input.type='password'
   if(fresh)input.autocomplete='new-password'
   else if(key==='password')input.autocomplete='current-password'
 }
 label.append(element('span','',name),input)
 if(key==='username'&&type==='register')label.append(element('small','','2–24 个字符，可用中文、字母、数字和下划线'))
 if(fresh)label.append(element('small','','15–128 个字符，允许空格和粘贴'))
 return label
}

// A catalogue, never a routing control. The server chooses the sole adapter.
// The preview fields are outside all forms, unnamed and cleared on close.
function apiPreview(){
 const box=element('details','apiPreview')
 const caption=element('summary')
 caption.append(element('span','','自定义 API'),element('span','modelHint','自带密钥 · 预览'),icon('chevron'))
 box.append(caption,element('p','authHint','计划支持 OpenAI 兼容接口，费用由你的服务商收取。现在只能检查格式，不联网、不保存。请勿粘贴密钥。'))
 function field(label,hint,limit){
   const group=element('label','accountField')
   const input=element('input')
   input.autocomplete='off'
   input.spellcheck=false
   input.autocapitalize='off'
   input.maxLength=limit
   input.placeholder=hint
   group.append(element('span','',label),input)
   box.append(group)
   return input
 }
 const url=field('接口地址','https://api.example.com/v1',180)
 const model=field('模型 ID','服务商提供的模型名称',90)
 box.append(element('p','apiLocked','API Key · 暂不开放填写'))
 const result=element('p','authHint')
 result.setAttribute('role','status')
 const verify=button('verifyModelFormat','检查格式',()=>{
   const v=url.value.trim(),name=model.value.trim()
   let endpoint
   try{endpoint=new URL(v)}catch{}
   if(!endpoint||!/^https:\/\//i.test(v)||endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.port||
     /[?#@\\\s]/.test(v)||!/^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,63}$/.test(endpoint.hostname)||
     !/^\/[a-z0-9._~/-]*$/i.test(endpoint.pathname)||/sk-[a-z0-9_-]{10}/i.test(v)){
     result.textContent='请填写 HTTPS 接口地址，去掉账号、参数和密钥。'
     url.focus()
   }else if(!/^[a-z0-9][a-z0-9._:/-]{0,89}$/i.test(name)||/^sk-/i.test(name)){
     result.textContent='请填写模型 ID，不能填写密钥。'
     model.focus()
   }else result.textContent='格式符合要求。尚未连接，当前模型保持不变。'
 },'modelCheck')
 const reset=()=>{url.value='';model.value='';result.textContent=''}
 box.addEventListener('input',()=>{result.textContent=''})
 box.addEventListener('toggle',()=>{if(!box.open)reset()})
 box.append(verify,result)
 return box
}
function modelDirectory(){
 const sheet=element('dialog')
 sheet.id='modelDialog'
 sheet.setAttribute('aria-label','模型与积分')
 document.body.append(sheet)
 function show(){
   if(sheet.open)return
   const cap=element('div','cap','模型与积分')
   const close=button('closeModels','',()=>sheet.close())
   close.setAttribute('aria-label','关闭模型与积分')
   close.append(icon('close'))
   cap.append(close)
   const hint=element('p','authHint',simulated?
     '当前使用模拟回复，按 DeepSeek 档演示扣分，不调用外部模型。':
     '当前使用 DeepSeek 生成内容。其他模型尚未接入。')
   const tabs=element('div','modelActions'),list=element('ul','modelList')
   tabs.setAttribute('role','group')
   tabs.setAttribute('aria-label','查看每次操作消耗')
   list.setAttribute('aria-live','polite')
   const actions=[['续聊',1],['新开局',2],['整理记忆',1]]
   const note=element('p','authHint')
   function prices(index){
     const multiple=actions[index][1]
     for(const [i,tab] of [...tabs.children].entries())tab.setAttribute('aria-pressed',String(i===index))
     list.replaceChildren()
     for(const item of plan.items){
       const active=item.id===plan.active
       const row=element('li',active?'primaryModel':'')
       const info=element('div','modelName')
       info.append(element('strong','',item.name),element('span','modelHint',item.edition))
       const status=active?(simulated?'高阶 · 模拟':'高阶 · 使用中'):'待接入'
       const amount=element('strong','modelAmount',item.points*multiple+' 分')
       row.append(info,element('span','modelTag',status),amount)
       list.append(row)
     }
     note.textContent=['续聊通常请求一次。自动整理记忆时，每次另扣同档积分。','新开局包含创建世界和生成开场。仅补开场按一次计。','只在需要时自动整理。每次整理单独计分。'][index]
   }
   actions.forEach(([title],i)=>tabs.append(button('',title,()=>prices(i))))
   prices(0)
   const rule=element('details','modelRules')
   rule.append(element('summary','','积分怎么算？'),element('p','authHint',
     '内测赠送 '+allowance+' 分，不开放充值。各档按约 5,000 个输入和 1,000 个输出 token 的参考成本定分，未接入模型为预估。'+accounting))
   sheet.replaceChildren(cap,hint,tabs,list,note,rule,apiPreview())
   sheet.showModal()
   sheet.scrollTop=0
 }
 sheet.addEventListener('close',()=>{if(!sheet.open)sheet.replaceChildren()})
 function link(id){
   const b=button(id,'模型与积分',show,'modelsLink')
   b.setAttribute('aria-haspopup','dialog')
   b.append(icon('chevron'))
   return b
 }
 return {link,clear(){if(sheet.open)sheet.close();sheet.replaceChildren()}}
}

// One account-scoped estimate drives both the composer and the settings
// dialog. No player text, usage totals or backend state go into the query.
function quotaPanel(api,target,changed,models){
 const box=element('div'),line=element('span')
 box.id='quota'
 box.hidden=true
 line.id='quotaStatus'
 line.setAttribute('role','status')
 const reload=button('refreshUsage','刷新',()=>refresh(),'accountLink')
 reload.setAttribute('aria-label','刷新积分和服务状态')
 box.append(models.link('chatModels'),line,reload)
 $('#status').before(box)
 const labels={ready:'可生成',personal:'葫芦积分已用完',platform:'平台额度已耗尽',
   opening:'开局积分不足',paused:'平台已暂停生成',busy:'当前并发已满，请稍后重试',
   rate:'操作过于频繁，请稍后重试',ended:'内测批次已结束',early:'内测尚未开始',
   unknown:'暂时无法确认积分和服务状态',loading:'正在核对积分…'}
 let latest=0
 function paint(state,data){
   box.hidden=!state
   box.dataset.state=state||''
   const ready=state==='ready'
   reload.hidden=ready||!state||state==='loading'
   reload.disabled=false
   const note=data?{begin:'新开局 '+data.points.required+' 积分',open:'补开场 '+data.points.required+' 积分',
     chat:'续聊通常 '+data.points.required+' 积分，整理记忆另计'}[data.operation]:''
   const text=(data?'葫芦积分 '+data.points.remaining+' / '+data.points.limit+' · ':'')+(labels[state]??'')+
     (ready||state==='opening'?' · '+note:'')
   if(line.textContent!==text)line.textContent=text
   const mine=$('#myUsage')
   if(mine)mine.textContent=data?'葫芦积分剩余 '+data.points.remaining+' / '+data.points.limit+'，已用 '+data.points.used+' 积分。'+
     labels[state]+'。'+note+'。截止 '+expires(data.end)+'（设备时间）。账户编号 '+data.number:text
 }
 function invalidate(state){
   latest++
   paint(state)
 }
 async function refresh(){
   const token=++latest
   reload.disabled=true
   let data
   try{
     const result=await api({type:'usage',...target()})
     const p=result.points
     if(p?.version===plan.version&&p.limit===allowance&&p.used===result.used*rate&&
       p.remaining===result.remaining*rate&&p.required===result.required*rate&&Object.hasOwn(labels,result.state)&&['begin','open','chat'].includes(result.operation)&&
       result.required===(result.operation==='begin'?2:1)&&Number.isSafeInteger(result.used)&&result.used>=0&&
       Number.isSafeInteger(result.remaining)&&result.remaining>=0&&result.used+result.remaining===Number(personal)&&
       result.limit===Number(personal)&&result.end===Number(deadline))data=result
   }catch{} // Offline, unsupported or invalid responses never mean "ready".
   if(token!==latest)return
   changed(()=>paint(data?.state??'unknown',data))
 }
 return {refresh,invalidate,get blocked(){return box.dataset.state!=='ready'}}
}

export function accountPage(play,clear,verified,api,usageTarget,usageChanged){
 const models=beta?modelDirectory():null
 const quota=beta?quotaPanel(api,usageTarget,usageChanged,models):null
 if(beta)$('#app header .left').append(element('span','betaMark',simulated?'模拟回复':'AI 生成'))
 const gate=element('section')
 gate.id='gate'
 gate.setAttribute('aria-label','葫芦AI账户')
 const card=element('div','authCard')
 gate.append(card)
 const dialog=element('dialog')
 dialog.id='accountDialog'
 dialog.setAttribute('aria-label','账户设置')
 document.body.append(gate,dialog)
 const settings=button('accountSettings','',()=>{closePanel();settingsPage()})
 const username=element('span')
 username.id='accountName'
 settings.append(element('span','','账户设置'),username,icon('chevron'))
 $('#drawer .bottom').append(settings)

 let session,epoch=0,checkId=0,posting=false
 let controller=new AbortController()
 const active=()=>!!session&&root.hasAttribute('data-playing')&&!root.hasAttribute('data-verifying')
 function reset(){
   epoch++
   checkId++
   controller.abort()
   controller=new AbortController()
   session=undefined
   posting=false
   root.removeAttribute('data-playing')
   root.removeAttribute('data-verifying')
   root.removeAttribute('data-away')
   username.textContent=''
   models?.clear()
   quota?.invalidate()
   clear()
   card.replaceChildren()
   dialog.replaceChildren()
   gate.hidden=false
 }
 function enter(){
   card.replaceChildren()
   gate.hidden=true
   root.setAttribute('data-playing','')
   play(session)
 }
 function adopt(data){
   reset()
   forgetOldTargets(data.sessionId)
   session={username:data.username,page:data.page,sessionId:data.sessionId,signal:controller.signal}
   username.textContent=session.username
 }
 function expire(current){
   if(!current||session!==current)return
   reset()
   forgetOldTargets()
   guest('login','登录已失效，请重新登录。')
 }
 async function auth(type,values={},current=session){
   const headers={'Content-Type':'application/json','X-Qianjing-Client':'v26'}
   if(current)headers['X-Qianjing-Page']=current.page
   const signal=beta&&type==='me'&&AbortSignal.any&&AbortSignal.timeout?
     AbortSignal.any([controller.signal,AbortSignal.timeout(20000)]):controller.signal
   const r=await fetch('/v26/auth',{method:'POST',headers,body:JSON.stringify({type,...values}),
     cache:'no-store',redirect:'error',signal})
   const data=await r.json()
   if(!r.ok)throw Object.assign(Error(data.error||'暂时无法完成操作。'),{status:r.status})
   return data
 }

 // Storage fallback carries a public event name only, never an identifier.
 const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('qj26.accounts'):null
 function announce(event){
   if(channel)channel.postMessage(event)
   else try{
     localStorage.setItem('qj26.change',event)
     localStorage.removeItem('qj26.change')
   }catch{} // Focus checks and the server's page binding remain in force.
 }
 function changed(event){
   if(!['entered','left'].includes(event))return
   reset()
   guest('login',event==='entered'?'此浏览器已切换登录。':'此浏览器已退出登录。',event==='entered')
 }
 if(channel)channel.onmessage=e=>changed(e.data)
 else window.addEventListener('storage',e=>{if(e.key==='qj26.change')changed(e.newValue)})

 function conceal(){root.setAttribute('data-verifying','')}
 async function verify(){
   const expected=session,seq=++checkId
   conceal()
   try{
     const data=await auth('me')
     if(seq!==checkId)return
     if(expected){
       if(expected.page!==data.page||expected.sessionId!==data.sessionId)return expire(expected)
     }else{
       adopt(data)
       enter()
     }
   }catch(e){
     if(seq!==checkId)return
     if(e.status===401){
       if(expected)expire(expected)
       else{forgetOldTargets();guest()}
     }else{
       // Keep an offline draft in memory behind the cover until verification.
       if(!retry.open)retry.showModal()
       return
     }
   }
   root.removeAttribute('data-verifying')
   if(retry.open)retry.close()
   if(active())verified(!!expected)
 }
 // Other dialogs can still be open during a network failure. The retry
 // control must be above their inert background and expose no private text.
 const retry=element('dialog')
 retry.id='checkLogin'
 retry.addEventListener('cancel',e=>e.preventDefault())
 retry.append(button('verifyAgain','暂时无法核验登录，点此重试',()=>{retry.close();verify()}))
 document.body.append(retry)
 function foreground(){
   if(document.hidden)return
   if(session||root.hasAttribute('data-verifying'))verify()
 }
 window.addEventListener('focus',foreground)
 window.addEventListener('online',foreground)
 window.addEventListener('pagehide',()=>{
   conceal()
   root.setAttribute('data-away','')
 })
 window.addEventListener('pageshow',e=>{
   if(!e.persisted)return
   // Re-bootstrap a restored document. A different login may have replaced
   // the Cookie while scripts and the channel were suspended.
   if(!beta||!session)reset()
   verify()
   root.removeAttribute('data-away')
 })
 document.addEventListener('visibilitychange',()=>{
   if(document.hidden){
     if(session)conceal()
   }else foreground()
 })

 function heading(title){
   const box=element('div','authBrand')
   box.append($('#rail .logo').cloneNode(true),element('span','','葫芦AI'))
   card.replaceChildren(box,element('h1','',title))
   gate.scrollTop=0
 }
 function form(type,logged=false){
   const f=element('form','accountForm')
   f.id=logged?'settingsForm':'authForm'
   f.dataset.type=type
   f.method='post'
   for(const key of fields[type])f.append(field(type,key))
   if(hints[type])f.append(element('p','authHint',beta&&type==='deleteAccount'?deletion:hints[type]))
   if(beta&&type==='register'){
     const label=element('label','accountField accountConfirm')
     const check=element('input')
     check.name='agreement'
     check.type='checkbox'
     check.required=true
     check.value=agreement
     label.append(check,element('span','','我已阅读并同意用户协议和隐私说明（草案 '+agreement+'）'))
     f.append(label)
   }
   const submit=element('button','authPrimary',type==='register'?'注册并登录':type==='resetPassword'?'重设密码':labels[type])
   if(type==='deleteAccount')submit.classList.add('danger')
   submit.type='submit'
   f.append(message(logged?'settingsError':'authError'),submit)
   f.onsubmit=e=>{
     e.preventDefault()
     const values=Object.fromEntries(new FormData(f))
     if(type==='deleteAccount')values.confirm=f.elements.confirm.checked
     submitAction(type,values,logged)
   }
   return f
 }
 function guest(type='login',note='',resume=false){
   heading(labels[type])
   card.append(element('p','authHint',beta?
     simulated?'邀请内测 · 模拟回复':'葫芦AI邀请内测 · AI 生成，发送消耗葫芦积分':
     root.hasAttribute('data-live-trial')?
     '本机真实试玩 · 发送会消耗模型额度':'本机测试 · 模拟回复'))
   if(beta)card.append(models.link('guestModels'),rules())
   if(resume)card.append(button('continueSession','继续当前登录',verify,'accountLink'))
   const nav=element('nav','accountNav')
   for(const name of ['login','register','resetPassword']){
     if(name!==type)nav.append(button(name,name==='login'?'返回登录':labels[name],()=>guest(name)))
   }
   card.append(form(type),nav)
   $('#authError').textContent=note
 }
 function betaSettings(){
   const usage=element('p','authHint','正在读取葫芦积分…')
   usage.id='myUsage'
   usage.setAttribute('role','status')
   const feedback=element('details','betaRules')
   const result=message('feedbackStatus')
   feedback.append(element('summary','','投诉与反馈'),element('p','authHint','选择类别后即提交，不附对话或世界资料。需要补充说明时请联系邀请人。'))
   for(const [category,label] of [['content','内容问题'],['privacy','隐私问题'],['other','其他问题']]){
     feedback.append(button('report-'+category,label,async()=>{
       if(!active())return
       const buttons=feedback.querySelectorAll('button')
       for(const b of buttons)b.disabled=true
       result.textContent='正在提交…'
       try{
         const data=await api({type:'feedback',category})
         result.textContent='已收到反馈。'+(data.number?'编号 '+data.number:'')
       }catch(e){
         result.textContent=e.status?e.message:'未能确认反馈结果，请联系邀请人。'
         for(const b of buttons)b.disabled=false
       }
     },'accountLink'))
   }
   feedback.append(result)
   dialog.append(usage,models.link('accountModels'),rules(),feedback)
   quota.refresh()
 }
 function settingsPage(type){
   const cap=element('div','cap',type?labels[type]:'账户设置')
   const close=button('closeAccount','',()=>dialog.close())
   close.setAttribute('aria-label','关闭账户设置')
   close.append(icon('close'))
   cap.append(close)
   dialog.replaceChildren(cap)
   if(type){
     if(type==='deleteAccount')dialog.append(element('p','accountIdentity',session.username))
     dialog.append(form(type,true),button('backToAccount','返回账户设置',()=>settingsPage(),'accountLink'))
   }else{
     dialog.append(element('p','accountIdentity',session.username))
     if(beta)betaSettings()
     for(const name of ['changePassword','rotateRecovery','logout','logoutAll','deleteAccount']){
       const direct=name==='logout'||name==='logoutAll'
       const b=button(name,labels[name],()=>direct?submitAction(name,{},true):settingsPage(name),'accountAction')
       if(!direct)b.append(icon('chevron'))
       dialog.append(b)
     }
     dialog.append(message('settingsError'))
   }
   if(!dialog.open)dialog.showModal()
   else (dialog.querySelector('input')||close).focus()
 }
 dialog.addEventListener('cancel',e=>{if(posting||dialog.querySelector('#recoveryCode'))e.preventDefault()})
 dialog.addEventListener('close',()=>{if(!dialog.open)dialog.replaceChildren()})
 function issued(recovery,type){
   const code=element('code','',recovery)
   code.id='recoveryCode'
   const rotate=type==='rotateRecovery',resetCode=type==='resetPassword'
   const box=rotate?dialog:card
   if(rotate)box.replaceChildren(element('h2','','保存新恢复码'))
   else heading(resetCode?'保存新恢复码':'保存恢复码')
   const next=button('savedRecovery',resetCode?'已保存，返回登录':rotate?'已保存，完成':'已保存，进入葫芦AI',()=>{
     box.replaceChildren()
     if(rotate)dialog.close()
     else if(resetCode)guest('login','请用新密码登录。')
     else enter()
   },'authPrimary')
   box.append(element('p','authHint','恢复码只显示这一次。请保存在安全的地方，忘记密码时需要用它找回账户。'),code,next)
   next.focus({preventScroll:true})
 }
 async function submitAction(type,values,logged){
   if(posting||logged&&!active())return
   const host=logged?dialog:card
   const error=host.querySelector('.authError')
   error.textContent=''
   const seq=epoch
   posting=true
   for(const b of host.querySelectorAll('button,input'))b.disabled=true
   try{
     const data=await auth(type,values)
     if(seq!==epoch)return
     if(type==='login'||type==='register'){
       adopt(data)
       announce('entered')
       if(type==='register')issued(data.recovery,type)
       else enter()
     }else if(type==='rotateRecovery'){
       issued(data.recovery,type)
     }else{
       reset()
       announce('left')
       if(type==='resetPassword')issued(data.recovery,type)
       else guest('login',type==='changePassword'?'密码已修改，请重新登录。':
         type==='deleteAccount'?'账户已注销。':'已退出登录。')
     }
   }catch(e){
     if(seq!==epoch)return
     if(e.status===401&&logged){
       // A rejected current password can also return 401. Keep the dialog
       // only if an independent session check still authenticates this page.
       await verify()
       if(seq!==epoch)return
     }
     if(e.status===401)for(const input of host.querySelectorAll('input[type=password]'))input.value=''
     error.textContent=e.status?e.message:'未能确认操作结果，请检查连接后再试。'
   }finally{
     if(seq===epoch){
       posting=false
       for(const b of host.querySelectorAll('button,input'))b.disabled=false
     }
   }
 }
 guest()
 return {start:verify,verify,expire,quota,get session(){return session},get active(){return active()}}
}

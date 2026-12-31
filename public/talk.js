import {
 $,mobile,element,icon,load,save,title,edit,draw,entries,
 position,reposition,jump,revealOpening,reflow,viewport,panel,closePanel,trackReading,syncReading,clearReading
} from './talk-view.js'
import {phases,cursor,mergeView,responseData,Inconsistent} from './talk-sync.js'

const accounts=document.documentElement.hasAttribute('data-accounts')
const form=$('#compose'),input=form.querySelector('textarea'),send=form.querySelector('[type=submit]')
const coarse=matchMedia('(pointer:coarse)')
let login,manager,tabKey=accounts?null:'qj24.target'
const pointTo=value=>tabKey&&save(tabKey,accounts&&value?
 {id:value.id,ticket:value.ticket}:value,'sessionStorage')
const drafts=new Map(),places=new Map()
let world,last,selected=0,phase='checking',sequence=0,first=true,job,poll,submittedFrom
let suggestion='',follow=true,observing=false,explicit=false
const chat=()=>Boolean(world?.rev)
const locked=()=>phase!=='ready'
const draftKey=()=>world?.id||'new'
const modes=document.documentElement.hasAttribute('data-world-modes')
const template=$('#modeTemplate')
if(modes)template.replaceWith(template.content)
else template.remove()
const selector=$('#worldModes'),radios=document.querySelectorAll('#worldModes input')
const startLabel=element('span','','开始推演')
const restartNote='修改后将新开世界。原开局仍可在「我的世界」中恢复。'
function selectedMode(){
 if(chat())return
 const draft=drafts.get(draftKey())
 // A mode-less failed receipt predates the selector. Do not upgrade it on retry.
 return draft?.ticket?draft.worldMode:draft?.worldMode??(modes?'explore':undefined)
}
function modeControls(){
 const mode=selectedMode(),creating=mode==='create'&&phase!=='sending'
 if(!modes&&!mode&&!send.classList.contains('start'))return
 if(selector)selector.hidden=!mode||phase==='sending'
 for(const radio of radios){
   radio.disabled=locked()||selector.hidden
   radio.checked=radio.value===mode
 }
 const help=creating?'写下你定的规则。哪些交给千境补充，也由你决定。':'说说你想去哪里、成为谁，世界由千境补全。'
 if(selector&&!selector.hidden&&$('#modeHelp').textContent!==help)$('#modeHelp').textContent=help
 send.classList.toggle('start',creating)
 if(creating&&!startLabel.isConnected)send.prepend(startLabel)
 if(!creating)startLabel.remove()
 send.setAttribute('aria-label',creating?'开始推演':'发送')
 input.setAttribute('aria-describedby',selector&&!selector.hidden?'modeHelp status':'status')
}
let clock,ticker,visibility
function feedback(text='',kind=''){
 clearInterval(ticker)
 if(!job)clock=undefined
 $('#status').textContent=text
 $('#status').className=kind
}
function status(event={},label){
 const now=performance.now(),box=$('#status')
 if(clock?.job!==job)clock={job,start:now}
 const step=Object.hasOwn(phases,event.phase)?event.phase:null
 if(step!==clock.step){
   clock.step=step
   clock.output=null
 }
 if(Number.isSafeInteger(event.elapsedMs))clock.start=Math.min(clock.start,now-event.elapsedMs)
 if(event.quietMs===null)clock.output=null
 else if(Number.isSafeInteger(event.quietMs))clock.output=now-event.quietMs
 label??=step?phases[step]:'正在核对进度…'
 if(clock.label===label&&box.contains(clock.timer))return
 clearInterval(ticker)
 clock.label=label
 const timer=element('span','elapsed')
 timer.setAttribute('role','timer')
 timer.setAttribute('aria-live','off')
 clock.timer=timer
 box.className='waiting'
 box.replaceChildren(element('span','stage',label),timer)
 function tick(){
   const n=performance.now(),elapsed=Math.max(0,Math.floor((n-clock.start)/1000))
   const two=x=>String(x).padStart(2,'0')
   const duration=two(Math.floor(elapsed/60))+':'+two(elapsed%60)
   const quiet=clock.output==null?null:Math.max(0,Math.floor((n-clock.output)/1000))
   const activity=quiet===null?'等待模型输出':quiet<30?'模型 '+quiet+' 秒前有输出':'已 '+quiet+' 秒未收到模型输出'
   timer.textContent=(step==='director'?'生成设定 · ':'')+'已等待 '+duration+(step?' · '+activity:'')
 }
 tick()
 ticker=setInterval(tick,1000)
}
function resize(){
 input.placeholder=chat()||phase==='sending'?'继续说…':selector&&!selector.hidden?
   selectedMode()==='create'?'写下世界背景、规则、身份或起点，可以分行补充。':'想进入怎样的世界？也可以说出熟悉的时代或作品。':
   mobile.matches?'你想进入怎样的世界？':'说说你想进入的世界、身份和起点…'
 input.style.height='auto'
 input.style.height=input.scrollHeight+'px'
 if(input.selectionStart===input.value.length)input.scrollTop=input.scrollHeight
 send.disabled=locked()||accounts&&cannotSend()||!input.value.trim()
 $('#clear').hidden=!input.value
}
function review(){
 const banner=$('#review')
 const hidden=!chat()||selected>=world.rev||phase==='sending'
 if(banner.hidden!==hidden)banner.hidden=hidden
 if(!hidden){
   const text='正在回看第 '+selected+' 轮，发送将接着最新进度'
   if(banner.firstElementChild.textContent!==text)banner.firstElementChild.textContent=text
 }
 for(const list of document.querySelectorAll('dialog[open] :is(#chapters,#tree)')){
   const old=list.querySelector('.entry[aria-current]')
   const current=chat()?list.querySelector('.entry[data-world="'+CSS.escape(world.id)+'"][data-turn="'+selected+'"]'):null
   if(old!==current){
     old?.removeAttribute('aria-current')
     current?.setAttribute('aria-current','true')
   }
 }
}
trackReading((at,bottom,source)=>{
 if(modes&&phase==='sending'&&job?.type==='begin'&&source==='scroll')follow=false
 if(!chat()||at.id!==world.id||source==='jump')return
 // A short, explicitly chosen turn may share a screen with earlier turns.
 // Keep it in view when the available height shrinks, until the user scrolls.
 if(source==='layout'&&explicit)return selected
 if(phase==='sending'&&source!=='layout')follow=bottom
 const turn=bottom?world.rev:at.turn
 if(!Number.isInteger(turn)||turn<1||turn>world.rev)return
 explicit=false
 if(selected===turn)return
 selected=turn
 review()
})
function controls(){
 const busy=locked(),reading=chat(),focus=document.body.classList.contains('focus')
 input.disabled=busy
 modeControls()
 form.setAttribute('aria-busy',String(busy))
 for(const b of document.querySelectorAll('#create,#home,#back,#again,#new,#story,#index,#worlds,#shelf,#topics button,#random,#clear'))b.disabled=busy
 $('#back').hidden=!reading&&!last
 $('#story').hidden=!reading&&!last
 $('#again').hidden=reading||!last
 if(last)$('#again span').textContent=title(last)
 $('#brand').hidden=reading
 $('#rename').hidden=!reading||!$('#alias').hidden
 if(reading)$('#rename span').textContent=title(world)
 $('#index').hidden=!reading
 $('#new').hidden=!reading
 // Account settings, including logout, stay reachable during generation.
 $('#more').disabled=!accounts&&busy&&!reading
 if(accounts){
   $('#worlds').disabled=$('#shelf').disabled=false
   $('#rename').disabled=busy
   syncNotice()
 }
 $('#exit').hidden=!focus
 for(const id of ['first','end','focus'])$('#'+id).hidden=!reading
 for(const id of ['home','story']){
   if(reading===(id==='story'))$('#'+id).setAttribute('aria-current','page')
   else $('#'+id).removeAttribute('aria-current')
 }
 review()
 resize()
}
function focusMode(on){
 reflow(()=>{
   document.body.classList.toggle('focus',on)
   controls()
 })
 if(!mobile.matches)$(on?'#exit':'#more').focus({preventScroll:true})
}
function rememberWorld(){
 if(!chat())return
 syncReading()
 last=world
 places.set(world.id,{selected,explicit,at:position()})
}
function show(s,turn,at,pin=false,keepTarget=false){
 visibility?.disconnect()
 world=s
 if(accounts){
   progress.reviewed=null
   progress.news=false
   progress.blocked=false
   progress.receipt=null
   progress.seen=-1
   queueCheck()
 }
 if(s?.id)first=false
 if(chat())last=s
 selected=turn||at?.turn||s?.rev||0
 explicit=pin
 draw(world)
 phase='ready'
 const draft=drafts.get(draftKey())
 input.value=draft?.text??''
 const issue=draft?.superseded?'上次操作未生效，已恢复到第 '+s.rev+' 轮。请确认后再发送。':draft?.issue
 feedback(issue,issue?'error':'')
 if(!keepTarget)pointTo(s?.id?{id:s.id}:last?{id:last.id}:null)
 controls()
 if(at)reposition(at)
 else jump(selected)
 // A failed opening can be the newest record on a fresh page.
 if(s?.id&&!s.rev&&!last){
   api({type:'worlds'}).then(({items})=>{
     if(world!==s||locked()||last)return
     last=items.find(w=>w.rev)
     controls()
   }).catch(()=>{}) // The drawer has its own retryable list.
 }
}
function home(){
 if(locked())return
 rememberWorld()
 closePanel()
 show(null)
}
function go(turn){
 if(accounts&&turn===world?.rev){
   progress.news=false
   syncNotice()
 }
 selected=turn
 explicit=true
 if(phase==='sending')follow=false
 closePanel()
 review()
 jump(turn)
}
// Capture one page credential at dispatch. A different browser login cannot
// adopt an in-flight receipt, even if the Cookie has already been replaced.
async function sendRequest(body,headers,session,keepalive=false){
 if(accounts){
   if(!session||session!==login.session)throw Error()
   headers['X-Qianjing-Client']='v26'
   headers['X-Qianjing-Page']=session.page
 }
 const r=await fetch(accounts?'/v26/api':'/api',{method:'POST',headers,body:JSON.stringify(body),
   signal:session?.signal,cache:'no-store',redirect:'error',keepalive})
 if(accounts&&r.status===401){
   login.expire(session)
   throw Error()
 }
 return r
}
async function api(body,seq,full=false){
 const base=world,held=job
 const after=full?undefined:cursor(body,base,held)
 const headers={'Content-Type':'application/json',Accept:'application/x-ndjson','X-Qianjing-Sync':'1'}
 if(after!==undefined)headers['X-Qianjing-After']=String(after)
 const session=login?.session
 const current=()=>session===login?.session&&(seq===undefined||seq===sequence&&held===job&&base===world)
 const r=await sendRequest(body,headers,session)
 const data=await responseData(r,event=>{
   if(!current()||held!==body||phase!=='sending')return
   if(!(body.type==='begin'?['director','open']:['compress','chat']).includes(event.phase))throw Error()
   status(event)
 }).catch(error=>{
   if(accounts&&error.status===401)login.expire(session)
   throw error
 })
 if(!current())throw Error()
 if(body.type==='worlds'||accounts&&['syncHead','trashList','rename','trash','untrash'].includes(body.type))return data
 const view=mergeView(data,body,base,after,held)
 if(accounts){
   const n=value=>Number.isSafeInteger(value)&&value>=0
   if(!n(view.seq)||view.id&&(!n(view.meta_rev)||typeof view.label!=='string'||
      typeof view.title!=='string'||!['create','explore'].includes(view.worldMode)))throw new Inconsistent()
   if(view.id&&base?.id===view.id){
     if(view.seq<base.seq||view.meta_rev<base.meta_rev||view.worldMode!==base.worldMode)throw new Inconsistent()
     if(after===undefined&&base.turns.some((t,i)=>t.player!==view.turns[i].player||t.reply!==view.turns[i].reply))
       throw new Inconsistent()
   }
 }
 return view
}
function request(s,text,ticket,worldMode){
 if(s?.rev)return {type:'chat',id:s.id,rev:s.rev,ticket,action:text}
 // A first visit still has the server-side protection against accidental creation.
 return {type:'begin',...first&&{id:null},brief:text,ticket,...worldMode&&{worldMode}}
}
function receipt(id=job.id??(accounts&&job.ticket===world?.pending?.ticket?world.id:undefined)){
 // The null ID protects the very first submission. A receipt may only
 // carry a real world ID, or the ticket alone while opening a new world.
 return {type:job.type,ticket:job.ticket,...id!=null&&{id}}
}
function waiting(id,event){
 phase='sending'
 pointTo(receipt(id))
 status(event,event?undefined:'正在提交…')
 controls()
}
function pending(text,id,event){
 visibility?.disconnect()
 follow=true
 explicit=false
 input.value=''
 draw(world,text)
 waiting(id,event)
 jump((world?.rev||0)+1)
}
function observe(s){
 submittedFrom=undefined
 world=s
 selected=s.rev
 job=request(s,s.pending.input,s.pending.ticket,s.pending.worldMode)
 observing=true
 pending(s.pending.input,s.id,s.pending)
}
function readingDuringWait(s){
 syncReading()
 if(follow||!s?.rev)return
 const at=position()
 if(at?.id===s.id&&at.turn<=s.rev)return at
}
function complete(s){
 let at=readingDuringWait(s)
 const opening=modes&&job?.type==='begin'&&job.worldMode&&s.rev===1
 if(opening&&!follow){
   const place=position()
   if(place?.turn===1)at={...place,id:s.id}
 }
 if(job&&!observing){
   const draft=drafts.get(submittedFrom)
   if(draft?.text===(job.action??job.brief))drafts.delete(submittedFrom)
 }
 observing=false
 if(job?.type==='begin')suggestion=''
 job=undefined
 if(s.pending?.state==='busy'){
   observe(s)
   const seq=sequence
   poll=setTimeout(()=>recover({id:s.id,ticket:s.pending.ticket},'',seq),1500)
   return
 }
 rememberPending(s)
 show(s,0,at)
 if(opening&&follow&&!at)revealOpening()
 if(!at&&!coarse.matches&&!$('dialog[open]')&&!document.body.classList.contains('focus'))input.focus({preventScroll:true})
}
function rememberPending(s){
 const p=s.pending
 // A second tab can finish an opening while this tab is in a different
 // world. Its old begin receipt must never become a chat receipt.
 const draft=drafts.get(s.id)
 if(accounts){
   if(draft&&s.rev&&draft.worldMode&&draft.ticket&&draft.text===s.turns[0]?.player)drafts.delete(s.id)
   if(p?.state==='failed'&&!drafts.has(s.id))drafts.set(s.id,{text:p.input,ticket:p.ticket,rev:s.rev,worldMode:p.worldMode,
     issue:'上次发送未完成，输入已保留。请确认后重新发送。'})
   return
 }
 if(s.rev&&draft?.worldMode){
   if(!draft.ticket&&!drafts.has('new'))drafts.set('new',{text:draft.text,worldMode:draft.worldMode})
   drafts.delete(s.id)
 }
 if(p&&!drafts.has(s.id))drafts.set(s.id,{text:p.input,ticket:p.ticket,worldMode:p.worldMode,issue:'上次发送未完成，输入已保留。请确认后重新发送。'})
}
function failed(s,text,issue,ticket,keepTarget=false){
 const key=s?.id||'new'
 if(job?.type==='begin'&&key!==submittedFrom)drafts.delete(submittedFrom)
 const at=readingDuringWait(s)
 if(!observing||!drafts.has(key)){
   const worldMode=job?.worldMode??s?.pending?.worldMode
   const was=drafts.get(key)
   drafts.set(key,{text,ticket,worldMode,...accounts&&{rev:job?.rev??s?.rev??0,
     changed:!!was?.changed&&!ticket},issue:issue||'上次发送未完成，输入已保留。请确认后重新发送。'})
 }
 observing=false
 job=undefined
 show(s,0,at,false,keepTarget)
}
// No failure path posts a message. Only a verified receipt clears a draft.
async function recover(target={},issue='',seq=++sequence,full=false){
 if(seq!==sequence||accounts&&!login?.session)return
 clearTimeout(poll)
 let s
 try{
   s=await api({type:'restore',id:target.id,ticket:target.ticket},seq,full)
 }catch(e){
   if(seq!==sequence)return
   if((e instanceof Inconsistent||e instanceof SyntaxError)&&!full)return recover(target,issue,seq,true)
   if(accounts&&e.status===404&&target.id&&!target.ticket)return unavailable(target.id)
   if(accounts&&e.status===404&&target.id&&target.ticket){
     pointTo({id:target.id})
     return recover({id:target.id},issue||'未能核对这次发送，请确认最新进度。',seq)
   }
   if(accounts&&full){
     progress.blocked=true
     progress.receipt={target,issue,seq}
     feedback()
     syncNotice()
     return
   }
   if(full){
     if(job)return failed(world,job.action??job.brief,'未能核对这次发送，请先确认最新进度。',job.ticket,true)
     // A failed cold read must not replace the tab's target with a
     // blank opening or the most recently updated world.
     feedback('未能核对原来的世界，请刷新后重试。','error')
     return
   }
   if([400,403,409].includes(e.status)||accounts&&e.status===404){
     if(target.ticket&&target.id){
       pointTo({id:target.id})
       return recover({id:target.id},issue||'未能核对这次发送，请确认最新进度。',seq)
     }
     pointTo(null)
     const text=job?.action??job?.brief??''
     const warning=issue||'未能核对原来的世界或发送记录，请在「我的世界」中确认。'
     if(accounts&&!job&&target.ticket)return unavailable(target.id)
     if(job?.type==='begin')failed(world,text,warning,job.ticket)
     else if(job?.id&&job.id===world?.id){
       // Keep the draft with the displayed conversation even if its cookie
       // expired. Never move a failed continuation into an opening form.
       failed(world,text,warning,job.ticket)
       pointTo(null)
     }
     else{
       observing=false
       job=undefined
       show(null)
       first=false
       feedback(warning,'error')
       pointTo(null)
     }
     return
   }
   feedback(target.ticket?'暂时无法确认发送结果，正在重新连接核对。请勿重复发送。':'暂时无法核对进度，正在重新连接本机服务。','error')
   poll=setTimeout(()=>recover(target,issue,seq),3500)
   return
 }
 if(seq!==sequence)return
 const p=s.pending
 if(s.superseded){
   const {superseded, ...latest}=s
   const draft=drafts.get(s.id)
   // Never reuse an earlier revision's ticket. A local edit takes
   // precedence, even when we now need to observe another tab's message.
   drafts.set(s.id,{text:draft?.text??superseded.input,superseded:true,...accounts&&{rev:superseded.base}})
   job=undefined
   return complete(latest)
 }
 if(s.saved)return complete(s)
 if(job&&(!target.ticket||p?.ticket!==target.ticket)){
   // Another tab holds the lease. Retain our own draft and wait for a
   // stable revision without claiming the other tab's receipt.
   if(p?.state==='busy'){
     feedback('另一条消息仍在处理，正在核对进度…','waiting')
     poll=setTimeout(()=>recover(target,issue,seq),1500)
     return
   }
   const message=job.rev!==s.rev&&job.id?'这个世界的进度已更新，输入已保留。请确认后再发送。':issue
   return failed(s,job.action??job.brief,message,job.rev===s.rev?job.ticket:undefined)
 }
 if(p?.state==='busy'){
   if(!job)observe(s)
   else{
     world=s
     waiting(s.id,p)
   }
   poll=setTimeout(()=>recover({id:s.id,ticket:p.ticket},issue,seq),1500)
   return
 }
 if(p&&(!target.ticket||p.ticket===target.ticket)){
   if(accounts&&!job&&drafts.has(s.id))return show(s)
   return failed(s,p.input,issue,p.ticket)
 }
 job=undefined
 show(s)
 if(target.ticket||issue)feedback(issue||'未能确认上次发送，请先核对最新进度。','error')
}
// A long player message can put the answer below the fold. Wait for it
// to enter the reading area and allow a paint before counting the sample.
function measureVisible(s,ticket,start){
 if(!s.measure||document.hidden||world!==s||!window.IntersectionObserver)return
 const reply=$('#log article:last-child .reply')
 if(!reply)return
 const session=login?.session
 const observer=new IntersectionObserver(entries=>{
   if(!entries.at(-1).isIntersecting)return
   observer.disconnect()
   requestAnimationFrame(()=>requestAnimationFrame(()=>{
     if(document.hidden||world!==s||!reply.isConnected||$('dialog[open]'))return
     const rect=reply.getBoundingClientRect(),log=$('#log').getBoundingClientRect()
     if(rect.bottom<=log.top||rect.top>=log.bottom)return
     const body={type:'visible',id:s.id,ticket,ms:Math.round(performance.now()-start)}
     sendRequest(body,{'Content-Type':'application/json'},session,true).catch(()=>{})
   }))
 })
 visibility=observer
 observer.observe(reply)
}
form.addEventListener('submit',e=>{
 e.preventDefault()
 sendDraft()
})
async function sendDraft(confirmed=false){
 if(locked()||accounts&&(!login?.active||cannotSend())||!input.value.trim())return
 if(accounts&&needsConfirmation()){
   if(!confirmed||progress.reviewed!==drafts.get(draftKey()))return viewNew()
 }
 const start=performance.now()
 const draft=drafts.get(draftKey())
 // Textareas normalize line endings. Preserve the original bytes on a retry.
 const text=(accounts||modes&&!chat())&&draft?.ticket&&draft.text.replace(/\r\n?/g,'\n')===input.value?draft.text:input.value
 const ticket=draft?.text===text&&(!accounts||!needsConfirmation())&&draft.ticket||crypto.randomUUID()
 // A read-only check can discover a new world's ID before its opening
 // finishes. Its draft still belongs to the original composer.
 submittedFrom=draftKey()
 job=request(world,text,ticket,selectedMode())
 const seq=++sequence
 pending(text)
 try{
   const s=await api(job,seq)
   if(seq===sequence){complete(s);measureVisible(s,ticket,start)}
 }catch(e){
   if(seq!==sequence)return
   if(accounts&&e.status===404&&world?.id)return unavailable(world.id)
   status({},'正在核对进度…')
   await recover(receipt(),e.status?e.message:'',seq,e instanceof Inconsistent)
 }
}
function editDraft(mode){
 const previous=drafts.get(draftKey())
 const same=previous?.text===input.value&&previous.worldMode===mode
 const restart=modes&&!chat()&&(previous?.issue===restartNote||!same&&previous?.ticket)
 const issue=restart?restartNote:undefined
 const guard=accounts?{rev:previous?.text?previous.rev:world?.rev??0,
   changed:!!(previous?.changed||previous?.ticket&&!same)}:{}
 drafts.set(draftKey(),{text:input.value,worldMode:mode,...same&&{ticket:previous.ticket},issue,...guard})
 if(accounts)syncNotice()
 feedback(issue)
 modeControls()
 reflow(resize)
}
input.oninput=()=>{
 if(accounts&&!login?.active)return
 if(!chat())suggestion=''
 editDraft(!chat()&&modes?selectedMode()??'explore':undefined)
}
for(const radio of radios)radio.onchange=()=>{
 if(!locked()&&!chat()&&modes&&radio.checked)editDraft(radio.value)
}
input.onkeydown=e=>{
 if(!chat()&&selectedMode()==='create')return
 if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229&&!coarse.matches){
   e.preventDefault()
   if(!send.disabled)form.requestSubmit()
 }
}

function button(name,action,className){
 const b=element('button',className,name)
 b.type='button'
 b.onclick=action
 return b
}
// Preview reads never change the active world. Selecting a row performs
// another read to obtain the latest revision, even if it was already open.
async function choose(id,turn,place){
 if(locked()&&phase!=='selecting')return
 const seq=++sequence
 if(phase!=='selecting')rememberWorld()
 phase='selecting'
 controls()
 const note=$('#switching')||element('div','note')
 note.id='switching'
 note.role='status'
 note.textContent='正在打开世界…'
 if($('#drawer').open)$('#tree').before(note)
 else feedback(note.textContent)
 let s
 try{s=await api({type:'read',id},seq)}
 catch(e){
   if(seq!==sequence)return
   if(accounts&&e.status===404){
     phase='ready'
     controls()
     unavailable(id)
     return
   }
   phase='ready'
   controls()
   const message='未能打开这个世界，请重试。'
   if($('#drawer').open)note.textContent=message
   else feedback(message,'error')
   return
 }
 if(seq!==sequence)return
 note.remove()
 phase='ready'
 closePanel()
 const p=s.pending
 if(p?.state==='busy'){
   observe(s)
   return recover({id,ticket:p.ticket},'',seq)
 }
 rememberPending(s)
 show(s,turn||place?.selected,place?.at,Boolean(turn||place?.explicit))
}
function folder(item){
 const node=element('div'),row=button('',toggle,'folder'),children=element('div')
 row.dataset.world=item.id
 const name=element('span','',title(item))
 if(accounts){
   const info=element('span','worldInfo')
   const parts=[item.worldMode==='create'?'创造':'探索',item.busy?'推演中':item.rev?'第 '+item.rev+' 轮':'开局未完成']
   if(item.updated!=null){
     const date=new Date(item.updated)
     const two=n=>String(n).padStart(2,'0')
     parts.push((date.getMonth()+1)+'/'+date.getDate()+' '+two(date.getHours())+':'+two(date.getMinutes()))
   }
   info.append(name,element('small','',parts.join(' · ')))
   row.append(icon('folder'),info,icon('chevron'))
 }else row.append(icon('folder'),name,icon('chevron'))
 row.setAttribute('aria-expanded','false')
 children.hidden=true
 node.append(accounts?manager.wrap(item,row):row,children)
 let version=0
 async function toggle(){
   const opening=children.hidden
   children.hidden=!opening
   row.setAttribute('aria-expanded',String(opening))
   row.firstElementChild.replaceWith(icon(opening?'opened':'folder'))
   const seq=++version
   if(!opening)return
   if(!item.rev){
     children.replaceChildren(button('恢复未完成开局',()=>choose(item.id),'entry'))
     return
   }
   children.replaceChildren(element('div','note','正在读取对话…'))
   try{
     const active=item.id===world?.id
     const s=active&&(accounts||item.rev===world.rev)?world:await api({type:'read',id:item.id})
     if(seq!==version)return
     children.replaceChildren(entries(s,s.id===world?.id?selected:0,turn=>choose(s.id,turn)))
   }catch{
     if(seq===version)children.replaceChildren(button('读取失败，点此重试',()=>{children.hidden=true;toggle()}))
   }
 }
 if(item.id===world?.id)toggle()
 return node
}
async function list(){
 const tree=$('#tree')
 const note=element('div','note','正在读取世界…')
 note.role='status'
 tree.replaceChildren(note)
 try{
   const data=await api({type:'worlds'})
   if(!tree.contains(note))return
   const {items}=data
   if(accounts){
     if(data.seq<progress.seen)throw new Inconsistent()
     progress.listSeq=data.seq
     for(const item of items)applyTitle(item)
   }
   if(!items.length){note.textContent='暂无世界';return}
   if(accounts){
     const waiting=items.filter(item=>!item.rev)
     tree.replaceChildren(...items.filter(item=>item.rev).map(folder))
     if(waiting.length)tree.append(element('h2','','未完成开局'),...waiting.map(folder))
   }else tree.replaceChildren(...items.map(folder))
   tree.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'})
 }catch{
   if(tree.contains(note))tree.replaceChildren(button('列表读取失败，点此重试',list))
 }
}
function drawer(){
 if((accounts?!login?.active:locked())||$('dialog[open]:not(#options)'))return
 syncReading()
 panel('#drawer',mobile.matches?$('#shelf'):$('#more'))
 if(accounts){
   $('#treeNotice').hidden=true
   queueCheck()
 }
 list()
}
$('#drawer').addEventListener('close',()=>{
 $('#switching')?.remove()
 if(phase==='selecting'){
   sequence++
   phase='ready'
   controls()
 }
})
$('#worlds').onclick=$('#shelf').onclick=drawer
$('#index').onclick=e=>{
 syncReading()
 $('#chapters').replaceChildren(entries(world,selected,go))
 panel('#directory',e.currentTarget)
 $('#chapters [aria-current]')?.scrollIntoView({block:'nearest'})
}
$('#rename').onclick=()=>accounts?manager.open(world):edit(world)
$('#more').onclick=e=>panel('#options',e.currentTarget)
$('#home').onclick=$('#new').onclick=$('#create').onclick=home
$('#back').onclick=()=>chat()?home():choose(last.id,0,places.get(last.id))
$('#story').onclick=$('#again').onclick=()=>{
 if(!chat())choose(last.id,0,places.get(last.id))
 else go(world.rev)
}
$('#first').onclick=()=>go(1)
$('#end').onclick=$('#resume').onclick=()=>go(world.rev)
$('#focus').onclick=()=>{closePanel();focusMode(true)}
$('#exit').onclick=()=>focusMode(false)
$('#fold').onclick=e=>reflow(()=>{
 const b=e.currentTarget
 $('#rail').hidden=!$('#rail').hidden
 b.setAttribute('aria-expanded',String(!$('#rail').hidden))
 b.title=$('#rail').hidden?'展开左栏':'收起左栏'
 b.setAttribute('aria-label',b.title)
})
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&!e.isComposing&&!$('dialog[open]')&&document.body.classList.contains('focus'))focusMode(false)
})
mobile.addEventListener('change',()=>{
 if(mobile.matches&&document.body.classList.contains('focus'))focusMode(false)
 if($('#options').open||$('#directory').open)closePanel()
 resize()
})

// Short editable fragments are never appended to chat or saved as metadata.
const ideas=['在一段历史中，我是','在修行的世界里，我想从','在一个充满魔法的世界，我是','在星际时代，我身处','在现代城市里，我想成为','初入江湖，我是','我想进入的影视世界是','我想进入的动漫世界是']
function inspire(value){
 if(locked()||chat())return
 if(value&&input.value&&input.value!==suggestion){
   feedback('草稿已保留，请先清空再换灵感。')
   return
 }
 input.value=value
 input.oninput()
 suggestion=value
 input.focus({preventScroll:true})
 input.setSelectionRange(value.length,value.length)
}
$('#toggle').onclick=e=>{
 $('#topics').hidden=!$('#topics').hidden
 e.currentTarget.setAttribute('aria-expanded',String(!$('#topics').hidden))
}
document.querySelectorAll('#topics button').forEach((b,i)=>b.onclick=()=>inspire(ideas[i]))
$('#random').onclick=()=>{
 const pool=ideas.filter(v=>v!==suggestion)
 inspire(pool[Math.floor(Math.random()*pool.length)])
}
$('#clear').onclick=()=>inspire('')

// Leave the very edge to OS back gestures, and never intercept table scroll.
let start
document.addEventListener('touchstart',e=>{
 start=null
 if(!mobile.matches||e.touches.length!==1||e.target.closest('.tableScroll,textarea,input'))return
 const {clientX:x,clientY:y}=e.touches[0]
 const closing=$('#drawer').open
 if(closing||x>=14&&x<=38)start={x,y,closing}
},{passive:true})
document.addEventListener('touchend',e=>{
 if(!start)return
 const {x,y,closing}=start
 start=null
 const dx=e.changedTouches[0].clientX-x,dy=e.changedTouches[0].clientY-y
 if(Math.abs(dx)<54||Math.abs(dx)<Math.abs(dy)*2)return
 if(closing&&dx<0)closePanel()
 else if(!closing&&dx>0)drawer()
},{passive:true})
document.addEventListener('touchcancel',()=>{start=null})

// Account progress and receipt recovery are deliberately separate. The
// former is a read-only check and never takes over an in-flight submission.
let progress=freshProgress()
function freshProgress(){
 return {seen:-1,listSeq:-1,offline:!navigator.onLine,busy:false,blocked:false,news:false}
}
function cannotSend(){return !navigator.onLine||progress.offline||progress.blocked||progress.busy||progress.updating}
function needsConfirmation(){
 const d=drafts.get(draftKey())
 return !!(d?.text&&(d.changed||d.rev!==(world?.rev??0)))
}
function syncNotice(){
 const note=$('#syncNotice'),check=$('#checkProgress'),see=$('#showUpdate'),confirm=$('#confirmSend')
 const draft=drafts.get(draftKey())
 let text=''
 check.hidden=see.hidden=confirm.hidden=true
 if(progress.blocked){
   text='未能核对最新进度，已暂停发送。'
   check.hidden=false
 }else if(!navigator.onLine||progress.offline){
   text='连接中断，当前草稿已保留。'
   check.hidden=false
 }else if(!locked()){
   if(progress.busy){
     text='你的账户正在推演，请稍后再发送。'
     check.hidden=false
   }else if(needsConfirmation()){
     const reviewed=progress.reviewed===draft
     text=reviewed?'已保留原稿，请确认本次发送。':draft.rev!==(world?.rev??0)?
       '有新进度。请先查看，再确认是否发送原稿。':'原稿或世界已变动，请核对后重新发送。'
     confirm.hidden=!reviewed
     see.hidden=reviewed
     see.textContent=chat()?'查看最新':'核对草稿'
   }else if(progress.news){
     text='有新进度'
     see.hidden=false
     see.textContent='查看最新'
   }
 }
 if(note.firstChild.textContent!==text)note.firstChild.textContent=text
 note.hidden=!text
}
function viewNew(){
 if(cannotSend()||locked())return
 if(chat())go(world.rev)
 progress.reviewed=drafts.get(draftKey())
 syncNotice()
 if(!$('#confirmSend').hidden)$('#confirmSend').focus({preventScroll:true})
}
function applyTitle(item){
 for(const state of [world,last]){
   if(state?.id!==item.id||item.meta_rev<state.meta_rev)continue
   state.meta_rev=item.meta_rev
   state.title=item.title
   state.label=item.label
 }
 if(chat())$('#rename span').textContent=title(world)
 if(last)$('#again span').textContent=title(last)
}
function changed(item){
 $('#treeNotice').hidden=true
 applyTitle(item)
 if($('#drawer').open)list()
 queueCheck()
}
function unavailable(id,message='这个世界已不可用，请在列表中重新选择。'){
 if(id){
   places.delete(id)
   const draft=drafts.get(id)
   if(draft)draft.changed=true
   if(last?.id===id)last=null
 }
 if(!world?.id&&!job||world?.id===id||phase==='checking'){
   sequence++
   clearTimeout(poll)
   observing=false
   job=undefined
   first=false
   progress.busy=false
   $('#chapters').replaceChildren()
   $('#preview').textContent=''
   show(null)
   pointTo(null)
 }
 const d=$('#drawer')
 if(!d.open&&!$('dialog[open]'))drawer()
 else if(d.open)list()
 const note=$('#treeNotice')
 note.hidden=false
 note.textContent=message
 if(!d.open)feedback(message,'error')
}
function applyProgress(s){
 // Keep the actual textarea, caret and composition state intact. The new
 // transcript has a verified complete prefix, so draw() only appends.
 syncReading()
 const at=position(),oldTurn=selected,pin=explicit
 const advanced=s.rev>world.rev
 const preserve=chat()&&(pin||oldTurn<world.rev||!!input.value)
 const hadDraft=drafts.has(s.id)
 world=s
 if(s.rev)last=s
 rememberPending(s)
 const draft=drafts.get(s.id)
 if(!hadDraft&&draft&&!input.value){
   input.value=draft.text
   feedback(draft.issue,'error')
 }
 if(hadDraft&&!draft)input.value=''
 if(advanced){
   progress.reviewed=null
   progress.news=preserve
   selected=preserve?oldTurn:s.rev
   explicit=preserve
   draw(s)
   feedback(draft?.issue,draft?.issue?'error':'')
   if($('#directory').open)$('#chapters').replaceChildren(entries(s,selected,go))
 }
 controls()
 if(advanced){
   if(preserve)reposition(at)
   else jump(s.rev)
 }
}
async function catchUp(head,seq,full){
 const target={type:'restore',id:head.world.id}
 try{
   const next=await api(target,seq,full)
   if(next.seq<head.seq||next.rev<head.world.rev||next.meta_rev<head.world.meta_rev)throw new Inconsistent()
   return next
 }catch(e){
   if(seq!==sequence||e.status===404)throw e
   if(!full&&(e instanceof Inconsistent||e instanceof SyntaxError))return catchUp(head,seq,true)
   if(full)throw new Inconsistent()
   throw e
 }
}
async function checkProgress(force=false){
 const state=progress,base=world,seq=sequence
 if(!login?.active||document.hidden||locked()||job||!navigator.onLine||state.blocked&&!force)return
 if(state.running){state.again=true;return}
 state.running=true
 const current=()=>state===progress&&seq===sequence&&base===world&&!locked()&&!job
 try{
   const head=await api({type:'syncHead',id:base?.id},seq)
   if(!current())return
   const remote=head.world
   if(!Number.isSafeInteger(head.seq)||head.seq<state.seen||remote?.id!==base?.id)throw new Inconsistent()
   if(remote?.unavailable)return unavailable(base.id)
   state.offline=false
   state.busy=head.busy
   if(!force&&head.seq===state.seen)return
   if(remote){
     if(remote.rev<base.rev||remote.meta_rev<base.meta_rev)throw new Inconsistent()
     if(force||remote.rev>base.rev||base.busy&&!remote.busy||remote.failed!==base.failed){
       state.updating=true
       resize()
       const next=await catchUp(head,seq,force)
       if(!current())return
       applyProgress(next)
     }else{
       if(remote.meta_rev>base.meta_rev){
         const data=await api({type:'worlds'},seq)
         if(!current())return
         const item=data.items.find(item=>item.id===base.id)
         if(!item)return unavailable(base.id)
         if(data.seq<head.seq||item.meta_rev<remote.meta_rev)throw new Inconsistent()
         applyTitle(item)
       }
       base.busy=remote.busy
     }
   }
   state.seen=head.seq
   state.blocked=false
   if($('#drawer').open&&state.listSeq<head.seq)list()
 }catch(e){
   if(!current())return
   if(e.status===404)return unavailable(base?.id)
   if(e instanceof Inconsistent)state.blocked=true
   else state.offline=true
 }finally{
   state.running=false
   state.updating=false
   if(state===progress){
     syncNotice()
     resize()
     if(state.again){state.again=false;queueCheck()}
   }
 }
}
function queueCheck(){
 const state=progress
 if(state.queued)return
 state.queued=true
 setTimeout(()=>{
   state.queued=false
   if(state===progress)checkProgress()
 },0)
}
function verifyProgress(){
 const held=progress.receipt
 if(held){
   progress.receipt=null
   progress.blocked=false
   syncNotice()
   recover(held.target,held.issue,held.seq,true)
 }else checkProgress(progress.blocked)
}
function installSync(){
 const box=element('div')
 box.id='syncNotice'
 box.setAttribute('role','status')
 box.hidden=true
 box.append(element('span'))
 for(const [id,label,run] of [['checkProgress','重新核对',verifyProgress],['showUpdate','查看最新',viewNew],
    ['confirmSend','确认发送',()=>sendDraft(true)]]){
   const b=button(label,run)
   b.id=id
   box.append(b)
 }
 $('#status').after(box)
 const note=element('div','note')
 note.id='treeNotice'
 note.setAttribute('role','status')
 note.hidden=true
 $('#tree').before(note)
 window.addEventListener('offline',()=>{
   progress.offline=true
   syncNotice()
   resize()
 })
 setInterval(()=>{if(!document.hidden&&login?.active)checkProgress()},15000)
}

// No game request is sent before the account check. Clear both the live
// transcript and every secondary view before rendering another identity.
function clearSession(){
 sequence++
 clearTimeout(poll)
 clearInterval(ticker)
 if(accounts){
   progress=freshProgress()
   manager.clear()
   $('#treeNotice').textContent=''
   $('#treeNotice').hidden=true
 }
 visibility?.disconnect()
 visibility=clock=world=last=job=submittedFrom=start=undefined
 pointTo(null)
 tabKey=null
 drafts.clear()
 places.clear()
 phase='checking'
 selected=0
 first=follow=true
 observing=explicit=false
 suggestion=''
 for(const d of document.querySelectorAll('dialog[open]'))d.close()
 for(const selector of ['#tree','#chapters','#rename span','#again span','#review span','#status'])$(selector).replaceChildren()
 $('#switching')?.remove()
 input.value=$('#alias').value=''
 $('#rail').hidden=false
 $('#fold').setAttribute('aria-expanded','true')
 $('#fold').title='收起左栏'
 $('#fold').setAttribute('aria-label',$('#fold').title)
 clearReading()
 document.body.className='loading'
 controls()
}
function restoreTab(session){
 if(session)tabKey='qj26.target.'+session.sessionId
 const marker=load(tabKey,'sessionStorage',{})
 if(marker===null)recover()
 else if(marker.type==='begin'&&marker.id===null&&typeof marker.ticket==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(marker.ticket)){
  // V24.3 persisted the submission sentinel. Do not strip any other
  // invalid ID or turn a malformed target into "restore the latest".
  const opening={type:'begin',ticket:marker.ticket}
  pointTo(opening)
  recover(opening)
 }else if(marker.id!==undefined||marker.ticket!==undefined)recover(marker)
 else{
  show(null)
  first=false
  feedback('未能核对原来的世界或发送记录，请在「我的世界」中确认。','error')
 }
}
viewport(resize)
if(accounts){
 const {accountPage}=await import('./talk-accounts.js')
 const {management}=await import('./talk-worlds.js')
 manager=management({api,session:()=>login?.session,changed,unavailable,refresh:queueCheck})
 installSync()
 login=accountPage(restoreTab,clearSession,queueCheck)
 login.start()
}else restoreTab()

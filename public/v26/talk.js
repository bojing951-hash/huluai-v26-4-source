import {
 $,mobile,element,icon,load,save,title,draw,entries,
 position,reposition,jump,revealOpening,reflow,viewport,panel,closePanel,trackReading,syncReading,clearReading
} from './talk-view.js'
import {phases,cursor,mergeView,responseData,Inconsistent} from './talk-sync.js'

// Served exclusively by the account entry. Never fall back to an anonymous API.
if(!document.documentElement.hasAttribute('data-accounts'))throw Error('需要账号入口。')
const form=$('#compose'),input=form.querySelector('textarea'),send=form.querySelector('[type=submit]')
const coarse=matchMedia('(pointer:coarse)')
let login,manager,tabKey=null
const pointTo=value=>tabKey&&save(tabKey,value?
 {id:value.id,ticket:value.ticket}:value,'sessionStorage')
const drafts=new Map(),places=new Map()
let world,last,selected=0,phase='checking',sequence=0,newIntent=false,job,poll,submittedFrom
let suggestion='',follow=true,observing=false,explicit=false
const chat=()=>Boolean(world?.rev)
const locked=()=>phase!=='ready'
const draftKey=()=>world?.id||'new'
const modes=document.documentElement.hasAttribute('data-world-modes')
const beta=document.documentElement.hasAttribute('data-beta')
function usageTarget(){
 if(chat())return {id:world.id}
 const ticket=drafts.get(draftKey())?.ticket
 // Editing a failed opening discards its ticket and starts a new design.
 return ticket&&ticket===world?.pending?.ticket?{id:world.id,ticket}:{}
}
function usageChanged(paint){
 reflow(()=>{
   paint()
   review()
   resize()
 })
}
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
 const help=creating?'写下你定的规则。哪些交给葫芦AI补充，也由你决定。':'说说你想去哪里、成为谁，世界由葫芦AI补全。'
 if(selector&&!selector.hidden&&$('#modeHelp').textContent!==help)$('#modeHelp').textContent=help
 send.classList.toggle('start',creating)
 if(creating&&!startLabel.isConnected)send.prepend(startLabel)
 if(!creating)startLabel.remove()
 send.setAttribute('aria-label',creating?'开始推演':'发送')
 input.setAttribute('aria-describedby',(selector&&!selector.hidden?'modeHelp ':'')+'status syncNotice'+(beta?' quotaStatus':''))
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
 label??=beta&&step==='compress'?'正在整理之前的对话…记忆整理另计积分。':step?phases[step]:'正在核对进度…'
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
 // Measuring a multiline input briefly enlarges the log. The browser may
 // clamp scrollTop in that intermediate layout, above the latest reply.
 const log=$('#log'),top=log.scrollTop
 input.style.height='auto'
 input.style.height=input.scrollHeight+'px'
 if(log.scrollTop!==top)log.scrollTop=top
 if(input.selectionStart===input.value.length)input.scrollTop=input.scrollHeight
 send.disabled=locked()||cannotSend()||login?.quota?.blocked||needsReview()||!input.value.trim()
 $('#clear').hidden=!input.value
}
function review(){
 const banner=$('#review')
 const notice=syncNotice()
 const hidden=notice||!chat()||selected>=world.rev||locked()
 if(banner.hidden!==hidden)banner.hidden=hidden
 // The floating arrow belongs to the same destination. Keep it available
 // in focused reading, where the ordinary review banner is not shown.
 $('.jump').hidden=notice||!hidden&&!document.body.classList.contains('focus')
 if(!hidden){
   const text='正在回看第 '+selected+' 轮'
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
 $('#more').disabled=false
 $('#worlds').disabled=$('#shelf').disabled=false
 $('#rename').disabled=busy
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
 progress.reviewed=null
 progress.restoredAtTurn=null
 progress.news=false
 progress.blocked=false
 progress.recheck=false
 progress.receipt=null
 progress.seen=-1
 login?.quota?.invalidate('loading')
 queueCheck()
 if(s?.id)newIntent=false
 if(chat())last=s
 selected=turn||at?.turn||s?.rev||0
 explicit=pin
 draw(world)
 phase='ready'
 const draft=drafts.get(draftKey())
 input.value=draft?.text??''
 const issue=draft?.superseded?'上次操作未生效，已恢复到第 '+s.rev+' 轮。请确认后再发送。':draft?.issue
 if(staleDraft()||draft?.conflict)feedback()
 else feedback(issue,issue?'error':'')
 if(!keepTarget)pointTo(s?.id?{id:s.id}:last?{id:last.id}:null)
 controls()
 if(at)reposition(at)
 else jump(selected)
 // A failed opening can be the newest record on a fresh page.
 if(s?.id&&!s.rev&&!last){
   api({type:'worlds'}).then(({items,seq})=>{
     if(world!==s||locked()||last)return
     const current=items.find(w=>w.id===s.id)
     if(current)applyTitle(current,seq)
     last=items.find(w=>w.rev)
     controls()
   }).catch(()=>{}) // The drawer has its own retryable list.
 }
}
function home(create=false){
 if(locked())return
 rememberWorld()
 closePanel()
 const draft=drafts.get('new')
 // A user action can retire only a guard rejection whose missing receipt
 // and existing first world we verified on this page.
 if(create&&draft?.conflict)drafts.set('new',{text:draft.text,worldMode:draft.worldMode,rev:0,restore_rev:0})
 newIntent=create&&!drafts.get('new')?.ticket
 show(null)
}
function createWorld(){home(true)}
function go(turn){
 if(turn===world?.rev)progress.news=false
 selected=turn
 explicit=true
 if(phase==='sending')follow=false
 closePanel()
 review()
 jump(turn)
}
// Capture one page credential at dispatch. A different browser login cannot
// adopt an in-flight receipt, even if the Cookie has already been replaced.
async function sendRequest(body,headers,session,keepalive=false,signal=session?.signal){
 if(!session||session!==login.session)throw Error()
 headers['X-Qianjing-Client']='v26'
 headers['X-Qianjing-Page']=session.page
 const r=await fetch('/v26/api',{method:'POST',headers,body:JSON.stringify(body),
   signal,cache:'no-store',redirect:'error',keepalive})
 if(r.status===401){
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
 // A suspended mobile connection can remain open without delivering a final
 // frame. An idle stream triggers a login and receipt check, never a resend.
 const idle=beta&&AbortSignal.any?new AbortController():null
 const signal=idle?AbortSignal.any([session.signal,idle.signal]):session?.signal
 let timer,data
 function heartbeat(){
   if(!idle)return
   clearTimeout(timer)
   timer=setTimeout(()=>idle.abort(),body.type==='usage'?8000:45000)
 }
 try{
   heartbeat()
   const r=await sendRequest(body,headers,session,false,signal)
   if(r.headers.get('content-type')?.startsWith('application/x-ndjson'))heartbeat()
   data=await responseData(r,event=>{
     if(!current()||held!==body||phase!=='sending')return
     if(!(body.type==='begin'?['director','open']:['compress','chat']).includes(event.phase))throw Error()
     heartbeat()
     status(event)
   },beta?'服务未能完成回复。':undefined)
 }catch(error){
   if(error.status===401)login.expire(session)
   throw error
 }finally{clearTimeout(timer)}
 if(!current())throw Error()
 if(body.type==='worlds'||['syncHead','trashList','rename','trash','untrash','usage','feedback'].includes(body.type))return data
 const view=mergeView(data,body,base,after,held)
 if(!validVersion(view.seq)||view.id&&(typeof view.label!=='string'||
    typeof view.title!=='string'||!['create','explore'].includes(view.worldMode)))throw new Inconsistent()
 if(view.id&&base?.id===view.id){
   if(view.worldMode!==base.worldMode)throw new Inconsistent()
   if(after===undefined&&base.turns.some((t,i)=>t.player!==view.turns[i].player||t.reply!==view.turns[i].reply))
     throw new Inconsistent()
 }
 if(view.id)rememberVersion(view,view.seq)
 return view
}
function request(s,text,ticket,worldMode,basis=s){
 if(s?.rev)return {type:'chat',id:s.id,rev:basis.rev,restore_rev:basis.restore_rev,ticket,action:text}
 // A first visit still has the server-side protection against accidental creation.
 // Only an existing opening receipt may carry its world's restore version.
 return {type:'begin',...!s?.id&&!newIntent&&{id:null},brief:text,ticket,...worldMode&&{worldMode},
   ...ticket===s?.pending?.ticket&&{restore_rev:basis.restore_rev}}
}
function receipt(id=job.id??(job.ticket===world?.pending?.ticket?world.id:undefined)){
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
 if(draft&&s.rev&&draft.worldMode&&draft.ticket&&draft.text===s.turns[0]?.player)drafts.delete(s.id)
 if(p?.state==='failed'&&!drafts.has(s.id))drafts.set(s.id,{text:p.input,ticket:p.ticket,rev:s.rev,
   restore_rev:s.restore_rev,worldMode:p.worldMode,
   issue:'上次发送未完成，输入已保留。请确认后重新发送。'})
}
function failed(s,text,issue,ticket,{conflict=false,rejected=false}={}){
 const key=s?.id||'new'
 const source=!observing&&drafts.get(submittedFrom)
 const caret=source?.text===text&&source.caret
 if(job?.type==='begin'&&key!==submittedFrom)drafts.delete(submittedFrom)
 const at=readingDuringWait(s)??(caret?.at?.id===key?caret.at:undefined)
 if(!observing||!drafts.has(key)){
   const worldMode=job?.worldMode??s?.pending?.worldMode
   const was=drafts.get(key)
   // Keep the version actually sent, not the one returned by reconciliation.
   // A rejected submission without a receipt has no ticket to retry.
   drafts.set(key,{text,ticket,worldMode,conflict,rev:(job||s)?.rev??0,restore_rev:(job||s)?.restore_rev??0,
     unaccepted:!!job&&!ticket&&!rejected,
     changed:!!was?.changed&&!ticket,issue:conflict?undefined:issue||'上次发送未完成，输入已保留。请确认后重新发送。'})
 }
 observing=false
 job=undefined
 show(s,0,at)
 if(caret)input.setSelectionRange(caret.start,caret.end,caret.direction)
}
// A 409 by itself might only mean another request is in flight. The empty
// initial page must not adopt another world's pending message or its ID.
async function checkFirst(target,issue,seq){
 const candidate=job,session=login.session
 const current=()=>seq===sequence&&session===login.session&&candidate===job&&target.ticket===job?.ticket
 try{
   const data=await api({type:'worlds'},seq)
   if(!current())return
   if(data.items.some(item=>item.busy)){
     status({},'账号正在推演，正在核对开局…')
   }else if(data.items.some(item=>item.rev>0)){
     failed(null,candidate.brief,'',candidate.ticket,{conflict:true})
     return
   }else{
     failed(null,candidate.brief,issue,candidate.ticket)
     return
   }
 }catch{
   if(!current())return
   status({},'暂时无法核对开局，正在重新连接…')
 }
 poll=setTimeout(()=>{if(current())recover(target,issue,seq)},3500)
}
// No failure path posts a message. Only a verified receipt clears a draft.
async function recover(target={},issue='',seq=++sequence,full=false){
 if(seq!==sequence||!login?.session)return
 clearTimeout(poll)
 if(beta){
   progress.recovery={target,issue,seq,full}
   if(!login.active||document.hidden||!navigator.onLine)return
 }
 let s
 try{
   s=await api({type:'restore',id:target.id,ticket:target.ticket},seq,full)
 }catch(e){
   if(seq!==sequence)return
   if((e instanceof Inconsistent||e instanceof SyntaxError)&&!full)return recover(target,issue,seq,true)
   if(e.status===404&&target.status===409&&target.initial&&target.type==='begin'&&
     submittedFrom==='new'&&job?.ticket===target.ticket&&job?.id===null&&!target.id)
     return checkFirst(target,issue,seq)
   // A quota or safety refusal before admission has no checkpoint. Preserve
   // the input without treating an edit as a restart of a failed opening.
   if(beta&&e.status===404&&[403,422,429,503].includes(target.status)&&job?.ticket===target.ticket){
     if(target.id)return recover({id:target.id,rejected:true},issue,seq)
     return failed(world,job.brief,issue,undefined,{rejected:true})
   }
   if(e.status===404&&target.id&&!target.ticket)return unavailable(target.id)
   if(e.status===404&&target.id&&target.ticket){
     pointTo({id:target.id})
     return recover({id:target.id},issue||'未能核对这次发送，请确认最新进度。',seq)
   }
   if(full){
     progress.blocked=true
     progress.receipt={target,issue,seq}
     feedback()
     review()
     return
   }
   if([400,403,404,409].includes(e.status)){
     if(target.ticket&&target.id){
       pointTo({id:target.id})
       return recover({id:target.id},issue||'未能核对这次发送，请确认最新进度。',seq)
     }
     pointTo(null)
     const text=job?.action??job?.brief??''
     const warning=issue||'未能核对原来的世界或发送记录，请在「我的世界」中确认。'
     if(!job&&target.ticket)return unavailable(target.id)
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
       newIntent=false
       feedback(warning,'error')
       pointTo(null)
     }
     return
   }
   feedback(target.ticket?'暂时无法确认发送结果，正在重新连接核对。请勿重复发送。':
     beta?'暂时无法核对进度，正在重新连接…':'暂时无法核对进度，正在重新连接本机服务。','error')
   poll=setTimeout(()=>{
     if(seq!==sequence)return
     if(beta)login.verify()
     else recover(target,issue,seq)
   },3500)
   return
 }
 if(seq!==sequence)return
 if(beta)progress.offline=false
 const p=s.pending
 if(s.superseded){
   const {superseded, ...latest}=s
   const draft=drafts.get(s.id)
   // Never reuse an earlier revision's ticket. A local edit takes
   // precedence, even when we now need to observe another tab's message.
   drafts.set(s.id,{text:draft?.text??superseded.input,superseded:true,rev:draft?.rev??superseded.base,
     restore_rev:draft?.restore_rev??job?.restore_rev??s.restore_rev})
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
   return failed(s,job.action??job.brief,message,undefined,{rejected:target.rejected})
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
   if(!job&&drafts.has(s.id))return show(s)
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
 if(locked()||!login?.active||cannotSend()||login.quota?.blocked||!input.value.trim())return
 if(confirmed){
   if(!reviewed()||!needsConfirmation())return
 }else if(needsReview())return
 else if(needsConfirmation())return viewNew()
 const start=performance.now()
 const draft=drafts.get(draftKey())
 if(!draft||draft.text.replace(/\r\n?/g,'\n')!==input.value)return
 const basis=confirmed?progress.reviewed:draft
 // Textareas normalize line endings. Preserve the original bytes on a retry.
 const text=draft.text
 // Editing text or mode drops the ticket; a later game turn also needs a
 // new one. A restore alone does not invalidate a failed opening's checkpoint.
 const ticket=draft.rev===basis.rev&&draft.ticket||crypto.randomUUID()
 draft.caret={start:input.selectionStart,end:input.selectionEnd,direction:input.selectionDirection,
   at:chat()?position():undefined}
 // A read-only check can discover a new world's ID before its opening
 // finishes. Its draft still belongs to the original composer.
 submittedFrom=draftKey()
 job=request(world,text,ticket,selectedMode(),basis)
 const seq=++sequence
 pending(text)
 try{
   const s=await api(job,seq)
   if(seq===sequence){complete(s);measureVisible(s,ticket,start)}
 }catch(e){
   if(seq!==sequence)return
   status({},'正在核对进度…')
   // These two fields are local to this attempt, never persisted or sent.
   const target={...receipt(),status:e.status,initial:job.type==='begin'&&job.id===null}
   if(beta&&!e.status){
     progress.recovery={target,issue:'',seq,full:e instanceof Inconsistent}
     if(!document.hidden&&navigator.onLine)await login.verify()
     return
   }
   await recover(target,e.status?e.message:'',seq,e instanceof Inconsistent)
 }
}
function editDraft(mode){
 const previous=drafts.get(draftKey())
 progress.reviewed=null
 if(previous?.conflict){
   drafts.set('new',{...previous,text:input.value,worldMode:mode})
   review()
   modeControls()
   reflow(resize)
   return
 }
 const original=previous?.text&&input.value?previous:null
 // Keep only this draft's own failed receipt through temporary edits. A
 // different device's failure at the same turn cannot supply its ticket.
 const retry=original?.retry??(original?.ticket&&original.ticket===world?.pending?.ticket?world.pending:undefined)
 const matches=text=>text?.replace(/\r\n?/g,'\n')===input.value
 const undo=retry&&matches(retry.input)&&mode===retry.worldMode
 const same=matches(previous?.text)&&previous.worldMode===mode
 const restart=modes&&!chat()&&!undo&&(!same&&previous?.ticket||world?.pending?.ticket)
 const issue=restart?restartNote:undefined
 const guard={rev:(original||world)?.rev??0,restore_rev:(original||world)?.restore_rev??0,
   unaccepted:original?.unaccepted,changed:!!(original?.changed||input.value&&(restart||previous?.ticket&&!same))}
 drafts.set(draftKey(),{text:undo?retry.input:same?previous.text:input.value,worldMode:mode,
   ticket:undo?retry.ticket:same?previous.ticket:undefined,retry,issue,...guard})
 if(beta&&!chat()&&previous?.ticket!==drafts.get(draftKey()).ticket){
   login.quota.invalidate('loading')
   login.quota.refresh()
 }
 review()
 feedback(issue)
 modeControls()
 reflow(resize)
}
input.oninput=()=>{
 if(!login?.active)return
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
   if(e.status===404){
     phase='ready'
     controls()
     unavailable(id)
     return
   }
   phase='ready'
   if(e instanceof Inconsistent&&id===world?.id){
     progress.recheck=true
     queueCheck()
   }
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
 const info=element('span','worldInfo')
 const parts=[item.worldMode==='create'?'创造':'探索',item.busy?'推演中':item.rev?'第 '+item.rev+' 轮':'开局未完成']
 if(item.updated!=null){
   const date=new Date(item.updated)
   const two=n=>String(n).padStart(2,'0')
   parts.push((date.getMonth()+1)+'/'+date.getDate()+' '+two(date.getHours())+':'+two(date.getMinutes()))
 }
 info.append(name,element('small','',parts.join(' · ')))
 row.append(icon('folder'),info,icon('chevron'))
 row.setAttribute('aria-expanded','false')
 children.hidden=true
 node.append(manager.wrap(item,row),children)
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
     const s=active?world:await api({type:'read',id:item.id})
     if(seq!==version)return
     children.replaceChildren(entries(s,s.id===world?.id?selected:0,turn=>choose(s.id,turn)))
   }catch{
     if(seq===version)children.replaceChildren(button('读取失败，点此重试',()=>{children.hidden=true;toggle()}))
   }
 }
 if(item.id===world?.id)toggle()
 return node
}
function renderList(items,seq){
 const tree=$('#tree'),notice=$('#treeNotice')
 if(world?.id&&!items.some(item=>item.id===world.id))checkMissing(seq)
 for(const item of items){
   applyTitle(item,seq)
   if(item.id===notice.dataset.world)notice.hidden=true
 }
 const waiting=items.filter(item=>!item.rev)
 tree.replaceChildren(...items.filter(item=>item.rev).map(folder))
 if(waiting.length)tree.append(element('h2','','未完成开局'),...waiting.map(folder))
 if(!items.length)tree.append(element('div','note','暂无世界'))
}
function drawer(){
 if(!login?.active||$('dialog[open]:not(#options)'))return
 syncReading()
 panel('#drawer',mobile.matches?$('#shelf'):$('#more'))
 $('#treeNotice').hidden=true
 queueCheck()
 manager.openList()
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
$('#rename').onclick=()=>manager.open(world)
$('#more').onclick=e=>panel('#options',e.currentTarget)
$('#home').onclick=$('#new').onclick=$('#create').onclick=createWorld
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
 return {seen:-1,offline:!navigator.onLine,busy:false,blocked:false,news:false,versions:new Map()}
}
const validVersion=n=>Number.isSafeInteger(n)&&n>=0
// Reads of the same world can finish in any order. Keep only the verified
// minimum versions for this login, even while the user visits another world.
function rememberVersion({id,rev,meta_rev,restore_rev},seq){
 const previous=progress.versions.get(id)
 // Only active rows reach here. Each restore requires both removal and
 // restoration; a larger metadata delta alone never proves either occurred.
 if(!id||![rev,meta_rev,restore_rev,seq].every(validVersion)||restore_rev>meta_rev/2||
    previous&&(seq<previous.seq||rev<previous.rev||meta_rev<previous.meta_rev||
      restore_rev<previous.restore_rev||restore_rev-previous.restore_rev>(meta_rev-previous.meta_rev)/2||
      seq===previous.seq&&(rev!==previous.rev||meta_rev!==previous.meta_rev)))throw new Inconsistent()
 progress.versions.set(id,{rev,meta_rev,restore_rev,seq})
}
function cannotSend(){
 const known=progress.versions.get(world?.id)
 return !navigator.onLine||progress.offline||progress.blocked||progress.busy||progress.updating||
   progress.recheck||known?.rev>world?.rev||known?.restore_rev>world?.restore_rev
}
function needsConfirmation(){
 const d=drafts.get(draftKey())
 return !!(d?.text.trim()&&(d.changed||staleDraft()))
}
function staleDraft(){
 const draft=drafts.get(draftKey())
 return !!(draft?.text.trim()&&(draft.unaccepted||draft.rev!==(world?.rev??0)||
   draft.restore_rev!==(world?.restore_rev??0)))
}
function reviewed(){
 const checked=progress.reviewed
 return !!checked&&checked.session===login.session&&checked.id===draftKey()&&
   checked.rev===(world?.rev??0)&&checked.restore_rev===(world?.restore_rev??0)&&
   checked.draft===drafts.get(draftKey())
}
function needsReview(){
 return drafts.get(draftKey())?.conflict||staleDraft()||reviewed()
}
function syncNotice(){
 const note=$('#syncNotice')
 const focused=note.contains(document.activeElement)
 const draft=drafts.get(draftKey())
 let text='',action='checkProgress'
 if(progress.blocked){
   text='未能核对最新进度，已暂停发送。'
 }else if(!navigator.onLine||progress.offline){
   text='连接中断，当前草稿已保留。'
 }else if(!locked()){
   if(progress.busy){
     text='你的账户正在推演，请稍后再发送。'
   }else if(draft?.conflict){
     text='这个账号已在别处开局，草稿已保留。'
     action='newAfterConflict'
   }else if(needsConfirmation()){
     action=reviewed()?'confirmSend':'showUpdate'
     text=action==='confirmSend'?(chat()?'将接着第 '+world.rev+' 轮发送':'草稿已核对，请确认发送。'):
       world?.id&&draft.restore_rev!==world.restore_rev&&(draft.rev===world.rev||progress.restoredAtTurn===world.rev)?
         '这个世界已恢复，草稿已保留。':
       chat()&&draft.rev!==world.rev?'已更新至第 '+world.rev+' 轮，草稿已保留':'原稿或世界已变动，请核对后重新发送。'
   }else if(progress.news&&chat()&&selected<world.rev){
     text='正在回看第 '+selected+' 轮，已更新至第 '+world.rev+' 轮'
     action='showUpdate'
   }
 }
 const see=$('#showUpdate'),label=chat()?'查看最新':'核对草稿'
 if(see.textContent!==label)see.textContent=label
 for(const button of note.querySelectorAll('button')){
   button.hidden=button.id!==action||!text
   button.disabled=['showUpdate','confirmSend'].includes(button.id)&&!!cannotSend()||
     button.id==='confirmSend'&&login?.quota?.blocked
 }
 if(note.firstChild.textContent!==text)note.firstChild.textContent=text
 note.hidden=!text
 if(focused&&text&&!note.contains(document.activeElement))$('#'+action).focus({preventScroll:true})
 return !!text
}
function viewNew(){
 if(cannotSend()||locked()||!login.active)return
 if(chat())go(world.rev)
 if(needsConfirmation()){
   progress.reviewed={session:login.session,id:draftKey(),rev:world?.rev??0,
     restore_rev:world?.restore_rev??0,draft:drafts.get(draftKey())}
 }
 review()
 resize()
 if(!$('#confirmSend').hidden)$('#confirmSend').focus({preventScroll:true})
 else if(!document.body.classList.contains('focus'))input.focus({preventScroll:true})
 else $('#exit').focus({preventScroll:true})
}
// A catalog row or the small head may precede the transcript. Revoke a
// stale approval immediately, without tagging the text with a new version.
function observeVersion(item,seq){
 rememberVersion(item,seq)
 if(world?.id!==item.id||item.restore_rev===world.restore_rev&&item.rev===world.rev)return
 const restored=item.restore_rev!==world.restore_rev
 progress.reviewed=null
 if(restored)progress.restoredAtTurn=world.rev
 world.restore_rev=item.restore_rev
 if(locked())return
 if(restored&&staleDraft())feedback()
 review()
 resize()
}
function checkMissing(seq){
 // A directory change can precede the head. Recheck by ID before leaving
 // the conversation: the world may already have been restored.
 if(!world?.id||locked()||seq<=progress.versions.get(world.id)?.seq)return
 progress.reviewed=null
 progress.recheck=true
 review()
 resize()
 queueCheck()
}
function applyTitle(item,seq){
 try{observeVersion(item,seq)}
 catch{
   if(world?.id===item.id){
     progress.recheck=true
     review()
     resize()
     queueCheck()
   }
   return
 }
 if(item.id===world?.id&&item.rev>world.rev)queueCheck()
 for(const state of [world,last]){
   if(state?.id!==item.id||item.meta_rev<state.meta_rev)continue
   state.meta_rev=item.meta_rev
   state.title=item.title
   state.label=item.label
 }
 if(chat())$('#rename span').textContent=title(world)
 if(last)$('#again span').textContent=title(last)
}
function changed(item,seq){
 if($('#treeNotice').dataset.world===item.id)$('#treeNotice').hidden=true
 applyTitle(item,seq)
 manager.update(seq)
 queueCheck()
}
function unavailable(id,message='这个世界已不可用，请在列表中重新选择。',seq){
 if(seq<progress.versions.get(id)?.seq)return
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
   newIntent=false
   progress.busy=false
   $('#chapters').replaceChildren()
   $('#preview').textContent=''
   show(null)
   pointTo(null)
 }
 const d=$('#drawer')
 manager.update(seq,seq===undefined)
 if(!d.open&&!$('dialog[open]'))drawer()
 const note=$('#treeNotice')
 note.dataset.world=id??''
 note.hidden=false
 note.textContent=message
 if(!d.open)feedback(message,'error')
}
function applyProgress(s){
 // Keep the actual textarea, caret and composition state intact. The new
 // transcript has a verified complete prefix, so draw() only appends.
 syncReading()
 const at=position(),oldTurn=selected,pin=explicit
 const advanced=s.rev>world.rev,wasOpening=!world.rev
 const restored=s.restore_rev!==world.restore_rev
 if(restored)progress.restoredAtTurn=world.rev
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
 if(advanced||restored)progress.reviewed=null
 if(restored&&staleDraft())feedback()
 if(advanced){
   progress.news=preserve
   selected=preserve?oldTurn:s.rev
   explicit=preserve
   draw(s)
   if(staleDraft())feedback()
   else feedback(draft?.issue,draft?.issue?'error':'')
   if($('#directory').open)$('#chapters').replaceChildren(entries(s,selected,go))
 }
 if(beta&&wasOpening){
   login.quota.invalidate('loading')
   login.quota.refresh()
 }
 controls()
 if(advanced){
   if(preserve)reposition(at)
   else jump(s.rev)
 }
}
async function catchUp(id,seq,full){
 const target={type:'restore',id}
 try{
   return await api(target,seq,full)
 }catch(e){
   if(seq!==sequence||e.status===404)throw e
   if(!full&&(e instanceof Inconsistent||e instanceof SyntaxError))return catchUp(id,seq,true)
   if(full)throw new Inconsistent()
   throw e
 }
}
async function checkProgress(force=false){
 const state=progress,base=world,seq=sequence
 if(!login?.active||document.hidden||locked()||job||!navigator.onLine||state.blocked&&!force)return
 if(state.running){state.again=true;return}
 state.running=true
 login.quota?.refresh()
 const current=()=>state===progress&&seq===sequence&&base===world&&!locked()&&!job
 try{
   const head=await api({type:'syncHead',id:base?.id},seq)
   if(!current())return
   const remote=head.world
   let valid=true
   try{
     if(!validVersion(head.seq)||head.seq<state.seen||remote?.id!==base?.id||
       head.seq<state.versions.get(base?.id)?.seq)throw new Inconsistent()
     if(remote?.unavailable)return unavailable(base.id,undefined,head.seq)
     if(remote)observeVersion(remote,head.seq)
   }catch(e){
     if(!(e instanceof Inconsistent)||!base?.id)throw e
     valid=false
   }
   state.offline=false
   if(valid)state.busy=head.busy
   force=force||!valid||state.recheck
   state.recheck=false
   if(!force&&head.seq===state.seen&&!(remote&&remote.meta_rev>base.meta_rev))return manager.update(head.seq)
   let seen=head.seq
   if(base?.id){
     if(force||remote.rev>base.rev||base.busy&&!remote.busy||remote.failed!==base.failed){
       state.updating=true
       resize()
       const next=await catchUp(base.id,seq,force)
       if(!current())return
       if(!valid)seen=next.seq
       applyProgress(next)
     }else{
       if(remote.meta_rev>base.meta_rev&&!$('#drawer').open){
         const data=await api({type:'worlds'},seq)
         if(!current())return
         if(!validVersion(data.seq)||data.seq<state.versions.get(base.id).seq){
           state.recheck=true
           queueCheck()
           return
         }
         const item=data.items.find(item=>item.id===base.id)
         if(!item)return unavailable(base.id)
         applyTitle(item,data.seq)
       }
       base.busy=remote.busy
     }
   }
   state.seen=seen
   state.blocked=false
   manager.update(seen)
 }catch(e){
   if(!current())return
   if(e.status===404)return unavailable(base?.id)
   if(e instanceof Inconsistent)state.blocked=true
   else state.offline=true
 }finally{
   state.running=false
   state.updating=false
   if(state===progress){
     review()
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
   review()
   recover(held.target,held.issue,held.seq,true)
 }else checkProgress(progress.blocked)
}
// The account gate hides the editor while it verifies a returning tab.
// Restore its selection only after verification of the same page and draft.
function beforeVerification(){
 if(!login?.active||document.activeElement!==input||locked())return
 progress.caret={key:draftKey(),draft:drafts.get(draftKey()),seq:sequence,
   start:input.selectionStart,end:input.selectionEnd,direction:input.selectionDirection}
}
function verified(returning){
 const caret=progress.caret
 progress.caret=null
 if(caret&&caret.seq===sequence&&caret.key===draftKey()&&caret.draft===drafts.get(caret.key)&&
    !locked()&&!$('dialog[open]')&&[document.body,input].includes(document.activeElement)){
   input.focus({preventScroll:true})
   input.setSelectionRange(caret.start,caret.end,caret.direction)
 }
 if(beta&&returning&&locked()&&!progress.blocked){
   // Invalidate any suspended fetch. Resume only by reading this session's
   // receipt. A late terminal frame cannot replace the reconciled view.
   const held=progress.recovery
   if(held?.seq===sequence)return recover(held.target,held.issue,++sequence,held.full)
   if(job)return recover(receipt())
 }
 queueCheck()
}
function installSync(){
 const box=element('div')
 box.id='syncNotice'
 box.setAttribute('role','status')
 box.hidden=true
 box.append(element('span'))
 for(const [id,label,run] of [['checkProgress','重新核对',verifyProgress],['showUpdate','查看最新',viewNew],
    ['newAfterConflict','新建世界',createWorld],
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
 document.addEventListener('visibilitychange',beforeVerification)
 window.addEventListener('focus',beforeVerification)
 window.addEventListener('online',beforeVerification)
 window.addEventListener('offline',()=>{
   progress.offline=true
   login?.quota?.invalidate('unknown')
   review()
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
 progress=freshProgress()
 manager.clear()
 delete $('#treeNotice').dataset.world
 $('#treeNotice').textContent=''
 $('#treeNotice').hidden=true
 visibility?.disconnect()
 visibility=clock=world=last=job=submittedFrom=start=undefined
 pointTo(null)
 tabKey=null
 drafts.clear()
 places.clear()
 phase='checking'
 selected=0
 newIntent=false
 follow=true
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
 tabKey='qj26.target.'+session.sessionId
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
  newIntent=false
  feedback('未能核对原来的世界或发送记录，请在「我的世界」中确认。','error')
 }
}
viewport(resize)
const {accountPage}=await import('./talk-accounts.js')
const {management}=await import('./talk-worlds.js')
manager=management({api,session:()=>login?.session,changed,unavailable,refresh:queueCheck,renderList,
  sawTrash:(ids,seq)=>{if(ids.has(world?.id))checkMissing(seq)}})
installSync()
login=accountPage(restoreTab,clearSession,verified,api,usageTarget,usageChanged)
login.start()

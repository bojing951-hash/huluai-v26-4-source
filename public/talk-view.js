import {rich} from './rich.js'

export const $=selector=>document.querySelector(selector)
export const mobile=matchMedia('(max-width:760px)')
export function element(tag,className,text){
 const e=document.createElement(tag)
 if(className)e.className=className
 if(text!=null)e.textContent=text
 return e
}
export function icon(name){
 const svg=$('.logo .icon').cloneNode(true)
 svg.firstElementChild.setAttribute('href','#i-'+name)
 return svg
}
export function load(key,scope='localStorage',malformed=null){
 let raw
 try{raw=window[scope].getItem(key)}catch{return null}
 if(raw===null)return null
 try{return JSON.parse(raw)??malformed}catch{return malformed}
}
export function save(key,value,scope='localStorage'){
 try{
   if(value)window[scope].setItem(key,JSON.stringify(value))
   else window[scope].removeItem(key)
 }catch{} // In-memory preferences and chat still work when storage is blocked.
}
const log=$('#log'),root=document.documentElement
const head='h2,h3,h4'
const sectionBreaks=root.hasAttribute('data-section-breaks')
const boundary=sectionBreaks?head+',hr.sectionBreak':head
const clip=(text,length)=>Array.from(text.trim().replace(/\s+/g,' ')).slice(0,length).join('')
const aliases=new Map(),accounts=root.hasAttribute('data-accounts')
export function title(world){
 if(accounts&&world.label)return world.label
 if(!world.rev)return '开局未完成'
 if(accounts)return clip(world.turns[0].player.slice(0,64),14)||'未命名世界'
 const key='qj24.name.'+world.id
 if(!aliases.has(key)){
   const stored=load(key)
   aliases.set(key,typeof stored==='string'?clip(stored,36):'')
 }
 return aliases.get(key)||world.label||clip(world.turns[0].player.slice(0,64),14)||'未命名世界'
}
export function edit(world){
 if(accounts)return
 const field=$('#alias'),button=$('#rename')
 field.value=title(world)
 field.hidden=false
 button.hidden=true
 field.focus()
 field.select()
 let cancel=false
 const original=field.value
 field.onkeydown=e=>{
   if(e.isComposing||e.keyCode===229)return
   if(e.key!=='Enter'&&e.key!=='Escape')return
   e.preventDefault()
   e.stopPropagation()
   cancel=e.key==='Escape'
   field.blur()
   button.focus()
 }
 field.onblur=()=>{
   if(!cancel&&field.value!==original){
     const value=clip(field.value,36)
     aliases.set('qj24.name.'+world.id,value)
     save('qj24.name.'+world.id,value)
   }
   field.hidden=true
   button.hidden=false
   button.firstElementChild.textContent=title(world)
 }
}
function formatted(reply){
 const answer=element('div','reply')
 answer.innerHTML=rich(reply,{sectionBreaks})
 return answer
}
// Only fold parallel subheadings with content of their own. All nodes have
// already passed through the shared Markdown renderer. No story parsing.
function sections(answer){
 const groups=[]
 let group
 for(const heading of answer.querySelectorAll(boundary)){
   if(heading.matches('h2')){group=null;continue}
   if(heading.matches('hr.sectionBreak')){
     // The line always ends the body. Only adjacent peer sections can
     // still form a group across it, never across a public paragraph.
     if(!group?.length||heading.nextElementSibling?.tagName!==group[0].heading.tagName)group=null
     continue
   }
   if(group?.[0]?.heading.tagName!==heading.tagName){
     group=[]
     groups.push(group)
   }
   const body=[]
   let next=heading.nextElementSibling
   while(next&&!next.matches(boundary)){body.push(next);next=next.nextElementSibling}
   if(!body.length||heading.matches('h3')&&next?.matches('h4')){group=null;continue}
   group.push({heading,body})
 }
 for(const group of groups){
   if(group.length<2)continue
   for(const {heading,body} of group){
     const box=element('details'),toggle=element('summary')
     box.open=true
     heading.before(box)
     toggle.append(icon('paper'),heading,icon('chevron'))
     box.append(toggle)
     for(const part of body)box.append(part)
   }
 }
}
function exchange(id,{turn,player,reply}){
 const article=element('article',reply==null?'pending':'')
 article.dataset.world=id||''
 article.dataset.turn=turn
 const question=element('div','player',player)
 question.setAttribute('aria-label','你')
 article.append(question)
 if(reply!=null){
   const answer=formatted(reply)
   answer.setAttribute('aria-label','葫芦AI')
   sections(answer)
   article.append(answer)
 }
 log.append(article)
}
let shown,rendered=0
export function draw(world,pending){
 if(!world||shown!==world.id){
   log.replaceChildren()
   rendered=0
 }
 shown=world?.id
 if(log.lastElementChild?.classList.contains('pending'))log.lastElementChild.remove()
 for(const turn of world?.turns.slice(rendered)||[])exchange(shown,turn)
 rendered=world?.rev||0
 if(pending)exchange(shown,{turn:rendered+1,player:pending})
 document.body.classList.remove('loading')
 document.body.classList.toggle('empty',!rendered&&!pending)
}
export function entries(world,selected,select){
 const list=document.createDocumentFragment()
 for(const turn of world.turns){
   const answer=world.id===shown&&log.children[turn.turn-1]?.querySelector('.reply')||formatted(turn.reply)
   const heading=Array.from(answer.querySelectorAll(head)).find(h=>Array.from(h.textContent).length<=28)
   const label=clip(heading?.textContent||turn.player.trim().split('\n',1)[0],28)
   const button=element('button','entry')
   button.type='button'
   button.dataset.world=world.id
   button.dataset.turn=turn.turn
   button.append(element('small','', '第 '+turn.turn+' 轮'),element('span','',label))
   if(turn.turn===selected)button.setAttribute('aria-current','true')
   button.onclick=()=>select(turn.turn)
   list.append(button)
 }
 return list
}

// Preserve a stable paragraph, not a percentage of the entire transcript.
// A single paragraph may span many screens, so keep the fraction inside it.
const blocks=article=>article.querySelectorAll('.player,p,li,h2,h3,h4,tr')
let anchor,trackedTop=0,trackedHeight=0,onReading
export function trackReading(callback){
 onReading=callback
}
function visibleTurn(turn){
 const rect=log.children[turn-1]?.getBoundingClientRect()
 const bounds=log.getBoundingClientRect()
 return rect&&rect.bottom>bounds.top&&rect.top<bounds.bottom
}
export function position(){
 if(!log.clientHeight||!log.childElementCount)return
 const top=log.getBoundingClientRect().top
 const firstVisible=nodes=>{
   let a=0,b=nodes.length-1
   while(a<b){
     const mid=(a+b)>>1
     if(nodes[mid].getBoundingClientRect().bottom<=top)a=mid+1
     else b=mid
   }
   return a
 }
 const article=log.children[firstVisible(log.children)]
 const candidates=blocks(article)
 let index=0
 for(let i=0;i<candidates.length;i++){
   if(candidates[i].getBoundingClientRect().bottom>top){index=i;break}
 }
 const rect=candidates[index].getBoundingClientRect(),delta=top-rect.top
 return {id:shown,turn:Number(article.dataset.turn),index,delta,fraction:delta>0?delta/rect.height:0}
}
function remember(source){
 const top=log.scrollTop
 const at=position()
 const pin=at&&onReading?.(at,log.scrollHeight-log.clientHeight-top<=1,source)
 if(pin&&!visibleTurn(pin))alignTurn(pin)
 const arrow=$('#latest')
 const bottom=log.scrollHeight-log.clientHeight-log.scrollTop<=1
 if(arrow.hidden!==bottom)arrow.hidden=bottom
 // Review text and the narrow-screen arrow take up space. The browser can
 // clamp scrollTop when they disappear. Treat that as part of this layout.
 trackedTop=log.scrollTop
 trackedHeight=log.scrollHeight
 anchor=trackedTop===top?at:position()
}
export function syncReading(){
 // Scroll events also arrive after jumps and reflows. Those positions
 // have already been recorded synchronously, including a clamped jump.
 if(log.scrollTop!==trackedTop)remember('scroll')
}
export function reposition(at){
 if(at&&at.id===shown){
   const article=log.children[at.turn-1]
   const node=article&&blocks(article)[at.index]
   if(node?.getClientRects().length){
     const rect=node.getBoundingClientRect()
     log.scrollTop+=rect.top-log.getBoundingClientRect().top+(at.fraction?at.fraction*rect.height:at.delta)
   }
 }
 remember('layout')
}
function alignTurn(turn){
 const item=log.children[turn-1]
 if(item)log.scrollTop+=item.getBoundingClientRect().top-log.getBoundingClientRect().top-12
}
export function jump(turn){
 alignTurn(turn)
 remember('jump')
}
// Only the just-completed opening can opt into this extra alignment.
export function revealOpening(){
 const reply=log.querySelector('article[data-turn="1"] .reply')
 if(!reply)return
 const bounds=log.getBoundingClientRect(),start=reply.getBoundingClientRect()
 const paragraph=reply.querySelector('p,li,tr')?.getBoundingClientRect()
 const line=parseFloat(getComputedStyle(reply).lineHeight)
 const needed=Math.min(start.bottom,(paragraph?.top??start.top)+2*line)
 if(start.top>=bounds.top&&needed<=bounds.bottom)return
 log.scrollTop+=start.top-bounds.top-12
 remember('jump')
}
export function reflow(fn){
 syncReading()
 const at=position()
 fn()
 reposition(at)
}
log.addEventListener('scroll',syncReading,{passive:true})
log.addEventListener('toggle',()=>{
 // Initial open cards also emit toggle events after the page is drawn.
 if(log.scrollHeight!==trackedHeight)reposition(anchor)
},true)
$('#latest').onclick=()=>{log.scrollTop=log.scrollHeight;remember('end')}
export function viewport(resize){
 const vv=window.visualViewport
 function change(){
   const at=anchor
   if(vv&&vv.scale===1){
     root.style.setProperty('--height',vv.height+'px')
     root.style.setProperty('--top',vv.offsetTop+'px')
   }
   resize()
   if(document.activeElement===$('#compose textarea')&&$('#compose').getBoundingClientRect().bottom>$('#app').getBoundingClientRect().bottom){
     $('#compose').scrollIntoView({block:'nearest'})
   }
   reposition(at)
 }
 window.addEventListener('resize',change)
 vv?.addEventListener('resize',change)
 vv?.addEventListener('scroll',change)
 change()
}

let trigger
export function clearReading(){
 draw(null)
 trigger=anchor=undefined
 trackedTop=trackedHeight=0
 $('#preview').textContent=''
}
export function closePanel(){
 const dialog=$('dialog[open]')
 if(!dialog)return
 dialog.close()
 const focus=trigger?.getClientRects().length?trigger:$('#read')
 focus.focus({preventScroll:true})
}
export function panel(id,opener){
 const dialog=$(id)
 closePanel()
 trigger=opener
 dialog.showModal()
}
for(const d of document.querySelectorAll('dialog')){
 d.addEventListener('cancel',e=>{e.preventDefault();closePanel()})
 d.onclick=e=>{
   const r=d.getBoundingClientRect()
   if(e.target.closest('[data-close]')||e.target===d&&
     (e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))closePanel()
 }
 d.onkeydown=e=>{
   if(e.key!=='Tab')return
   const controls=[...d.querySelectorAll('button:enabled,input:enabled')].filter(x=>x.getClientRects().length)
   const first=controls[0],last=controls.at(-1)
   if(e.shiftKey&&document.activeElement===first||!e.shiftKey&&document.activeElement===last){
     e.preventDefault()
     const destination=e.shiftKey?last:first
     destination.focus()
   }
 }
}
const defaults={font:'hei',line:'normal',paper:'white',day:'white',size:17}
const readingKey=accounts?'qj26.reading':'qj24.reading'
const settings=load(readingKey)
const prefs={...defaults}
const choices=['font','line','paper']
for(const key of [...choices,'day']){
 const attr=key==='day'?'paper':key
 const valid=[...document.querySelectorAll('#reader [data-'+attr+']')].some(b=>b.dataset[attr]===settings?.[key])
 if(valid&&!(key==='day'&&settings[key]==='dark'))prefs[key]=settings[key]
}
if(Number.isInteger(settings?.size)&&settings.size>=14&&settings.size<=26)prefs.size=settings.size
function apply(){
 for(const key of choices)root.dataset[key]=prefs[key]
 root.style.setProperty('--size',prefs.size+'px')
 $('#size').value=prefs.size
 $('output').textContent=prefs.size
 $('#smaller').disabled=prefs.size===14
 $('#larger').disabled=prefs.size===26
 $('#night').title=prefs.paper==='dark'?'切回日间底色':'切换夜墨'
 $('#night').setAttribute('aria-label',$('#night').title)
 for(const key of choices){
   for(const button of document.querySelectorAll('#reader [data-'+key+']')){
     button.setAttribute('aria-pressed',String(prefs[key]===button.dataset[key]))
   }
 }
 $('meta[name=theme-color]').content=getComputedStyle(root).getPropertyValue('--paper').trim()
}
function change(key,value){
 prefs[key]=value
 if(prefs.paper!=='dark')prefs.day=prefs.paper
 reflow(apply)
 save(readingKey,prefs)
}
for(const key of choices){
 for(const b of document.querySelectorAll('#reader [data-'+key+']'))b.onclick=()=>change(key,b.dataset[key])
}
$('#size').oninput=e=>change('size',Number(e.target.value))
$('#smaller').onclick=()=>change('size',Math.max(14,prefs.size-1))
$('#larger').onclick=()=>change('size',Math.min(26,prefs.size+1))
$('#night').onclick=()=>change('paper',prefs.paper==='dark'?prefs.day:'dark')
$('#read').onclick=$('#settings').onclick=e=>{
 const line=log.children[(anchor?.turn||1)-1]?.querySelector('.reply p')
 $('#preview').textContent=line?clip(line.textContent,24):'阅读效果预览'
 panel('#reader',e.currentTarget.id==='settings'?$('#shelf'):$('#read'))
}
apply()

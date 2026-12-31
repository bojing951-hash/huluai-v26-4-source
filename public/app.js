import {paint} from './paint.js'
const $=s=>document.querySelector(s)
const main=$('#main'),dialog=$('#modal')
import {rich,escape} from './rich.js'
const paths={
 compass:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0 M16.6 7.4l-3 6.2-6.2 3 3-6.2z',
 book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
 pen:'M13 20h8M4 16L17 3q1-1 2 0l2 2q1 1 0 2L8 20l-5 1zM15 5l4 4',
 add:'M5 12h14M12 5v14',next:'M9 5l7 7-7 7',prev:'M15 5l-7 7 7 7',arrow:'M3 12h18m-7-7 7 7-7 7',
 close:'M5 5l14 14M5 19L19 5',save:'M6 3h12a1 1 0 0 1 1 1v18l-7-5-7 5V4a1 1 0 0 1 1-1',
 spark:'M10 3q1 8 9 9-8 1-9 9-1-8-9-9 8-1 9-9zM19 1v6m-3-3h6',
 send:'M12 20V4M5 11l7-7 7 7',reload:'M3 4v6h6M3 10a9 9 0 1 1 1 7',
 list:'M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13',
 check:'M3 12l6 6L21 6',clock:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6l4 2',
 chat:'M4 4h16q2 0 2 2v10q0 2-2 2H9l-6 4V6q0-2 1-2z',person:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 7 0 0 1 16 0',
 dice:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2M8 8h.2M12 12h.2M16 16h.2'
}
const icon=(name,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
const img=art=>`<img alt="" class="art ${art}" src="${paint(art)}">`
const btn=(cmd,label,cls='',id='',extra='')=>`<button type="button" class="${cls}" data-cmd="${cmd}" data-id="${escape(id)}" ${extra}>${label}</button>`
const tiny=(cmd,i,title,id='',cls='')=>btn(cmd,icon(i),cls+' tiny',id,`aria-label="${title}" title="${title}"`)
const go=hash=>{if(location.hash==='#'+hash)load();else location.hash=hash}
let lib,page,story,filter='全部',slide=null,mode='do',timer,busy=false,route=0
const world=id=>lib.worlds.find(w=>w.id===id)
const builtin=()=>lib.worlds.filter(w=>w.genre!=='自创')
async function api(type,values={},progress){
 const headers={'Content-Type':'application/json'}
 if(progress)headers.Accept='application/x-ndjson'
 const r=await fetch('/api',{method:'POST',headers,body:JSON.stringify({type,...values})})
 if(progress&&r.headers.get('content-type')?.startsWith('application/x-ndjson')){
   const reader=r.body.getReader(),decoder=new TextDecoder()
   let pending=''
   for(;;){
     const {value,done}=await reader.read()
     if(done)throw Error('连接中断，请先重新打开存档核对最新进度。')
     pending+=decoder.decode(value,{stream:true})
     const lines=pending.split('\n')
     pending=lines.pop()
     for(const line of lines){
       if(!line)continue
       const data=JSON.parse(line)
       if(data.error)throw Error(data.error)
       if(data.result)return data.result
       if(data.phase)progress(data.phase)
     }
   }
 }
 const result=await r.json()
 if(!r.ok)throw Error(result.error)
 return result
}
const stages={world:'正在建立世界',opening:'正在生成开局',turn:'正在推演'}
function waitingTime(start){
 const sec=Math.floor((Date.now()-start)/1000)
 return (sec>=60?Math.floor(sec/60)+' 分 ':'')+sec%60+' 秒'
}
function notify(t){
 clearTimeout(timer)
 const el=$('#notice')
 ;(dialog.open?dialog:document.body).append(el)
 el.hidden=false;el.textContent=t
 timer=setTimeout(()=>el.hidden=true,4300)
}
function modal(body){
 dialog.classList.remove("leftSheet","rightSheet")
 if($('#notice')) document.body.append($('#notice'))
 dialog.innerHTML=tiny('close','close','关闭','','exit')+body
 if(!dialog.open)dialog.showModal()
 dialog.scrollTop=0
}
// In-memory only. Switching saves must not send or discard unfinished text.
const composing=new Map(),quotes=new Map()
function generalPreference(){
 try{return localStorage.getItem('qianjing-style')||''}catch{return ''}
}
const narrow=matchMedia('(max-width: 820px)')
let collapsed=false,archiveView=false
const titles=s=>s.label||s.setting||world(s.world)?.name||'自由推演'
const mark=`<svg viewBox="0 0 40 40" width="32" height="32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M2 13l8 3 10 15 10-15 8-3v16l-18 7-18-7zM7 18v8l13 7 13-7v-8M10 12l10-9 10 9M14 15l6-6 6 6"/><path fill="currentColor" stroke="none" d="M20 13l3 5-3 6-3-6z"/></svg>`
Object.assign(paths,{
 sidebar:'M3 5Q3 3 5 3H19Q21 3 21 5V19Q21 21 19 21H5Q3 21 3 19ZM10 3V21',
 archive:'M3 4H21V9H3ZM5 9V20H19V9M10 13H14',
 sliders:'M3 7H8M12 7H21M3 17H13M17 17H21M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
 more:'M4 12h.1M12 12h.1M20 12h.1',
 split:'M6 3v14m0-4c0-5 12-1 12-7V3M9 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0M15 6l3-3 3 3',
 down:'M12 4v16M5 13l7 7 7-7'
})
const railBody=()=>`<div class="railBody">
 <div class="railTitle">${btn('home',mark+'千境','brand')}${tiny('rail','sidebar','收起历史')}</div>
 ${btn('home',icon('pen')+'新建推演','newGame')}
 ${lib.templates?btn('experiment',icon('split')+'对照六个月','navitem'):btn('explore',icon('compass')+'发现世界','navitem')+btn('created',icon('book')+'我的创作','navitem')}
 <div class="historyTitle">${archiveView?'已归档':'历史推演'}</div>
 <section class="recent" aria-label="历史推演">${lib.stories.filter(s=>s.archived===archiveView).map(s=>
   '<div class="recentRow '+(page==='play'&&s.id===story?.id?'current':'')+'">'+
    btn('play','<span>'+escape(titles(s))+'</span><small>'+escape(s.role)+'</small>','resume',s.id)+
    tiny('manage','more','管理存档 '+escape(titles(s)),s.id,'manage')+'</div>'
 ).join('')||'<p>'+(archiveView?'暂时没有归档':'开始后，你的推演会保存在这里。')+'</p>'}</section>
 <div class="railEnd">${btn('archiveView',icon('archive')+(archiveView?'返回历史':'已归档'),'navitem')}
 ${btn('info','<i></i>'+(lib.templates?'隔离测试 · 无模型':lib.model?(lib.newVersion===23?'V23 试玩':lib.verification?'验证库':'本机')+' · Qwen3.5 9B':'本地模拟'),'status')}</div></div>`
function drawRail(){
 document.body.classList.toggle('folded',collapsed)
 $('#rail').innerHTML=railBody()
}
function header(){
 drawRail()
 const playing=page==='play'&&story?.guided
 const place=playing?escape([story.setting.name,story.label].filter(Boolean).join(' · ')):''
 const time=playing?(story.progress.elapsed?'已过 '+elapsed(story.progress.elapsed):story.progress.origin):''
 $('#header').innerHTML=`${tiny('rail','sidebar','展开历史','','showRail')}
 ${playing?'<div class="place"><b title="'+place+'">'+place+'</b><span>'+escape(story.role)+'</span></div><span class="elapsed">'+icon('clock',15)+escape(time)+'</span>'+
    btn('panel',icon('list',17)+'局势','openState'):
    '<span class="miniBrand">'+mark+'千境</span><span class="headGap"></span>'+(lib.templates?btn('info','测试替身','testLabel'):btn('create',icon('add',17)+'创建世界','openState'))}`
}
function toggleRail(){
 if(narrow.matches){
   if(dialog.open)return dialog.close()
   modal(railBody());dialog.classList.add('leftSheet')
 }else{collapsed=!collapsed;drawRail()}
}
function manageSave(id){
 const s=lib.stories.find(x=>x.id===id)
 modal(`<form id="manageSave"><h2>管理存档</h2><label>存档名称
 <input name="label" maxlength="80" required value="${escape(titles(s))}"></label>
 <input type="hidden" name="storyId" value="${escape(id)}">
 <p>归档后可从「已归档」恢复。历史与世界进度都会保留。</p>
 <div class="row">${btn('archive',s.archived?'恢复存档':'归档','outline',s.id)}<button class="gold">保存名称</button></div></form>`)
 $('#manageSave input').select()
}
async function saveMeta(id,type,changes){
 const record=lib.stories.find(x=>x.id===id)
 await api(type,{id,rev:record.rev,...changes})
 dialog.close()
 if(type==='archive'&&page==='play'&&id===story?.id&&changes.archived)go('home')
 else await load()
 notify(type==='archive'?(changes.archived?'存档已归档':'存档已恢复'):'名称已保存')
}
function startPage(){
 const picks=lib.templates||['ming','sky','neon'].map(world)
 main.innerHTML=`<section class="startPage"><div class="front">
 <div class="seal" aria-hidden="true">${mark}</div>
 <h1>你想进入怎样的世界？</h1>
 <form id="quick" class="writeBox">
 <textarea name="brief" aria-label="想进入的世界" rows="2" required placeholder="${lib.templates?'选择下方场景，体验一段连续对话…':'说说你想去的世界、身份，或想过的人生…'}"></textarea>
 <div class="composeLine">${lib.templates?'<small>固定样例 · 独立存档</small>':btn('settings',icon('sliders',16)+'开局设置','option')+btn('random',icon('dice',16)+'随机灵感','option')}
 <input type="hidden" name="style" value="auto"><input type="hidden" name="pace" value="auto"><input type="hidden" name="period" value="auto">
 <button class="gold launch" aria-label="开始推演">开始推演 ${icon('arrow',17)}</button></div></form>
 <div class="pickHead"><span>${lib.templates?'选择测试场景':'从一个世界开始'}</span>${lib.templates?'':btn('explore','全部世界'+icon('next',14))}</div>
 <div class="picks ${lib.templates?'four':''}">${picks.map((w,i)=>btn(lib.templates?'sample':'guide',
 img(w.art)+'<b>'+escape(w.name)+'</b><small>'+escape(w.tag||w.genre)+'</small>','pick',lib.templates?i:w.id)).join('')}</div>
 </div></section>`
 expandBox($('#quick textarea'))
}
function openingSettings(){
 const input=$('#quick').elements
 modal(`<form id="options"><h2>开局设置</h2><p>留在自动设置即可。可以直接把偏好写在开局描述中。</p>
 <label>侧重${choose('style','推演方式',styles,input.style.value)}</label>
 <label>节奏${choose('pace','推进节奏',paces,input.pace.value)}</label>
 <label>参考周期${choose('period','决策周期',periodChoices,input.period.value)}</label>
 <label>新局通用偏好<textarea rows="2" name="preference" maxlength="500" placeholder="可选，填写希望沿用的叙述方式或节奏">${escape(generalPreference())}</textarea></label>
 <small>仅保存在此浏览器，用于以后新开的推演。留空可清除。已有存档保持原样。</small>
 <div class="row"><button class="gold">完成</button></div></form>`)
}
function expandBox(el){
 const grow=()=>{el.rows=Math.min(9,Math.max(el.name==='brief'?2:1,el.value.split('\n').length))}
 el.addEventListener('input',grow)
 grow()
}
function fillLine(el,text){
 el.value=text
 el.dispatchEvent(new Event('input'))
 el.focus()
}
function card(w){
 const marked=lib.stars.includes(w.id)
 return `<article class="card"><button class="cover" data-cmd="guide" data-id="${w.id}"><div class="image">${img(w.art)}<span class="tag">${w.genre}</span></div><div class="copy"><h3>${escape(w.name)}${icon('arrow')}</h3><p>${escape(w.intro)}</p></div></button>${tiny('star','save',marked?'取消收藏':'收藏世界',w.id,'bookmark'+(marked?' marked':''))}</article>`
}
function gallery(){
 const created=page==='created'
 const list=lib.worlds.filter(w=>created?w.genre==='自创':filter==='已收藏'?lib.stars.includes(w.id):filter==='全部'?w.genre!=='自创':w.genre===filter)
 $('#gallery').innerHTML=`<div class="section"><h2>${created?'我的创作':'发现世界'}</h2>`+(created?'':'<div class="tabs">'+['全部','科幻','奇幻','悬疑','历史','已收藏'].map(a=>btn('filter',(a==='已收藏'?icon('save',15):'')+a,a===filter?'chosen':'',a)).join('')+'</div>')+'</div>'+
 (list.length?'<div class="grid">'+list.map(card).join('')+'</div>':empty(created?'还没有自创世界':'还没有收藏的世界',created?'create':'home',created?'创建第一个世界':'探索世界'))
}
function empty(title,cmd,label){
 return `<div class="empty">${icon('book',44)}<h3>${title}</h3>${btn(cmd,label,'gold')}</div>`
}
function library(){
 main.innerHTML='<div class="section"><h2>我的推演</h2><span>仅存储在本机</span></div>'+
 (lib.stories.length?'<div class="saves">'+lib.stories.map(s=>{
  const w=s.setting?{art:s.art,name:s.setting+(s.label?' · '+s.label:'')}:world(s.world)
  return btn('play',`<div class="thumb">${img(w.art)}</div><div class="synopsis"><h3>${escape(w.name)}</h3><small>${escape(s.role)} · ${s.date?escape(s.date)+' · ':''}${s.n} 条记录 · ${new Date(s.updated).toLocaleString('zh-CN')}</small><p>${escape(s.preview)}</p></div>${icon('next')}`,'saved',s.id)
 }).join('')+'</div>':empty('还没有推演记录','home','探索世界'))
}
const styles={auto:'自动识别',immersive:'沉浸体验',strategy:'策略模拟',inference:'局势推演'}
const paces={auto:'自然节奏',close:'放慢',fast:'快进'}
const intents={act:'行动',talk:'交谈',ask:'咨询',pass:'旁观'}
const choose=(name,label,items,current)=>`<select name="${name}" aria-label="${label}">${Object.entries(items).map(([v,t])=>`<option value="${v}" ${current===v?'selected':''}>${t}</option>`).join('')}</select>`
function setupGuide(id='',brief=''){
 const w=id?world(id):null
 const a=w||builtin()[slide]||builtin()[0]
 modal(`<div class="banner arrival"><div class="backdrop">${img(a.art)}</div><div><small>一句话开局</small><h2>${escape(w?.name||'你想进入怎样的世界？')}</h2></div></div>
 <form id="guide">
 ${w?'<p>'+escape(w.rule)+'</p><input type="hidden" name="world" value="'+escape(id)+'">':''}
 <label>${w?'你想从哪里开始？可留空随机进入':'世界、身份或想尝试的事'}
 <textarea name="brief" rows="3" ${w?'':'required'} placeholder="${w?'时间、身份和想法都可以自由写':'例如，进入一座漂浮在海上的城市，随机给我一个身份。'}">${escape(brief)}</textarea></label>
 <div class="choices">${choose('style','推演方式',styles,'auto')}${choose('pace','推进节奏',paces,'auto')}${choose('period','决策周期',periodChoices,'auto')}</div>
 <p class="hint">本机模型会先建立世界，再生成开局，可能需要几分钟。完成后会自动保存。</p>
 <div class="row">${w?btn('legacy','旧版人生模拟','',w.id):''}<button class="gold">开始推演 ${icon('arrow')}</button></div>
 </form>`)
 $('#guide textarea').focus()
}
async function launchGuide(f){
 const data=Object.fromEntries(new FormData(f))
 if(generalPreference())data.preference=generalPreference()
 if(f.id==='quick'&&!data.brief.trim())throw Error('请写下想进入的世界')
 // Keep only a random retry identifier in the tab. No private prompt or text.
 let ticket=f.dataset.ticket||crypto.randomUUID()
 try{
   ticket=sessionStorage.getItem('qianjing-opening')||ticket
   sessionStorage.setItem('qianjing-opening',ticket)
 }catch{}
 f.dataset.ticket=ticket
 const submit=f.querySelector('button.gold'),title=submit.innerHTML,start=Date.now()
 f.parentElement.querySelector('.openingError')?.remove()
 const controls=[...f.elements].filter(c=>!c.disabled)
 controls.forEach(c=>c.disabled=true)
 const waiting=document.createElement('p')
 waiting.className='hint waiting'
 waiting.role='status'
 if(f.id==='quick')f.after(waiting)
 else f.querySelector('.hint').after(waiting)
 let phase='world'
 const stamp=()=>{
   submit.textContent=waitingTime(start)
   waiting.textContent=(phase==='world'?'1 / 2　':'2 / 2　')+stages[phase]+'。'+(lib.templates?'':'本机生成可能需要几分钟，完成后自动保存。')
 }
 stamp()
 const tick=setInterval(stamp,1000)
 try{
   const s=await api('begin',{...data,ticket},key=>{phase=key;stamp()})
   try{if(sessionStorage.getItem('qianjing-opening')===ticket)sessionStorage.removeItem('qianjing-opening')}catch{}
   delete f.dataset.ticket
   if(f.isConnected&&(f.id==='quick'||dialog.open))go('play/'+s.id)
   else notify('开局已保存在「历史推演」')
 }catch(err){
   if(!f.isConnected)throw err
   const error=document.createElement('p')
   error.className='openingError'
   error.role='alert'
   error.textContent=err.message+(phase==='opening'?' 保持相同设置，24 小时内可在本页接着生成开局。':'')
   waiting.after(error)
 }finally{
   clearInterval(tick);waiting.remove();submit.innerHTML=title
   controls.forEach(c=>c.disabled=false)
 }
}
function situation(t){
 const a=t.profile
 if(!a)return '<div class="prose">'+escape(t.story)+'</div>'
 return `<section class="briefing"><h3>${escape(a.role)}</h3>
 <p class="where">${escape(a.when)} · ${escape(a.place)}</p>
 <dl>${[['当地近况',a.situation],['手头条件',a.resources],['人物往来',[a.contact,a.ties].filter(Boolean).join(' · ')]].map(([label,value])=>`<dt>${label}</dt><dd>${escape(value)}</dd>`).join('')}</dl>
 <div class="prose">${escape(a.story)}</div></section>`
}
const periodLabel={day:'1天',week:'1周',month:'1个月',quarter:'1季度',half:'半年',year:'1年'}
const periodChoices={auto:'自动定周期',...periodLabel}
const modelLabel=()=>lib.model==='测试替身'?'测试替身':lib.model?'本地 AI':'本地模拟'
const signed=n=>(n>0?'+':'')+n.toLocaleString('zh-CN')
function workList(work,compact=false){
 if(!work?.length)return ''
 return '<ul class="ongoing">'+work.map(j=>{
   const progress=j.days?Math.min(100,Math.floor(j.elapsed*100/(1440*j.days))):null
   const terms=j.change?(j.days===j.everyDays?'完工时':'每 '+j.everyDays+' 天')+' · '+escape(j.account)+' '+signed(j.change):''
   return `<li><div><b>${escape(j.name)}</b><span>${escape(j.status)}${progress==null?'':' · '+progress+'%'}</span></div>
    ${progress!=null?`<progress aria-label="${escape(j.name)}进度" value="${progress}" max="100"></progress>`:''}
    ${compact?'':'<p>'+escape(j.detail)+'</p>'}
    <small>${(j.due!=null?[escape(j.amount),j.due?'下次到期 · 自开局起 '+escape(j.due):'']:[terms,j.days?'已过 '+(j.elapsed?elapsed(j.elapsed):'0天')+' / '+j.days+'天':'持续生效，直至变更']).filter(Boolean).join(' · ')}</small>
   </li>`
 }).join('')+'</ul>'
}
function openingStats(progress){
 const rows=progress?.assets||[]
 return rows.length?'<div class="holdings">'+rows.map(a=>'<div><small>'+escape(a.name)+'</small><strong>'+escape(a.value)+'</strong></div>').join('')+'</div>':''
}
function trend(values){
 if(!values||values.length<2)return ''
 const low=Math.min(...values),range=Math.max(...values)-low
 const points=values.map((v,i)=>[2+i*86/(values.length-1),range?25-22*(v-low)/range:14].join(','))
 const color=values.at(-1)>=values[0]?'#91cfb8':'#ecaa9d'
 return '<svg width="90" height="28" viewBox="0 0 90 28" aria-hidden="true"><polyline points="'+points.join(' ')+
   '" stroke="'+color+'" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" fill="none"/></svg>'
}
function assetPanel(progress,panels){
 const accounts=progress.accounts||[]
 const notices=progress.board?.notices?.map(n=>'<p class="warning">'+escape(n)+'</p>').join('')||''
 if(!panels)return notices+openingStats(progress)
 const displayed=new Set()
 const view=panels.map(group=>{
   const rows=group.rows.map(r=>{
     const a=accounts.find(x=>r.id?x.id===r.id:x.name===r.name)
     const ok=a&&a.access!=='只读'
     if(r.points||r.id)displayed.add(r.name)
     const right=a?.kind==='资源'?[a.owner,a.access,ok?'可用 '+a.available+a.unit:'',ok?a.uses.join('、'):'',
       ok&&a.floor?'保留 '+a.floor+a.unit:'',ok&&a.limit?'每 30 天限 '+a.limit+a.unit:''].filter(Boolean).join(' · '):''
     const label=r.reason&&r.points?'最近 '+signed(r.change)+' · 较开局 '+signed(r.sinceOpening):''
     const source=r.id?[r.scope,r.kind,r.owner,r.meaning===r.name?'':r.meaning].filter(Boolean).join(' · '):''
     return '<article class="gauge"><div class="gaugeName"><b>'+escape(r.name)+'</b>'+(r.points?'<strong>'+escape(r.value)+'</strong>':'')+'</div>'+
       (r.points?'':'<p>'+escape(r.value)+'</p>')+(right?'<small>'+escape(right)+'</small>':'')+
       (source?'<small>'+escape(source)+'</small>':'')+
       (label?'<div class="readingLine">'+trend(r.points)+'<small>'+label+'</small></div>':'')+
       (r.reason?btn('locate',icon('clock',13)+escape((r.at?elapsed(r.at):'起点')+' · '+r.reason),'sourceTurn',r.turn):'')+'</article>'
   }).join('')
   return '<section class="readings"><h3>'+escape(group.name)+'</h3>'+rows+'</section>'
 }).join('')
 const items=progress.assets.filter(a=>!displayed.has(a.name))
 return notices+view+(items.length?'<h4>其他物品</h4>'+openingStats({assets:items}):'')
}
function factionPanel(factions){
 if(!factions?.length)return ''
 return '<h4>各方近况</h4>'+factions.map(f=>`<div class="account">
   <div><b>${escape(f.name)}</b><small>${escape(f.status)}</small></div>
   ${f.last?'<small>最近 · '+elapsed(f.last.at)+' · '+escape(f.last.activity)+'</small>':''}
   ${f.history?.length?'<details class="actorHistory"><summary>累计行动 '+f.count+' 次</summary>'+
     f.history.map(row=>'<p>'+escape(row.activity)+' · '+row.count+' 次<small>首次在 '+elapsed(row.first)+' · '+escape(row.output)+' '+signed(row.total)+escape(row.unit)+'</small></p>').join('')+'</details>':''}
   </div>`).join('')
}
const impact=e=>escape(e.output)+' '+signed(e.delta)+escape(e.unit)
function activityReport(activity){
 if(!activity?.events.length)return ''
 const list=activity.events.map(e=>`<li><time>${elapsed(e.at)}</time><div><b>${escape(e.name)}</b>
   ${escape(e.activity||e.status)}${e.delta?' <em>'+impact(e)+'</em>':''}<small>${escape(e.cause)}</small></div></li>`).join('')
 return '<h4>各方行动 · 自开局起</h4><ol class="chain">'+list+'</ol>'+
   (activity.total>activity.events.length?'<small>显示最近 '+activity.events.length+' 条，变化已全部入账。</small>':'')
}
async function confirmReview(s,review){
 const {id,rev}=s,token=review.token
 const accepted=await new Promise(resolve=>{
   modal(`<section class="information review"><h2>确认这次安排</h2><p>请核对事项和时间。返回修改会保留原进度。</p>
     ${review.rows.map(r=>`<div class="account"><div><b>${escape(r.name)}</b><strong>${escape(r.change)}</strong></div>
     <small>${escape([r.owner,r.purpose].filter(Boolean).join(' · '))}</small><p>${escape(r.detail)}</p></div>`).join('')}
     <div class="row">${btn('close','返回修改')}<button class="gold" id="agree">确认执行</button></div></section>`)
   let ok=false
   $('#agree').onclick=()=>{ok=true;dialog.close()}
   dialog.addEventListener('close',()=>resolve(ok),{once:true})
 })
 const result=await api(accepted?'confirm':'cancel',{id,rev,token})
 return accepted?result:null
}

function comparePage(tracks,id,at){
 const same=tracks.every(x=>x.elapsed===tracks[0].elapsed)
 const times=tracks[0].times.filter(t=>tracks.every(x=>x.times.includes(t)))
 const key=a=>a.id||a.name
 const byKey=field=>new Map(tracks.flatMap(x=>(x[field]||[]).map(a=>[key(a),a.name])))
 const assets=byKey('assets'),accounts=byKey('available')
 const rows=(map,field)=>[...map].map(([id,n])=>cells(n,x=>{
   const a=x[field]?.find(a=>key(a)===id)
   return a&&a.name!==n?a.name+' · '+a.value:a?.value
 })).join('')
 const actors=[...new Set(tracks.flatMap(x=>x.factions?.map(f=>f.name)||[]))]
 const series=tracks.map(x=>x.label==='原存档'&&!x.decision&&x.elapsed?'维持现状':x.label)
 const cells=(title,read)=>{
   const vals=tracks.map(read)
   const different=new Set(vals).size>1
   return '<tr class="'+(different?'varies':'')+'"><th scope="row">'+escape(title)+'</th>'+vals.map(v=>'<td>'+escape(v??'—')+'</td>').join('')+'</tr>'
 }
 const table=(title,content)=>`<div class="sheet"><table><caption>${title}</caption><thead><tr><th>项目</th>${series.map(v=>'<th scope="col">'+escape(v)+'</th>').join('')}</tr></thead><tbody>${content}</tbody></table></div>`
 const notes=tracks.map((x,i)=>{
   const subsequent=(x.factions||[]).flatMap(f=>(f.history||[]).filter(a=>!x.first.some(e=>e.name===f.name&&e.activity===a.activity))
     .map(a=>({at:a.first,text:escape(f.name)+' · '+escape(a.activity)+'<small>累计 '+a.count+' 次，'+escape(a.output)+' '+signed(a.total)+escape(a.unit)+'</small>'})))
   const milestones=[...subsequent,...(x.results||[]).map(j=>({at:j.at,text:escape(j.name)+' · '+escape(j.status)})),
     ...x.first.map(e=>({at:e.at,text:escape(e.name)+' · '+escape(e.activity)+'<small>'+escape(e.cause)+'，'+impact(e)+'</small>'}))]
     .sort((a,b)=>a.at-b.at)
   return `<article><h3>${escape(series[i])}</h3><p>${escape(x.decision||(x.elapsed?'没有新增决策':'开局'))}</p>
     <ol class="chain">${milestones.map(e=>'<li><time>'+elapsed(e.at)+'</time><div>'+e.text+'</div></li>').join('')}</ol>
     ${btn('play','进入当前存档'+icon('arrow',15),'',x.id)}</article>`
 }).join('')
 main.innerHTML=`<section class="comparison">
 <div class="section"><div><div class="eyebrow">${lib.examples?'测试替身 · 固定数据':'同一开局'} · ${tracks.length} 份存档</div>
 <h2>分支对照</h2></div>
 <label>对照时点 <select aria-label="对照时点"><option value="">各档最新进度</option>
 ${times.map(t=>'<option value="'+t+'" '+(at===t?'selected':'')+'>'+(t?'第 '+elapsed(t):'开局')+'</option>').join('')}</select></label></div>
 <p>${tracks.length<2?'在开局或历史记录下方点「另存分支」，即可对照不同决策。':same?'高亮显示不同的结果。切换时点可回看当时的局势，不会改动存档。':'这些存档经过的时间不同。请切换到共同记录的时点再比较。'}</p>
 ${table('资源和指标',cells('经过时间',x=>elapsed(x.elapsed))+cells('身份',x=>x.role)+rows(assets,'assets'))}
 ${accounts.size?table('当前可调度',rows(accounts,'available')):''}
 ${actors.length?table('各方累计行动次数',actors.map(n=>cells(n,x=>x.factions.find(a=>a.name===n)?.count)).join('')):''}
 <h3>事务结果与各方首次行动</h3><div class="pathways">${notes}</div></section>`
 const select=main.querySelector('select')
 select.onchange=async()=>{
   select.disabled=true
   const time=select.value===''?undefined:Number(select.value)
   try{
     const data=await api('compare',{id,at:time})
     if(select.isConnected)comparePage(data,id,time)
   }catch(e){notify(e.message)}
   finally{select.disabled=false}
 }
}

function reportView(t){
 const r=t.report
 if(!r)return situation(t)
 const headline=r.cycle?'第 '+r.cycle+(r.stop?' 期 · 途中':' 期结算'):'同期变化'
 const diff=r.changes.map(c=>{
   const net=c.after-c.before
   return `<tr><th scope="row">${escape(c.name)}<small>${c.items.map(i=>escape(i.reason)+' '+signed(i.delta)).join(' · ')}</small></th>
    <td>${c.before.toLocaleString('zh-CN')}</td><td>${c.after.toLocaleString('zh-CN')}${escape(c.unit)}</td><td class="${net<0?'down':net>0?'up':''}">${signed(net)}</td></tr>`
 }).join('')
 return `<article class="report">
 <div class="reporthead"><h3>${headline}</h3><span>${icon('clock',15)} 实过 ${r.minutes?elapsed(r.minutes):'0分钟'}</span></div>
 ${r.stop?'<div class="request"><b>提前停下 · 等待决定</b><p>'+escape(r.stop)+'</p></div>':''}
 ${r.decisions.length?'<h4>决策执行</h4>'+r.decisions.map(d=>'<div class="execution"><b>'+escape(d.item)+'</b>'+
   (d.adopted?'<small>采用的讨论稿 · '+escape(d.adopted.name)+' · '+escape(d.adopted.detail)+'</small>':'')+
   '<p>'+escape(d.result)+'</p></div>').join(''):''}
 ${diff?'<table><thead><tr><th>账目与原因</th><th>期初</th><th>期末</th><th>变化</th></tr></thead><tbody>'+diff+'</tbody></table>':''}
 ${r.work.length?'<h4>事务进展</h4>'+workList(r.work):''}
 ${r.facts?.length?'<h4>本轮见闻</h4>'+r.facts.map(f=>'<div class="execution"><b>'+escape(f.name)+' · '+escape(f.op)+'</b><p>'+escape(f.value)+'</p><small>'+escape(f.scope)+' · '+escape(f.reason)+' · '+(f.at?elapsed(f.at):'起点')+'</small></div>').join(''):''}
 ${activityReport(r.activity)}
 ${r.external?'<h4>外部动向</h4><p>'+escape(r.external)+'</p>':''}
 </article>`
}
function recallPanel(){
 const rows=story.turns.map((t,i)=>{
   const label=!i?'开局':t.mode==='ask'?'交流 · 未执行':t.mode==='act'?'已确认':'已发生'
   const detail=[...t.ideas?.map(d=>'讨论稿 · '+d.name+' '+d.detail)||[],
     ...t.report?.facts?.map(f=>[f.scope,f.name,f.op,f.value,f.reason].join(' '))||[],
     ...t.report?.changes.flatMap(c=>c.items.map(i=>i.reason))||[],
     ...t.report?.decisions.map(d=>'决策 · '+d.item+' '+d.result)||[],
     ...t.report?.changes.map(c=>c.name+' '+signed(c.after-c.before)+c.unit+(c.id?' · 结余 '+c.after+c.unit:''))||[]].join('，')
   const title=i?t.action:story.brief||story.setting.name
   return {i,label,title,detail,source:[title,t.story,detail,t.report?.external,...t.report?.work.map(w=>w.name+w.status+w.detail)||[]].join(' ')}
 }).reverse()
 modal(`<section class="information stateSheet"><h2>回顾往事</h2>
 <input id="recallQuery" type="search" placeholder="搜索对话、决策或事务" aria-label="搜索往事">
 <div id="recallRows"></div></section>`)
 dialog.classList.add('rightSheet')
 const query=$('#recallQuery')
 function show(){
   const q=query.value.trim().toLowerCase()
   $('#recallRows').innerHTML=rows.filter(r=>r.source.toLowerCase().includes(q)).map(r=>{
     const index=r.source.toLowerCase().indexOf(q)
     const snippet=index>=r.title.length&&q&&!r.detail.toLowerCase().includes(q)?r.source.slice(Math.max(0,index-16),index+60):r.detail
     return '<article><small>'+(r.i?'第 '+r.i+' 轮 · ':'')+r.label+'</small><p>'+escape(r.title.slice(0,140))+'</p>'+
       (snippet?'<small>'+escape(snippet.slice(0,180))+'</small>':'')+'<div class="under">'+btn('locate','查看原文','',r.i)+
       btn('quote','引用这轮','',r.i)+'</div></article>'
   }).join('')||'<p>没有找到相关记录</p>'
 }
 query.oninput=show
 show()
 query.focus()
}
function showQuote(){
 const index=quotes.get(story.id)
 const el=$('#quoted')
 if(!el)return
 el.innerHTML=index!=null?btn('unquote',icon('close',14)+'取消引用 · '+(index?'第 '+index+' 轮':'开局')):''
}
function statePanel(){
 const s=story,p=s.progress,b=p.board
 const section=(name,contents)=>contents?'<section><h3>'+name+'</h3>'+contents+'</section>':''
 modal(`<section class="information stateSheet"><h2>当前局势</h2>
 <p>${escape(p.role)} · ${escape(p.place)}<br>${escape(p.origin)} · ${p.elapsed?'已过 '+elapsed(p.elapsed):'开局'}</p>
 ${b?.remaining?'<p>上次提前停下，剩余 '+elapsed(b.remaining)+'</p>':''}
 ${s.view?.focus.length>1?'<p class="focusHint">'+escape(s.view.focus.map(f=>f.topic).join(' › '))+'</p>':''}
 ${assetPanel(p,s.panels)}
 ${section('本局偏好',s.view?.preferences.map(x=>'<p><b>'+escape(x.name)+'</b> · '+escape(x.value)+'</p>').join(''))}
 ${b?.scope?'<p>'+escape(b.scope)+'</p>':''}
 ${section('讨论中 · 未执行',s.discussion.map(i=>'<p><b>'+escape(i.name)+'</b><br>'+escape(i.detail)+'</p>').join(''))}
 ${section('持续事务',workList(b?.ongoing))}
 ${section('已结事项',b?.results?.map(x=>'<p>'+escape(x.name)+' · '+escape(x.status)+'</p>').join(''))}
 ${section('人物关系',p.relationships?.map(r=>'<p><b>'+escape(r.name)+'</b> · '+escape(r.value)+'</p>').join(''))}
 ${factionPanel(p.factions)}
 ${b?.news?'<p>'+escape(b.news)+'</p>':''}
 ${section('已知变化',s.state.slice().reverse().map(u=>'<p>'+escape(u.name)+' · '+escape(u.value)+'</p>').join(''))}
 <div class="row">${btn('compare',icon('split')+'分支对照','',s.id)}${btn('metrics',icon('clock')+'调用记录','log')}</div>
 </section>`)
 dialog.classList.add('rightSheet')
}
function turnHTML(s,t,i){
 const user=i?t.action||'维持现状':s.brief||'进入'+s.setting.name
 const r=t.report
 const stamp=!i?'开局':t.mode==='ask'?'仅交流 · 时间未变':t.at?'已过 '+elapsed(t.at):'已记录 · 时间未变'
 const changes=r?.changes.map(c=>c.name+' '+signed(c.after-c.before)+c.unit).join('，')
 return `<section class="exchange">
 <div class="bubble">${escape(user)}</div>
 <article class="reply"><div class="byline">${mark}<b>千境</b><small>${stamp}</small></div>
 ${t.quote!=null?btn('locate','引用 · '+(t.quote?'第 '+t.quote+' 轮':'开局'),'trace',t.quote):''}
 <div class="rich">${rich(t.story)}</div>
 ${t.preferences?.map(p=>'<p class="trace">'+(p.value?'记住偏好 · ':'清除偏好 · ')+escape(p.name)+(p.value?' · '+escape(p.value):'')+'</p>').join('')||''}
 ${t.watch?'<p class="trace">'+(t.watch.met?'条件已满足':'已到上限，条件尚未满足')+' · '+escape(t.watch.label)+' · 实过 '+(t.report.minutes?elapsed(t.report.minutes):'0分钟')+'</p>':''}
 ${t.ideas?.length?'<details class="settled versions"><summary>本轮讨论稿 · '+t.ideas.length+' 项</summary>'+t.ideas.map(d=>
   '<p><b>'+escape(d.name)+'</b> · '+escape(d.detail)+'</p>').join('')+'</details>':''}
 ${r?.stop?'<p class="pause">已提前停下 · '+escape(r.stop)+'</p>':''}
 ${r?'<details class="settled"><summary>结算明细'+(changes?' · '+escape(changes):'')+'</summary>'+reportView(t)+'</details>':''}
 <div class="under">${t.mode!=='ask'||t.protocol?btn('branch',icon('split',15)+'另存分支','',i):''}
 ${i===s.turns.length-1?btn('rerun',icon('reload',15)+'重新推演'):''}</div></article></section>`
}
function sessionPage(s,arrived=false){
 header()
 const sample=lib.templates?.find(t=>t.brief===s.brief&&t.name===s.setting.name)
 main.innerHTML=`<div class="thread">
 <div id="conversation" tabindex="0" aria-label="对话记录"><div class="transcript">${s.turns.map((t,i)=>turnHTML(s,t,i)).join('')}</div></div>
 <div class="composeFoot">
 ${tiny('latest','down','回到最新消息','','jump')}
 <form id="step" class="writeBox">
 <div id="quoted"></div>
 ${s.view?.focus.length>1?btn('panel','聚焦 · '+escape(s.view.focus.at(-1).topic),'focusHint'):''}
 <textarea name="action" aria-label="自由输入" rows="1" placeholder="说说你的想法，或提出下一步行动…" required></textarea>
 <div class="composeLine">
 ${sample?btn('try',icon('spark',16)+'试一句','option'):''}
 ${btn('compare',icon('split',16)+'分支对照','option',s.id)}
 ${btn('recall',icon('book',16)+'回顾','option')}
 <button class="gold send" title="发送" aria-label="发送">${icon('send',21)}</button>
 </div></form>
 <small class="footHint">${lib.templates?'固定测试 · 仅支持示例对话':(s.simVersion===23?'V23 · 隔离试玩':lib.verification?'本机验证库':'本机保存')+(narrow.matches?' · 点箭头发送':' · Enter 发送，Shift + Enter 换行')}</small></div></div>`
 showQuote()
 const log=$('#conversation')
 const jump=$('.jump')
 const showJump=()=>{jump.hidden=log.scrollHeight-log.clientHeight-log.scrollTop<130}
 log.onscroll=showJump
 const last=log.querySelector('.exchange:last-child')
 if(arrived||s.turns.length>1)log.scrollTop=Math.min(log.scrollHeight,last.offsetTop-18)
 showJump()
 const input=$('#step textarea')
 input.value=composing.get(s.id)||''
 input.addEventListener('input',()=>{
   if(input.value)composing.set(s.id,input.value)
   else composing.delete(s.id)
 })
 expandBox(input)
}
async function step(retry=false){
 const f=$('#step'),s=story
 if(!f)return
 if(busy)return notify('上一条消息还在处理中，请稍后发送。')
 f.querySelector('.chatError')?.remove()
 const input=f.elements.action,action=input.value
 if(!retry&&!action.trim())return notify('请输入你的想法')
 const controls=[...f.elements]
 const start=Date.now(),log=$('#conversation'),prev=log.scrollTop
 const pending=document.createElement('section')
 pending.className='exchange pending'
 pending.innerHTML=(retry?'':'<div class="bubble">'+escape(action)+'</div>')+'<p role="status"></p>'
 $('.transcript').append(pending)
 let phase='turn'
 const stamp=()=>pending.lastElementChild.textContent=(retry&&phase==='turn'?'正在重新推演':stages[phase])+' · '+waitingTime(start)
 stamp()
 const tick=setInterval(stamp,1000)
 log.scrollTop=log.scrollHeight
 busy=true;controls.forEach(c=>c.disabled=true)
 try{
   let next=await api('chat',{action,id:s.id,rev:s.rev,retry,quote:quotes.get(s.id)},key=>{phase=key;stamp()})
   if(next.review){
     if(story!==s||!f.isConnected){
       await api('cancel',{id:s.id,rev:s.rev,token:next.review.token})
       return notify('尚未确认，原存档未变。')
     }
     clearInterval(tick)
     next=await confirmReview(s,next.review)
     if(!next)return
   }
   if(!retry)quotes.delete(s.id)
   if(!retry&&composing.get(s.id)===action)composing.delete(s.id)
   if(story!==s||!f.isConnected)return notify('进度已保存')
   story=next
   const record=lib.stories.find(x=>x.id===s.id)
   if(record){Object.assign(record,{rev:next.rev,role:next.role,updated:next.updated});lib.stories.sort((a,b)=>b.updated-a.updated)}
   sessionPage(next,true)
   if(!narrow.matches)$('#step textarea').focus({preventScroll:true})
 }catch(e){
   if(!f.isConnected)return notify(e.message)
   const error=document.createElement('div')
   error.className='chatError'
   error.role='alert'
   error.textContent=e.message
   f.prepend(error)
   input.addEventListener('input',()=>error.remove(),{once:true})
 }
 finally{
   clearInterval(tick);busy=false;pending.remove()
   controls.forEach(c=>c.disabled=false)
   if(f.isConnected){log.scrollTop=prev;input.focus({preventScroll:true})}
 }
}
function branchDialog(index){
 const t=story.turns[index]
 if(!t||busy)return
 const when=index===0?'开局':t.at?'已过 '+elapsed(t.at):'第 '+index+' 次互动后'
 modal(`<form id="branch">
 <h2>从这里另存</h2><p>${escape(when)} · ${escape(story.setting.name)}</p>
 <p>把这一刻的局势和之前的经历保存到另一个存档，进入新存档继续。原来的进度会保留。另存不调用模型。</p>
 <input name="index" type="hidden" value="${index}">
 <label>新存档名<input required name="label" maxlength="32" placeholder="给另一种选择起个名字"></label>
 <div class="row">${btn('close','取消')}<button class="gold">另存并进入</button></div></form>`)
 $('#branch input[name=label]').focus()
}
function enter(id){
 const w=world(id),s=lib.stories.find(x=>x.world===id)
 modal(`<div class="banner">${img(w.art)}</div><form id="join"><h2>${escape(w.name)}</h2><p>${escape(w.rule)}</p>
 <label>从什么身份开始？<input name="role" maxlength="32" value="${escape(w.roles?.[0]||'')}" placeholder="留空，让世界生成你的身份"></label><input type="hidden" name="world" value="${id}">
 <div class="row">${s?btn('play','继续上次生活','outline',s.id):''}<button class="gold">生成起点 ${icon('arrow')}</button></div></form>`)
}
function peopleView(st){
 return st.people.map(p=>`<div class="acquaintance"><b>${escape(p.name)}</b> ${escape([p.tie,p.job].filter(Boolean).join(' · '))}${p.history.length?'<details><summary>最近往来</summary>'+p.history.map(v=>'<p>'+escape(v)+'</p>').join('')+'</details>':''}</div>`).join('')
}
function abilities(st){
 return st.skills.map(v=>escape(v.name)+(v.hours?' · 练习 '+v.hours+' 小时':'')).join('<br>')||'尚未记录'
}
async function draw(id,role=''){
 const w=world(id)
 modal(`<div class="banner">${img(w.art)}</div><section class="information" id="preparing"><h2>${escape(w.name)}</h2><p>正在生成你的生活背景与相识的人…</p><small role="status">0 秒</small></section>`)
 const panel=$('#preparing'),start=Date.now()
 const timer=setInterval(()=>{panel.querySelector('small').textContent=Math.floor((Date.now()-start)/1000)+' 秒'},1000)
 let s
 try{s=await api('draw',{world:id,role})}
 catch(e){if(dialog.open&&panel.isConnected){enter(id);$('#join').elements.role.value=role;notify(e.message)}return}
 finally{clearInterval(timer)}
 if(!dialog.open||!panel.isConnected)return
 const a=s.arrival,st=s.initial
 modal(`<div class="banner arrival">${img(w.art)}<div><small>${escape(w.name)} · ${escape(a.date)}</small><h2>${escape(s.role)} · ${a.age} 岁</h2></div></div>
 <form id="landing">
 <input type="hidden" name="world" value="${id}"><input type="hidden" name="draft" value="${s.id}">
 <p class="meta">${icon('person',16)} ${escape(a.place)} · ${escape(a.resources)}</p>
 ${block('此刻的生活',s.opening)}
 <div class="result"><h4>你认识的人</h4>${peopleView(st)}</div>
 <div class="pockets"><span>所长　${abilities(st)}</span><span>随身　${escape(st.items.join('、')||'无')}</span></div>
 <div class="row">${btn('draw',icon('dice',17)+'重新生成','outline',id)}<button class="gold">开始生活 ${icon('arrow')}</button></div>
 <small>${lib.model?'本机 AI 生成 · 虚构经历':'规则模拟'} · 确认后创建存档</small></form>`)
 $('#landing [data-cmd=draw]').dataset.role=role
}
function create(){
 const field=(name,label,max,placeholder,area=false)=>`<label>${label}${area?'<textarea rows="3"':'<input'} name="${name}" maxlength="${max}" placeholder="${placeholder}" ${['name','rule'].includes(name)?'required':''}>${area?'</textarea>':''}</label>`
 modal(`<form id="build"><h2>创建世界</h2>
 ${field('name','世界名称',24,'世界叫什么？')}
 <label>封面风景</label><div class="covers">${builtin().map((w,i)=>`<label><input type="radio" name="art" value="${w.art}" aria-label="${w.name}风景" ${i===0?'checked':''}>${img(w.art)}</label>`).join('')}</div>
 ${field('rule','背景与规则',24000,'这里的时代、地理、社会与技术是怎样的？',true)}
 <p>以下内容可留空。只写你想确定的部分。</p>
 <div class="pair">${field('role','身份',32,'职业或社会身份')+field('npc','一位熟人',16,'姓名')+field('place','居住地',32,'所在地区')+field('item','随身物品',24,'一件物品')}</div>
 ${field('opening','既往经历',24000,'进入之前已经发生的事实',true)}
 <div class="row"><button class="gold">保存世界并设置推演 ${icon('arrow')}</button></div></form>`)
}
const modes={do:'行动',consult:'咨询',advance:'度过时间',say:'说话'}
const stateOf=s=>s.turns.at(-1)?.state||s.initial
const block=(label,value,cls='')=>value?`<div class="result ${cls}"><h4>${label}</h4><p>${escape(value)}</p></div>`:''
let autoTimer=null,seconds=0,remaining=0
function elapsed(t){
 return [t>=1440?Math.floor(t/1440)+'天':'',t%1440>=60?Math.floor(t%1440/60)+'小时':'',t%60?t%60+'分钟':''].join('')||'起点'
}
const clockOf=s=>stateOf(s).clock||s.initial.clock
function sourceLink(stage){
 const t=story.turns.find(t=>t.stage===stage&&t.mode!=='consult')
 return t?btn('origin','源自第 '+stage+' 阶段'+icon('arrow',13),'origin',stage):'<span>世界进程</span>'
}
function eventsView(events=[],skipped=0){
 if(!events.length)return ''
 return '<ol class="events">'+events.map(e=>`<li><div><time>${elapsed(e.at)}</time>${e.source?(e.kind==='echo'?'先前推演 · ':'')+sourceLink(e.source):'<span>世界进程</span>'}</div><p>${escape(e.text)}</p></li>`).join('')+'</ol>'+(skipped?`<small>期间另有 ${skipped} 次常规变化，已合并展示。</small>`:'')
}
function historyView(){
 const c=clockOf(story)
 const log=story.turns.filter(t=>t.mode!=='consult'&&t.stage).slice().reverse()
 modal(`<section class="information"><h2>生活足迹</h2><p>入场时点为 ${escape(story.arrival.date)}。行动和说话默认耗时一小时，咨询不耗时。自动演进每 15 秒度过一天，最多连续五次，离开页面或输入时停止。</p>
 ${log.map(t=>`<div class="entry"><b>第 ${t.stage} 阶段 · ${t.passive?'世界自行发展':escape(modes[t.mode])}</b>
 ${t.passive?'':'<p>'+escape(t.adopted||t.action)+'</p>'}${eventsView(t.events,t.skipped)}
 ${!t.passive||!t.events?.length?block('经历',t.story):''}
 ${!t.passive&&t.impact?block('影响',t.impact):''}</div>`).join('')||block('起点',story.opening)}
 </section>`)
}
function autoLabel(){
 const el=$('#actAuto')
 if(el){el.textContent=autoTimer?'暂停 '+seconds+'s':'自动演进';el.classList.toggle('selected',!!autoTimer)}
}
function stopAuto(){
 clearInterval(autoTimer);autoTimer=null;autoLabel()
}
function runAuto(){
 if(autoTimer)return stopAuto()
 if(busy||$('#act textarea').value.trim())return notify('请先处理当前输入')
 seconds=15;remaining=5
 autoTimer=setInterval(()=>{
   if(document.hidden||dialog.open||page!=='play'||$('#act textarea')?.value.trim())return stopAuto()
   if(!busy&&--seconds<=0){seconds=15;if(!--remaining)stopAuto();waitNext()}
   autoLabel()
 },1000)
 autoLabel()
}
async function waitNext(){
 if(busy)return
 const s=story,rev=route,input=$('#act textarea')
 if(input.value.trim())return notify('请先处理当前输入')
 busy=true;input.disabled=true
 try{
   const next=await api('wait',{id:s.id,rev:s.rev})
   if(route===rev&&story===s){story=next;game()}
 }catch(e){stopAuto();notify(e.message)}
 finally{busy=false;input.disabled=false}
}
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopAuto()})
document.addEventListener('input',e=>{if(e.target.matches('#act textarea'))stopAuto()})

function turnView(t,i,last){
 if(t.passive)return `<section class="turn passive"><div class="mark">${icon('clock',16)} 第 ${t.stage} 阶段 · 未干预 · 经过 ${elapsed(t.elapsed)}</div>
 ${t.events.length?eventsView(t.events,t.skipped):block('这一日',t.story)}
 <small>世界自行发展 · 未调用模型</small></section>`
 const visible=(t.events||[]).filter(e=>e.kind!=='decision'||!t.story.includes(e.text))
 const advice=t.mode==='consult'
 const impact=advice?'潜在影响':'局势变化'
 const stage=t.stage==null?'旧记录':advice?'假设分析 · 尚未执行':'第 '+t.stage+' 阶段'+(t.elapsed?' · '+elapsed(t.elapsed):'')
 return `<section class="turn">
 <div class="action">${icon(t.mode==='advance'?'clock':advice?'chat':'pen',16)}<b>${modes[t.mode]||'决策'}</b><span>${escape(t.action)}</span></div>
 ${t.adopted?block('沿用的方案',t.adopted):''}
 <div class="mark">${stage}</div>
 ${block(advice?'可行性分析':t.mode==='advance'?'事态进展':'亲历',t.story)}
 ${block(advice?'各方立场':'各方反应',t.reaction)}
 ${block(impact,t.impact)}
 ${visible.length?'<div class="trail"><h4>当地见闻</h4>'+eventsView(visible,t.skipped)+'</div>':''}
 ${t.changes?.length?'<div class="changes">'+t.changes.map(change=>'<span>'+escape(change)+'</span>').join('')+'</div>':''}
 ${block(advice?'待确认条件':'当时的记录',t.next,'focus')}
 <div class="turnbar"><span>${t.model==='模拟'?'本地模拟':advice?'AI 咨询':t.adjusted?'AI 推演 · 程序修订':'AI 推演'}</span>${last&&t.life?btn('retry',icon('reload',15)+(advice?'重新分析':'重新推演')):''}</div>
 ${last&&advice?btn('adopt','将构想带入决策'+icon('arrow',16),'outline adopt'):''}</section>`
}
function game(restore=false){
 const s=story,w=world(s.world),st=stateOf(s),stage=st.stage??s.turns.filter(t=>t.mode!=='consult').length
 const c=clockOf(s)
 const age=s.arrival?.age?s.arrival.age+Math.floor(c.now/525600):null
 const status=`<h3>我的生活</h3><p class="stamp">${escape(s.arrival.date)} 入场</p>
 <dl><dt>身份</dt><dd>${escape(st.occupation||s.role)}${age?' · '+age+' 岁':''}</dd>
 <dt>所在地点</dt><dd>${escape(st.place)}</dd>
 <dt>随身物品</dt><dd>${escape(st.items.join('、')||'无')}</dd>
 <dt>所长与练习</dt><dd>${abilities(st)}</dd>
 <dt>你认识的人</dt><dd>${peopleView(st)}</dd></dl>
 <details open><summary>记下的经历 · ${st.facts.length}</summary>${st.facts.slice().reverse().map(f=>'<p>'+escape(f)+'</p>').join('')||'<p>暂无记录</p>'}</details>
 <details><summary>世界设定</summary><p>${escape(w.rule)}</p></details>${btn('metrics',icon('clock',16)+'调用记录','log')}`
 main.innerHTML=`<div class="gamebar">${btn('stories',icon('prev')+'我的推演')}<h2>${escape(w.name)}</h2><small>${icon('check',16)} 已自动保存</small>${btn('panel',icon('list')+'生活','panel')}</div>
 <div class="game"><section class="reading"><div class="clockbar">
 ${btn('timeline',icon('clock',16)+(c?.now?'已过 '+elapsed(c.now):'生活足迹')+icon('next',13),'timeline')}
 ${btn('auto','自动演进','','','id="actAuto" title="每 15 秒度过一天，最多五次，不调用模型"')}
 ${btn('wait','度过一天'+icon('next',14),'jump')}</div><div id="log" aria-live="polite"><div class="scene">${img(w.art)}<strong>${escape(s.arrival?.place||w.place)} · ${escape(s.role)}</strong></div>
 <div class="brief">${block(s.arrival.date,s.opening)}${s.legacy?'<p class="forecast">旧经历已保留，今后的生活从当前情况继续。</p>':'<div class="pockets"><span>'+escape(s.arrival.resources)+'</span><span>'+escape(s.initial.items.join('、'))+'</span></div>'}</div>
 ${s.turns.map((t,i)=>turnView(t,i,i===s.turns.length-1)).join('')}</div>
 <form id="act"><textarea name="action" rows="2" maxlength="1200" aria-label="自由输入"></textarea>
 <div class="tools">${Object.entries(modes).map(([m,t])=>btn(m,icon(({do:'pen',consult:'chat',advance:'clock',say:'person'})[m],15)+t)).join('')}<small>Enter 发送</small><button class="gold" aria-label="发送">${icon('send',20)}</button></div></form></section>
 <aside>${status}</aside></div>`
 setMode(mode);autoLabel()
 if(s.turns.length)requestAnimationFrame(()=>{
   const log=$('#log'),last=$('#log .turn:last-child')
   if(log&&last)log.scrollTop+=last.getBoundingClientRect().top-log.getBoundingClientRect().top
 })
 if(restore)$('#act textarea').focus({preventScroll:true})
}
function setMode(m){
 mode=m
 for(let i of Object.keys(modes))$('#act [data-cmd='+i+']').classList.toggle('selected',i===m)
 $('#act textarea').placeholder={
   do:'此刻你想做什么？',
   consult:'提出构想或询问利弊，只讨论，不改变局势…',
   advance:'想度过多长时间？留空为一天。',
   say:'写下你要对谁说什么，系统只推演谈话的影响…'
 }[m]
}
async function turn(retry){
 stopAuto()
 if(busy)return
 const s=story,form=$('#act'),input=form.elements.action,action=input.value.trim()||(mode==='advance'?'度过一天':'')
 if(!retry&&!action)return notify('请先输入内容，或选择推进')
 busy=true
 const tools=$('.tools'),prev=tools.innerHTML
 const start=Date.now()
 input.disabled=true
 const update=()=>tools.textContent='正在推演… '+Math.floor((Date.now()-start)/1000)+' 秒'
 update()
 const interval=setInterval(update,1000)
 try{
   const next=await api('turn',{id:s.id,rev:s.rev,mode,action,retry})
   if(page==='play'&&story?.id===s.id){
     story=next;if(!retry)mode='do';game(true)
     if(retry)$('#act textarea').value=input.value
   }else notify('推演已更新，已保存到「我的推演」')
 }catch(e){notify(e.message)}
 finally{clearInterval(interval);busy=false;input.disabled=false;tools.innerHTML=prev}
}
async function metrics(){
 const rows=await api('metrics',{id:story.id})
 modal(`<section class="information"><h2>调用记录</h2><p>${escape(lib.model||'本地模拟')} · 含重写及失败记录</p><p>时间为首段 / 总耗时，词元为输入 / 输出。本机推理未调用付费 API，电力和设备成本未实测。</p>
 ${rows.length?rows.map(m=>`<div class="entry"><b>${m.kind==='director'?'建立世界':m.kind==='birth'?'生成生活起点':m.kind==='guided'?(m.mode==='open'?'推演开局':(m.window?(m.mode==='pass'?'维持现状':'决策'):intents[m.mode]||'对话')+' · 第 '+(m.round-1)+' 轮'):'第 '+m.round+' 次互动'} ${m.retry?'· 重写 '+m.retry:''}</b> · ${m.model==='模拟'?'模拟':m.model==='测试替身'?'测试替身':'模型'} · ${m.status==='ok'?(m.review||'成功'):m.status==='failed'?'失败':'待确认'}<p>${m.firstMs??'—'} / ${m.ms??'—'} ms　${m.input??'—'} / ${m.output??'—'} 词元</p><p>推理 ${m.computeMs??'—'} ms · 成本估算 ${m.estimatedCny==null?'未设单价':'¥'+m.estimatedCny.toFixed(6)}</p></div>`).join(''):'暂无记录'}</section>`)
}
async function load(){
 stopAuto()
 const r=++route
 dialog.close()
 try{
  const data=await api('list')
  if(r!==route)return
  lib=data
  if(slide===null||!builtin()[slide])slide=Math.max(0,builtin().findIndex(w=>w.id==='ming'))
  const [name,id]=location.hash.slice(1).split('/')
  page=['play','created','stories','compare','explore'].includes(name)?name:'home'
  story=null
  main.className=page==='home'?'homeRoot':'wrap'
  header()
  if(page==='play'){
    const s=await api('read',{id})
    if(r!==route)return
    story=s;mode='do';if(s.guided){main.className='chatRoot';sessionPage(s)}else game()
  }else if(page==='compare'){
    const tracks=await api('compare',{id})
    if(r!==route)return
    comparePage(tracks,id)
  }else if(page==='stories')library()
  else if(page==='home')startPage()
  else{main.innerHTML='<section id="gallery"></section>';gallery()}
  window.scrollTo(0,0)
 }catch(e){main.innerHTML='<p>无法打开页面。请确认本机服务正在运行。</p>'+btn('home','返回首页','gold');notify(e.message)}
}
document.addEventListener('click',async e=>{
 if(e.target===dialog){
   const rect=dialog.getBoundingClientRect()
   if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)return dialog.close()
 }
 const b=e.target.closest('button[data-cmd]')
 if(!b)return
 const {id,cmd}=b.dataset
 if(cmd!=='auto')stopAuto()
 try{
 switch(cmd){
 case 'home':case 'created':case 'stories':case 'explore':
   if(cmd==='home')archiveView=false
   filter='全部';go(cmd);break
 case 'play':go('play/'+id);break
 case 'create':create();break
 case 'close':dialog.close();break
 case 'guide':setupGuide(id);break
 case 'legacy':enter(id);break
 case 'rail':toggleRail();break
 case 'archiveView':
   archiveView=!archiveView;drawRail()
   if(dialog.open){modal(railBody());dialog.classList.add('leftSheet')}
   break
 case 'manage':manageSave(id);break
 case 'archive':await saveMeta(id,'archive',{archived:!lib.stories.find(x=>x.id===id).archived});break
 case 'settings':openingSettings();break
 case 'random':{
   const options=builtin()
   const w=options[Math.floor(Math.random()*options.length)]
   fillLine($('#quick textarea'),'我想进入'+w.name+'，随机开局。')
   break
 }
 case 'sample':fillLine($('#quick textarea'),lib.templates[Number(id)].brief);break
 case 'try':{
   const t=lib.templates.find(x=>x.brief===story.brief)
   const input=$('#step textarea')
   const i=t.lines.indexOf(input.value)
   fillLine(input,t.lines[i>=0?(i+1)%t.lines.length:story.turns.length-1]??t.lines[2])
   break
 }
 case 'latest':$('#conversation').scrollTop=$('#conversation').scrollHeight;break
 case 'compare':go('compare/'+id);break
 case 'experiment':{
   b.disabled=true
   try{
     const {id}=await api('experiment')
     if(b.isConnected)go('compare/'+id)
   }finally{b.disabled=false}
   break
 }
 case 'branch':branchDialog(Number(id));break
 case 'rerun':await step(true);break
 case 'draw':await draw(id,b.dataset.role||'');break
 case 'filter':filter=id;gallery();break
 case 'star':{
  const on=!lib.stars.includes(id)
  await api('star',{world:id,on})
  lib.stars=on?[...lib.stars,id]:lib.stars.filter(x=>x!==id)
  if($('#gallery'))gallery()
  break
 }
 case 'adopt':setMode('do');$('#act textarea').value=story.turns.at(-1).action;$('#act textarea').focus();break
 case 'do':case 'consult':case 'advance':case 'say':setMode(cmd);$('#act textarea').focus();break
 case 'timeline':historyView();break
 case 'wait':await waitNext();break
 case 'auto':runAuto();break
 case 'origin':{
   const t=story.turns.find(x=>x.stage===Number(id)&&x.mode!=='consult')
   if(t)modal('<section class="information"><h2>第 '+t.stage+' 阶段</h2>'+block('你的决定',t.adopted||t.action)+block('当时的结果',t.story)+block('留下的影响',t.impact)+btn('timeline','查看世界进程','outline')+'</section>')
   break
 }
 case 'retry':await turn(true);break
 case 'metrics':await metrics();break
 case 'panel':statePanel();break
 case 'recall':recallPanel();break
 case 'locate':
   dialog.close()
   document.querySelectorAll('.exchange')[Number(id)]?.scrollIntoView({block:'start'})
   break
 case 'quote':
   quotes.set(story.id,Number(id))
   dialog.close();showQuote();$('#step textarea').focus();break
 case 'unquote':quotes.delete(story.id);showQuote();break
 case 'info':modal(`<section class="information"><h2>${modelLabel()}</h2><p>${lib.model==='测试替身'?'本页使用固定数据验证产品流程，无真实模型调用，与正式存档分开。':lib.model?'由本机 '+escape(lib.model)+' 返回推演内容。新局先在本机建立世界运行规则，随后沿用规则和相关经历推演。生成内容可能与设定冲突，可以重写最近一轮。':'当前采用规则模拟，非真实模型。仅提供基本的练习、物品与时间模拟。'}</p><p>起点依据世界背景和你的设定生成，历史题材中的人物和经历为虚构。推演自动保存到本项目的本机数据库，不上传。请勿输入敏感信息。</p></section>`);break
 }
 }catch(err){notify(err.message)}
})
document.addEventListener('submit',async e=>{
 e.preventDefault()
 const f=e.target
 if(f.id==='act')return turn(false)
 if(f.id==='step')return step()
 const submit=f.querySelector('.gold')
 if(submit.disabled)return
 submit.disabled=true
 try{
  if(['quick','guide'].includes(f.id))return await launchGuide(f)
  let data=Object.fromEntries(new FormData(f))
  if(f.id==='manageSave')return await saveMeta(data.storyId,'rename',{label:data.label})
  if(f.id==='options'){
   if(data.preference.trim())localStorage.setItem('qianjing-style',data.preference.trim())
   else localStorage.removeItem('qianjing-style')
   for(const key of ['style','pace','period'])$('#quick').elements[key].value=data[key]
   dialog.close();return
  }
  if(f.id==='branch'){
    const s=await api('branch',{id:story.id,rev:story.rev,index:Number(data.index),label:data.label})
    if(f.isConnected&&dialog.open)go('play/'+s.id)
    else notify('已另存到「我的推演」')
    return
  }
  if(f.id==='join')return await draw(data.world,data.role)
  if(f.id==='build'){
    const w=await api('create',data);lib.worlds.unshift(w);return setupGuide(w.id)
  }
  const s=await api('start',data)
  go('play/'+s.id)
 }catch(err){notify(err.message)}finally{submit.disabled=false}
})
document.addEventListener('keydown',e=>{
 if(e.target.matches('#quick textarea,#step textarea')&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&!narrow.matches){e.preventDefault();if(!e.target.form.querySelector('.gold').disabled)e.target.form.requestSubmit()}
 if(e.target.matches('#act textarea')&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();turn(false)}
})
window.addEventListener('hashchange',load)
load()

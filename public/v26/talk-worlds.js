// Mounted only in the account entry. The original directory stays visible
// beneath its secondary dialogs, with its own scroll position and controls.
import {$,element,icon} from './talk-view.js'

function button(id,text,click,style=''){
 const b=element('button',style,text)
 b.type='button'
 if(id)b.id=id
 b.onclick=click
 return b
}
function modal(id,name,closeId){
 const d=element('dialog','worldDialog')
 d.id=id
 d.setAttribute('aria-label',name)
 const cap=element('div','cap',name)
 const close=button(closeId,'',()=>d.close())
 close.setAttribute('aria-label','关闭'+name)
 close.append(icon('close'))
 cap.append(close)
 d.append(cap)
 document.body.append(d)
 return d
}
function remaining(ms){
 if(ms<=0)return '已过期'
 const mins=Math.ceil(ms/60000)
 if(mins<60)return '剩余 '+mins+' 分钟'
 const hours=Math.floor(mins/60)
 return '剩余 '+(hours>=24?Math.floor(hours/24)+' 天 '+hours%24:hours)+' 小时'
}
export function management({api,session,changed,unavailable,refresh,renderList,sawTrash}){
 const dialog=modal('worldDialog','管理世界','closeWorld')
 const bin=modal('bin','回收站','closeBin')
 const binRows=element('div','scroll')
 bin.append(element('p','authHint','到期后将永久删除。恢复后可在「我的世界」中继续。'),binRows)
 const form=element('form','accountForm'),field=element('label','accountField'),input=element('input')
 form.id='titleForm'
 input.id='worldTitle'
 input.autocomplete='off'
 input.placeholder='留空使用默认名称'
 field.append(element('span','','世界名'),input,element('small','','最多 36 个字符，留空可恢复默认名称。'))
 const notice=element('div','authError')
 notice.setAttribute('role','status')
 notice.id='worldNotice'
 const save=button('saveTitle','保存名称',null,'authPrimary')
 save.type='submit'
 const trash=button('trashWorld','移入回收站',()=>promptDelete(true),'accountAction')
 const warning=element('p','authHint')
 const confirm=button('confirmTrash','确认移入回收站',()=>write('trash'),'authPrimary danger')
 const back=button('cancelTrash','取消',()=>promptDelete(false),'accountLink')
 form.append(field,save,trash)
 dialog.append(form,warning,notice,confirm,back)
 let editing,render=0
 function promptDelete(on){
   form.hidden=on
   warning.hidden=confirm.hidden=back.hidden=!on
   warning.textContent=on?'将「'+editing.label+'」移入回收站？所有设备都将停止显示这个世界，到期前可以恢复。':''
   notice.textContent=''
   if(on)back.focus()
 }
 function open(item){
   editing={...item}
   input.value=item.title||''
   save.textContent='保存名称'
   promptDelete(false)
   for(const b of dialog.querySelectorAll('button,input'))b.disabled=false
   dialog.showModal()
   input.select()
 }
 function close(){
   editing=undefined
   notice.textContent=warning.textContent=input.value=''
 }
 dialog.onclose=()=>{if(!dialog.open)close()}
 dialog.oncancel=e=>{if(save.disabled)e.preventDefault()}
 form.onsubmit=e=>{e.preventDefault();if(!form.hidden)write('rename')}
 async function write(type){
   if(save.disabled||!editing)return
   const item=editing,current=session()
   const live=()=>session()===current&&editing===item&&dialog.open
   const {id,rev,meta_rev}=item
   const controls=dialog.querySelectorAll('button,input')
   for(const b of controls)b.disabled=true
   notice.textContent=''
   try{
     const result=await api({type,id,meta_rev,...type==='rename'?{title:input.value}:{rev}})
     if(!live())return
     dialog.close()
     if(type==='trash')unavailable(id,'已移入回收站。',result.seq)
     else changed(result.item,result.seq)
   }catch(e){
     if(!live())return
     if(e.status===404){
       dialog.close()
       unavailable(id)
     }else if(e.status===409&&type==='rename'){
       try{
         const {items,seq}=await api({type:'worlds'})
         if(!live())return
         const latest=items.find(w=>w.id===id)
         if(!latest){dialog.close();unavailable(id);return}
         changed(latest,seq)
         notice.textContent='当前名称为「'+latest.label+'」。已保留你的输入，请核对后再保存。'
         save.textContent='确认更改名称'
         // Do not adopt a newer game revision for a subsequent deletion.
         item.meta_rev=latest.meta_rev
         item.label=latest.label
       }catch{
         if(live())notice.textContent='无法核对当前名称，请检查连接后重试。'
       }
     }else if(e.status===409){
       notice.textContent='世界已更新或正在推演。请先关闭此页，核对最新进度。'
       refresh()
     }else notice.textContent=e.status?e.message:'未能确认操作结果，请重新打开目录核对。'
   }finally{
     if(live())for(const b of controls)b.disabled=false
   }
 }
 // Each dialog owns its last displayed version and a read generation. A
 // newer server sequence supersedes older reads, never an in-flight write.
 let known=-1
 const drawer=$('#drawer'),tree=$('#tree')
 function watch(dialog,container,type,paint){
   let view
   const retry=()=>load(true)
   function begin(){
     view={seq:-1,session:session(),serial:0}
     container.replaceChildren(element('p','note',type==='worlds'?'正在读取世界…':'正在读取回收站…'))
     load()
   }
   function clear(){view=null}
   dialog.addEventListener('close',()=>{if(!dialog.open)clear()})
   async function load(force=false){
     const current=view
     if(!dialog.open||!current||current.session!==session())return
     if(!force&&(current.pending>=known||!current.failed&&current.seq>=known&&current.seq>=0))return
     const serial=++current.serial,minimum=known
     current.pending=minimum
     const live=()=>view===current&&current.serial===serial&&dialog.open&&session()===current.session
     try{
       const {seq,items}=await api({type})
       if(!live())return
       if(!Number.isSafeInteger(seq)||seq<known||!Array.isArray(items))throw Error()
       const newer=seq>known
       known=seq
       const first=current.seq<0,scroll=container.scrollTop
       const focused=container.contains(document.activeElement)?document.activeElement:null
       paint(items,seq)
       if(focused&&!focused.isConnected){
         const replacement=focused.dataset.world&&container.querySelector('.'+focused.classList[0]+'[data-world="'+CSS.escape(focused.dataset.world)+'"]')
         const fallback=type==='worlds'?$('#create'):$('#closeBin')
         const next=replacement||fallback
         next.focus({preventScroll:true})
       }
       if(first&&type==='worlds')container.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'})
       else container.scrollTop=scroll
       current.seq=seq
       current.failed=false
       if(newer)(type==='worlds'?deleted:active).load()
     }catch{
       if(!live())return
       current.failed=true
       container.replaceChildren(button('','读取失败，点此重试',retry,'accountLink'))
     }finally{if(live())current.pending=undefined}
   }
   return {begin,load,clear}
 }
 const active=watch(drawer,tree,'worlds',(items,seq)=>{
   const ids=new Set(items.map(w=>w.id))
   for(const row of binRows.querySelectorAll('.trashItem'))if(ids.has(row.dataset.world))row.remove()
   renderList(items,seq)
 })
 const deleted=watch(bin,binRows,'trashList',renderBin)
 function update(seq,force=false){
   if(Number.isSafeInteger(seq))known=Math.max(known,seq)
   active.load(force)
   deleted.load(force)
 }
 let restoring=new Set()
 function renderBin(items,seq){
   const ids=new Set(items.map(w=>w.id))
   sawTrash(ids,seq)
   for(const row of tree.querySelectorAll('.folder'))if(ids.has(row.dataset.world))row.closest('.worldLine').parentNode.remove()
   const old=new Map([...binRows.querySelectorAll('.trashItem')].map(row=>[row.dataset.world,row]))
   // Reuse the node when possible so other rows changing does not steal focus.
   let next=binRows.firstElementChild
   for(const item of items){
     const row=old.get(item.id)||element('div','trashItem')
     if(!row.childElementCount){
       row.dataset.world=item.id
       const info=element('div'),restore=button('','恢复',null,'untrash')
       restore.dataset.world=item.id
       info.append(element('strong'),element('small'))
       row.append(info,restore)
     }
     row.querySelector('strong').textContent=item.label
     const note=row.querySelector('small'),restore=row.querySelector('button')
     const deadline=performance.now()+item.remainingMs
     note.textContent=remaining(item.remainingMs)
     restore.disabled=restoring.has(item.id)||item.remainingMs<=0
     restore.onclick=()=>restoreWorld(item,deadline,restore,note)
     if(row!==next)binRows.insertBefore(row,next)
     next=row.nextElementSibling
   }
   while(next){const rest=next.nextElementSibling;next.remove();next=rest}
   if(!items.length)binRows.append(element('p','authHint','回收站为空'))
 }
 async function restoreWorld(item,deadline,control,note){
   const {id,meta_rev}=item,epoch=render,login=session(),pending=restoring
   const live=()=>bin.open&&render===epoch&&session()===login
   if(control.disabled||pending.has(id)||!live())return
   control.disabled=true
   if(performance.now()>=deadline){
     note.textContent='已过期'
     deleted.load(true)
     return
   }
   pending.add(id)
   try{
     const result=await api({type:'untrash',id,meta_rev})
     if(!live())return
     pending.delete(id)
     if(result.seq>=known){
       control.closest('.trashItem')?.remove()
       changed(result.item,result.seq)
     }else update(known,true)
   }catch(e){
     if(!live())return
     pending.delete(id)
     if(e.status===404||e.status===409){
       note.textContent='已过期或已恢复，正在核对…'
       update(known,true)
     }else{
       note.textContent='恢复未确认，请重试。'
       control.disabled=false
       refresh()
     }
   }
 }
 function recycle(){
   if(bin.open)return
   render++
   restoring=new Set()
   bin.showModal()
   deleted.begin()
 }
 bin.onclose=()=>{if(!bin.open){render++;binRows.replaceChildren()}}
 const binButton=button('trashList','回收站',recycle)
 binButton.append(icon('chevron'))
 $('#drawer .bottom').prepend(binButton)
 function wrap(item,row){
   const line=element('div','worldLine')
   const edit=button('','',()=>open(item),'editWorld')
   edit.setAttribute('aria-label','管理世界「'+item.label+'」')
   edit.dataset.world=item.id
   edit.append(icon('more'))
   line.append(row,edit)
   return line
 }
 return {open,wrap,update,openList:active.begin,clear(){
   render++
   known=-1
   active.clear()
   deleted.clear()
   restoring.clear()
   binRows.replaceChildren()
   close()
 }}
}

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
export function management({api,session,changed,unavailable,refresh}){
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
     if(type==='trash')unavailable(id,'已移入回收站。')
     else changed(result.item)
   }catch(e){
     if(!live())return
     if(e.status===404){
       dialog.close()
       unavailable(id)
     }else if(e.status===409&&type==='rename'){
       try{
         const {items}=await api({type:'worlds'})
         if(!live())return
         const latest=items.find(w=>w.id===id)
         if(!latest){dialog.close();unavailable(id);return}
         changed(latest)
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
 async function recycle(){
   if(!bin.open)bin.showModal()
   const seq=++render
   const live=()=>bin.open&&render===seq
   binRows.replaceChildren(element('p','authHint','正在读取回收站…'))
   try{
     const {items}=await api({type:'trashList'})
     if(!live())return
     binRows.replaceChildren()
     if(!items.length)binRows.append(element('p','authHint','回收站为空'))
     for(const item of items){
       const row=element('div','trashItem'),info=element('div')
       row.dataset.world=item.id
       const note=element('small','',remaining(item.remainingMs))
       info.append(element('strong','',item.label),note)
       const restore=button('','恢复',async()=>{
         restore.disabled=true
         try{
           const result=await api({type:'untrash',id:item.id,meta_rev:item.meta_rev})
           if(!live())return
           changed(result.item)
           row.remove()
           if(!binRows.childElementCount)binRows.append(element('p','authHint','回收站为空'))
         }catch(e){
           if(!live())return
           note.textContent=e.status===404||e.status===409?'已过期或已恢复，请核对目录。':'恢复未确认，请重试。'
           restore.disabled=e.status===404||e.status===409
         }
       },'untrash')
       restore.disabled=item.remainingMs<=0
       row.append(info,restore)
       binRows.append(row)
     }
   }catch{
     if(live())binRows.replaceChildren(button('','读取失败，点此重试',recycle,'accountLink'))
   }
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
 return {open,wrap,clear(){render++;binRows.replaceChildren();close()}}
}

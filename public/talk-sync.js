// The cursor belongs to an intact, in-memory transcript. A scroll position,
// drawer preview or session marker cannot attest to any prior turns.
export const phases={director:'正在准备你的世界…',open:'正在生成开场…',compress:'正在整理之前的对话…',chat:'正在推演…'}
const integer=n=>Number.isSafeInteger(n)&&n>=0
const rows=(list,from,end)=>Array.isArray(list)&&list.length===end-from&&
 list.every((v,i)=>v?.turn===from+i+1&&typeof v.player==='string'&&typeof v.reply==='string')
export function cursor(body,world,job){
 if(!body.id||body.id!==world?.id||!integer(world.rev)||!rows(world.turns,0,world.rev))return
 if(body.type==='chat'&&body.rev===world.rev)return world.rev
 if(body.type==='restore'&&(!body.ticket||job?.ticket===body.ticket&&typeof (job.action??job.brief)==='string'))return world.rev
}
export class Inconsistent extends Error {}
function requireView(ok){if(!ok)throw new Inconsistent()}
export function mergeView(data,body,world,after,job){
 requireView(data?.simVersion===24&&integer(data.rev)&&(!body.id||data.id===body.id))
 if(data.id&&data.id===world?.id)requireView(data.rev>=world.rev)
 requireView(typeof data.id==='string'&&data.id||!data.id&&!body.id&&!body.ticket&&body.type==='restore'&&!data.rev)
 const delta=after!==undefined
 if(delta){
   requireView(data.mode==='delta'&&data.fromRev===after&&world?.id===data.id&&world.rev===after&&
     data.rev>=after&&rows(data.turns,after,data.rev))
 }else requireView(data.mode===undefined&&rows(data.turns,0,data.rev))
 const {mode,fromRev,...view}=data
 if(delta)view.turns=world.turns.concat(data.turns)
 const p=view.pending
 if(p){
   requireView(typeof p.ticket==='string'&&['busy','failed'].includes(p.state))
   if(Object.hasOwn(p,'worldMode'))requireView(view.rev===0&&['explore','create'].includes(p.worldMode))
   if(p.ticket===job?.ticket)requireView(p.worldMode===job.worldMode)
   if(delta&&p.ticket===world.pending?.ticket)requireView(p.worldMode===world.pending.worldMode)
   if(p.input===undefined){
     requireView(delta&&p.state==='busy'&&body.type==='restore'&&body.ticket===p.ticket&&job?.ticket===p.ticket)
     view.pending={...p,input:job.action??job.brief}
   }
   requireView(typeof view.pending.input==='string')
   if(p.ticket===job?.ticket)requireView(view.pending.input===(job.action??job.brief)&&view.rev===(job.rev??0))
 }
 if(Object.hasOwn(view,'superseded')){
   const old=view.superseded
   requireView(body.type==='restore'&&body.id&&body.ticket&&old?.ticket===body.ticket&&
     integer(old.base)&&old.base>=1&&old.base<view.rev&&!view.saved&&p?.ticket!==old.ticket)
   if(job)requireView(job.type==='chat'&&job.id===view.id&&job.ticket===old.ticket&&job.rev===old.base)
   const input=old.input===undefined&&delta?job?.action:old.input
   requireView(typeof input==='string'&&input.trim()&&(!job||input===job.action))
   view.superseded={ticket:old.ticket,base:old.base,input}
 }else if(body.type==='restore'&&body.ticket){
   // A failed receipt can be superseded by a different tab. Accept the
   // newer transcript without treating that receipt as saved.
   const advanced=job?.id===view.id&&body.ticket===job.ticket&&view.rev>job.rev
   requireView(view.saved===true?p?.ticket!==body.ticket:p?.ticket===body.ticket||p?.state==='busy'||advanced)
 }
 const sent=body.type==='chat'||body.type==='begin'?body:view.saved&&body.ticket===job?.ticket?job:null
 if(sent)requireView(view.turns[sent.rev??0]?.player===(sent.brief??sent.action))
 return view
}

function frame(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error()
 const keys=Object.keys(value)
 if(Object.hasOwn(phases,value.phase)){
   const timed=integer(value.elapsedMs)&&(integer(value.quietMs)||value.quietMs===null)
   if(keys.length===1||timed&&keys.length===3)return 'phase'
 }else if(keys.length===1&&value.result&&typeof value.result==='object')return 'end'
 else if(keys.length===2&&typeof value.error==='string'&&Number.isInteger(value.status)&&value.status>=400&&value.status<600)return 'end'
 throw Error()
}
async function stream(body,onPhase){
 const reader=body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true})
 let pending='',terminal
 function accept(line){
   if(!line.trim())return
   if(terminal)throw Error()
   const value=JSON.parse(line)
   if(frame(value)==='phase')onPhase(value)
   else terminal=value
 }
 try{
   for(;;){
     const {done,value}=await reader.read()
     pending+=decoder.decode(value,{stream:!done})
     const lines=pending.split('\n')
     pending=lines.pop()
     for(const line of lines)accept(line)
     if(done)break
   }
   accept(pending)
   if(!terminal)throw Error()
   return terminal
 }catch{
   reader.cancel().catch(()=>{})
   throw Error('未能确认发送结果。')
 }finally{reader.releaseLock()}
}
export async function responseData(r,onPhase,fallback='本机服务未能完成回复。'){
 const streaming=r.headers.get('content-type')?.split(';')[0]==='application/x-ndjson'
 const data=streaming?await stream(r.body,onPhase):await r.json()
 if(!r.ok||data.error)throw Object.assign(Error(data.error||fallback),{status:data.status||r.status})
 return data.result??data
}

// The model chooses outcomes. This module validates and applies facts in
// chronological order. Only already effective clauses can generate charges.
import {quantityMinutes,timeText} from './time.mjs'
import {active,addBasis,allowed,available,audience,byId,checkTerm,ensure,entity,ME,ENV,MONTH,numeric,perception,
 register,remember,safeId,seen,unused,valueOf} from './world-state.mjs'

function subject(s,id){
 const n=entity(s,id)
 return active(n)&&['人物','组织'].includes(n.kind)
}
function observation(s,e){
 audience(s,e)
 ensure(!['传闻','认知'].includes(e.scope)||['新增','变更','行动','回忆'].includes(e.op),'knowledge')
 ensure(e.actor===ME||e.actor===ENV||subject(s,e.actor)||e.op==='回忆'&&entity(s,e.actor),'actor')
 for(const key of e.uses){
   const [id,turn,...extra]=key.split('@')
   const n=e.actor===ENV?entity(s,id):perception(s,id,e.actor)
   ensure(n&&!extra.length&&(turn===undefined?n===entity(s,id):String(n.turn)===turn),'knowledge')
   if(seen(e)&&e.op!=='通知'&&e.op!=='回忆')ensure(perception(s,id)===n,'knowledge')
 }
}
function evidence(s,e){
 const n=entity(s,e.ref)
 ensure(active(n)&&n.kind==='依据'&&n.link===e.target&&e.uses.includes(n.id)&&
   (e.actor===ENV||seen(n,e.actor)),'basis')
}
const meta=(e,turn)=>({turn,at:e.at,reason:e.reason,cause:e.id})
const scope=e=>({scope:e.scope,known:e.known})
function fact(s,e,turn,decision){
 const {op,target,value,actor}=e
 const n=entity(s,target),src=meta(e,turn)
 if(['身份','位置'].includes(op)){
   ensure(target===ME&&seen(e)&&(decision||actor!==ME),'authority')
   if(op==='身份'){
     ensure(s.role!==value,'conflict')
     s.epoch++
     s.role=value
   }else s.place=value
   return {name:op,value}
 }
 if(op==='设立'){
   const b=e.basis
   const account=entity(s,b.target)
   ensure(decision&&b.kind!=='他方'&&active(account)&&seen(account),'authority')
   addBasis(s,b,turn,e.at)
   return {id:b.id,name:b.name,value:b.kind}
 }
 if(op==='新增'||op==='登记'){
   const added=e.item||e.account
   audience(s,added)
   ensure(added.scope===e.scope&&(e.scope==='公开'||added.known.length===e.known.length&&added.known.every(id=>e.known.includes(id))),'knowledge')
   if(added.link)ensure(entity(s,added.link)||byId(s.terms,added.link),'reference')
   if(added.owner!==ME&&added.owner!==ENV)ensure(subject(s,added.owner),'owner')
   if(added.kind==='协议')ensure(decision,'authority')
   return register(s,added,src)
 }
 if(op==='行动'||op==='回忆'){
   ensure(target===ME||target===ENV||n,'reference')
   if(op==='行动'){
     ensure(target===actor&&(actor!==ME||decision),'authority')
     ensure(!n||active(n),'actor')
   }
   if(n&&seen(e))ensure(perception(s,target),'knowledge')
   return {name:n?.name||target,value}
 }
 ensure(n,'reference')
 // Metadata edits must not double as disclosures. A later notification
 // can expand the audience without rewriting earlier observations.
 if(['改名','分组','含义','单位','归档'].includes(op)){
   ensure(e.scope===n.scope&&(n.scope==='公开'||n.known.length===e.known.length&&n.known.every(w=>e.known.includes(w))),'knowledge')
 }
 const write=fields=>remember(s,{...n,...scope(e),...fields},src)
 if(op==='通知'){
   ensure(actor!==ENV&&seen(n,actor)&&!['传闻','认知'].includes(n.scope),'knowledge')
   return write({known:[...new Set([...n.known,...e.known])]})
 }
 if(op==='回归'){
   ensure(!n.valid&&!n.archived,'actor')
   evidence(s,e)
   return write({valid:true,value:'已回归'})
 }
 ensure(active(n),'reference')
 if(op==='授权'||op==='撤权'){
   ensure(n.kind==='资源'&&actor===n.owner&&subject(s,actor)&&seen(e),'authority')
   if(op==='撤权')return write({access:'只读'})
   const p=byId(s.permits,e.ref)
   ensure(p&&p.target===target&&p.role===s.role&&p.issuer===actor&&!p.consumed,'authority')
   p.consumed=true
   return write({access:'职权',epoch:s.epoch,role:s.role,limit:p.limit,uses:p.uses})
 }
 if(op==='失效'){
   ensure(!numeric(n),'authority')
   return write({valid:false,value:n.kind==='人物'?'已故':n.kind==='组织'?'已解散':'已失效'})
 }
 if(op==='归档'){
   ensure(!n.archived,'duplicate')
   return write({archived:true})
 }
 if(op==='改名'){
   ensure(!s.nodes.some(x=>x.name===value||x.aliases.includes(value)),'duplicate')
   return write({name:value,aliases:[...n.aliases,n.name]})
 }
 if(op==='分组')return write({group:value})
 if(op==='含义')return write({meaning:value})
 if(op==='单位'){
   ensure(numeric(n)&&value.length<=12&&n.amount===0&&!s.terms.some(t=>t.target===n.id&&t.next!=null),'unit')
   return write({unit:value})
 }
 ensure(['变更','更正'].includes(op)&&!numeric(n),'reference')
 if(op==='更正')evidence(s,e)
 if(['传闻','认知'].includes(n.scope)&&op!=='更正')ensure(n.scope===e.scope,'knowledge')
 if(['传闻','认知'].includes(e.scope))ensure(n.kind==='事实'&&n.scope===e.scope,'knowledge')
 return write({value})
}

const ended=t=>['完成','解除'].includes(t.status)
const running=t=>t.status==='进行中'
function terms(s,e,turn,decision){
 const {op,term,at}=e,id=term?.id||e.target
 const old=byId(s.terms,id)
 ensure(seen(e)&&!['传闻','认知'].includes(e.scope),'knowledge')
 if(op==='约定'){
   ensure(decision&&!s.terms.some(t=>!ended(t)&&t.name===term.name),'authority')
   unused(s,id)
   s.terms.push({...checkTerm(s,term,at),turn})
 }else{
   ensure(old&&!ended(old),'term')
   // A financial term closes on posting or an explicit release. A generic
   // progress report cannot settle it, defer it, or add a new liability.
   ensure(!old.delta||op!=='完成','term')
   if(!decision){
     const progress=!old.delta&&['完成','受阻'].includes(op)
     ensure(e.actor!==ME&&op!=='改约'&&(old.party===e.actor||progress),'authority')
     if(!progress)evidence(s,e)
   }
   old.turn=turn
   if(op==='改约'){
     ensure(running(old)&&old.party===term.party,'term')
     Object.assign(old,checkTerm(s,term,at))
   }else if(op==='豁免'){
     ensure(running(old)&&old.next!=null,'term')
     advance(old,old.next)
   }else if(op==='恢复'){
     ensure(['暂停','受阻'].includes(old.status),'term')
     if(old.next!=null)old.next+=at-old.paused
     old.status='进行中'
   }else if(op==='暂停'||op==='受阻'){
     ensure(running(old),'term')
     old.status=op
     old.paused=at
   }else{
     old.status=op
     old.end=at
     old.next=null
   }
 }
 const t=byId(s.terms,id)
 return {id,name:t.name,value:op}
}
function advance(t,at){
 if(t.intervalMinutes)t.next+=t.intervalMinutes
 else Object.assign(t,{status:'完成',end:at,next:null})
}

function flow(s,e,decision){
 const n=entity(s,e.target)
 ensure(active(n)&&numeric(n)&&e.delta,'basis')
 ensure(n.unit===e.unit,'unit')
 ensure(seen(n)===seen(e)&&!['认知','传闻'].includes(e.scope),'knowledge')
 if(decision){
   allowed(s,n,e.purpose)
   ensure(e.delta<0,'authority')
   return
 }
 const b=byId(s.bases,e.ref)
 ensure(b&&b.actor===e.actor&&b.target===e.target&&b.purpose===e.purpose,'basis')
 ensure((b.kind==='流入')===(e.delta>0),'basis')
 if(b.kind!=='他方'&&n.kind==='资源')allowed(s,n,b.purpose)
 const month=Math.floor(e.at/MONTH)
 if(b.month!==month)Object.assign(b,{month,used:0})
 b.used+=Math.abs(e.delta)
 ensure(b.used<=b.limit,'authority')
 // An existing basis cannot be renamed into a new purchase or contract.
 ensure(e.reason===b.name,'basis')
}
function applyFlows(s,entries,turn,changes){
 // All outflows see the same opening balance. No credit in this batch
 // finances a concurrent debit. A rejected group leaves no partial result.
 for(const [id,rows] of Map.groupBy(entries,x=>x.target)){
   const n=entity(s,id),at=rows[0].at,month=Math.floor(at/MONTH)
   const use=rows.reduce((total,r)=>total-Math.min(r.delta,0),0)
   const amount=rows.reduce((a,r)=>a+r.delta,n.amount)
   if(n.kind==='资源'){
     const cap=n.access==='只读'?n.amount-n.floor:available(s,n,at)
     ensure(use<=cap&&amount>=0,'overdraft')
   }
   ensure(Number.isSafeInteger(amount),'overdraft')
   const spent=(n.month===month?n.spent:0)+use
   remember(s,{...n,amount,month,spent},{turn,at,reason:rows.map(e=>e.reason).join('、')})
   if(!seen(n))continue
   if(!changes.has(id))changes.set(id,{id,name:n.name,before:n.amount,unit:n.unit,items:[]})
   const c=changes.get(id)
   c.after=amount
   for(const r of rows)c.items.push({at,delta:r.delta,reason:r.reason})
 }
}

function matches(s,watch,batch){
 if(!watch)return false
 const {kind,target,value}=watch,n=entity(s,target)
 if(kind==='至少'||kind==='至多'){
   ensure(numeric(n)&&seen(n),'condition')
   return kind==='至少'?n.amount>=value:n.amount<=value
 }
 if(kind==='行动')ensure(target===ME||target===ENV||perception(s,target),'condition')
 else ensure(byId(s.terms,target),'condition')
 return batch.some(e=>seen(e)&&e.target===target&&e.op===kind)
}

export function settleWorld(before,r,turn,window,minutes,used){
 const s=structuredClone(before),start=s.elapsed
 const changes=new Map(),facts=[],log=[],watch=r.until[0],review=[]
 const pending=r.events.map(e=>({...e,at:start+quantityMinutes(e.after)}))
 ensure(pending.every(e=>e.at<=start+window),'schedule')
 pending.sort((a,b)=>a.at-b.at||a.id.localeCompare(b.id))
 let end=start+minutes,met=matches(s,watch,[])
 if(met)end=start
 while(!met){
   const nextDue=s.terms.filter(t=>running(t)&&t.next!==null)
   const at=Math.min(pending[0]?.at??Infinity,...nextDue.map(t=>t.next))
   if(at>end)break
   ensure(at>=start&&log.length<4096,'schedule')
   const group=[],entries=[],writes=new Set(),once=new Set()
   while(pending[0]?.at===at)group.push(pending.shift())
   const due=nextDue.filter(t=>t.next===at)
   const lock=key=>{ensure(!writes.has(key),'conflict');writes.add(key)}
   for(const e of group){
     observation(s,e)
     ensure(safeId(e.id)&&!used.has(e.id),'duplicate')
     used.add(e.id)
     const decision=byId(r.decisions||[],e.ref)
     if(decision)ensure(e.actor===ME&&seen(e),'authority')
     if(e.op==='到期'){
       ensure(due.some(t=>t.id===e.target),'term')
       continue
     }
     if(e.op==='增减'){
       const key=JSON.stringify([e.actor,e.ref,e.target,e.delta,e.purpose])
       ensure(!once.has(key),'duplicate')
       once.add(key)
       flow(s,e,decision)
       entries.push(e)
     }else if(!['行动','回忆'].includes(e.op)){
       lock(['身份','位置'].includes(e.op)?e.op:e.target||e.term?.id||e.item?.id||e.account?.id||e.basis?.id)
     }
   }
   for(const t of due){
     lock(t.id)
     const n=entity(s,t.target)
     ensure(!t.party||subject(s,t.party),'term')
     allowed(s,n,t.purpose)
     ensure(n.unit===t.unit,'unit')
     const item={op:'到期',id:t.id+'@'+at,target:t.id,at,actor:ME,ref:t.id,scope:'公开',known:[],reason:t.name,delta:t.delta,unit:t.unit}
     log.push(item)
     entries.push({...item,target:t.target})
     advance(t,at)
     t.turn=turn
   }
   for(const e of entries)ensure(!writes.has(e.target)&&!writes.has('身份'),'conflict')
   for(const e of group){
     if(e.op==='到期')continue
     ensure(!writes.has(e.actor)||e.op!=='行动','conflict')
     const decision=byId(r.decisions||[],e.ref)
     log.push(e)
     let result
     if(e.op!=='增减'){
       if(['约定','改约','豁免','暂停','恢复','解除','完成','受阻'].includes(e.op))result=terms(s,e,turn,decision)
       else result=fact(s,e,turn,decision)
       if(seen(e)){
         const v={...(result.id?{id:result.id}:{}),name:result.name,op:e.op,at,reason:e.reason,value:valueOf(result),scope:e.scope}
         facts.push(v)
       }
     }
     if(decision&&e.op!=='行动'){
       const name=result?.name||entity(s,e.target).name
       const detail=e.basis?[entity(s,e.basis.target).name,e.basis.kind,'每月上限 '+e.basis.limit+entity(s,e.basis.target).unit,e.basis.purpose].filter(Boolean).join(' · '):
         e.term?[e.term.detail,e.term.delta?e.term.delta+e.term.unit:'',e.term.first,e.term.interval].filter(Boolean).join(' · '):e.purpose
       review.push({name,change:e.delta?e.delta+e.unit:e.op,detail:detail||''})
     }
   }
   applyFlows(s,entries,turn,changes)
   met=matches(s,watch,[...group,...log.filter(e=>e.at===at&&e.op==='到期')])
   if(met)end=at
 }
 // Discard the unelapsed tail. Refuse a reply which already describes
 // discarded details or a commitment introduced only in the future.
 if(pending.length){
   const prose=[r.reply,r.external,...(r.decisions||[]).map(d=>d.result)].join('\n')
   for(const e of pending){
     ensure(!byId(r.decisions||[],e.ref),'afterStop')
     for(const word of [e.value,e.reason,e.item?.name,e.account?.name,e.term?.name]){
       if(word)ensure(!prose.includes(word),'afterStop')
     }
   }
 }
 const stop=met?watch.kind:r.stops[0]?.reason||''
 s.elapsed=end
 s.tick++
 s.cycles++
 const report={minutes:end-start,stop,changes:[...changes.values()],facts,decisions:r.decisions||[],work:[],external:r.external}
 return {s,log,report,review,met}
}

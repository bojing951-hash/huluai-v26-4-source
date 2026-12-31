import {quantityMinutes,timeText} from './time.mjs'
export function ensure(ok,code='contract'){
 if(!ok)throw Object.assign(Error('format'),{point:code})
}

export const ME='本人',ENV='环境',DAY=1440,MONTH=30*DAY
export const byId=(rows,id)=>rows.find(x=>x.id===id)
export const entity=(s,id)=>byId(s.nodes,id)
// Filing a record away changes the panel only. It cannot cancel a contract,
// revoke an issuer or make a party cease to exist.
export const active=n=>n&&n.valid!==false
export const numeric=n=>Number.isSafeInteger(n?.amount)
export const seen=(n,who=ME)=>n.scope==='公开'||n.known.includes(who)
export const perception=(s,id,who=ME)=>{
 const n=entity(s,id)
 if(n&&seen(n,who))return n
 return s.observed.findLast(x=>x.id===id&&seen(x,who))
}
export const valueOf=n=>numeric(n)?n.amount+n.unit:n.value
export const safeId=id=>/^[\p{L}][\p{L}\p{N}_-]{0,39}$/u.test(id)&&![ME,ENV,'time','constructor','prototype'].includes(id)
export function unused(s,id){
 ensure(safeId(id)&&![s.nodes,s.terms,s.permits,s.bases].some(rows=>byId(rows,id)),'duplicate')
}
export function audience(s,n){
 ensure(new Set(n.known).size===n.known.length,'audience')
 for(const who of n.known)ensure(who===ME||['人物','组织'].includes(entity(s,who)?.kind),'audience')
 ensure(n.scope==='公开'||n.known.length,'audience')
}
export function remember(s,n,meta){
 const old=entity(s,n.id)
 // Preserve the last observation even for actors who never learned the change.
 if(old&&!(old.scope===n.scope&&old.known.join()===n.known.join())){
   s.observed=s.observed.filter(x=>x.id!==n.id||!x.known.every(w=>seen(old,w))||x.scope==='公开'&&old.scope!=='公开')
   s.observed.push(old)
 }
 const updated={...n,...meta}
 if(old)s.nodes[s.nodes.indexOf(old)]=updated
 else s.nodes.push(updated)
 return updated
}
export const canUse=(s,n)=>active(n)&&n.kind==='资源'&&(n.access==='自有'&&n.owner===ME||
 n.access==='职权'&&n.epoch===s.epoch&&n.role===s.role&&active(entity(s,n.owner)))
export function available(s,n,at=s.elapsed){
 if(!canUse(s,n))return 0
 const used=n.month===Math.floor(at/MONTH)?n.spent:0
 return Math.max(0,Math.min(n.amount-n.floor,n.limit?n.limit-used:Infinity))
}
export function allowed(s,n,purpose){
 ensure(canUse(s,n)&&(!n.uses.length||n.uses.includes(purpose)),'authority')
}
export function register(s,n,meta,opening=false){
 unused(s,n.id)
 ensure(!s.nodes.some(x=>(x.name===n.name||x.aliases?.includes(n.name)||n.aliases?.includes(x.name))&&
   (x.owner===n.owner||numeric(x)||numeric(n))),'duplicate')
 ensure(n.owner===ME||n.owner===ENV||safeId(n.owner),'owner')
 if(n.scope==='传闻'||n.scope==='认知')ensure(n.kind==='事实','audience')
 if(numeric(n)){
   ensure(n.kind==='指标'||n.amount>=0,'overdraft')
   ensure(n.kind==='资源'||n.access==='只读','authority')
   ensure(n.access!=='自有'||n.owner===ME,'authority')
   ensure(n.access!=='职权'||opening&&n.owner!==ME&&n.limit>0&&n.uses.length,'authority')
   ensure(n.access==='只读'||n.floor<=n.amount&&seen(n),'authority')
   if(!opening)ensure(n.amount===0&&n.access!=='职权','authority')
   n={...n,epoch:s.epoch,role:s.role,spent:0,month:0}
 }
 return remember(s,{...n,meaning:n.name,aliases:n.aliases||[],valid:n.valid!==false},meta)
}
export function checkTerm(s,term,at){
 ensure(!term.party||active(entity(s,term.party)),'term')
 if(!term.delta){
   ensure(!term.target&&!term.unit&&!term.interval,'term')
   return {...term,next:null,intervalMinutes:0,status:'进行中',since:at}
 }
 const n=entity(s,term.target)
 allowed(s,n,term.purpose)
 ensure(n.unit===term.unit,'unit')
 const first=quantityMinutes(term.first),interval=term.interval?quantityMinutes(term.interval):0
 ensure(first>0&&(!term.interval||interval>0),'term')
 return {...term,next:at+first,intervalMinutes:interval,status:'进行中',since:at}
}
export function addBasis(s,b,turn,at){
 unused(s,b.id)
 const n=entity(s,b.target)
 ensure(active(n)&&numeric(n)&&(b.actor===ENV||b.actor===ME||active(entity(s,b.actor))),'basis')
 if(b.kind==='他方')ensure(n.owner!==ME&&n.access==='只读'&&b.actor!==ME,'basis')
 else if(n.kind==='资源')allowed(s,n,b.purpose)
 ensure(!s.bases.some(x=>x.target===b.target&&x.actor===b.actor&&x.name===b.name&&x.kind===b.kind),'duplicate')
 s.bases.push({...b,month:Math.floor(at/MONTH),used:0,turn,since:at})
}
export function foundWorld(profile,board){
 const s={version:23,origin:profile.when,place:profile.place,role:profile.role,elapsed:0,tick:0,
   scope:'',epoch:0,nodes:[],observed:[],terms:[],permits:[],bases:[],remaining:0,cycles:0}
 const meta={turn:0,at:0,reason:'开局'}
 for(const {bases,permits,...n} of board.accounts){
   if(n.kind==='本人自由支配')Object.assign(n,{kind:'资源',owner:ME,access:'自有',scope:'限知',known:[ME],floor:0,limit:0,uses:[]})
   register(s,n,meta,true)
 }
 for(const n of board.items)register(s,n,meta,true)
 for(const n of s.nodes){
   audience(s,n)
   if(n.link)ensure(entity(s,n.link)||byId(board.terms,n.link),'reference')
   if(n.owner!==ME&&n.owner!==ENV&&n.kind!=='指标')ensure(active(entity(s,n.owner)),'owner')
 }
 // Opening sources belong to the enclosing account. Allocate the stable
 // id once and store it in the baseline, just like a confirmed draft id.
 const mandates=board.accounts.flatMap(a=>(a.permits||[]).map(p=>({...p,issuer:a.owner,target:a.id})))
 let index=0
 for(const account of board.accounts)for(const b of account.bases){
   let id
   do{id='source'+(++index)}while(entity(s,id)||byId(board.terms,id)||byId(mandates,id))
   const activity=account.kind==='本人自由支配'?{...b,actor:ENV,purpose:''}:b
   addBasis(s,{...activity,id,target:account.id},0,0)
 }
 for(const p of mandates){
   unused(s,p.id)
   ensure(active(entity(s,p.issuer))&&entity(s,p.target)?.owner===p.issuer&&p.uses.length,'authority')
   s.permits.push({...p})
 }
 for(const term of board.terms){
   unused(s,term.id)
   s.terms.push({...checkTerm(s,term,0),turn:0})
 }
 return s
}
export function publicNode(s,n){
 const {id,name,group,owner,kind,turn,at,reason,meaning,aliases,valid,scope,link}=n
 const row={id,name,group,owner:[ME,ENV].includes(owner)?owner:perception(s,owner)?.name||'未知',
   kind,turn,at,reason,meaning,aliases,valid,scope,link:perception(s,link)?link:'',value:valueOf(n)}
 if(numeric(n)){
   const ok=canUse(s,n)
   Object.assign(row,{amount:n.amount,unit:n.unit,access:ok?n.access:'只读',floor:ok?n.floor:0,
     available:available(s,n),limit:ok?n.limit:0,uses:ok?n.uses:[]})
 }
 return row
}
export const visibleNodes=s=>s.nodes.map(n=>perception(s,n.id)).filter(n=>n&&!n.archived)
export function worldProgress(s){
 const rows=visibleNodes(s).map(n=>publicNode(s,n))
 const accounts=rows.filter(numeric)
 const work=s.terms.map(t=>({id:t.id,name:t.name,status:t.status,detail:t.detail,turn:t.turn,
   due:t.next==null||t.status!=='进行中'?'':timeText(t.next),amount:t.delta?t.delta+t.unit:'',
   elapsed:s.elapsed-t.since,days:0,change:0}))
 return {role:s.role,place:s.place,origin:s.origin,elapsed:s.elapsed,tick:s.tick,accounts,
   assets:rows.map(({id,name,value})=>({id,name,value})),relationships:[],factions:[],
   board:{scope:s.scope,cycles:s.cycles,remaining:s.remaining,ongoing:work.filter(t=>!['解除','完成'].includes(t.status)),
     results:work.filter(t=>['解除','完成'].includes(t.status)).map(t=>({...t,at:byId(s.terms,t.id).end}))}}
}
// Log immutable resulting records, not a prediction. Branches apply this patch
// to their own prefix, including the actors' then-current observations.
export function patch(before,after){
 const delta={}
 for(const [key,value] of Object.entries(after)){
   if(JSON.stringify(before[key])===JSON.stringify(value))continue
   delta[key]=key==='nodes'?value.filter(n=>JSON.stringify(entity(before,n.id))!==JSON.stringify(n)):value
 }
 return delta
}
export function restore(s,delta){
 const {nodes=[],...rest}=delta
 const result={...s,...rest,nodes:s.nodes.slice()}
 for(const n of nodes){
   const i=result.nodes.findIndex(x=>x.id===n.id)
   if(i<0)result.nodes.push(n)
   else result.nodes[i]=n
 }
 return result
}

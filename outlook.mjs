// Rebuild from the visible prefix, never from an organization's plans or
// the final state of another branch. Values always come from the live ledger.
import {visibleNodes,publicNode,numeric} from './world-state.mjs'
function dynamic(s){
 const groups=new Map()
 for(const n of visibleNodes(s.runtime)){
   const row=publicNode(s.runtime,n)
   if(numeric(n)){
     const changes=s.turns.flatMap(t=>t.report?.changes||[]).filter(c=>c.id===n.id&&c.unit===n.unit)
     const points=changes.length?[changes[0].before,...changes.map(c=>c.after)]:[n.amount]
     Object.assign(row,{points:points.slice(-24),change:n.amount-(points.at(-2)??n.amount),sinceOpening:n.amount-points[0]})
   }
   if(!groups.has(n.group))groups.set(n.group,{name:n.group,rows:[]})
   groups.get(n.group).rows.push(row)
 }
 return [...groups.values()]
}
export function outlook(s){
 if(s.simVersion===23)return dynamic(s)
 const state=s.runtime
 const groups=s.turns.findLast(t=>t.panels?.length)?.panels||s.turns[0]?.baseline?.panels||[]
 const accounts=new Map(state.assets.filter(a=>Number.isSafeInteger(a.amount)).map(a=>[a.name,a]))
 const series=new Map()
 for(const [turn,t] of s.turns.entries()){
   for(const c of t.report?.changes||[]){
     if(!accounts.has(c.name))continue
     if(!series.has(c.name))series.set(c.name,[{at:0,turn:0,value:c.before}])
     const points=series.get(c.name)
     points.push({at:t.at,turn,value:c.after,reason:c.items.map(x=>x.reason).join('、')})
   }
 }
 const fields=new Map()
 for(const a of accounts.values()){
   const points=series.get(a.name)||[{turn:0,at:0,value:a.amount}]
   const last=points.at(-1)
   const previous=points.at(-2)
   fields.set(a.name,{name:a.name,value:a.value,kind:a.kind,unit:a.unit,sinceOpening:a.amount-points[0].value,
     change:previous?a.amount-previous.value:0,reason:last.reason,turn:last.turn,at:last.at,
     points:points.slice(-24).map(p=>p.value)})
 }
 const known=[...state.relationships,...state.abilities,...state.facts,...state.world,...state.obligations]
 for(const item of known)if(!fields.has(item.name))fields.set(item.name,{name:item.name,value:item.value})
 const result=[]
 const add=(name,names)=>{
   const rows=[]
   for(const key of names){
     if(!fields.has(key))continue
     rows.push(fields.get(key))
     fields.delete(key)
   }
   if(rows.length)result.push({name,rows})
 }
 for(const group of groups)add(group.name,group.fields)
 add('可见资源',[...accounts.values()].filter(a=>a.kind!=='指标').map(a=>a.name))
 add('世界指标',accounts.keys())
 add('能力',state.abilities.map(a=>a.name))
 return result
}

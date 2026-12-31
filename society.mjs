// The opening establishes rights once. An order can exercise them but cannot
// supply new grants, replace the private faction books or set another clock.
import {configure,replenish,decisionsAt} from './organizations.mjs'
const DAY=1440
const MONTH=30*DAY
const ensure=ok=>{if(!ok)throw Error('format')}
const valid=n=>Number.isSafeInteger(n)&&Math.abs(n)<=1e12
export class RuleError extends Error {}
function deny(text){throw new RuleError(text)}
const grant=(state,name)=>state.society.rights.find(a=>a.name===name)
const balance=(state,name)=>state.assets.find(a=>a.name===name)

export function constitute(state,initial){
 if(!initial.factions)return
 const notices=[]
 const rights=initial.accounts.map(({name,kind,owner,access,floor,limit,uses,amount})=>{
   ensure(kind==='指标'||amount>=0)
   uses=[...new Set(uses)]
   if(kind==='指标'){access='只读';floor=0;limit=0}
   if(access==='自有'&&owner!=='本人'||access==='职权'&&(owner==='本人'||!limit||!uses.length)
     ||access!=='只读'&&floor>balance(state,name).amount){
     access='只读'
     notices.push(name+'的授权条件不完整，当前只能查看。')
   }
   if(access==='只读'){limit=0;uses=[]}
   return {name,owner,access,floor,limit,uses,role:access==='职权'?state.role:'',month:0,spent:0}
 })
 const metric=name=>rights.some(r=>r.name===name&&balance(state,name)?.kind==='指标')
 if(initial.pools){
   state.society={rights,...configure(state,initial,metric,notices)}
   if(notices.length)state.board.notices=notices
   return
 }
 const factions=[]
 for(const f of initial.factions){
   if(!f.delta||!metric(f.output)||f.input&&!metric(f.input)){
     notices.push(f.name+'缺少可核对的指标，未启用自动结算。')
     continue
   }
   factions.push({...f,next:f.everyDays*DAY,count:0,at:0,status:'尚无公开行动'})
 }
 if(notices.length)state.board.notices=notices
 state.society={rights,factions}
}
export function revoke(state){
 for(const r of state.society.rights)if(r.access==='职权')r.revoked=true
 state.board.scope='身份已改变，原职权已失效。既有安排继续按原约执行，可用资源以账目为准。'
}
function available(r,amount,at){
 const used=Math.floor(at/MONTH)===r.month?r.spent:0
 return Math.max(0,Math.min(amount-r.floor,r.limit?r.limit-used:Infinity))
}
function permitted(state,r){
 return r&&!r.revoked&&(r.access==='自有'||r.access==='职权'&&r.role===state.role)
}
function checkRight(state,name,purpose){
 const r=grant(state,name)
 if(!r)deny('缺少这项资源的归属与授权，无法动用。')
 if(!permitted(state,r))deny(name+'归'+r.owner+'，当前身份无权调度。')
 if(r.uses.length&&!r.uses.includes(purpose))deny(name+'的授权用途仅限'+r.uses.join('、')+'。')
 return r
}
export function publicSociety(state){
 if(!state.society)return {}
 return {
   accounts:state.society.rights.map(r=>{
     const {name,owner,access,floor,limit,uses}=r
     const a=balance(state,name)
     const ok=permitted(state,r)
     return {name,owner,access:ok?access:'只读',floor,limit,uses:ok?uses:[],
       kind:a.kind,unit:a.unit,value:a.value,amount:a.amount,
       available:ok?available(r,a.amount,state.elapsed):0}
   }),
   factions:state.society.factions.map(({name,count,at,status,last,history})=>({name,count,at,status,last,...(history?.length?{history}:{})}))
 }
}

// A scheduled debit draws on its original mandate. A change of office blocks
// new decisions, not payments a previous officeholder already committed to.
export function debit(state,name,cost,at,scheduled){
 if(!state.society)return true
 const r=grant(state,name)
 const amount=balance(state,name).amount
 if(!r||cost>available(r,amount,at)){
   if(scheduled)return false
   if(!r)deny('账目尚未登记归属。')
   deny(name+'当前可用 '+available(r,amount,at)+balance(state,name).unit+'，支出超过余额、保留额或本月额度。')
 }
 const month=Math.floor(at/MONTH)
 if(month!==r.month){r.month=month;r.spent=0}
 r.spent+=cost
 return true
}

export function validateOrder(state,order){
 for(const m of order.moves){
   const a=balance(state,m.name)
   if(a?.kind==='指标')deny('指标由实际进展和各方行动改变，不能直接划拨。')
   checkRight(state,m.name,m.purpose)
 }
 const revised=(order.revise||[]).map(change=>{
   const job=state.board.ongoing.find(j=>j.name===change.name)
   if(!job||!job.mandate&&!job.personal)deny('这项事务并非由当前身份管理。')
   return {...job,...change}
 })
 for(const w of [...order.start,...revised]){
   if(w.personal){
     ensure(!w.change&&!w.mandate&&!w.purpose&&!w.account&&!w.everyDays)
     continue
   }
   checkRight(state,w.mandate,w.purpose)
   const target=balance(state,w.account)
   if(w.change&&target?.kind!=='指标'&&w.account!==w.mandate)
     deny('持续收支只能使用获准的同一账目。')
   if(w.change<0&&target?.kind==='资源'){
     const r=grant(state,w.account)
     if(r.limit&&-w.change>r.limit)deny('约定的单次付款超过月度授权。')
   }
 }
 for(const c of order.controls){
   const job=state.board.ongoing.find(j=>j.name===c.name)
   if(job?.personal)continue
   if(!job?.mandate)deny('这项事务并非由当前身份管理。')
   checkRight(state,job.mandate,job.purpose)
 }
}

export function protectUpdates(state,updates){
 for(const u of updates){
   if(u.kind!=='资源')continue
   if(grant(state,u.name))deny('已登记账目须通过本期决策结算，不能用即时行动改写余额。')
 }
}

// Only the proposed commitments cross the confirmation boundary, never future
// faction responses, private motives or any generated settlement narrative.
export function proposed(state,turn){
 if(!state?.society)return []
 const {order}=turn
 const rows=[]
 for(const u of turn.updates||[]){
   if(u.kind==='身份'&&u.value!==state.role)rows.push({name:'身份变更',owner:state.role,
     detail:'原职权将失效，已生效的事务仍会继续。',change:u.value})
 }
 if(!order)return rows
 for(const m of order.moves){
   const r=grant(state,m.name)
   const a=balance(state,m.name)
   rows.push({name:r.name,owner:r.owner,purpose:m.purpose,detail:m.reason,
     change:(m.delta>0?'+':'')+m.delta+a.unit})
 }
 for(const j of order.start){
   const r=grant(state,j.mandate)
   const term=j.days?j.days+'天':'持续至终止'
   const settlement=j.everyDays===j.days?'完工时':'每 '+j.everyDays+' 天'
   const flow=j.change?'，'+settlement+' '+j.account+' '+(j.change>0?'+':'')+j.change+balance(state,j.account).unit:''
   rows.push({name:r?.name||j.name,owner:r?.owner||'本人',purpose:j.purpose,detail:j.name+' · '+term+flow+' · '+j.detail,change:'新设'})
 }
 for(const c of order.controls){
   const j=state.board.ongoing.find(w=>w.name===c.name)
   const r=grant(state,j.mandate)
   rows.push({name:r?.name||j.name,owner:r?.owner||'本人',purpose:j.purpose,detail:j.name,change:c.op})
 }
 return rows
}

// Settle the existing clock up to each common observation time. Every faction
// decides from the same public snapshot. Only then are effects committed.
// No fiction, genre keywords, turn scripts or random draws are needed here.
export function advanceSociety(state,minutes,advance,apply){
 const {factions,pools}=state.society
 let cursor=state.elapsed-minutes
 const events=[]
 const first=new Map()
 let total=0
 while(true){
   const at=Math.min(...factions.map(f=>f.next))
   if(at>state.elapsed)break
   ensure(at>cursor)
   advance(at-cursor,cursor)
   if(pools)replenish(pools,cursor,at)
   cursor=at
   const effects=pools?decisionsAt(state,at):[]
   // Old baselines retain their exact, single-activity semantics.
   if(!pools)for(const f of factions){
     if(f.next!==at)continue
     f.next+=f.everyDays*DAY
     f.stock=Math.max(0,f.stock+f.net)
     ensure(valid(f.stock))
     const target=balance(state,f.output)
     const source=f.input&&balance(state,f.input)
     const previous=f.status
     f.at=at
     if(Math.sign(f.delta)*(target.amount-f.goal)>=0)f.status='暂缓投入'
     else if(source&&source.amount<f.threshold)f.status='条件未足'
     else if(f.stock<f.cost)f.status='筹备中'
     else{
       f.status='已行动'
       f.count++
       f.stock-=f.cost
       const delta=Math.sign(f.delta)*Math.min(Math.abs(f.delta),Math.abs(f.goal-target.amount))
       const cause=source?source.name+'达到 '+source.amount+source.unit:'自身条件具备'
       f.last={at,activity:f.activity,cause,output:f.output,delta,unit:target.unit}
       effects.push({name:f.name,...f.last})
     }
     if(f.status!=='已行动'&&previous!==f.status){
       const cause=f.status==='条件未足'?source.name+'仍不足':f.status==='暂缓投入'?f.output+'已达到预期':'尚未开始下一次投入'
       effects.push({name:f.name,status:f.status,cause,at})
     }
   }
   for(const e of effects){
     if(e.delta){
       if(!first.has(e.name))first.set(e.name,e)
       apply(e.output,e.delta,e.name+' · '+e.activity)
     }
     total++
     if(events.length===24)events.shift()
     events.push(e)
   }
 }
 if(cursor<state.elapsed){
   advance(state.elapsed-cursor,cursor)
   if(pools)replenish(pools,cursor,state.elapsed)
 }
 return {events,total,...(total>events.length?{first:[...first.values()]}:{})}
}

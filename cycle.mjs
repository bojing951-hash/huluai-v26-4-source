// Local accounting. No prompt, network, genre, plot or model dependency.
// Track amounts in the smallest unit selected for this world. No implicit debt.
import {duration} from './time.mjs'
import {constitute,validateOrder,debit,advanceSociety} from './society.mjs'

export const DAY=1440
export const periods={day:1,week:7,month:30,quarter:90,half:180,year:365}
const units={天:'day',日:'day',周:'week',星期:'week',月:'month',季:'quarter',季度:'quarter',半年:'half',年:'year'}
const invalid=msg=>{throw Object.assign(Error(msg),{status:400})}
const check=(ok)=>{if(!ok)throw Error('format')}
const whole=(n,limit=1e12)=>Number.isSafeInteger(n)&&Math.abs(n)<=limit

export function choosePeriod(value,brief='',style=''){
 if(value===undefined||value==='auto'){
   const tag=brief.match(/(?:每(?:一?个)?|按|一回合(?:为|等于)?一?个?|周期(?:为|是)?一?个?)(半年|季度|季|天|日|星期|周|月|年)/)?.[1]
   return units[tag]||(style==='strategy'?'month':'day')
 }
 if(typeof value!=='string'||!Object.hasOwn(periods,value))invalid('请选择有效的决策周期')
 return value
}

// The player can change the cycle without changing the scale of a conversation.
// Only explicit time-advance instructions override the selector. A project
// duration embedded in an order is not a request to skip all of those days.
export function horizon(s,action,period){
 if(period==='rest'){
   if(!s.runtime?.board?.remaining)invalid('本期没有剩余时间')
   return {period:s.period,window:s.runtime.board.remaining,resuming:true}
 }
 period=choosePeriod(period??s.period,s.brief,s.style)
 const explicit=action.match(/(?:快进|度过|推进(?:时间)?|等待|旁观|过完|不干预|维持现状|保持现状|什么都不做)\s*(?:半|\d+|[一二两三四五六七八九十]+)个?(?:分钟|小时|天|日|星期|周|月|季度|季|年)/)?.[0]
 const window=explicit?duration(explicit):periods[period]*DAY
 if(!whole(window,52560000)||window<1)invalid('推进时间超出范围')
 return {period,window}
}

export function freshBoard(scope=''){
 return {scope,cycles:0,remaining:0,ongoing:[],news:''}
}

// Public facts for the next ruling. Retrieve an earlier report by period or
// named work instead of expecting a prose recap to contain the ledger.
export function previousReports(turns,action){
 const periods=turns.filter(t=>t.report?.cycle)
 if(!periods.length)return
 const recent=periods.at(-1)
 const index=action.match(/第\s*([0-9]+|[一二两三四五六七八九十])\s*期/)?.[1]
 const number=index&&Number(index)||'零一二三四五六七八九十'.indexOf(index?.replace('两','二'))
 const related=index?periods.findLast(t=>t.report.cycle===number):periods.findLast(t=>{
   const r=t.report
   return r.decisions.some(d=>action.includes(d.item))||
     r.work.some(j=>action.includes(j.name)&&['完成','结束'].includes(j.status))||
     r.changes.some(c=>c.items.some(i=>!i.recurring&&action.includes(i.reason)))
 })
 const selected=related&&related!==recent?[related,recent]:[recent]
 return selected.map(t=>{
   const r=t.report
   return {期:r.cycle,截至分钟:t.at,执行:r.decisions,外部:r.external,暂停原因:r.stop||undefined,
     变动:r.changes.map(c=>[c.name,c.before,c.after,c.unit,c.items.map(i=>[i.reason,i.delta])])}
 })
}
function amountRow(a,n){
 check(whole(n)&& (a.kind==='指标'||n>=0))
 a.amount=n
 a.value=n+a.unit
}
export function initialise(state,initial){
 if(!initial)return
 state.board=freshBoard(initial.scope)
 for(const entry of initial.accounts){
   const old=state.assets.find(a=>a.name===entry.name)
   if(old&&Number.isFinite(old.amount)){
     // Explicit starting inventory wins over a second extraction by the model.
     if(initial.factions&&old.unit!==entry.unit)throw Error('format')
     if(old.unit===entry.unit)old.kind=entry.kind
     continue
   }
   const a={name:entry.name,unit:entry.unit,kind:entry.kind}
   amountRow(a,entry.amount)
   if(old)Object.assign(old,a)
   else state.assets.push(a)
 }
 constitute(state,initial)
 for(const w of initial.ongoing){
   if(state.society&&w.change&&(!state.society.rights.some(r=>r.name===w.account&&
      (r.access!=='只读'||balanceKind(state,w.account)==='指标'))||w.days&&w.everyDays>w.days)){
     state.board.notices??=[]
     state.board.notices.push(w.name+'缺少有效账目或周期，未启用定期结算。')
     continue
   }
   start(state,w)
 }
}
const balanceKind=(state,name)=>state.assets.find(a=>a.name===name)?.kind

function start(state,definition){
 const {name,days,everyDays,account,change}=definition
 const jobs=state.board.ongoing
 check(jobs.length<40&&!jobs.some(j=>j.name===name))
 if(change){
   check(everyDays>0&&(!days||days>=everyDays))
   check(state.assets.some(a=>a.name===account&&whole(a.amount)))
 }
 jobs.push({...definition,elapsed:0,status:'进行中'})
}
function applyControl(state,control){
 const job=state.board.ongoing.find(j=>j.name===control.name)
 check(job)
 if(control.op==='结束')job.status='结束'
 else if(control.op==='暂停')job.status='暂停'
 else {
   check(job.status==='暂停'||job.status==='余额不足')
   job.status='进行中'
 }
}
function changeBy(state,records,name,delta,reason,recurring=false,at=state.elapsed){
 const a=state.assets.find(x=>x.name===name)
 check(a&&whole(a.amount)&&whole(delta))
 if(a.kind!=='指标'&&delta<0&&!debit(state,name,-delta,at,recurring))return false
 if(a.kind!=='指标'&&a.amount+delta<0){
   if(recurring)return false
   throw Error('overdraft')
 }
 let entry=records.get(name)
 if(!entry){
   entry={name,unit:a.unit,before:a.amount,after:a.amount,items:[]}
   records.set(name,entry)
 }
 const line=entry.items.find(i=>i.reason===reason&&i.recurring===recurring)
 if(line)line.delta+=delta
 else entry.items.push({reason,delta,recurring})
 amountRow(a,a.amount+delta)
 entry.after=a.amount
 return true
}

// Due dates are evaluated in chronological order, regardless of the chosen
// window. At a tie, income is credited first, then obligations in creation order.
function advance(state,minutes,records,from=0){
 const jobs=state.board.ongoing
 const due=[]
 for(const j of jobs){
   if(j.status!=='进行中')continue
   const period=j.everyDays*DAY
   const time=Math.min(minutes,j.days?j.days*DAY-j.elapsed:minutes)
   if(j.change){
     const first=j.unpaid?0:period-(j.elapsed-(j.phase||0))%period
     if(first<=time)due.push({j,offset:first,period,time,origin:j.elapsed})
   }
   j.elapsed+=time
   if(state.society&&j.days&&j.elapsed===j.days*DAY)j.finishedAt=from+time
 }
 due.sort((a,b)=>Math.sign(b.j.change)-Math.sign(a.j.change))
 while(due.length){
   const at=Math.min(...due.map(d=>d.offset))
   for(const d of due){
     if(d.offset!==at)continue
     const j=d.j
     if(!changeBy(state,records,j.account,j.change,j.name,true,from+at)){
       j.status='余额不足'
       delete j.finishedAt
       j.elapsed=d.origin+at
       j.unpaid=true
     }else {
       delete j.unpaid
       d.offset+=d.period
     }
   }
   for(let i=due.length-1;i>=0;i--)
     if(due[i].j.unpaid||due[i].offset>due[i].time)due.splice(i,1)
 }
 for(const j of jobs)if(j.status==='进行中'&&j.days&&j.elapsed===j.days*DAY)j.status='完成'
}

function prepare(state,order,records,from){
 if(state.society)validateOrder(state,order)
 for(const c of order.controls)applyControl(state,c)
 for(const w of order.revise||[]){
   const j=state.board.ongoing.find(j=>j.name===w.name)
   check(j&&!j.unpaid&&!['完成','结束'].includes(j.status))
   check(!w.days||w.days*DAY>j.elapsed)
   check(w.change?j.account&&w.everyDays>0:!w.everyDays)
   if(w.days&&w.everyDays===w.days)delete j.phase
   else if(w.everyDays!==j.everyDays)j.phase=j.elapsed
   if(w.change&&w.days){
     const next=w.everyDays*DAY-(j.elapsed-(j.phase||0))%(w.everyDays*DAY)
     check(j.elapsed+next<=w.days*DAY)
   }
   Object.assign(j,w,{amendedAt:from})
 }
 for(const m of order.moves)changeBy(state,records,m.name,m.delta,m.reason,false,from)
 for(const j of order.start)start(state,j)
}
function run(state,minutes,records){
 if(!state.society)return advance(state,minutes,records,state.elapsed-minutes)
 return advanceSociety(state,minutes,(time,from)=>advance(state,time,records,from),
   (name,delta,why)=>changeBy(state,records,name,delta,why))
}

// Probe only real due times on a disposable snapshot. The confirmed event is
// replayed normally, in one pass. Simultaneous changes form one observation.
export function boundary(before,order,window,watch){
 const s=structuredClone(before)
 const records=new Map()
 check(s.board)
 prepare(s,order,records,s.elapsed)
 const {kind,name,value}=watch
 const jobs=s.board.ongoing
 const job=jobs.find(j=>j.name===name)
 const account=s.assets.find(a=>a.name===name&&whole(a.amount))
 const actor=s.society?.factions.find(f=>f.name===name)
 const count=actor?.count
 const hit=()=>{
   switch(kind){
   case '完成':case '受阻':
     if(!job&&kind==='完成'&&s.board.results?.some(r=>r.name===name&&r.status==='完成'))return true
     check(job&&job.status!=='结束')
     return job.status===(kind==='完成'?'完成':'余额不足')
   case '行动':check(actor);return actor.count>count
   case '至少':case '至多':
     check(account)
     return kind==='至少'?account.amount>=value:account.amount<=value
   default:throw Error('format')
   }
 }
 // Resuming an overdue job may itself be the stopping condition.
 advance(s,0,records,s.elapsed)
 const end=s.elapsed+window
 while(!hit()&&s.elapsed<end){
   let dt=end-s.elapsed
   for(const j of jobs){
     if(j.status!=='进行中')continue
     if(j.days)dt=Math.min(dt,j.days*DAY-j.elapsed)
     if(j.change){
       const period=j.everyDays*DAY
       dt=Math.min(dt,period-(j.elapsed-(j.phase||0))%period)
     }
   }
   for(const f of s.society?.factions||[])dt=Math.min(dt,f.next-s.elapsed)
   check(dt>0)
   s.elapsed+=dt
   run(s,dt,records)
 }
 return {minutes:s.elapsed-before.elapsed,met:hit()}
}

// Called both for live commits and history replay. "turn" is an immutable
// validated command. The generated display report is never used as authority.
export function settle(state,turn){
 const order=turn.order
 if(!turn.event||(!order&&!state.board))return
 const board=state.board??=freshBoard()
 const minutes=turn.event.minutes
 const records=new Map()
 if(order){
   prepare(state,order,records,state.elapsed-minutes)
   check(whole(minutes)&&minutes>=0&&minutes<=turn.window)
   if(turn.resuming)check((turn.resumeWindow??board.remaining)===turn.window)
   else if(!turn.event.span||turn.window)board.cycles++
   // A chat instruction issued on the spot doesn't discard an unfinished
   // interval. Historical events without a span keep their original clock.
   if(!turn.event.span||order.stop||turn.resuming||!board.remaining)
     board.remaining=turn.window-minutes
   else board.remaining=Math.max(0,board.remaining-minutes)
   board.news=order.external
 }else board.remaining=Math.max(0,board.remaining-minutes)
 if(turn.remaining!==undefined)board.remaining=turn.remaining
 if(turn.watch&&!minutes&&state.society)advance(state,0,records,state.elapsed)
 const activity=run(state,minutes,records)
 const work=structuredClone(board.ongoing)
 for(const job of work){
   if(!['完成','结束'].includes(job.status))continue
   // Keep the last outcome per project beyond the recent dialogue window.
   // Detailed versions remain in the immutable reports on past turns.
   board.results=(board.results||[]).filter(r=>r.name!==job.name)
   const at=state.society&&job.status==='完成'?job.finishedAt:state.elapsed
   board.results.push({name:job.name,detail:job.detail,status:job.status,at})
 }
 board.ongoing=board.ongoing.filter(j=>!['完成','结束'].includes(j.status))
 for(const row of records.values()){
   // Avoid a stale second balance in the public facts panel.
   state.entries=state.entries.filter(e=>!(e.kind==='资源'&&e.name===row.name))
 }
 if(!order&&!records.size&&!activity?.total&&!work.some(j=>j.status==='完成'||j.status==='余额不足'))return
 return {cycle:order?board.cycles:null,minutes,stop:order?.stop||'',external:order?.external||'',
   ...(activity?.total?{activity}:{}),
   decisions:order?.decisions||[],changes:[...records.values()],work}
}

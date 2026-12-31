// The private books are deliberately separate from all player accounts.
// Membership, goal order and resource rules are set only by the opening.
const DAY=1440
const check=ok=>{if(!ok)throw Error('format')}
const byName=(a,b)=>a.name<b.name?-1:a.name>b.name?1:0

export function configure(state,initial,metric,notices){
 const pools=[]
 for(const p of initial.pools){
   if(p.amount>p.capacity||state.assets.some(a=>a.name===p.name)){
     notices.push('一项共用资源的初始条件无效，未纳入结算。')
   }else pools.push({...p})
 }
 const factions=[]
 for(const f of initial.factions){
   const plans=[]
   for(const plan of [f,...f.alternatives]){
     const {activity,input,output,threshold,goal,cost,delta,pool,units}=plan
     if(!delta||!metric(output)||input&&!metric(input)||plans.some(p=>p.activity===activity))continue
     const resource=pools.find(p=>p.name===pool)
     if(pool?(!resource||!units||units>resource.capacity):units)continue
     plans.push({activity,input,output,threshold,goal,cost,delta,pool,units})
   }
   if(plans.length!==f.alternatives.length+1)notices.push(f.name+'有无法核对的行动条件，相关活动未启用。')
   if(plans.length)factions.push({name:f.name,stock:f.stock,net:f.net,everyDays:f.everyDays,plans,
     count:0,next:f.everyDays*DAY,at:0,status:'尚无公开行动',history:[]})
 }
 return {pools,factions}
}

export function replenish(pools,from,to){
 for(const p of pools){
   const period=p.everyDays*DAY
   const n=Math.floor(to/period)-Math.floor(from/period)
   if(n&&p.refill)p.amount+=Math.min(n,Math.ceil((p.capacity-p.amount)/p.refill))*p.refill
   p.amount=Math.min(p.capacity,p.amount)
   check(Number.isSafeInteger(p.amount))
 }
}

// Every candidate is evaluated on the same public snapshot. A demand
// reserves nothing until it wins. Contenders least recently served by
// that pool go first. A failed bid can still take its next feasible plan.
export function decisionsAt(state,at){
 const {factions,pools}=state.society
 const amounts=new Map(state.assets.map(a=>[a.name,a]))
 const due=factions.filter(f=>f.next===at).sort(byName)
 const demands=new Map()
 const chosen=new Map()
 const waiting=new Map()
 for(const f of due){
   f.next+=f.everyDays*DAY
   f.stock=Math.max(0,f.stock+f.net)
   check(Number.isSafeInteger(f.stock)&&f.stock<=1e12)
   const feasible=[]
   for(const plan of f.plans){
     const target=amounts.get(plan.output)
     const source=amounts.get(plan.input)
     if(Math.sign(plan.delta)*(target.amount-plan.goal)>=0)continue
     if(source&&source.amount<plan.threshold){waiting.set(f,'条件未足');continue}
     if(f.stock<plan.cost){waiting.set(f,'筹备中');continue}
     feasible.push(plan)
   }
   demands.set(f,feasible)
 }
 const reserved=new Map()
 while(true){
   const bids=due.filter(f=>!chosen.has(f)&&demands.get(f).length)
     .map(f=>({f,plan:demands.get(f).shift()}))
   if(!bids.length)break
   const last=b=>b.f.served?.find(x=>x.pool===b.plan.pool)?.at||0
   bids.sort((a,b)=>last(a)-last(b)||byName(a.f,b.f))
   for(const {f,plan:p} of bids){
     const pool=pools.find(x=>x.name===p.pool)
     if(pool&&pool.amount<p.units){waiting.set(f,'等待共同资源');continue}
     const target=amounts.get(p.output)
     const sign=Math.sign(p.delta)
     const key=sign+'|'+p.output
     const used=reserved.get(key)||0
     const delta=sign*Math.min(Math.abs(p.delta),Math.max(0,sign*(p.goal-target.amount)-used))
     if(!delta){waiting.set(f,'暂缓投入');continue}
     reserved.set(key,used+Math.abs(delta))
     if(pool){
       pool.amount-=p.units
       f.served=(f.served||[]).filter(x=>x.pool!==pool.name)
       f.served.push({pool:pool.name,at})
     }
     f.stock-=p.cost
     const source=amounts.get(p.input)
     const cause=source?source.name+'达到 '+source.amount+source.unit:'自身条件具备'
     chosen.set(f,{at,activity:p.activity,cause,output:p.output,delta,unit:target.unit})
   }
 }
 const effects=[]
 for(const f of due){
   f.at=at
   const action=chosen.get(f)
   if(action){
     f.count++
     f.last=action
     f.status='已行动'
     let row=f.history.find(x=>x.activity===action.activity)
     if(!row){
       row={activity:action.activity,first:at,count:0,output:action.output,unit:action.unit,total:0}
       f.history.push(row)
     }
     row.count++
     row.last=at
     row.total+=action.delta
     check(Number.isSafeInteger(row.total))
     effects.push({name:f.name,...action})
   }else{
     const status=waiting.get(f)||'暂缓投入'
     if(f.status!==status){
       const cause=status==='等待共同资源'?'可用份额不足':'尚无新的公开进展'
       effects.push({name:f.name,status,cause,at})
     }
     f.status=status
   }
 }
 return effects
}

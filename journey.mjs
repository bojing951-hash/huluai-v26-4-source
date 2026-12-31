// UI preferences and the current point of view belong to the dialogue.
// Replaying a prefix cannot inherit an edit made on a later branch.
const check=ok=>{if(!ok)throw Error('format')}
export function journey(turns,defaults=''){
 const settings=new Map()
 if(defaults)settings.set('通用',defaults)
 const stack=[{topic:'全局',since:0,until:0}]
 let at=0
 for(const t of turns){
   for(const {name,value} of t.preferences||[]){
     if(value)settings.set(name,value)
     else settings.delete(name)
   }
   for(const f of t.focus||[]){
     if(f.op==='聚焦'){
       check(f.topic&&stack.length<16)
       stack.push({topic:f.topic,since:at,until:0})
     }else if(f.op==='全局')stack.length=1
     else if(stack.length>1)stack.pop()
   }
   at=t.at??at
   if(t.order?.stop)stack.at(-1).until=at+t.window-t.event.minutes
 }
 const focus=stack.map(({topic,since,until})=>({topic,since,remaining:Math.max(0,until-at)}))
 return {preferences:[...settings].map(([name,value])=>({name,value})),focus}
}
export function activeWindow(view){
 return view.focus.findLast(f=>f.remaining)?.remaining||0
}

// Short typed entries from immutable records keep old approvals separate
// from suggestions. The full source is retained and can be quoted by index.
export function milestones(turns){
 const rows=[]
 for(const [turn,t] of turns.entries()){
   if(!t.event)continue
   const facts=t.updates?.map(({kind,name,value})=>[kind,name,value])||[]
   if(t.report?.facts)facts.push(...t.report.facts)
   const decisions=t.order?.decisions||[]
   const work=t.report?.work?.filter(j=>['完成','结束','余额不足'].includes(j.status)).map(j=>[j.name,j.status])||[]
   const moves=t.report?.changes?.map(c=>[c.name,c.after-c.before,c.unit])||[]
   const outside=t.order?.external
   if(decisions.length||facts.length||work.length||moves.length||outside)
     rows.push({turn,at:t.at,decisions,facts,work,moves,...(outside?{outside}:{})})
 }
 return rows
}

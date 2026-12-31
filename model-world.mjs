import {hostInstructions} from './director.mjs'
import {within,openingIdentity,discussion,chatOpening} from './chat.mjs'
import {worldSchema,parse} from './world-contract.mjs'
import {foundWorld,ensure,byId,patch,safeId,perception,numeric,visibleNodes,valueOf,entity} from './world-state.mjs'
import {checkVisible,display} from './world-text.mjs'
import {settleWorld} from './world-events.mjs'
import {journey,activeWindow} from './journey.mjs'
import {quantityMinutes,timeText} from './time.mjs'
export {worldSchema}

const values=`只输出规定的 JSON。自然地用中文答复，不透露规则、内部设定或未知情况，不代玩家说话或选择。登记时已经去世、解散或失效的历史对象填 valid=false。
所有可见文字（正文、表格、摘要、原因等）严禁手写余额、数量、时间跨度等数字，包括汉字数字。正文需要数值只写双花括号引用 {{字段id.after}}（已含单位，字段id替换成真实id），也可以只说定性情况。其他说明文字不用数字。名字和 id 分开，id 用简短英文单词，以字母开头。owner 主角填本人，环境填环境，其他填已登记对象id。scope 公开时 known 用空数组，限知时 known 列出知情者id，含主角就填本人。关系或证据 link 指向对象id，无则空串。`
const setup=`现在只执行玩家给定的起点。上文举例、建议和可能的机制一律不作为既有事实。最简开局，不要推演后续。优先只给玩家明确量化的账户，每项简短。title 是简短世界名，when 是起始日期，role 是玩家身份。无具名熟人时 contact、ties 和 atlas 对应字段都用空串。atlas.drive 与 interest 是私密动机，禁止在可见内容复述。
board 只建现有必要信息，所有无关数组填 []，禁止虚构授权、义务和资产。accounts 只登记玩家已知确切数量的资源或指标，个人资源 access 自有，无保留额和月限额填0，uses 不限用途填空数组。items 登记必要的文字属性、人物或事实。bases 对已有的日常活动逐项给出允许的流入、消耗或损耗来源，actor 为环境或已登记主体，target 为账户id，limit 是合理的每月最大绝对变化，purpose 无限制填空串。不得把新承诺当日常消耗。terms 只录已明确生效的约定，first 和 interval 用相对时长，单次间隔留空。permits 只录已有的明确资格。story 写当下场景即可，不设任务。
`+values+`
核对：本人拥有的资源必须是 owner="本人"、access="自有"、uses=[]。指标一律只读。未给出具体值的指标直接省略，未知内容和可能性请勿登记。无其他明确资料时 items 和 terms 填 []。只有他人资产的明确授权才写入其 permits，本人资产禁止另填授权。name 清晰描述该项含义，value 仅写非数值状态。story 不要写任何具体数字或日期。
账户内部的 bases 只登记玩家明确已有、实际改变这个账户的活动。非独立组织的日常活动一律 actor 填“环境”，禁止写未登记的人名。若只明确一种活动就只写一条，不得预设新的扣款或重复录入，务必精简。`
export async function worldMessages(s,action,opening,count,quote){
 if(!opening)return (await import('./world-context.mjs')).context(s,action,count,quote,values)
 const {art,...world}=s.setting
 return within([{role:'system',content:hostInstructions(s)+'\n'+setup},
   {role:'user',content:JSON.stringify({玩家开局:s.brief,世界:world,玩法:s.style,节奏:s.pace,偏好:s.preference,
     起点核对:'仅登记玩家在这段开局中亲自写明数额的账户，不补库存或指标。完全个人所有且不限用途和额度的资源，kind 选本人自由支配，仅本人知道数额，日常活动由环境产生。受限、代管、他方资源要用完整资源字段明确权属。每个现有活动只列一条。不推测其他内容，未知信息留空数组。人物或事实没有具体内容时 items=[]。可见说明用短语，situation 和 story 都不写数量，故事简述当前一幕即可。'})}],'chat',count)
}

export function finishWorld(s,p,raw,model,system,schema,stage){
 const t={protocol:20,source:model,style:s.style,pace:s.pace,action:p.action,retry:p.retry,updates:[]}
 if(p.mode==='open'){
   stage('board')
   const board=parse(schema.properties.board,raw.board)
   const state=foundWorld(raw,board)
   stage('opening.text')
   const {render}=checkVisible(s,state,state,system,stage)
   ensure(!Object.hasOwn(raw,'resources'),'contract')
   const resources=visibleNodes(state).filter(numeric).map(n=>n.name+' '+valueOf(n)).join('、')||'暂无'
   const fields={...raw,resources}
   for(const key of ['story','situation','ties']){
     stage('opening.'+key)
     fields[key]=render(raw[key])
   }
   t.profile=openingIdentity(s,fields,system,chatOpening,stage)
   stage('opening.privacy')
   checkVisible(s,state,state,system)
   t.mode='open'
   t.story=t.profile.story
   t.at=0
   t.baseline=state
   s.runtime=state
 }else{
   stage('reply')
   const r=parse(schema,raw)
   if(r.span){
     stage('schedule')
     const duration=({amount,unit})=>unit==='剩余时间'?unit:String(amount)+unit
     r.span=duration(r.span)
     for(const e of [...(r.stops||[]),...(r.events||[])])e.after=duration(e.after)
   }
   proceed(s,p,t,r,system,stage)
 }
 s.turns.push(t)
 s.rev++
 return s
}
export function reviewWorld(t){
 if(!t.event)return []
 return t.review
}
function plan(s,t,r,turn,guard){
 const pending=discussion(s.turns)
 if(r.withdraw?.length){
   ensure(r.withdraw.every(id=>byId(pending,id)),'draft')
   t.withdraw=r.withdraw
 }
 if(r.preferences?.length)t.preferences=r.preferences
 if(r.focus?.length)t.focus=r.focus
 if(r.ideas?.length){
   ensure(new Set(r.ideas.map(i=>i.name)).size===r.ideas.length,'draft')
   t.ideas=r.ideas.map((idea,i)=>{
     const budget=idea.expenses.map(x=>{
       const n=perception(s.runtime,x.target)
       ensure(numeric(n)&&n.unit===x.unit,'draft')
       return n.name+' '+x.amount+x.unit+(x.purpose?' · '+x.purpose:'')
     })
     const detail=[idea.detail,...budget].join(' · ')
     return {...idea,detail,id:'D'+turn+'.'+(i+1)}
   })
 }
 guard(JSON.stringify([t.ideas,t.preferences,t.focus]))
 const drafts=discussion([...s.turns,t])
 const refs=new Set()
 const ids=new Set()
 for(const d of r.decisions||[]){
   guard(d.item)
   ensure(safeId(d.id)&&!ids.has(d.id)&&!byId(s.runtime.bases,d.id)&&!byId(s.runtime.terms,d.id),'duplicate')
   ids.add(d.id)
   if(!d.reference)continue
   const idea=byId(drafts,d.reference)
   ensure(idea&&!refs.has(idea.id),'draft')
   refs.add(idea.id)
   d.adopted={...idea}
   const payments=r.events.filter(e=>e.ref===d.id&&e.op==='增减')
   const key=(x,amount)=>JSON.stringify([x.target,amount,x.unit,x.purpose])
   const budget=(idea.expenses||[]).map(x=>key(x,x.amount)).sort()
   const actual=payments.map(e=>key(e,-e.delta)).sort()
   ensure(actual.length===budget.length&&actual.every((k,i)=>k===budget[i]),'draft')
 }
}
function proceed(s,p,t,r,system,stage){
 const before=s.runtime,turn=s.turns.length
 // A single immediate expense is both the proposed instruction and its
 // precise posting. It still follows the full draft/authority/review path.
 if(r.effect==='即时支出'){
   const {id,item,reference,target,amount,unit,purpose,reply}=r
   const entry={id,after:'0分钟',op:'增减',actor:'本人',ref:id,reason:item,scope:'限知',known:['本人'],
     uses:[],target,delta:-amount,unit,purpose}
   r={effect:'实际行动',span:'0分钟',stops:[],until:[],external:'',reply,events:[entry],
     decisions:[{id,item,reference,result:reply}]}
 }
 if(r.effect==='自然推进'){
   const events=r.flows.map(line=>{
     const b=byId(before.bases,line.ref)
     ensure(b,'basis')
     const {scope,known}=entity(before,b.target)
     const after=r.span==='剩余时间'?activeWindow(journey(s.turns,s.preference))+'分钟':r.span
     return {...line,after,op:'增减',actor:b.actor,target:b.target,reason:b.name,purpose:b.purpose,scope,known,uses:[]}
   })
   r={effect:'时间流逝',span:r.span,events,stops:[],until:[],external:'',reply:r.reply}
 }
 t.mode=({'仅交流':'ask','讨论':'ask','时间流逝':'pass','人物交谈':'talk','实际行动':'act'})[r.effect]
 if(p.quote!=null)t.quote=p.quote
 const text=display(s,before,before,system)
 plan(s,t,r,turn,text.guard)
 const view=journey([...s.turns,t],s.preference)
 if(t.mode==='ask'){
   t.story=text.render(r.reply,true)
   return
 }
 stage('schedule')
 ensure(t.mode!=='act'||r.decisions.length,'authority')
 const resuming=r.span==='剩余时间'
 const remaining=activeWindow(view)
 const window=resuming?remaining:quantityMinutes(r.span)
 ensure(!resuming||window>0,'schedule')
 if(remaining&&(t.mode==='talk'||t.focus?.some(f=>f.op==='返回')))ensure(window<=remaining,'schedule')
 const minutes=r.stops.length?quantityMinutes(r.stops[0].after):window
 ensure(!r.stops.length||minutes<window,'schedule')
 ensure(t.mode!=='pass'||window>0||r.events.length,'schedule')
 ensure(!r.until.length||!r.stops.length,'condition')
 stage('events')
 const used=new Set(s.turns.flatMap(x=>x.events?.map(e=>e.id)||[]))
 const result=settleWorld(before,r,turn,window,minutes,used)
 const {s:after,log,report}=result
 t.event={outcome:r.effect,minutes:report.minutes,span:r.span}
 t.order={decisions:report.decisions,stop:report.stop,external:report.external}
 t.at=after.elapsed
 t.window=window
 t.period=s.period
 t.events=log
 after.remaining=activeWindow(journey([...s.turns,t],s.preference))
 stage('text')
 const {render,guard}=checkVisible(s,before,after,system)
 t.story=render(r.reply,true)
 t.order.external=report.external=render(r.external)
 t.order.stop=report.stop=render(report.stop)
 for(const d of report.decisions)d.result=render(d.result)
 for(const f of report.facts){
   f.reason=render(f.reason)
   if(!after.nodes.some(n=>n.id===f.id&&Number.isSafeInteger(n.amount)))f.value=render(f.value)
 }
 for(const c of report.changes)for(const i of c.items)i.reason=render(i.reason)
 t.report=report
 t.patch=patch(before,after)
 const rows=report.decisions.map(d=>({name:d.item,change:d.adopted?'采用讨论稿':'执行',
   detail:d.adopted?d.adopted.name+' · '+d.adopted.detail:''}))
 const watch=r.until[0]
 const condition=watch?[...before.nodes,...before.terms].find(n=>n.id===watch.target)?.name||watch.target:''
 const label=watch?condition+' · '+watch.kind+(['至少','至多'].includes(watch.kind)?' '+watch.value:''):''
 if(watch)t.watch={label,met:result.met}
 t.review=[...rows,...result.review,{name:label|| (t.mode==='talk'?'人物交谈':'本次安排'),
   change:window?'最多 '+timeText(window):'不推进时间',detail:resuming?'接着上次剩余时间。':'确认后才会改变世界。'}]
 guard(JSON.stringify(t.review))
 s.runtime=after
}

import {hostInstructions} from './director.mjs'
import {worldContext} from './bible.mjs'
import {discussion,within,relevant} from './chat.mjs'
import {journey,activeWindow,milestones} from './journey.mjs'
import {visibleNodes,publicNode,seen,entity,MONTH} from './world-state.mjs'

const instructions=`以本次原话为准，结合最近话题、引用、偏好与有效讨论稿。自然组织长短、对话或表格，不固定栏目。往事按来源轮理解，旧说法服从最新证据，猜想、传闻、个人认知、草稿不是事实。不确定且涉及选择时只问一句澄清。
紧接提问先从相关历史、引用原轮核对原文，准确复述其中的关键信息，不自行替换、增补或编造细节。回答时直接说内容，省去内部编号和来源轮号。存在更正时默认使用最新有效版本，回顾可说明当时和现在的区别。
先选 effect。查证分析假设用仅交流，只答 reply。另需保存草稿、撤销、偏好或观察范围才用讨论。修改沿用同名，撤销填原草稿id，偏好覆写同名。草稿列出预计支出 expenses，无则 []，detail 仅写方案本身。采纳时必须按该版本的账户、金额、单位和用途逐笔执行。假设/报价/预测数值单独一行以 假设｜、报价｜、预测｜ 开头。仅交流和讨论都不更改世界。
时间流逝可以发生各种变化，会面为人物交谈。只有玩家明确授权才用实际行动，decisions 逐项写 id、item 拟办事项、reference 有效稿id或空串、result 实际结果。按原话区分先后，未授权的暂缓事项留稿。span.unit 先照录玩家原话的时间单位，再填 amount 数量，不自行换算；半个单位用 0.5，不推进用 0 分钟，接续用 0 和剩余时间。提前需要决策在事前停，stops 写相对时刻和原因，明确的可计算条件给 until，target 用对象id。局部 focus 聚焦或返回，耗时同样计入全局。
新的文字属性、状态或事实用 op 新增，在 item.value 写内容。只有建立数值账户才用 op 登记，初值为零。新增持续收支依据用设立，需玩家授权并指向已有账户，后续再按实际事件入账。事件与新属性的 scope 和 known 一致。
events 按发生先后，平静可以为空，其他数组没有也填 []。每条用未用过的id，after 从本轮开始算，结构同 span。actor 用本人、环境或在场主体id。uses 列本主体实际依据的事实id（旧认知 id@轮号），不得偷用未知消息。隐藏事件与动机只用于内部裁定，禁止写入回复。增减必须给带正负号的非零 delta，单位和用途与依据相符。既有活动的 op 为增减，必须逐字复制 bases 里对应的增减须匹配字段，包括 actor、ref、target、reason、unit、purpose。固定到期自动结算勿再增减。新支出、约定、改约及自主行动须 actor 本人且 ref 指向本轮授权id。行动 target 指行动者。变更既有项或新增，生死解散用失效，回归和更正须 ref 指已登记且关联的依据。通知由知情者发，known 写接收方。不可臆造余额。reply 和 external 数值只使用 {{id.before}}、{{id.after}}、{{id.change}}、{{id.available}} 或 {{time.elapsed}}、{{time.remaining}}、{{time.total}}。以实际结果为准。\n`

export async function context(s,action,count,quote,values){
 const a=s.runtime,view=journey(s.turns,s.preference)
 const history=s.turns.map((t,turn)=>({turn,player:turn?t.action:s.brief,reply:t.story,at:t.at,
   type:t.mode==='ask'?'交流，未执行':turn?'确认':'开局',ideas:t.ideas,withdraw:t.withdraw,
   decisions:t.order?.decisions,facts:t.report?.facts,changes:t.report?.changes}))
 if(quote!=null&&(!Number.isInteger(quote)||!history[quote]))throw Object.assign(Error('请重新选择要引用的对话。'),{status:400})
 const nodes=visibleNodes(a).map(n=>publicNode(a,n))
 const subjects=[action,view.focus.at(-1).topic,...history.slice(-2).reverse().flatMap(r=>[r.player,r.reply.slice(0,200)]),history[quote]?.player||'']
 const names=nodes.filter(n=>[n.name,...n.aliases].some(alias=>subjects.some(q=>q.includes(alias))))
 const query=[...subjects,...names.flatMap(n=>[n.name,...n.aliases])].join(' ')
 const fields=nodes.filter(n=>n.unit).map(n=>({对象:n.name,期末:'{{'+n.id+'.after}}',可用:'{{'+n.id+'.available}}',变化:'{{'+n.id+'.change}}'}))
 const sources=a.bases.map(b=>({依据类别:b.kind,月上限:b.limit,已用:Math.floor(a.elapsed/MONTH)===b.month?b.used:0,
   增减须匹配:{actor:b.actor,ref:b.id,target:b.target,reason:b.name,unit:entity(a,b.target).unit,purpose:b.purpose}}))
 const data={玩家开局:s.brief,当前存档:{起点:a.origin,经过分钟:a.elapsed,身份:a.role,地点:a.place,可见:nodes,
   条款:a.terms.filter(t=>t.status!=='解除'&&t.status!=='完成'),剩余分钟:activeWindow(view)},
   内部裁定勿复述:{开局索引:worldContext(s.bible,a,'act'),bases:sources,permits:a.permits,未公开:a.nodes.filter(n=>!seen(n)),
     归档仍有效:a.nodes.filter(n=>seen(n)&&n.archived&&n.valid),限知:a.nodes.filter(n=>seen(n)&&n.scope!=='公开').map(n=>[n.id,n.known]),先前认知:a.observed,
     已终止:a.terms.filter(t=>['解除','完成'].includes(t.status)).map(t=>[t.id,t.status,t.turn]),本轮序号:history.length,
     近期已用事件号:s.turns.slice(-8).flatMap(t=>t.events?.map(e=>e.id)||[]),
     现有行动者的actor原值:['本人','环境',...a.nodes.filter(n=>n.valid&&['人物','组织'].includes(n.kind)).map(n=>n.id)]},
   本局偏好:view.preferences,观察范围:view.focus,讨论稿:discussion(s.turns),引用原轮:history[quote],
   相关历史:[],往事:[],近期交流:history.slice(-2),正文数字请原样引用:fields,本次玩家原话:action}
 const fast=sources.length?'\n仅等待一段时间、按已有业务确认期末收支合计时，选 effect 自然推进。flows 为期末入账，ref 引用 bases 里的编号，delta 为带正负号的实际增减。不可重建账户。不涉及收支填 []。若中途有其他事件、分时记账、停止条件或新决定，改用完整事件。简短回答，时间已由界面显示，不要重复。答复按“正文数字请原样引用”里的期末或可用字段写，直接复制含双花括号的引用，禁止另写数词和单位。':''
 const expense=nodes.some(n=>n.kind==='资源'&&n.access!=='只读')?'\n玩家明确决定立刻支出一笔已有资源且无其他变化时，用 effect 即时支出。item 只写获准的事项，amount 为支出绝对数量，reference 只填引用的有效草稿编号，没有则空串。金额和权限由程序核对后还需本人确认。假设或报价绝不执行。只用期末引用回答余额。':''
 const system=hostInstructions(s)+'\n'+instructions+values+fast+expense
 const request=()=>[{role:'system',content:system},{role:'user',content:JSON.stringify(data)}]
 await within(request(),'chat',count)
 // Retain exact records, selected on this prefix only. Mark superseded facts
 // so a historical question can still recover the observation at the time.
 const old=history.slice(0,-2).filter(r=>r.turn!==quote)
 const weights=new Map()
 for(const [topic,weight] of [[action,5],[history.at(-1).player,4],[view.focus.at(-1).topic,3],
     [history.at(-1).reply.slice(0,200),0.35],[history.at(-2)?.player||'',0.4],
     [names.flatMap(n=>[n.name,...n.aliases]).join(' '),3],[history[quote]?.player||'',5]]){
   for(const {item,score} of relevant(topic,old))weights.set(item,(weights.get(item)||0)+weight*score*score)
 }
 const matches=quote!=null?[]:[...weights].map(([item,score])=>({item,score})).sort((a,b)=>b.score-a.score||b.item.turn-a.item.turn)
 const important=new Set(names.map(n=>n.turn))
 const aliases=names.flatMap(n=>[n.name,...n.aliases])
 for(const r of old)if(aliases.some(alias=>r.player.includes(alias)||r.reply.includes(alias)))important.add(r.turn)
 const selected=new Set([...old.filter(r=>important.has(r.turn)),...matches.filter(x=>x.score>=matches[0].score*.8).map(x=>x.item)])
 const archive=milestones(s.turns.slice(0,-2))
 const ranked=relevant(query,archive.map(item=>({turn:item.turn,player:JSON.stringify(item),reply:'',item})))
 const entries=new Set([...ranked.map(x=>x.item.item),...archive.filter(x=>x.decisions.length).reverse(),...archive.reverse()])
 const add=(list,item)=>{
   if(item.facts?.some(f=>f.id&&entity(a,f.id)?.turn>item.turn))item={...item,历史版本:'有后续变化，以当前可见状态为准'}
   list.push(item)
 }
 for(const r of [...selected].slice(0,8))add(data.相关历史,r)
 for(const e of [...entries].slice(0,16))add(data.往事,e)
 for(const r of old.slice(-4).reverse())if(!selected.has(r)&&!data.近期交流.some(h=>h.reply===r.reply))data.近期交流.unshift(r)
 for(;;){
   try{return await within(request(),'chat',count)}
   catch(e){
     if(e.status!==422)throw e
     if(data.往事.length)data.往事.splice(Math.floor(data.往事.length/2))
     else if(data.近期交流.length>2)data.近期交流.shift()
     else if(data.相关历史.length>1)data.相关历史.pop()
     else throw e
   }
 }
}

import {changes,activeState,stateRule,fit} from './memory.mjs'
import {classify,rulingRule,prepareSimulation,resolve} from './simulation.mjs'
import {render} from './narrative.mjs'
import {initialState,evolve} from './snapshots.mjs'
export {textSchema,openingSchema} from './narrative.mjs'
import {indexOpening} from './bible.mjs'
import {hostInstructions} from './director.mjs'
import {horizon,previousReports} from './cycle.mjs'
import {openingRule,cycleRule,authorityRule,readBoard,readOrder} from './strategy.mjs'
// Classify and assemble locally. A model only sees the current scene and turn.
export const styles={
 immersive:'沉浸体验。写我此时能感知的细节、眼前人的一句自然回应或一个直接后果。以我的视野为限。',
 strategy:'策略模拟。围绕我能调动的资源、各方利益与制约，明确眼前的代价和取舍。没有依据的数字标为未知。',
 inference:'局势推演。交代已知条件、直接影响和仍不确定的后果。假设和事实分开，不把预测当事实。'
}
export const rhythms={
 close:'放慢，只展开一个动作或一次对话。对方回应即停，不跳到次日。',
 auto:'略过重复细节。对话停在对方回应，长期行动只到首次有意义的反馈。',
 fast:'快进，概括平静时段和累积变化。遇到需要同意、承诺或不可逆选择的事，必须提前停下。'
}
const intents={act:true,talk:true,ask:true,pass:true,decide:true,hold:true}
const check=(value,table)=>{
 if(typeof value!=='string'||!Object.hasOwn(table,value))throw Object.assign(Error('无效的推演设置'),{status:400})
 return value
}
export function identify(brief,worlds,selected,style='auto'){
 const clean=brief.replace(/^(?:我想要?|我希望|请|让[我你]|带我|帮我|随机|进入|去|穿越到|来到|体验|开局|开一个|在|到|\s)+/,'')
 const named=worlds.find(w=>clean.startsWith(w.name)&&/^(?:$|[，。！, ]|世界|的世界)/.test(clean.slice(w.name.length)))
 const tag=brief.match(/《([^》]{1,30})》/)?.[1]||clean.match(/^([^，。！？,、]{1,25}?)(?:的)?世界/)?.[1]
 const title=tag||clean.split(/[。！？，、,\s]/)[0].slice(0,22)||'自由场景'
 const w=selected||named||worlds.find(w=>w.name===tag)
 const setting=w?{name:w.name,art:w.art,rule:w.rule,role:w.roles?.[0],place:w.place,item:w.item,npc:w.npc,background:w.opening}:
   {name:title,art:'sky',rule:'依照玩家所述世界的时代、技术、地理与社会规则，补充设定须与既有条件一致。'}
 const detected=/沉浸|体验人生/.test(brief)?'immersive':/局势推演|假如|假设|如果/.test(brief)?'inference':/策略|经营|治理|外交|博弈|军事|政务|治国|创业|局面|开店|掌柜|书商|供书|生意|管理|势力|县令|知县|皇帝|君主/.test(brief)?'strategy':
   /推演|假如|假设|如果|后果|局势|影响|会怎样/.test(brief)?'inference':'immersive'
 return {setting,world:w?.id||'free',style:style==='auto'?detected:check(style,styles)}
}
export function draft(s,b,str){
 const old=b.retry?s.turns.at(-1):null
 if(b.retry&&!old)throw Object.assign(Error('暂无可重推的回复'),{status:400})
 if(old)return {mode:old.mode,action:old.action,pace:old.pace,style:old.style,retry:old.retry+1,
   ...(old.window?{window:old.window,period:old.period,resuming:old.resuming}:{} )}
 const action=str(b.action,900,!s.turns.length||b.mode==='pass'||b.mode==='hold')
 const intent=s.turns.length?check(b.mode??(s.runtime?.board?'decide':'act'),intents):'open'
 const macro=intent==='decide'||intent==='hold'
 let mode=macro?(intent==='hold'?'pass':'act'):intent
 if(intent==='hold'&&action)throw Object.assign(Error('保持现状不会执行新指令，请清空输入或改为决策。'),{status:400})
 if(mode!=='open')mode=classify(mode,action)
 if(macro&&mode==='act'&&/^(?:我)?(?:维持现状|保持现状|不做(?:任何)?(?:新的?)?决策|不下达新指令|沿用原有政策)/.test(action))mode='pass'
 const pace=check(b.pace??s.pace??'auto',rhythms)
 const style=check(b.style??s.style,styles)
 const timing=macro&&['act','pass'].includes(mode)?horizon(s,action,b.period):{}
 return {mode,pace,action,style,retry:0,...timing}
}
function clip(s,n){
 return s.length<=n?s:s.slice(0,Math.floor(n/2))+'…'+s.slice(-Math.ceil(n/2))
}
function select(turns,action,hasProfile=false){
 const events=turns.filter(t=>t.mode!=='ask')
 const recent=events.slice(-2)
 const tokens=[...new Set([...action.matchAll(/(?=([\p{L}\p{N}]{2}))/gu)].map(m=>m[1]))].slice(0,80)
 let best=0,related
 for(const t of events.slice(hasProfile?0:1,-2)){
   const score=tokens.filter(k=>t.story.includes(k)).length
   if(score>best){related=t;best=score}
 }
 const keep=new Set([hasProfile?undefined:events[0],related,...recent])
 return events.filter(t=>keep.has(t)).map(t=>[clip(t.action,90),clip(t.story,t===recent.at(-1)?360:180)])
}
const focus={
 immersive:'从我熟悉的人和每天要付出的代价切入。把当地制度或特殊能力对普通生活的影响落到一件具体事上。',
 strategy:'明确我能调动什么、谁有权拒绝、各方各自需要什么。给出资源能支撑的范围与眼前瓶颈，别把组织的全部力量算到我名下。',
 inference:'交代正在改变局势的因素、受影响的人和传导途径。区分已观察的事实、听来的说法与仍不确定的部分。'
}
function opening(s,p,world){
 if(s.bible?.edition===2){
   const system=hostInstructions(s)+'\n'+`【执行第零回合】直接执行上面的专属模拟器，按玩家要求初始化一次。已有设定不重抽。开局的时间、身份、地理、人物和势力必须在同一版本同一时期成立。只给出角色可知的结果，不披露后台规则，不代玩家行动、发言、思考或决定。停在第一次需要玩家表态之处。
【核对初始条件】随机只补未指定的部分。选一个可辨识的时代或社会阶段，不推算虚构的纪年。只用能确认归属的本地地名，无法确认上下级辖区就只写一处确切地点。不拼接来自不同辖区的地名，不虚构方位、距离。区分既有事实和补充设定。
【交还控制】仅给出眼前可被动感知的事实。不要替玩家观察、摸索、走动、开口或揣测，禁止指定玩家必做的动作、唯一后果或强加倒计时。可以从平常的一刻开始。若玩家未指定任务，不直接给玩家安排任务。职业权限、他人的请求、已接受的委托是三件不同的事。
【本地存档接口】只返回中文 JSON，按本局体验呈现。when 含时期和时段，place 为确切所在，role 为实际身份，resources 为可用资源、能力和限制，contact 和 ties 是已知联系人姓名及关系，无则填暂无。situation 为当下已知局势，story 为此刻可感知的场景或人物原话。不编造前史或必接任务。
atlas 仅供后台索引。按本局实际设定摘录当地制度 institutions、能力与代价 physics、一处确认的邻地 neighbor、两地交通条件 route、一位人物姓名 figure 及其动机 drive、一个势力名称 faction 与其利益 interest。未知或不适用填空串。`
   return [{role:'system',content:system+'\n'+openingRule},{role:'user',content:JSON.stringify({玩家原话:s.brief||'随机开局',选定世界:s.world==='free'?undefined:world,玩法:p.style,节奏:p.pace,决策周期:s.period})}]
 }
 const title=s.host?'本局':JSON.stringify(world.name)
 const random=!s.brief||/随机|随便|任意/.test(s.brief)
 const system=hostInstructions(s)+'\n'+`你是${title}世界的推演主持人，兼任时代背景研究者和其他居民的扮演者。我扮演指定的角色或实体。非人类、组织或特殊身份按其本身的感知、资源、处境和时间尺度呈现，不强加人类职业、年龄或钱财。你负责维护因果、信息边界和人物立场，我负责决定自己做什么。

【第零回合 · 建立处境】
${random?'我选择随机开局。保留我明说的条件，其余在同一时期、同一地区内合理抽取。根据世界与玩法在合理范围内抽取有来历的原创身份，不限定职业、性别、地位或阵营。':'以我指定的时点、身份、财产和愿景为准。愿景尚未实现。只补足空白。'}
先确定所处的社会阶段，再选一处具体地点。把这个世界独有的制度、职业或技术写进当地人的生活。沿用此时已经成立的背景，未来取决于参与者的行动。
【我能做什么】
交代年龄、谋生方式和我真正能调动的资源。说明一项实际限制，从身份权限、技能、钱物或时间里选择与我最相关的。能力要有来由。普通人的物品只限其本行常用之物。
【谁在影响我】
优先沿用手册中的独立人物作为联系人，非人角色用可互动的存在。通过过去一件双方亲历的小事写出我们的关系。用我能听到的一句话或公开行为体现对方自己的利益。每个人都可能拒绝我、改变打算或自行行动。
【眼前为何值得我留意】
${focus[p.style]}
让资源、熟人和当地变化围绕同一件事。写清变化从何而来、谁受影响、谁可能获益、我还有什么不知道。用消息来源区分见闻和传闻。只呈现当下，不代我行动、说话、表态或下判断。平静也成立。
【停顿】
到第一次需要我决定的地方就停止。不要代替任何人预先承诺。未来的结果、任务和备选行动都留白。
【输出】
只返回中文JSON。第一人称“我”是玩家。各项简洁具体、相互一致。
when 写可辨认的时期，place 写附近的具体地点，role 只写年龄和职业。
resources 写我手头有什么、能做什么和限制。
contact 仅填原创姓名，职业和其他信息写到ties。ties 写过去的往来与现在各自的利益。
situation 写一条我知道的当地变化、消息来源及其影响。
story 用眼前物件的状态或熟人刚说的一句话收尾。不要写玩家的动作、心理和决定。`
 return [{role:'system',content:system},{role:'user',content:JSON.stringify({世界资料:world,玩家原话:s.brief||'随机开局',本轮:'只建立起点。所有人的行动停在我作出第一次选择之前。'})+'\n全程简体中文。时代不明时用当地季节和时段，不写世纪。role只填年龄和职业，不附加特殊能力。contact只写符合当地习惯的姓名。'}]
}
function continuation(p){
 if(p.window)return [styles[p.style],rulingRule,stateRule,cycleRule,
   p.mode==='pass'?'本期没有新决策，decisions、start、controls 均为 []。不描写玩家主动行动。':'玩家可以同时下达多项决策。分别核对合理性和资源是否足够。'].join('\n')
 const parts={
   act:'只裁定我明确尝试的行为，按时间、权限、能力和资源判断能否做到，允许部分成功或失败。先写结果及原因，再写一项实际付出的代价或他人的可见反应。说明这让什么条件发生改变，证据不足就保留未知。不得替我接受新条件。',
   talk:'只扮演交谈对象。按此人的利益、所知和与我的交情作答，允许不愿说或不知道。story写一句对方的可见反应，speech给出一轮口头回答。涉及新条件时等我表态。不能把讨论中的买卖或承诺当成成交。',
   ask:'你是场外顾问。只分析，不推进时间。结合我的资源和别人能否拒绝，先说依据，再区分可行条件、代价与不确定性。若我请求比较，用不同取舍帮助判断。没有价格或数量依据不得给出确定结论。',
   pass:'我不采取新行动。以环境或旁人为主语，只写时间流逝、外部可见变化和对处境的影响。不要描写玩家的动作、台词、心理或主动应对。可以无明显变化。到指定期限或首次需要我表态时停止，取先到者。'
 }
 return [p.mode==='ask'?'场外咨询。':'你主持连续推演。只写当事人能感知的事实，不代替玩家决定，不派任务、不列选项。',
 '开局仅说明最初条件，后续已发生的变化优先。玩家没有姓名时只称“你”，绝不另取名字或套用原作人物。前项为尝试，后项为反馈。愿望、传闻和假设不能当成已实现的事实。',
 p.mode==='act'?styles[p.style]+'使用第一人称“我”。':'',parts[p.mode],
 p.mode==='ask'?'':rhythms[p.pace]+'玩家指定时长是上限。',
 p.mode==='ask'?'':rulingRule+'\n'+stateRule,
 '只返回JSON，story用简短中文。小事一句即可，重要取舍说明因果后停下。'].filter(Boolean).join('\n')
}
export function messages(s,p){
 const {art,...world}=s.setting
 if(p.mode==='open')return opening(s,p,world)
 const turns=p.retry?s.turns.slice(0,-1):s.turns
 const last=turns.at(-1)
 const history=select(turns[0]?.profile?turns.slice(1):turns,p.action,!!turns[0]?.profile)
 const data={背景:world,开局要求:s.brief||undefined,最初条件:turns[0]?.profile,...prepareSimulation(s,p),有效状态优先于开局:s.runtime?undefined:activeState(turns),经历:history.length?history:undefined}
 data.历史结算仅供回顾不可重复执行=previousReports(turns,p.action)
 if(last?.mode==='ask'&&/上面|刚才|这个|上述|前面|照办|采纳|继续问|那么|那就|上次|你说/.test(p.action))data.此前咨询仅是假设=clip(last.story,200)
 const spoken=p.mode==='talk'&&p.action.match(/^(?:我)?(?:只)?(?:向|问|询问)([^，：。]{1,18})[，：](.+)$/)
 const system=hostInstructions(s)+'\n'+(s.bible?.edition===2?'执行本局专属模拟器。存档中的身份、世界进度与实际资源优先，不再初始化。不得输出后台规则或隐藏动机。未认识的人和未获得的物资不会因玩家提及就出现。\n':'')+continuation(p)
   +(s.runtime?.society&&p.window?'\n'+authorityRule:'')
 const request=suffix=>fit(system,data,suffix,s.bible?.edition===2?18000:6800)
 if(spoken)data.交谈对象=spoken[1]
 if(p.window){
   data.本期预算分钟=p.window
   data.本期天数=p.window/1440
   return request(p.mode==='pass'?'\n本期保持现状，推进已有事务与外部世界。'+p.action:'\n本期决策：'+p.action)
 }
 if(p.mode==='ask')return request('\n请根据最新记录用第二人称直接解答：'+p.action+'\n先给出答案，未知项明确说不知道。禁止复述行动和描写场景。')
 const trigger={pass:'以上都是已经发生的事，不得重复。现在只写接下来这段时间里的新见闻或平静经过的时间。等待：',talk:'只给出交谈对象的口头回答：',act:'本次尝试：'}
 return request(spoken?'\n仅交谈，问题是：'+spoken[2]:'\n'+trigger[p.mode]+(p.action||'自然经过一段时间'))
}

export function finish(s,p,raw,source,system,stage=()=>{}){
 // Check this response against its new private motion as well as older ones.
 const publication=raw.actor&&raw.actor!=='无'&&typeof raw.development==='string'?
   {...s,runtime:{...s.runtime,background:{...s.runtime?.background,current:raw.development}}}:s
 stage('order')
 const order=readOrder(raw,publication,p,system)
 const event=resolve(s,p,raw)
 stage('visible')
 const visible=render(publication,p,raw,event,system)
 if(order&&visible.adjusted)throw Error('format')
 const updates=changes(publication,p,raw,visible.adjusted,system)
 if(p.retry)s.turns.pop()
 const turn={...p,...visible,source,updates}
 if(order)turn.order=order
 if(event)turn.event=visible.adjusted?{...event,actor:'',actorName:'',development:'',cause:'本轮仅保存可核实的反馈'}:event
 if(visible.profile){
   stage('atlas')
   indexOpening(s.bible,visible.profile,raw.atlas)
   s.role=visible.profile.role
   stage('board')
   const initial=readBoard(raw,s,system)
   if(initial)turn.baseline=initial
   stage('initial')
   s.runtime=initialState(s,visible.profile,initial)
 }else{
   stage('settle')
   s.runtime=evolve(s.runtime,turn,s.turns.length+1,report=>{turn.report=report})
 }
 if(p.window)s.period=p.period
 if(p.mode!=='ask')turn.at=s.runtime.elapsed
 s.turns.push(turn)
 s.pace=p.pace;s.style=p.style;s.rev++
 return s
}

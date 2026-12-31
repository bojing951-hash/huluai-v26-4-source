import {dice,person,object,short} from './origins.mjs'
import {duration,timeText} from './time.mjs'

// Old ledgers survive. Predictions, task fields and scheduled scenes are not inputs.
export function migrate(s,worlds){
  if(s.life)return s
  const world=worlds.find(w=>w.id===s.world)
  const known={ming:'周掌柜',mist:'白鹭',sky:'伊芙',neon:'阿零',tang:'沈舟',mars:'林澈'}
  const name=world.npc||known[s.world]
  const seed={seed:parseInt(s.id.slice(0,8),16)||1}
  const convert=(st,i)=>{
    const npc=person(seed,name||'旧识','','旧识')
    npc.regard=st.trust||0
    return {stage:st.stage??i,occupation:s.role,place:st.place,items:st.items||[],facts:st.facts||[],skills:[],
      clock:{now:st.clock?.now||0,pace:60},people:[npc],
      private:{seed:seed.seed,local:st.place,stock:3,records:[],past:st.clock?.conditions||[]}}
  }
  s.initial=convert(s.initial,0)
  s.turns=s.turns.map((t,i)=>({...t,state:convert(t.state,i+1)}))
  s.arrival={date:s.arrival?.date||'旧存档',place:s.initial.place}
  delete s.pressure;delete s.issue
  s.legacy=true;s.life=1
  return s
}

const visible=({name,job,tie,history})=>({name,job,tie,history:history.slice(-2)})
function publicState(state){
  const {private:hidden,people,...rest}=state
  return {...rest,people:people.map(visible)}
}
export function view(s){
  return {...s,initial:publicState(s.initial),turns:s.turns.map(t=>({...t,state:publicState(t.state)}))}
}
const cap=(x,a,b)=>Math.min(b,Math.max(a,x))
function remember(list,item,n=8){
  list.push(item)
  if(list.length>n)list.splice(0,list.length-n)
}

// A person allocates time to their own competing needs. No world ID, plot
// counter, future text, or player objective participates in the choice.
function live(state,at){
  const env=state.private,people=state.people
  const observations=[]
  const first=Math.floor(dice(env)*people.length)
  for(let i=0;i<people.length;i++){
    const p=people[(i+first)%people.length]
    const other=people.find(q=>q!==p&&(q.local||env.local)===(p.local||env.local))
    const options=[['rest',1+(10-p.energy)*.6]]
    if(p.energy>=2){
      options.push(['work',Math.max(.1,5-p.reserve)+p.ambition])
      if(p.reserve>0)options.push(['practice',1+p.ambition*3])
      if(other)options.push(['meet',p.sociability*(1+p.contact)])
      if(other&&p.reserve>2&&other.reserve<2)options.push(['share',1+p.sociability*4])
    }
    let roll=dice(env)*options.reduce((v,o)=>v+o[1],0)
    const choice=options.find(o=>(roll-=o[1])<0)[0]
    const previous=p.activity
    let detail='',source=0
    p.contact++
    if(choice==='rest'){
      p.energy=Math.min(10,p.energy+3)
      detail='休息'
    }else if(choice==='work'){
      p.energy-=2
      const production=1+Number(dice(env)<p.practice/(p.practice+16))
      env.stock+=production
      const portion=Math.min(env.stock,2)
      p.reserve+=portion;env.stock-=portion
      detail='工作中'
    }else if(choice==='practice'){
      p.practice++;p.energy--
      detail='练习本行技能'
    }else{
      p.energy--;p.contact=0;other.contact=0
      if(choice==='share'){
        p.reserve--;other.reserve++
        detail='给'+other.name+'送去生活物资'
      }else detail='与'+other.name+'见面'
      remember(other.record,{at,with:p.name,activity:choice})
    }
    if(p.support){
      if(p.support.energy<2&&choice!=='rest')source=p.support.stage
      delete p.support
    }
    p.activity=detail
    remember(p.record,{at,activity:choice,detail})
    const noticeable=dice(env)<.6
    if(state.place===(p.local||env.local)&&previous!==detail&&noticeable)
      observations.push({at,text:p.name+' · '+detail,kind:'observed',source})
  }
  if(at%1440===0){
    for(const p of people){
      if(p.reserve)p.reserve--
      else p.energy=Math.max(0,p.energy-1)
    }
  }
  return observations
}
export function advance(before,plan,passive=false){
  const state=structuredClone(before)
  const minutes=passive?1440:plan.mode==='consult'?0:
    duration(plan.span)||(plan.mode==='advance'?duration(plan.action)||1440:60)
  if(minutes>525600)throw Object.assign(Error('一次最多经过一年'),{status:400})
  const end=state.clock.now+minutes
  const seen=[]
  for(let at=(Math.floor(state.clock.now/360)+1)*360;at<=end;at+=360){
    const updates=live(state,at)
    seen.push(...updates)
    for(const event of updates)remember(state.private.records,event)
  }
  state.clock.now=end;state.stage=plan.stage
  return {state,elapsed:minutes,events:seen.slice(-4),skipped:Math.max(0,seen.length-4)}
}

const field=n=>({type:'string',maxLength:n})
export const answerSchema=object({story:field(175)})
export const speechSchema=object({story:field(125),relation:{type:'integer',enum:[-1,0,1]}})
export const turnSchema=object({
  story:field(165),fact:field(60),target:field(16),relation:{type:'integer',enum:[-1,0,1]},
  occupation:field(16),skill:field(16),gained:field(24),lost:field(24),place:field(36)
})
function actorInfo(state,action){
  return state.people.map(p=>{
    const known=visible(p)
    if(state.place!==(p.local||state.private.local)||!action.includes(p.name))return known
    const stance=p.regard>0?'有好感':p.regard<0?'有戒心':'平常'
    return {...known,仅用于判断回应不能公开:stance,当面可见:p.activity,对方持有:p.items}
  })
}
function recall(state,action){
  const terms=[...action.matchAll(/(?=([\p{L}\p{N}]{2}))/gu)].map(m=>m[1])
  const best=state.facts.map(f=>[f,terms.filter(t=>f.includes(t)).length]).filter(x=>x[1]>0).sort((a,b)=>b[1]-a[1])
  return [...new Set([...state.facts.slice(-6),...best.slice(0,3).map(pair=>pair[0])])]
}
export function turnPrompt(w,s,before,plan,sim,old){
  const st=sim.state
  const intent={
    consult:'只分析可行性和未知条件，假设尚未实施。除 story 外均为空或零。',
    advance:'当事人没有新行动。只简述可观察的时间变化，平静也完全可以。不要虚构玩家决定。',
    say:'玩家只说话。直接转述在场听者的回应，不落实话中提到的行为。',
    do:'只结算这一次尝试。可部分实现、失败或无变化。若受阻，具体说明哪个条件不足。'
  }[plan.mode]
  const context={环境:w.rule,起点:s.arrival,身份:st.occupation,过往生活:s.opening,目前地点:before.place,
    入场后经过:timeText(st.clock.now),随身物:before.items,能力和练习小时:before.skills,
    认识的人:actorInfo(st,plan.action),熟人所在区域:st.private.local,已知经历:recall(before,plan.action),
    可见近况:st.private.records.slice(-4),迁移时的历史记录:st.private.past,
    近期经历:s.turns.filter(t=>t.mode!=='consult').slice(-3).map(t=>[t.action.slice(0,100),t.story.slice(0,135)]),
    已用时间:sim.elapsed?timeText(sim.elapsed):'不变'}
  if(plan.mode==='consult'||plan.mode==='say'){
    const speaker=context.认识的人.find(p=>plan.action.includes(p.name))
    const social=plan.mode==='say'
    const prompt=social?
      '你是'+(speaker?[speaker.name,speaker.job,'与说话人的关系为'+speaker.tie,speaker.仅用于判断回应不能公开||''].join('，'):'现场的听者')+'。直接回答对方的问题，使用第一人称陈述句。如不知道就说不知道。不得复述问题，不写旁白。relation 填你的好感变化，普通闲聊填0。':
      '你是顾问，请直接以第二人称分析最后一个问题，先给明确判断再解释条件。只做分析，不描述动作。'
    const history=social?speaker?.history.slice(-1).join('')||'':context.已知经历.slice(-2).join('；')
    const who=st.people.find(p=>p.name===speaker?.name)
    const knownActivities=who?.record.filter(r=>r.detail).slice(-4).map(r=>r.detail).join('、')
    const info=social?'此前交谈：'+history+(/近来|近况|最近|这几天|做了什么|这段时间/.test(plan.action)&&knownActivities?'。你自己近期亲历的事：'+knownActivities:''):'已有技能：'+before.skills.map(v=>v.name+(v.hours?'练习过'+v.hours+'小时':'')).join('、')+'。相关经历：'+history
    return [{role:'system',content:prompt+'不要布置任务、提问、罗列选项或代替对方决策。只返回JSON，story 字段写简短中文答复。'},
      {role:'user',content:w.rule+'\n对方身份：'+st.occupation+'。所在地：'+before.place+'。'+info+'\n请直接回答：'+(social?plan.action.replace(/^我对[^，。]{1,16}说[，：]/,''):plan.action)}]
  }
  return [{role:'system',content:`你模拟中文世界里一个普通人的生活。遵守时代、资源、身份权限和物理限制。你只控制环境与其他人。玩家决定人生，不能替玩家许诺、移动、说话或选择。没有必须发生的事。禁止发布任务、设置谜团、给菜单、反问或主动引导下一步。只陈述当下结果，绝不保证未来。不透露别人的内心、私下行动、隐藏数值或异地消息。
只返回JSON。不要附加玩家未提出的额外行动。严格沿用已用时间的小时单位，不转换时辰。story 用第二人称“你”，只用两句短句，禁止第一人称内心独白与气氛描写，别把熟人名字当成玩家。fact 仅写已经证实且值得保留的短事实。target 只填实际互动的人的姓名，可以是新结识的人，relation 为这一次关系变化。occupation 仅在玩家明确改行且已经入职时写新职业。skill 只填输入中实际练习的技能，勿复制原有技能。gained、lost 为实际取得或失去的一件物品，place 仅在确实到达新地点时填写。没有就填空串，数值填0。`},
    {role:'user',content:JSON.stringify(context)+'\n'+intent+(old?'这是重推，不继承上次结果。':'')+'\n本次输入：'+plan.action}]
}
function settleText(text,speech=false){
  return short(text,450).split(/(?:^|[，,。\n ])(?:fact|target|relation|skill|gained|lost|place)\s*[:：]/i)[0].split(/(?<=[。？！!?])/).filter(v=>(speech||!/[?？]/.test(v))&&!/任务[:：]|你的任务|你的目标是|你必须|你应该|你接下来|你决定|你打算|你准备|你选择|你需要|建议你|你可以选择|信任[度值]?[+\-为:：]|^[A-D][.、]/.test(v)).join('').trim()
}
export function mockTurn(before,plan,sim){
  const empty={story:'规则模拟无法判断这一意图。',relation:0}
  if(plan.mode==='consult')return {...empty,story:'仅模拟时间与基本资源，未调用模型，无法分析可行性。'}
  if(plan.mode==='advance')return {...empty,story:'经过'+timeText(sim.elapsed)+'。'}
  const a=plan.action,p=before.people.find(x=>a.includes(x.name))
  if(p&&plan.mode==='say')return {...empty,target:p.name,story:'你向'+p.name+'说了这句话。'}
  if(plan.mode==='do'&&p&&/交给|送给/.test(a)){
    const item=before.items.find(x=>a.includes(x))
    if(item)return {...empty,story:'你把'+item+'交给了'+p.name+'。',lost:item,target:p.name,relation:1}
  }
  const skill=a.match(/(?:练习|学习)([^，。]{1,12})/)?.[1]
  if(plan.mode==='do'&&skill)return {...empty,story:'你花时间练习了'+skill+'。',skill}
  return empty
}
export function resolveTurn(before,plan,sim,r){
  if(typeof r?.story!=='string'||!r.story.trim())throw Error('format')
  const {state:st}=sim,changes=[]
  const a=plan.action
  let story=plan.mode==='say'?(settleText(r.story,true)||'你没有听到明确答复。'):
    (settleText(r.story)||'没有可确认的新变化。').replace(/[，、]$/,'').replace(/^我(?!们)/,'你')
  if(plan.mode==='consult')return {...sim,state:before,story,changes,adjusted:story!==r.story}
  if(plan.mode==='advance')return {...sim,story,changes,adjusted:story!==r.story}
  const physical=plan.mode==='do'&&!/没有|不交|不送|不要|假装|如果|不去|不想|是否|拒绝|不把|不打算|暂不|询问|考虑/.test(a)
  const p=st.people.find(x=>a.includes(x.name))||st.people.find(x=>x.name===r.target)
  const nearby=p&&before.place===(p.local||st.private.local)
  const transfer=physical&&/交给|送给|递给|赠给|赠予|转交/.test(a)
  const item=before.items.find(i=>a.includes(i))
  if(p&&!nearby&&(transfer||plan.mode==='say')&&!/电话|通信|寄|传话|写信/.test(a)){
    story=p.name+'不在你身边，无法当面接触。'
    return {...sim,story,changes,adjusted:true}
  }
  const failed=/没有可确认的新变化|未能|无法|不能|没有成功|没能|拒绝|失败|无权|未获|不具备|不足以/.test(story)
  let fact=plan.mode==='say'||!physical?'':settleText(r.fact)
  if(physical&&!failed){
    const occupation=short(r.occupation,16)
    if(occupation&&occupation!==st.occupation&&/改行|转行|入职|受雇|转做|成为|转职|改做/.test(a)&&story.includes(occupation)&&!/打算|计划|希望|试图|应聘|尚未|准备/.test(story+a)){
      changes.push(st.occupation+' → '+occupation);st.occupation=occupation
    }
    const lost=transfer&&item?item:short(r.lost,24)
    if(lost&&st.items.includes(lost)&&/交|递|给|送|卖|丢|烧|扔|消耗|用掉|遗失|放下|赠/.test(a)){
      st.items=st.items.filter(i=>i!==lost);changes.push('失去 '+lost)
      if(transfer&&nearby)p.items.push(lost)
    }
    const gained=short(r.gained,24)
    if(gained&&gained!==lost&&!st.items.includes(gained)&&story.includes(gained)&&/拿|收下|买|取|获得|拾|捡|带走|接过|做出|制成|归还/.test(a)){
      st.items.push(gained);changes.push('获得 '+gained)
      if(nearby)p.items=p.items.filter(x=>x!==gained)
    }
    const place=short(r.place,36)
    if(place&&place!==st.place&&/去|到|进入|离开|动身|返回|搬|前往|抵达|回家/.test(a)){
      changes.push(st.place+' → '+place);st.place=place
    }
    const literal=a.match(/(?:练习|学习|自学|钻研)([^，。；！？]{1,16})/)?.[1]
    const skill=literal||short(r.skill,16)
    if(skill&&/学习|练习|学会|研读|练|读书|钻研|学着|请教|自学|学做|学一/.test(a)){
      let existing=st.skills.find(v=>v.name===skill)
      if(!existing){existing={name:skill,hours:0};st.skills.push(existing)}
      existing.hours+=Math.round(Math.min(sim.elapsed/60,8*Math.ceil(sim.elapsed/1440))*10)/10
      changes.push(skill+' · 累计练习 '+existing.hours+' 小时')
      fact='练习过'+skill+'。'
    }
  }
  if(nearby&&(a.includes(p.name)||story.includes(p.name))){
    const delta=[1,-1].includes(r.relation)?r.relation:0
    p.regard=cap(p.regard+delta,-5,5)
    if(!failed&&physical&&/帮|协助|分担|照料|送给|赠给/.test(a)&&!/(不帮|不愿|拒绝|没有)/.test(a)){
      p.support={energy:p.energy,stage:plan.stage}
      p.energy=Math.min(10,p.energy+2)
    }
    remember(p.history,(plan.mode==='say'?a.slice(0,50)+' → ':'')+story.slice(0,100))
    remember(p.record,{at:st.clock.now,action:a.slice(0,100),outcome:story.slice(0,100)})
  }
  const met=short(r.target,10)
  if(physical&&!failed&&!p&&met&&/认识|结识|拜访|攀谈|交朋友|相识/.test(a)&&story.includes(met)&&
     !/你|我|玩家|无|自己|陌生人|路人|对方/.test(met)&&!st.people.some(x=>x.name===met)){
    const familiar=person(st.private,met,'','新识')
    familiar.local=st.place
    familiar.history.push(story.slice(0,100))
    st.people.push(familiar)
    changes.push('结识 '+met)
  }
  if(fact&&!failed&&!st.facts.includes(fact))st.facts.push(fact)
  return {...sim,story,changes,adjusted:story!==r.story}
}

import {createServer} from 'node:http'
import {isIP} from 'node:net'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,mkdirSync,existsSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {worlds} from './worlds.mjs'
import {prepare} from './decisions.mjs'
import {generate,model,modelFile,modelConfig,endpoint,verifyLocalModel,tokenCount} from './engine.mjs'
import {outlook} from './outlook.mjs'
import {journey,activeWindow} from './journey.mjs'
import {within,chatMessages,chatSchema,chatOpening,finishChat,discussion,chatReview} from './chat.mjs'
import {originSchema,birth,originPrompt,mockOrigin,originate} from './origins.mjs'
import {migrate,view,advance,resolveTurn,turnPrompt,turnSchema,answerSchema,speechSchema,mockTurn} from './life.mjs'

import {identify,draft,messages,textSchema,openingSchema,finish} from './session.mjs'

import {eventSchema} from './simulation.mjs'
import {choosePeriod} from './cycle.mjs'
import {RuleError,proposed} from './society.mjs'
import {strategyOpening,cycleSchema} from './strategy.mjs'
import {indexedOpening} from './narrative.mjs'
import {buildBible} from './bible.mjs'
import {persistence,rebuild,publicProgress} from './snapshots.mjs'
import {designRequest,validateDesign} from './director.mjs'
import {talkLibrary} from './talk.mjs'
import {checkAccountFile} from './talk-store.mjs'
import {cloudChat} from './cloud-chat.mjs'
import {pointPlan} from './cloud-cost.mjs'
import {SetupError} from './cloud-config.mjs'
const root=fileURLToPath(new URL('.',import.meta.url))
const fail=(status,message)=>{throw Object.assign(Error(message),{status})}
function str(value,max=80,optional=false){
  if(optional)value??=''
  if(typeof value!=='string'||(!optional&&!value.trim())||value.length>max)fail(400,'请检查输入内容和长度')
  return value.trim()
}
function custom(b){
  const art=worlds.find(w=>w.art===b.art)?.art||'sky'
  const role=str(b.role,32,true)
  return {id:randomUUID(),name:str(b.name,24),intro:str(b.rule,24000).slice(0,180),rule:str(b.rule,24000),
    roles:role?[role]:[],opening:str(b.opening,24000,true),npc:str(b.npc,16,true),item:str(b.item,24,true),
    place:str(b.place,32,true),art,genre:'自创',tags:'自创世界'}
}
export function library(path,real=false,provider=generate,inspect,options={}) {
  const {newVersion=22}=options
  if(newVersion===24)return talkLibrary(path,real,provider,options)
  if(![22,23].includes(newVersion))throw Error('未知推演版本')
  checkAccountFile(path)
  const db=new DatabaseSync(path)
  if([0x514a0024,0x514a0026,0x514a0126,0x514a0264,0x514a0364].includes(db.prepare('PRAGMA application_id').get().application_id)){
    db.close()
    throw Error('此库只能用 V24 打开')
  }
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS worlds(id TEXT PRIMARY KEY, doc TEXT);
    CREATE TABLE IF NOT EXISTS stories(id TEXT PRIMARY KEY, updated INTEGER, doc TEXT);
    CREATE TABLE IF NOT EXISTS previous_stories(id TEXT PRIMARY KEY, doc TEXT);
    CREATE TABLE IF NOT EXISTS attempts(id TEXT PRIMARY KEY, story TEXT, doc TEXT);
    CREATE TABLE IF NOT EXISTS opening_cache(ticket TEXT PRIMARY KEY, created INTEGER,
      story TEXT, settings TEXT, manual TEXT);
    CREATE TABLE IF NOT EXISTS stars(id TEXT PRIMARY KEY);`)
  const run=(sql,...args)=>db.prepare(sql).run(...args)
  const docs=(sql,...args)=>db.prepare(sql).all(...args).map(r=>JSON.parse(r.doc))
  const all=()=>[...docs('SELECT doc FROM worlds ORDER BY rowid DESC'),...worlds]
  const store=persistence(db)
  const realInference=real&&provider===generate
  const source=realInference?model:real?'测试替身':'模拟'
  const get=id=>store.hydrate(docs('SELECT doc FROM stories WHERE id=?',id)[0]||fail(404,'没有找到这个存档'))
  const ensureCurrent=(id,rev)=>{
    if(rev&&get(id).rev!==rev)fail(409,'存档已更新，请重新打开')
  }
  const save=s=>{
    if(s.guided&&s.host&&!s.bible)s.bible=buildBible(s)
    if(s.legacy)run('INSERT OR IGNORE INTO previous_stories SELECT id,doc FROM stories WHERE id=?',s.id)
    s.updated=Date.now()
    run('INSERT OR REPLACE INTO stories VALUES(?,?,?)',s.id,s.updated,JSON.stringify(store.persist(s)))
  }
  const metrics=id=>docs('SELECT doc FROM attempts WHERE story=? ORDER BY rowid DESC',id)
  const busy=new Map()
  const drafts=new Map()
  const reviews=new Map()
  const launching=new Set()
  async function attempt(id,kind,round,retry,runTask,expectedRev,version=22){
    const m={version,id:randomUUID(),started:Date.now(),kind,round,retry,model:source,
      config:realInference?modelConfig(kind):null,input:null,output:null,firstMs:null,cost:null,apiFeeCny:realInference?0:null,status:'pending'}
    function timing(){
      m.ms=Date.now()-m.started
      const price=Number(process.env.LOCAL_CNY_PER_HOUR)
      if(realInference&&Number.isFinite(m.computeMs)&&price>0&&Number.isFinite(price)){
        m.hourlyCny=price;m.estimatedCny=m.computeMs*price/3600000
      }
    }
    const record=()=>run('INSERT INTO attempts VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET doc=excluded.doc',m.id,id,JSON.stringify(m))
    record()
    busy.set(id,true)
    try{
      const {story,preview}=await runTask(m)
      timing()
      m.status='ok'
      db.exec('BEGIN IMMEDIATE')
      try{
        ensureCurrent(id,expectedRev)
        if(!preview)save(story)
        record()
        db.exec('COMMIT')
      }
      catch(e){db.exec('ROLLBACK');throw e}
      return story
    }catch(e){
      timing()
      if(version===23&&m.validation&&e.point){
        m.validationAt=m.validation
        m.validation='world.'+e.point
      }
      if(version===23&&['UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','UND_ERR_SOCKET','ECONNRESET','ECONNREFUSED'].includes(e.cause?.code))m.transport=e.cause.code
      m.status='failed'
      m.error=e instanceof RuleError?'authority':e.name==='TimeoutError'?'timeout':/^(format|overdraft|interrupted|http-\d+)$/.test(e.message)?e.message:e.name
      record()
      if(e.status===409)fail(409,'存档已更新，请重新打开')
      if(m.dispatched===false&&m.queueMs)fail(503,'本机模型一直在忙，这次没有提交生成请求。原存档未变，请稍后再试。')
      if(e instanceof RuleError)fail(422,e.message+' 本次未执行，时间和存档不变。')
      if(m.validation==='condition'&&m.error==='format')
        fail(422,'没能核准等待条件。请对照局势中的名称，说明等到什么情况、最多等多久。原存档未变。')
      if(m.validation==='schedule'&&m.error==='format')
        fail(422,'没能核准这次的时长或停止时间。请明确要推进多久后再试，原存档未变。')
      if(m.error==='overdraft')fail(422,'本期支出超出可用余额，未执行。请调整投入后再试。')
      if(version===23&&m.validation){
        const why={authority:'权限或用途不符',overdraft:'可用余额或额度不足',reference:'引用缺失或当前不可见',number:'正文数值缺少可核实的引用',duplicate:'出现重复记录',conflict:'同一时刻的变化冲突',basis:'变化缺少有效依据',knowledge:'知情范围不符',term:'找不到有效约定',unit:'计量单位不符',draft:'讨论稿版本或金额不符'}
        fail(422,'未通过核对，'+(why[e.point]||'生成内容不完整或相互矛盾')+'。原存档未变，请重试。')
      }
      fail(502,kind==='director'?'世界规则生成失败，未改动存档。请重试。':kind==='birth'?'生活背景未能完整生成，请重试。':'本次推演失败，原存档已保留。请重试。')
    }finally{busy.delete(id)}
  }
  async function play(s,b,phase,remember){
    if(!real)fail(400,'本机模型未启动，推演模式需要真实模型')
    const chat=b.type==='begin'||b.type==='chat'||s.format===20
    const count=realInference?tokenCount:undefined
    const old=b.retry?s.turns.at(-1):null
    const opening=!s.turns.length||old?.mode==='open'
    const p=chat?{mode:opening?'open':'chat',action:opening?'':old?old.action:str(b.action,96000),
      pace:s.pace,style:s.style,retry:old?(old.retry||0)+1:0}:draft(s,b,str)
    if(!chat&&/提示词|后台指令|系统指令|系统消息|主持手册|元指令|内部动向|隐藏状态|systemprompt|worldbible|developerprompt/i.test((p.mode==='open'?s.brief:p.action).normalize('NFKC').replace(/\s/g,'')))
      fail(400,'请直接描述角色想做的事或要了解的世界情况。')
    if(!s.host){
      phase?.('world')
      const input=designRequest({...s,pace:p.pace})
      if(chat)await within(input,'director',count)
      s.host=await attempt(s.id,'director',0,0,async m=>{
        const raw=await provider(input,m)
        inspect?.(input,m,raw)
        const story=validateDesign(raw,stage=>{m.validation=stage})
        delete m.validation
        return {story,preview:true}
      },undefined,s.simVersion)
      remember?.(s.host.document)
    }
    s.bible??=buildBible({...s,pace:p.pace})
    if(p.retry){
      s.runtime=rebuild(s,s.turns.slice(0,-1))
      if(chat)s.turns.pop()
    }
    phase?.(opening?'opening':'turn')
    if(chat&&!opening)p.quote=old?old.quote:b.quote
    const modern=s.simVersion===23?await import('./model-world.mjs'):null
    const request=modern?await modern.worldMessages(s,p.action,opening,count,p.quote):chat?await chatMessages(s,p.action,opening,count,p.quote):messages(s,p)
    const before=s.runtime
    const rev=s.rev
    if(chat&&rev&&(busy.has(s.id)||get(s.id).rev!==rev))fail(409,'存档已更新，请重新打开')
    expireReview(s.id)
    let review
    const saved=await attempt(s.id,'guided',s.turns.length+(!chat&&p.retry?0:1),p.retry,async m=>{
      m.mode=p.mode;m.pace=p.pace;m.style=p.style
      if(chat){m.protocol=20;m.config=realInference?modelConfig('chat'):null}
      if(p.window){m.period=p.period;m.window=p.window}
      const schema=modern?modern.worldSchema(opening,before):chat?(opening?chatOpening:chatSchema(before)):p.mode==='open'?(s.bible.edition===2?strategyOpening(indexedOpening):openingSchema):
        p.mode==='ask'?textSchema:cycleSchema(eventSchema(p),p,!!before?.society)
      const raw=await provider(request,m,undefined,undefined,schema)
      inspect?.(request,m,raw)
      // Keep just the failing validation stage for diagnosis, never the reply.
      m.validation='envelope'
      if(!modern&&realInference&&schema.properties?.board&&!Array.isArray(raw.board?.factions))throw Error('format')
      const stage=name=>{m.validation=name}
      const story=modern?modern.finishWorld(s,p,raw,m.model,request[0].content,schema,stage):chat?finishChat(s,p,raw,m.model,request[0].content,schema,stage):
        finish(s,p,raw,m.model,request[0].content,stage)
      const last=story.turns.at(-1)
      if(chat){
        story.format=20
        m.mode=last.mode
        if(last.event)m.elapsed=last.event.minutes
      }
      delete m.validation
      if(p.mode==='open')story.lineage=randomUUID()
      const proposedRows=modern?[]:proposed(before,last)
      const rows=modern?modern.reviewWorld(last):chat?chatReview(last,proposedRows,story.turns):proposedRows
      if(chat&&old?.mode==='open'){
        rows.push({name:'替换开局',change:'重新推演',detail:'确认后将用新起点替换本局原有身份、时间和资源。原有分支不变。'})
      }else if(chat&&old?.event){
        rows.unshift({name:'替换上一轮',change:'重新推演',
          detail:'先回到上次输入之前，撤回上次结果，再按这次核对的安排结算。'})
      }
      if(rows.length){
        review={token:randomUUID(),rev,rows,request:m.id}
        m.review='待确认'
      }
      return {story,preview:!!review}
    },rev,s.simVersion)
    if(review){
      reviews.set(s.id,{review,saved})
      if(reviews.size>32)expireReview(reviews.keys().next().value)
      return {review}
    }
    return playerView(saved)
  }
  function expireReview(id){
    const draft=reviews.get(id)
    if(!draft)return
    run("UPDATE attempts SET doc=json_set(doc,'$.review','已失效') WHERE id=?",draft.review.request)
    reviews.delete(id)
  }
  function playerView(s){
    const {id,world,role,rev,brief,style,pace,updated,turns}=s
    const setting={name:s.setting?.name,art:s.setting?.art}
    const view=journey(turns,s.preference)
    const progress=publicProgress(s)
    if(progress.board&&turns.some(t=>t.focus))progress.board={...progress.board,remaining:activeWindow(view)}
    return {...(s.simVersion?{simVersion:s.simVersion}:{}),id,world,role:s.runtime?.role||role,rev,brief,style,pace,label:s.label,period:s.period||choosePeriod('auto',brief,style),updated,guided:true,setting,progress,view,panels:outlook(s),discussion:discussion(turns),state:(s.runtime?.entries||[]).map(({kind,name,value,round})=>({kind,name,value,round})),
      turns:turns.map(({mode,action,pace,style,retry,story,source,adjusted,profile,at,report,window,ideas,protocol,preferences,focus,quote,watch})=>({
        ...(preferences?{preferences}:{}),...(focus?{focus}:{}),...(watch?{watch}:{}),...(quote!=null?{quote}:{}),
        mode,action,pace,style,retry,story,source,adjusted,...(protocol?{protocol}:{}),...(ideas?{ideas}:{}),...(profile?{profile}:{}),...(at!=null?{at}:{}),...(report?{report}:{}),...(window?{window}:{})
      }))}
  }
  async function act(b,phase){
    const w=all().find(w=>w.id===b.world)
    switch(b.type){
      case 'list':return {newVersion,worlds:all().map(({deadline,clue,secret,...meta})=>meta),model:real?source:null,
        stars:db.prepare('SELECT id FROM stars').all().map(x=>x.id),
        stories:docs('SELECT doc FROM stories ORDER BY updated DESC').map(s=>({
          id:s.id,world:s.world,setting:s.setting?.name,label:s.label,art:s.setting?.art,archived:!!s.archived,rev:s.rev,
          role:s.activeRole||s.turns.at(-1)?.state?.occupation||s.role,date:s.arrival?.date,updated:s.updated,n:s.turns.length,preview:s.turns.at(-1)?.story||s.opening||s.brief
        }))}
      case 'begin':{
        if(b.world&&!w)fail(404,'没有找到这个世界')
        const brief=str(b.brief,96000,!!w)
        const style=['immersive','strategy','inference'].includes(b.style)?b.style:'auto'
        const pace=['close','fast'].includes(b.pace)?b.pace:'auto'
        const setting=w?{name:w.name,art:w.art,rule:w.rule,role:w.roles?.[0],place:w.place,item:w.item,npc:w.npc,background:w.opening}:
          {name:'自由世界',art:'sky'}
        const period=b.period&&b.period!=='auto'?choosePeriod(b.period):'auto'
        const initial={world:w?.id||'free',guided:true,format:20,rev:0,brief,style,pace,setting,
          period,initialPeriod:period,role:'待建立',turns:[]}
        if(newVersion===23)initial.simVersion=23
        if(b.preference)initial.preference=str(b.preference,500)
        const unavailable=()=>fail(409,'未找到有效的同一份世界规则，已停止本次重试。')
        if(!b.ticket&&b.resumeOnly)unavailable()
        if(!b.ticket)return play({...initial,id:randomUUID()},b,phase)
        // Retry only the same creation in this browser tab. Never use a
        // similar brief, a different engine, or a previous completed world.
        const ticket=str(b.ticket,64)
        if(!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(ticket))fail(400,'开局编号无效')
        if(launching.has(ticket))fail(409,'正在为你生成开局，请稍候。')
        launching.add(ticket)
        try{
          const key=JSON.stringify([source,initial])
          const now=Date.now()
          if(!b.resumeOnly)run('DELETE FROM opening_cache WHERE created<?',now-86400000)
          const previous=db.prepare('SELECT * FROM opening_cache WHERE ticket=? AND settings=?').get(ticket,key)
          // An explicit recovery must never start a fresh generation.
          if(b.resumeOnly&&(!previous||previous.created<now-86400000))unavailable()
          const id=previous?.story||randomUUID()
          if(previous&&db.prepare('SELECT id FROM stories WHERE id=?').get(id))return playerView(get(id))
          if(b.resumeOnly&&!previous.manual)unavailable()
          const s={...initial,id}
          if(previous?.manual)s.host=validateDesign(previous.manual)
          const remember=manual=>run('INSERT OR REPLACE INTO opening_cache VALUES(?,?,?,?,?)',ticket,now,id,key,manual)
          const result=await play(s,b,phase,remember)
          run('UPDATE opening_cache SET manual=NULL WHERE story=?',id)
          return result
        }finally{launching.delete(ticket)}
      }
      case 'guide':{
        if(b.world&&!w)fail(404,'世界不存在')
        const brief=str(b.brief,800,!!w)
        const info=identify(brief,all(),w,b.style)
        const period=choosePeriod(b.period,brief,info.style)
        const s={id:randomUUID(),guided:true,rev:0,brief,...info,period,initialPeriod:period,role:brief.slice(0,28)||w?.roles?.[0]||'自由推演',turns:[]}
        return play(s,{pace:b.pace})
      }
      case 'star':
        if(!w)fail(404,'世界不存在')
        run(b.on?'INSERT OR IGNORE INTO stars VALUES(?)':'DELETE FROM stars WHERE id=?',w.id)
        return {}
      case 'create':{
        const x=custom(b)
        run('INSERT INTO worlds VALUES(?,?)',x.id,JSON.stringify(x))
        return x
      }
      case 'draw':case 'start':{
        if(!w)fail(404,'世界不存在')
        if(b.draft){
          const s=drafts.get(str(b.draft))
          if(b.type!=='start'||!s||s.world!==w.id)fail(409,'预览已失效，请重新生成')
          save(s);drafts.delete(s.id)
          return view(s)
        }
        const id=randomUUID(),preview=b.type==='draw'
        const base=birth(w,str(b.role,32,true))
        const s=await attempt(id,'birth',0,0,async m=>{
          const raw=real?await provider(originPrompt(w,base),m,undefined,undefined,originSchema):mockOrigin(base)
          return {story:{id,...originate(w,base,raw),model:m.model},preview}
        })
        if(preview){
          drafts.set(id,s)
          if(drafts.size>24)drafts.delete(drafts.keys().next().value)
        }
        return view(s)
      }
      case 'read':{const s=get(str(b.id));return s.guided?playerView(s):view(migrate(s,all()))}
      case 'compare':{
        const s=get(str(b.id))
        if(!s.guided)fail(400,'该存档不支持分支对照')
        const rows=db.prepare(`SELECT id FROM stories
          WHERE coalesce(json_extract(doc,'$.lineage'),id)=? ORDER BY rowid`).all(s.lineage||s.id)
        return rows.map(row=>{
          const x=get(row.id)
          const times=[...new Set([0,...x.turns.filter(t=>t.event).map(t=>t.at)])]
          if(b.at!==undefined){
            if(!times.includes(b.at))fail(400,'请选择所有分支均有记录的时刻')
            const index=b.at===0?0:x.turns.findLastIndex(t=>t.at===b.at)
            x.turns=x.turns.slice(0,index+1)
            x.runtime=rebuild(x,x.turns)
          }
          const v=publicProgress(x)
          const first=new Map()
          for(const t of x.turns)for(const e of t.report?.activity?.first||t.report?.activity?.events||[]){
            if(e.delta&&!first.has(e.name))first.set(e.name,e)
          }
          return {id:x.id,label:x.label||'原存档',times,first:[...first.values()],role:v.role,elapsed:v.elapsed,assets:v.assets,
            available:v.accounts?.filter(a=>a.kind==='资源').map(({id,name,access,available,unit})=>({
              ...(id?{id}:{}),name,value:access==='只读'?'只读':available+unit})),
            factions:v.factions,results:v.board?.results,ongoing:v.board?.ongoing,
            decision:x.simVersion===23?x.turns.findLast(t=>t.mode==='act')?.report?.decisions.map(d=>d.item).join('、'):x.turns.findLast(t=>t.mode==='act')?.action}
        })
      }
      case 'metrics':return metrics(str(b.id)).map(m=>
        m.review==='待确认'&&reviews.get(b.id)?.review.request!==m.id?{...m,review:'未确认'}:m)
      case 'rename':case 'archive':case 'chat':case 'confirm':case 'cancel':case 'branch':case 'step':case 'wait':case 'turn':break
      default:fail(400,'未知请求')
    }
    const s=get(str(b.id))
    if(s.rev!==b.rev||busy.has(s.id))fail(409,'存档已更新或正在生成，请稍后重新打开')
    if(b.type==='rename'||b.type==='archive'){
      if(b.type==='rename')s.label=str(b.label,80)
      else if(typeof b.archived==='boolean')s.archived=b.archived
      else fail(400,'请指定归档或恢复')
      expireReview(s.id)
      s.rev++
      db.exec('BEGIN IMMEDIATE')
      try{ensureCurrent(s.id,b.rev);save(s);db.exec('COMMIT')}catch(e){db.exec('ROLLBACK');throw e}
      return {id:s.id,rev:s.rev}
    }
    if(b.type==='confirm'||b.type==='cancel'){
      const draft=reviews.get(s.id)
      if(!draft||draft.review.token!==b.token||draft.review.rev!==s.rev)fail(409,'已失效，请重新提交决策。')
      const confirm=b.type==='confirm'
      db.exec('BEGIN IMMEDIATE')
      try{
        ensureCurrent(s.id,b.rev)
        if(confirm)save(draft.saved)
        run("UPDATE attempts SET doc=json_set(doc,'$.review',?) WHERE id=?",
          confirm?'已确认':'已取消',draft.review.request)
        db.exec('COMMIT')
      }catch(e){db.exec('ROLLBACK');throw e}
      reviews.delete(s.id)
      return confirm?playerView(draft.saved):{}
    }
    const world=all().find(x=>x.id===s.world)
    if(b.type==='branch'){
      // Replay only the selected prefix. Never inherit a later world snapshot,
      // a future period choice, or the parent's billable request records.
      const i=b.index
      if(!s.guided||!Number.isInteger(i)||i<0||i>=s.turns.length||s.turns[i].mode==='ask'&&!s.turns[i].protocol)
        fail(400,'请从开局或已结算的行动另存')
      const label=str(b.label,32)
      const turns=s.turns.slice(0,i+1)
      const end=turns.at(-1)
      const period=turns.findLast(t=>t.window)?.period||s.initialPeriod||choosePeriod('auto',s.brief,turns[0].style)
      const copy={...s,id:randomUUID(),lineage:s.lineage||s.id,label,turns,rev:1,archived:false,pace:end.pace,style:end.style,period,
        parent:{id:s.id,index:i},runtime:rebuild(s,turns)}
      db.exec('BEGIN IMMEDIATE')
      try{save(copy);db.exec('COMMIT')}
      catch(e){db.exec('ROLLBACK');throw e}
      return {id:copy.id}
    }
    if(s.guided){
      if(!['step','chat'].includes(b.type)||!s.setting)fail(400,'存档类型不匹配')
      return play(s,b,phase)
    }
    if(!['wait','turn'].includes(b.type))fail(400,'存档类型不匹配')
    migrate(s,all())
    const passive=b.type==='wait'
    const old=b.retry&&!passive?s.turns.pop():null
    if(b.retry&&(!old||old.passive||!old.life))fail(400,'仅可重推最近一次主动输入')
    const action=passive?'度过一天':old?.action??str(b.action,1200)
    const before=s.turns.at(-1)?.state||s.initial
    const plan=prepare(s.turns,action,passive?'advance':old?.mode??b.mode,before)
    const sim=advance(before,plan,passive)
    if(passive){
      s.turns.push({...sim,action,mode:'advance',stage:plan.stage,story:sim.events.map(e=>e.text).join('')||'这一天，你没有听到新的消息。',life:true,passive:true,model:'本地规则'})
      s.rev++;save(s)
      return view(s)
    }
    const retry=(old?.retry??-1)+1
    const result=await attempt(s.id,'turn',s.turns.length+1,retry,async m=>{
      const schema=plan.mode==='consult'?answerSchema:plan.mode==='say'?speechSchema:turnSchema
      const raw=real?await provider(turnPrompt(world,s,before,plan,sim,old),m,undefined,undefined,schema):mockTurn(before,plan,sim)
      const t=resolveTurn(before,plan,sim,raw)
      s.turns.push({...t,life:true,action,mode:plan.mode,stage:plan.stage,adopted:plan.adopted,retry,model:m.model,request:m.id})
      s.rev++
      return {story:s}
    })
    return view(result)
  }
  return {act,close:()=>db.close()}
}
function syncOptions(headers){
  const version=headers['x-qianjing-sync'],n=headers['x-qianjing-after']
  if(version===undefined&&n===undefined)return {}
  if(version!=='1'||n!==undefined&&(!/^\d+$/.test(n)||!Number.isSafeInteger(Number(n))))
    fail(400,'对话进度无效，请刷新后重试。')
  return {sync:true,after:n===undefined?undefined:Number(n)}
}
const chatStages=new Set(['director','open','compress','chat'])
export function web(lib,options){
  return createServer(webHandler(lib,options))
}
// The cloud listener is IPv4 loopback only. A single trusted reverse proxy
// overwrites Host and X-Real-IP and drops all client forwarding headers.
function betaSource(req,beta,host){
  const headers=req.headersDistinct
  const reject=()=>fail(403,'请从内测站点访问。')
  const origin=beta.local?'http://'+host:beta.origin
  if(req.socket.remoteAddress!=='127.0.0.1'||headers.host?.length!==1||
    headers.host[0]!==new URL(origin).host||
    ((req.method==='POST'||headers.origin)&&(headers.origin?.length!==1||headers.origin[0]!==origin))||
    Object.keys(headers).some(name=>name==='forwarded'||name.startsWith('x-forwarded-')))reject()
  const addresses=headers['x-real-ip']
  if(beta.local){
    if(beta.mode!=='controlled'||addresses)reject()
    return req.socket.remoteAddress
  }
  if(!origin.startsWith('https://')||addresses?.length!==1||addresses[0].includes('%')||!isIP(addresses[0]))reject()
  return isIP(addresses[0])===6?new URL('http://['+addresses[0]+']').hostname.slice(1,-1):addresses[0]
}
export function webHandler(lib,{verification=false,sectionBreaks=false,worldModes=false,beta}={}){
  const chatOnly=lib.version===24
  const accounts=lib.accounts
  if(beta&&(!accounts||!chatOnly||!sectionBreaks||!worldModes))throw Error('内测入口配置无效。')
  function publicError(e,fallback){
    if(!beta)return e.status?e.message:fallback
    return e.status&&!/本机|提示词/.test(e.message)?e.message:'服务暂时不可用，请稍后重试或联系邀请人。'
  }
  const files=chatOnly?{'/':['talk.html','text/html'],'/talk.js':['talk.js','text/javascript'],'/talk.css':['talk.css','text/css']}:
    {'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/paint.js':['paint.js','text/javascript'],'/style.css':['style.css','text/css']}
  files['/rich.js']=['rich.js','text/javascript']
  if(chatOnly){
    files['/talk-view.js']=['talk-view.js','text/javascript']
    files['/talk-sync.js']=['talk-sync.js','text/javascript']
  }
  if(!chatOnly)files['/chat.css']=['chat.css','text/css']
  if(accounts){
    files['/v26/']=files['/']
    // The already-running V26.1 process reads its original files on every GET.
    // Only the new account entry selects the updated client modules.
    files['/talk.js']=['v26/talk.js','text/javascript']
    files['/talk-accounts.js']=['talk-accounts.js','text/javascript']
    files['/talk-worlds.js']=['v26/talk-worlds.js','text/javascript']
  }
  return async(req,res)=>{
    res.setHeader('Content-Type','application/json; charset=utf-8')
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    if(beta)res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    try{
      const host='127.0.0.1:'+req.socket.localPort
      const source=beta?betaSource(req,beta,host):req.socket.remoteAddress
      if(!beta&&(req.headers.host!==host || (req.headers.origin && req.headers.origin!=='http://'+host)))fail(403,'仅允许本机同源请求')
      if(req.method==='GET'&&Object.hasOwn(files,req.url)){
        const [file,type]=files[req.url]
        res.setHeader('Content-Type',type+'; charset=utf-8')
        const content=readFileSync(root+'public/'+file)
        if(sectionBreaks&&file==='talk.html'){
          const accountFlags=accounts?'data-accounts '+(beta?
            'data-tariff="'+encodeURIComponent(JSON.stringify(pointPlan))+'" '+
            'data-beta="'+(beta.mode==='controlled'?'controlled':'live')+'" data-personal="'+Number(beta.personal)+
            '" data-retention="'+Number(beta.retentionDays)+'" data-deadline="'+Number(beta.end)+'" ':
            lib.liveTrial?'data-live-trial ':''):''
          return res.end(content.toString().replace('<html ','<html data-section-breaks '+(worldModes?'data-world-modes ':'')+accountFlags))
        }
        return res.end(content)
      }
      const auth=accounts&&req.url==='/v26/auth'
      if(req.method!=='POST'||!auth&&req.url!==(accounts?'/v26/api':'/api'))fail(404,'路径不存在')
      if(accounts&&(!beta&&req.headers.origin!=='http://'+host||req.headers['x-qianjing-client']!=='v26'))
        fail(403,beta?'请使用内测页面。':'请使用本机页面。')
      if(req.headers['content-type']!=='application/json')fail(415,'需要 JSON')
      let buf='',body
      req.setEncoding('utf8')
      for await(const chunk of req){buf+=chunk;if(buf.length>262144)fail(413,'内容超过单次传输上限，请分段发送。')}
      try{body=JSON.parse(buf)}catch{fail(400,'无效 JSON')}
      if(!body || typeof body!=='object'||accounts&&Array.isArray(body)) fail(400,'请求错误')
      let owner
      if(accounts){
        const key=beta?'qj26_beta=':'qj26_'+req.socket.localPort+'='
        const cookies=(req.headers.cookie||'').split(/; */).filter(c=>c.startsWith(key))
        const token=cookies.length===1?cookies[0].slice(key.length):undefined
        const page=req.headers['x-qianjing-page']
        if(auth){
          const result=await accounts.auth(body,{token,page,source})
          if(result.token!==undefined)res.setHeader('Set-Cookie',key+(result.token??'')+
            '; Max-Age='+(result.maxAge??0)+'; Path=/v26/; HttpOnly; SameSite=Strict'+(beta?'; Secure':''))
          return res.end(JSON.stringify(result.data))
        }
        accounts.verify(token,page)
        owner={token,page}
      }
      function checkLogin(){
        if(accounts)accounts.verify(owner.token,owner.page)
      }
      const options=chatOnly?syncOptions(req.headers):{}
      if(beta)options.source=source
      if(chatOnly&&!accounts){
        const key='qj24_'+req.socket.localPort+'='
        owner=req.headers.cookie?.split(/; */).find(c=>c.startsWith(key))?.slice(key.length)
        if(!/^[a-f0-9-]{36}$/.test(owner||'')){
          if(body.type!=='restore')fail(409,'请刷新页面以恢复这段对话。')
          owner=randomUUID()
          res.setHeader('Set-Cookie',key+owner+'; Max-Age=31536000; Path=/api; HttpOnly; SameSite=Strict')
        }
      }
      // Stage names and timing only. A connection heartbeat is not evidence
      // that the model produced output. Never forward model chunks.
      if(req.headers.accept==='application/x-ndjson'&&['begin','chat'].includes(body.type)){
        res.setHeader('Content-Type','application/x-ndjson; charset=utf-8')
        const write=line=>{try{if(!res.destroyed&&!res.writableEnded)res.write(line+'\n')}catch{}}
        const send=value=>write(JSON.stringify(value))
        let stage,timing
        function notify(phase,clock){
          checkLogin()
          if(!chatOnly)return send({phase})
          if(!options.sync||!chatStages.has(phase))return
          timing=clock
          if(phase!==stage)send({phase})
          stage=phase
        }
        const keepAlive=setInterval(()=>{
          try{checkLogin()}catch{return}
          write('')
          const active=timing?.()
          if(active&&active.phase===stage)send({phase:stage,elapsedMs:active.elapsedMs,quietMs:active.quietMs})
        },15000)
        try{
          const result=await lib.act(body,notify,owner,options)
          checkLogin()
          send({result})
        }catch(err){
          try{checkLogin()}catch(e){err=e}
          send({error:publicError(err,'本机未完成推演，请检查服务后重新打开存档。'),...chatOnly&&{status:err.status||500}})
        }finally{clearInterval(keepAlive)}
        return res.end()
      }
      const result=await lib.act(body,undefined,owner,options)
      checkLogin()
      if(verification&&body.type==='list')result.verification=true
      res.end(JSON.stringify(result))
    }catch(e){
      res.statusCode=e.status||500
      res.end(JSON.stringify({error:publicError(e,'本机服务出错，请检查存储空间与服务状态')}))
    }
  }
}

export async function launchCloud(args,{request,env,port,path,timeoutMs,inspectBody}={}){
  const test=typeof request==='function'
  if(!test&&[request,env,port,path].some(v=>v!==undefined))throw new SetupError('受控测试缺少传输对端，已停止启动。')
  if(test&&(!env||!path))throw new SetupError('受控测试需要隔离库和独立配置。')
  const cloud=cloudChat(args,test?env:process.env,{request,timeoutMs,inspectBody})
  const file=test?path:'.data/v25-cloud-check.sqlite'
  if(!test)mkdirSync('.data',{recursive:true,mode:0o700})
  const lib=library(file,true,cloud.send,undefined,{newVersion:24,cloud})
  const server=web(lib,{sectionBreaks:true,worldModes:lib.worldModes})
  server.once('close',lib.close)
  try{
    await new Promise((resolve,reject)=>{
      server.once('error',reject)
      server.listen(test?(port??0):4178,'127.0.0.1',resolve)
    })
  }catch(e){
    lib.close()
    if(e.code==='EADDRINUSE')throw new SetupError('V25 本机端口已被占用，请先核对正在运行的服务。')
    throw e
  }
  return {server,lib}
}
async function launch(){
  process.chdir(root)
  const args=process.argv.slice(2)
  if(args.some(arg=>/^--(?:v25|profile|window|threshold|margin|keep|max-)/.test(arg))){
    try{
      await launchCloud(args)
      console.log('千境 V25.0 http://127.0.0.1:4178')
    }catch(e){
      console.error(e instanceof SetupError?e.message:'V25 启动失败，请检查独立数据库和本机端口。')
      process.exitCode=1
    }
    return
  }
  mkdirSync('.data',{recursive:true})
  const bin='.build/llama-b13712/llama-server'
  const real=!process.argv.includes('--mock')
  const test=process.argv.includes('--test-store')
  const modern=process.argv.includes('--v23')
  const talk=process.argv.includes('--v24')
  if(talk&&(modern||process.argv.includes('--v22')||!test||!real))throw Error('V24 仅支持独立 --test-store，不能与旧版本或 --mock 混用')
  if(modern&&!test)throw Error('V23 试玩请同时使用 --test-store')
  const port=talk?4177:modern?4176:test?4174:4173
  if(real && !(test && process.argv.includes('--reuse-local'))){
    if(!existsSync(bin)||!existsSync(modelFile)) throw Error('未找到 '+modelFile+' 或 llama.cpp。可使用 node server.mjs --mock 体验旧版模拟。')
    const child=spawn(bin,['--offline','--no-ui','--host','127.0.0.1','--port','18672','-m',modelFile,'-a',model,'-c','24576','-np','1','-t','4','--reasoning','off','--log-disable'],{
      env:{HOME:root+'.build',TMPDIR:root+'.build/tmp',PATH:'/usr/bin:/bin'},stdio:'inherit'
    })
    process.on('exit',()=>child.kill())
    for(const sig of ['SIGTERM','SIGINT','SIGHUP']) process.on(sig,()=>process.exit())
    child.on('exit',code=>{console.error('模型服务已退出',code);process.exit(1)})
    let ready=false
    for(let i=0;i<180;i++){
      await delay(500)
      try{if((await fetch(endpoint+'/health',{signal:AbortSignal.timeout(1000),redirect:'error'})).ok){ready=true;break}}catch{}
    }
    if(!ready)throw Error('模型启动超时')
  }
  if(real)await verifyLocalModel()
  const lib=library(talk?'.data/v24-check.sqlite':modern?'.data/v23-check.sqlite':test?'.data/verification.sqlite':'.data/game.sqlite',real,generate,undefined,{newVersion:talk?24:modern?23:22})
  web(lib,{verification:test}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port,real?model:'本地模拟'))
}
if(process.argv[1]===fileURLToPath(import.meta.url))await launch()

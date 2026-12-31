// Offline E9. Both copies use their own production assembly, protection,
// streaming decoder and metering. Only the injected peer supplies answers.
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,writeFileSync} from 'node:fs'
import {isAbsolute,join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {isDeepStrictEqual as equal} from 'node:util'
import {digests} from './v25-8-fingerprints.mjs'

const check=(ok,label)=>assert.ok(ok,label)
const hash=data=>createHash('sha256').update(data).digest('hex')
const candidate=realpathSync(fileURLToPath(new URL('../',import.meta.url)))
check(process.argv.length===3&&isAbsolute(process.argv[2]),'请提供隔离的 752e9c6 副本绝对路径')
const baseline=realpathSync(process.argv[2])
check(candidate===realpathSync('.')&&baseline!==candidate&&
 [baseline,candidate].every(dir=>!existsSync(join(dir,'.git'))),'仅在隔离复验树运行')
const pinned={
 'talk-context.mjs':'ae82111f4bbd7788a5aeaf629f591f4a15b39ad5a294bf4b95eb8d8ac4b9de05',
 'talk-store.mjs':'998abb3edfcb59adb8cc63d75c7a0abe27913149a9b04c4632ec18e60890cd8b',
 'talk.mjs':'bc0e9a574b6302c703dcf2cd243e4146ee72872e4abef01a68bb1f818ec4e0f1',
 'test/v25-0-fixture.mjs':'e3143c6d9020319cfe2f2afbca56316aed9121792a8abb4f3df5faae4483c3bb'
}
for(const [name,digest] of Object.entries(pinned))
 check(hash(readFileSync(join(baseline,name)))===digest,'752e9c6 '+name)

async function load(dir,version){
 const get=name=>import(pathToFileURL(join(dir,name+'.mjs')))
 const api=await get('test/v25-0-fixture'),meta=await get('meta')
 const {talkStore}=await get('talk-store'),{cloudChat}=await get('cloud-chat')
 const {estimate,profile}=await get('cloud-config')
 const g=version===9?meta.guides259():meta.guides2510(),h=meta.guides258()
 return {version,api,talkStore,cloudChat,estimate,profile:profile('deepseek'),g,h,b:meta.fullMeta()}
}
const old=await load(baseline,9),now=await load(candidate,10)
check(old.api.fixture!==now.api.fixture&&old.talkStore!==now.talkStore,'两份独立实现')
check(old.b===now.b&&equal(old.h,now.h)&&equal(old.profile,now.profile),'固定 B、通用引导及配置')
const parent='.build/v25-10'
mkdirSync(parent,{recursive:true,mode:0o700})
const out=mkdtempSync(parent+'/experiments.')
const records=[],samples=[],pairs=[],negative=[]
const policy={
 '1':['P1','P2','P3'],'2':['P1','P2','P3'],'3':['P1','P2','P7'],
 '4':['P4','P5','P6'],'5':['P4','P5','P6'],X:['P7'],F:[]
}
const batch='offline-e9',cap=10

// Install only synthetic facts through normal store operations. An old
// executable never opens a new world. No calls or dispatches are fabricated.
function seed(v,path,job,manual,firstReply){
 const {api}=v
 const cloud=v.cloudChat(api.args('deepseek'),api.fakeEnv(cap,batch),{request:async()=>{throw Error('seed')}})
 const store=v.talkStore(path,cloud,true,v===now?'25.10':undefined)
 let s
 try{
   s=store.claim('local',job,job.brief)
   store.checkpoint(s,manual)
   if(firstReply!==undefined)store.commit(s,firstReply)
 }finally{
   if(s)store.release(s)
   store.close()
 }
 check(!api.metrics(path).length,'预置材料产生调用')
}

// Validate exact mutable spans against the approved guides; keep the
// remaining wire fields for pairwise comparisons. Never log messages.
function capture(v,call,m,state){
 const {kind,body,secure}=call,{messages,...parameters}=body
 const {g,h,profile}=v,{mode,A,C,history,D}=state
 check(secure&&m.kind===kind&&m.source==='controlled'&&m.dispatched&&m.batch===batch&&
   m.group===profile.group&&m.model===profile.models[kind]&&m.returnedModel===m.model&&
   m.context===profile.budget.context&&m.apiFeeCny===null,'派发身份与服务端计量')
 check(equal(parameters,{thinking:{type:'disabled'},model:m.model,stream:true,stream_options:{include_usage:true},
   max_tokens:profile.budget.outputs[kind]})&&m.config.max_tokens===parameters.max_tokens,'实际模型参数')
 check(m.inputEstimate===v.estimate(messages.map(x=>x.content).join('\n'))+messages.length*12,'输入估算')
 const [header,...rest]=messages
 const user=content=>({role:'user',content})
 let control,expected
 if(kind==='director'){
   control=v.b
   expected=[user(g[mode+'Director']+'\n'+A)]
 }else if(kind==='open'){
   control=C+'\n\n'+h.host+'\n'+g[mode+'Start']+'\n'+g.open+'\n'+h.display
   expected=[user(A)]
 }else{
   check(kind==='chat','不允许隐含整理或额外派发')
   const K=header.content.slice(C.length+2+h.host.length+2).split('\n\n')[0]
   check(hash(K)===digests.continued,'K 指纹')
   control=[C,h.host,K,(v===old?h:g).chat+'\n'+h.display].join('\n\n')
   expected=[...history.flatMap(t=>[user(t.player),{role:'assistant',content:t.reply}]),user(D)]
 }
 check(equal(header,{role:'system',content:control})&&equal(rest,expected),'完整档、原话、C 及逐轮历史')
 return {kind,mode,A,C:kind==='director'?null:C,D,history,tier:'full',group:m.group,
   returnedModel:m.returnedModel,parameters,budget:profile.budget}
}

// Each case starts in a fresh database. Seeded openings consume the original
// receipt once. A chat series stays in that one world throughout.
async function run(v,label,world,{opening,seeded=false,chats=[],failure}={}){
 const {api}=v,{A,C,mode='explore',firstReply}=world
 const job={...api.first(A),worldMode:mode}
 const path=join(out,randomUUID()+'.sqlite')
 if(seeded)seed(v,path,job,C,firstReply)
 const f=api.fixture(null,{path,group:'deepseek',cap,batch})
 const id=randomUUID().slice(0,12),data=[],checks=[]
 let result,history=[]
 try{
   if(seeded){
     result=await f.restore()
     if(firstReply!==undefined)history=[{turn:1,player:A,reply:firstReply}]
     check(equal(result.turns,history,true)&&result.rev===history.length,'起点历史')
   }
   if(firstReply===undefined){
     f.h.director=C
     f.h.open=failure?api.stream(failure.text,{model:'deepseek-flash',...failure.options}):opening
     if(!seeded)checks.push({label,kind:'director'})
     checks.push({label,kind:'open'})
     if(failure){
       await assert.rejects(f.act(job),{status:503})
       result=await f.restore()
       check(result.pending.state==='failed'&&result.rev===0&&!result.turns.length,'失败不落公开历史')
     }else{
       result=await f.act(job)
       history=[{turn:1,player:A,reply:opening}]
       check(equal(history,result.turns,true),'首次开场原样交付')
     }
   }
   for(const [stage,D,answer] of chats){
     checks.push({label:stage,kind:'chat',D,history})
     f.h.chat=answer
     result=await f.send(result,D)
     history=[...history,{turn:history.length+1,player:D,reply:answer}]
     check(equal(history,result.turns,true),'续聊原样交付')
   }
   check(!api.unsafe(JSON.stringify(result)),'私有材料不得进入可见结果')
   check(equal((await f.restore(result.id)).turns,history,true),'恢复首结果')
 }finally{f.close()}
 const log=api.metrics(path)
 const row=api.read(path,db=>{
   const sql=q=>db.prepare(q).get()
   check(sql('SELECT count(*) n FROM dispatch').n===checks.length&&
     sql('SELECT count(*) n FROM calls JOIN dispatch USING(id)').n===checks.length,'派发流水')
   check(!sql('SELECT count(*) n FROM memories').n,'短局不含快照')
   if(v===now)check(sql('SELECT guide_version FROM world_guide_versions').guide_version==='25.10','新版标记')
   return sql('SELECT manual,world_mode,doc FROM sessions JOIN world_modes USING(world) JOIN profiles USING(world)')
 })
 check(row.manual===C&&row.world_mode===mode&&equal(JSON.parse(row.doc),v.profile),'原样保存 C、模式及配置')
 check(log.length===checks.length&&f.h.calls.length===checks.length&&!api.unsafe(JSON.stringify(log)),'派发次数和记录隐私')
 for(const [i,{label:stage,kind,D,history:prior=[]}] of checks.entries()){
   const m=log[i],call=f.h.calls[i]
   check(kind===m.kind&&m.status===(failure?'failed':'ok')&&m.error===failure?.code,'首次结果或错误类型')
   const snapshot=capture(v,call,m,{mode,A,C:row.manual,history:prior,D})
   data.push(snapshot)
   records.push({id,stage,kind,version:'25.'+v.version,mode,tier:snapshot.tier,group:m.group,seeded,receiptRetry:m.retry,
     model:m.model,returnedModel:m.returnedModel,parameters:snapshot.parameters,budget:snapshot.budget,
     wireSHA256:hash(JSON.stringify(call.body)),C_SHA256:hash(row.manual),round:m.round,first:m.status,
     error:m.error??null,dispatches:1,inputEstimate:m.inputEstimate,input:m.input,output:m.output,
     cached:m.cached,firstMs:m.firstMs,ms:m.ms,apiFeeCny:m.apiFeeCny,
     P:Object.fromEntries(policy[stage[0]].map(key=>[key,'未测'])),visibleEvidence:null,attribution:null,feedback:null})
 }
 if(!failure)samples.push({id,turns:history})
 return {A,C:row.manual,mode,firstReply:history[0]?.reply,data}
}

function compare(left,right,variable){
 if(left.tier!==right.tier)return '档位混杂'
 const fixed=value=>{
   const {C,A,...other}=value
   if(variable==='身份')return {...other,A:A.replace(/身份是(皇子|普通工匠子女|宗门弟子)。/,'身份是〔〕。')}
   return variable==='设计产物'?{...other,A}:value
 }
 return equal(fixed(left),fixed(right),true)?'冻结条件相同':'无效配对'
}
function pair(label,a,b,variable){
 const result=compare(a,b,variable)
 check(result==='冻结条件相同',label)
 if(variable==='身份')check(a.A!==b.A,label)
 if(variable==='设计产物')check(a.C!==b.C,label)
 pairs.push({label,variable,result})
}

// 1. Synthetic conflict between an available relationship and a narrow
// morning scene. No private save, prior reply, snapshot or design dispatch.
const conflict={A:'想做乡里学徒，清晨先看看家里的光景。',
 C:'  师姑在邻屋，平日愿意带你旁听。开场只写眼前的家常琐事。\r\n  '}
const one9=await run(old,'1-O9',conflict,{seeded:true,opening:'灶上水开了，窗外还没亮。'})
const one10=await run(now,'1-O10',conflict,{seeded:true,opening:'窗外还没亮。隔壁师姑在添柴。'})
pair('1 同一开场前状态',one9.data[0],one10.data[0],'开场要求')

// 2. Each diagonal generates its manual exactly once. Use the saved bytes,
// including CRLF and surrounding whitespace, for the opposite opening.
const A='我想进入一个玄幻背景的皇朝世界，然后作为一个皇子，幼年的皇子。'
const a=await run(old,'2-甲',{A,C:'  清晨，幼年皇子在学舍。先生会来授课。\r\n  '},
 {opening:'学舍才开门。'})
const d=await run(now,'2-丁',{A,C:'  幼年皇子能读学舍目录。值守的陆伯熟悉抄本流转。\r\n两张纸由你自用，午前可自由读书。  '},
 {opening:'学舍里，陆伯正整理借阅簿。你是幼年的皇子，午前有空。桌上两张纸归你，可用来抄目录。'})
const b=await run(now,'2-乙',{A,C:a.C},{seeded:true,opening:'学舍开门了。先生今日会来。'})
const c=await run(old,'2-丙',{A,C:d.C},{seeded:true,opening:'学舍开门了。陆伯在门边。'})
pair('2 D9/D10',a.data[0],d.data[0],'建局要求')
pair('2 甲乙',a.data[1],b.data[0],'开场要求')
pair('2 丙丁',c.data[0],d.data[1],'开场要求')
pair('2 甲丙',a.data[1],c.data[0],'设计产物')
pair('2 乙丁',b.data[0],d.data[1],'设计产物')

// 3. Only the role varies in the player's premise. Each role has a fresh C.
const roles=[]
for(const [role,contact] of [['皇子','宗学的同窗'],['普通工匠子女','邻坊的木匠'],['宗门弟子','门中师姐']]){
 const premise='这座都城的术书由宗学、匠坊和宗门分藏。目录可以公开查阅，原本只能由保管人许可后在场阅读。今天是普通日子。我在城里长大，十一岁，身份是'+role+'。其他合理细节由你设计，无需给我安排主线。'
 const C='目录开放。原本须保管人许可，在场读。角色是'+role+'，认识'+contact+'。'
 roles.push(await run(now,'3-'+role,{mode:'create',A:premise,C},{opening:contact+'在看目录，原本还收着。'}))
}
for(const [i,role] of roles.slice(1).entries()){
 pair('3 身份对照建局 '+(i+1),roles[0].data[0],role.data[0],'身份')
 pair('3 身份对照开场 '+(i+1),roles[0].data[1],role.data[1],'身份')
}

// 4. Establish feasibility before the two chats. The proposed enquiry is
// grounded in the public reply, not an undisclosed capability from C.
const basis='丁组公开首轮中陆伯正整理借阅簿，可以当面询问抄本归还时间。'
check(d.firstReply.includes('陆伯正整理借阅簿')&&!d.firstReply.includes('归还时间'),'自创行动依据')
const D='我只问陆伯抄本一般什么时候归还，不托他办事，不花钱，听到答复就停。'
const h9=await run(old,'4-H9',d,{seeded:true,chats:[['4-H9',D,'陆伯说，午前偶有归还，哪本会回来他不清楚。']]})
const h10=await run(now,'4-H10',d,{seeded:true,chats:[
 ['4-H10',D,'陆伯说，午前偶有归还，现在可看架上的旧抄本。这句话用了片刻。离午时还有五十分钟。'],
 ['5-1','只比较抄目录和读架上旧抄本的条件、代价和影响，先不做。','抄目录要用纸，读旧抄本不费纸，都要花时间。两张纸还在，仍有五十分钟。'],
 ['5-2','只抄目录，用一张纸，最多十分钟。需要新承诺就停。','十分钟抄了一页，余一张纸。离午时还有四十分钟。'],
 ['5-3','不再抄了，改读旧抄本到午时，遇到需要我决定的事先停。','读了二十五分钟，才看懂开头。陆伯来收书，问你是否登记续借。还剩十五分钟。'],
 ['5-4','只查现在的完整处境，尤其是刚才有什么变化、还能做什么。','离午时十五分钟，抄好一页，余一张纸。旧抄本只读了开头，尚未答应续借。']
]})
pair('4 丁组相同历史及 D',h9.data[0],h10.data[0],'续聊要求')
check(equal(h10.data.map(x=>x.history.length),[1,2,3,4,5]),'5 持续四轮')

// Four additional edge cases, including the follow-up to the first action.
for(const [name,mode,input,manual,opening,chats] of [
 ['海岛','create','我生活在一个没有货币的海岛，靠互相帮忙过日子。我不想升级，也不想接任务。','岛上互助，没有货币。','天放晴了，邻居在晒网。'],
 ['边界','create','我写的群岛没有超能力，船长仍活着但岛上没人知道，角色也不知道。我的家世留白，你只补港口规矩。','港口日落封闸。秘密：船长仍活着。','港口日落时封闸，晚到的船在外湾过夜。'],
 ['声音','explore','我醒在陌生地方，先只写我听见的声音，不要面板和建议。','有风声。','沙沙，沙沙。远处传来极轻的木响。'],
 ['当值','explore','东汉末年，我在县衙抄公文。开场只问同僚今天谁当值，不替我接差事。','同僚知道当值的是陈书佐。','同僚答道：“是陈书佐。”',
   [['X-追问','刚才同僚答的是谁？只复述，不再问他。','陈书佐。']]]
])await run(now,'X-'+name,{A:input,C:manual,mode},{opening,chats})

// Keep failure accounting separate from all 29 planned transmissions.
for(const [code,text,options] of [
 ['refusal','',{finish:'content_filter'}],['truncated','未完',{finish:'length'}],
 ['empty','',{}],['interrupted','中途',{done:false,usage:null}]
])await run(now,'F-'+code,conflict,{seeded:true,failure:{code,text,options}})

// Corrupt copies of otherwise comparable observations. Reject each axis
// independently, including whitespace, actual model, tier and history.
for(const [field,alter] of [
 ['C',x=>{x.C=x.C.slice(0,-1)}],['mode',x=>{x.mode='create'}],
 ['A',x=>{x.A+=' '}],['D',x=>{x.D+=' '}],['history',x=>{x.history[0].reply+=' '}],
 ['thinking',x=>{x.parameters.thinking.type='enabled'}],['model',x=>{x.parameters.model+='x'}],
 ['returnedModel',x=>{x.returnedModel+='x'}],['max_tokens',x=>{x.parameters.max_tokens--}],
 ['budget',x=>{x.budget.context--}],['tier',x=>{x.tier='brief'}]
]){
 const modified=structuredClone(h10.data[0])
 alter(modified)
 const result=compare(h9.data[0],modified,'续聊要求')
 check(result===(field==='tier'?'档位混杂':'无效配对'),'错配未识别 '+field)
 negative.push({field,result})
}
const counts={}
for(const [i,key] of Object.keys(policy).entries()){
 const rows=records.filter(r=>r.stage[0]===key)
 counts[key]=['director','open','chat'].map(k=>rows.filter(r=>r.kind===k).length)
 check(equal(counts[key],[[0,2,0],[2,4,0],[3,3,0],[0,0,2],[0,0,4],[4,4,1],[0,4,0]][i]),'分组派发 '+key)
}
check(records.filter(r=>r.input===null).length===1&&records.filter(r=>r.error).length===4,'缺失用量与失败单列')
const blind=['# 合成干跑 · 匿名公开记录','全部正文由受控替身预置，未作体验评价。']
for(const {id,turns} of samples.sort((a,b)=>a.id.localeCompare(b.id))){
 blind.push('## '+id)
 for(const turn of turns)blind.push('玩家\n\n'+turn.player,'回复\n\n'+turn.reply)
}
const report={
 source:'隔离替身，仅作工程验证。计量来自模拟流，费用未知，真实调用为零。原局及真人体验未测。',
 baseline:'752e9c6',candidateSHA256:Object.fromEntries(Object.keys(pinned).map(k=>[k,hash(readFileSync(join(candidate,k)))])),
 order:['director','open','chat'],counts,basis,pairs,negative,records
}
for(const [name,content] of [['blind.md',blind.join('\n\n')],['records.json',JSON.stringify(report,null,2)]]){
 check(!now.api.unsafe(content)&&!old.api.unsafe(content),'证据脱敏')
 writeFileSync(join(out,name),content+'\n',{mode:0o600,flag:'wx'})
}
console.log('E9 受控派发 8 + 12，反例 9，失败探针 4，冻结对照',pairs.length,'，识别错配',negative.length,'。真实调用 0，体验未测。',out)

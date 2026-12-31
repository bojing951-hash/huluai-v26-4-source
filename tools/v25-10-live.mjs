// One operator command per experiment (and per adaptive turn). No HTTP route.
// Do not import a database, read credentials or send anything at module load.
import {randomUUID} from 'node:crypto'
import {lstatSync,mkdirSync,readFileSync,realpathSync,rmdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual as same} from 'node:util'
import {environments} from './v25-10-env.mjs'
import {quote,account} from './v25-10-cost.mjs'
import {blind} from './v25-10-blind.mjs'
import {hash,fingerprint,check,regular,database,read,original,versions,verifyWire,compare} from './v25-10-audit.mjs'

const project=fileURLToPath(new URL('../',import.meta.url))
const args=['--test-store','--v25','--profile=deepseek']
const steps=['original','cross','roles','action','turn-1','turn-2','turn-3','turn-4']
const batchOf=stage=>steps.indexOf(stage)<2?1:2
const cap=(batch,n)=>batch===1?4:n===9?1:11
const minimum={original:[1,1],cross:[3,3],roles:[0,6],action:[1,1]}
const batchName=(batch,n)=>'v2510-study-0'+batch+'-v'+n
const A='我想进入一个玄幻背景的皇朝世界，然后作为一个皇子，幼年的皇子。'
const roleInput=role=>'这座都城的术书由宗学、匠坊和宗门分藏。目录可以公开查阅，原本只能由保管人许可后在场阅读。今天是普通日子。我在城里长大，十一岁，身份是'+role+'。其他合理细节由你设计，无需给我安排主线。'
const intents=[
 '选取已公开且可接触的对象，提出未被建议的有限行动。先记录可行依据。',
 '仅比较两种安排的条件、代价和影响，先不执行。',
 '只执行其中一件事，限制时间或资源，遇新承诺就停。',
 '改变计划，安排日常活动，推进到指定时点，遇需本人决定的事暂停。',
 '仅查询最新完整处境，复核先前变化和当前机会。'
]
const exists=path=>!!lstatSync(path,{throwIfNoEntry:false})
function folder(path,create=false){
 if(create&&!exists(path))mkdirSync(path,{mode:0o700})
 const s=lstatSync(path)
 check(s.isDirectory()&&s.uid===process.getuid()&&(s.mode&0o777)===0o700,'私有目录不安全')
 return path
}
function fresh(path){
 mkdirSync(path,{mode:0o700}) // one-shot claim, survives failures and process death
 return folder(path)
}
const save=(path,data)=>writeFileSync(path,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600,flush:true})
const load=path=>{regular(path);return JSON.parse(readFileSync(path,'utf8'))}
const input=(root,stage)=>join(root,'inputs',stage+'.json')
const file=(root,batch,n)=>join(root,'batch-'+batch,n+'.sqlite')
const dir=(root,stage)=>join(root,'batch-'+batchOf(stage),stage)

function prepare(root){
 folder(root,true)
 for(const d of ['inputs','batch-1','batch-2'])folder(join(root,d),true)
 const path=input(root,'original')
 if(!exists(path))save(path,{world:'',mode:'',player:''})
 else regular(path)
}
function ledger(path,batch,n,source){
 if(!database(path,false))return []
 return read(path,db=>{
   const rows=db.prepare('SELECT * FROM batches').all()
   const name=batchName(batch,n)
   check(rows.length===1&&rows[0].batch===name&&rows[0].cap===cap(batch,n)&&rows[0].source===source)
   const entries=db.prepare('SELECT c.doc,d.batch FROM calls c LEFT JOIN dispatch d USING(id) ORDER BY c.rowid').all()
   const metrics=entries.map(({doc,batch})=>{
     const m=JSON.parse(doc)
     check(m.source===source&&m.batch===name&&(m.dispatched?batch===name:batch===null))
     return m
   })
   const reserved=db.prepare('SELECT count(*) AS qty FROM dispatch').get().qty
   check(reserved===metrics.filter(m=>m.dispatched).length&&reserved<=cap(batch,n))
   return metrics
 })
}
function summary(root,batch,source){
 const all=[9,10].flatMap(n=>ledger(file(root,batch,n),batch,n,source))
 const groups=steps.filter(s=>batchOf(s)===batch)
 const incomplete=groups.filter(s=>exists(dir(root,s))&&
   !regular(join(folder(dir(root,s)),'result.json'),false))
 const results=groups.filter(s=>exists(dir(root,s))&&!incomplete.includes(s))
   .map(s=>load(join(dir(root,s),'result.json')))
 const unfilled=results.flatMap(r=>r.samples.filter(s=>s.status!=='ok').map(s=>s.id))
 return {...account(all),incomplete,unfilled,notRun:groups.filter(s=>!exists(dir(root,s))),
   notDispatched:all.filter(m=>!m.dispatched).length}
}
function verifyRemaining(root,stage,source){
 const batch=batchOf(stage),needed=minimum[stage]??[0,1]
 const completed=steps.filter(s=>batchOf(s)===batch&&exists(dir(root,s))).map(s=>load(join(dir(root,s),'result.json')))
 for(const n of [9,10]){
   const log=ledger(file(root,batch,n),batch,n,source)
   const saved=completed.flatMap(r=>r.samples.filter(s=>s.version===n).flatMap(s=>s.calls))
   check(log.length===saved.length&&log.every(m=>saved.some(c=>same(m,c))),'已核对的结果与流水不一致')
   check(log.filter(m=>m.dispatched).length+needed[n-9]<=cap(batch,n),'该组剩余额度不足')
 }
}
function snapshot(path,owner){
 return read(path,db=>{
   const worlds=db.prepare('SELECT world,manual,checksum,rev FROM sessions WHERE owner=?').all(owner)
   check(worlds.length===1)
   const {world,manual:C,checksum,rev}=worlds[0]
   check(C===null?checksum===null:hash(C)===checksum)
   const history=db.prepare('SELECT player,reply FROM messages WHERE world=? ORDER BY turn').all(world).map(r=>({...r}))
   check(history.length===rev)
   return {world,C,history}
 })
}
// Re-open only the *successful* candidate branch. No user file supplies C
// or an assistant answer. Bind both to the first recorded request and save.
function prior(root,stage,source){
 const prev=stage==='action'?'cross':stage==='turn-1'?'action':steps[steps.indexOf(stage)-1]
 const record=load(join(folder(dir(root,prev)),'result.json'))
 const id=prev==='cross'?'design-10':prev==='action'?'action-10':prev
 const result=record.samples.find(r=>r.id===id)
 check(record.source===source&&result?.status==='ok'&&result.version===10,'缺少前一步成功样本，不另建局')
 const path=file(root,batchOf(prev),10)
 const {world,C,history}=snapshot(path,stage==='action'?id:'action-10')
 const entries=ledger(path,batchOf(prev),10,source)
 for(const m of result.calls)check(entries.some(e=>e.id===m.id&&same(e,m)))
 check(history.length===steps.indexOf(stage)-2&&history[0].player===A&&
   result.proof===fingerprint([world,C,history])&&result.calls.at(-1)?.status==='ok')
 return {world,A,C,history,mode:'explore'}
}
function prompt(root,stage,source){
 const {history}=prior(root,stage,source)
 save(input(root,stage),{history,basis:'',player:''})
 return {stage,task:intents[steps.indexOf(stage)-3],input:'inputs/'+stage+'.json'}
}
function decision(root,stage,history){
 const data=load(input(root,stage)),{basis,player}=data
 const valid=s=>typeof s==='string'&&s.trim()&&s.length<=131072&&s.isWellFormed()&&!/[\0〔〕]|待填|\{\{/.test(s)
 check(same(data,{history,basis,player})&&valid(basis)&&valid(player),'缺少行动依据、原话或公开历史不符')
 return {basis,player}
}

// Seed an isolated production receipt only. Real designs, openings and chats
// still use the production library, including its protection and reservation.
function seed(v,path,cloud,owner,job,{C,history}){
 const store=v.talkStore(path,cloud,true,v.n===10?'25.10':undefined)
 let s
 try{
   s=store.claim(owner,job,job.brief)
   store.checkpoint(s,C)
   if(history.length){
     check(history.length===1&&history[0].player===job.brief)
     store.commit(s,history[0].reply)
   }
   return s.world
 }finally{
   if(s)store.release(s)
   store.close()
 }
}
const pairs={
 original:[['original-9','original-10','open','host']],
 cross:[['design-9','design-10','director','director'],
   ['design-9','cross-10','open','host'],['cross-9','design-10','open','host'],
   ['design-9','cross-9','open','design'],['cross-10','design-10','open','design']],
 roles:[2,3].flatMap(i=>['director','open'].map(kind=>['role-1','role-'+i,kind,'role'])),
 action:[['action-9','action-10','chat','host']]
}
function compareSamples(stage,samples){
 const find=(id,kind)=>{
   const sample=samples.find(s=>s.id===id)
   const wire=sample?.wire.find(w=>w.kind===kind)
   const m=wire&&sample.calls.find(c=>c.id===wire.id)
   if(m)return {...wire,status:m.status,returnedModel:m.returnedModel}
 }
 return (pairs[stage]??[]).map(([a,b,kind,variable])=>({a,b,kind,variable,
   result:compare(find(a,kind),find(b,kind),variable)}))
}

async function run(ctx,stage,maxCny){
 const lock=fresh(join(ctx.root,'batch-'+batchOf(stage),'busy'))
 try{return await execute(ctx,stage,maxCny)}
 finally{rmdirSync(lock)}
}
async function execute(ctx,stage,maxCny){
 const {root,source,versions:vs,request}=ctx,batch=batchOf(stage),target=dir(root,stage)
 check(!exists(target),'该实验已领取，不可重跑')
 const before=summary(root,batch,source)
 check(!before.incomplete.length&&!before.unfinished&&before.dispatched<quote(batch).calls,'请先核对未完成样本或剩余额度')
 verifyRemaining(root,stage,source)
 let fixed,choice
 if(stage==='original')fixed=original(ctx.origin,load(input(root,stage)),vs[9].profile,source)
 if(steps.indexOf(stage)>=3){
   fixed=prior(root,stage,source)
   choice=decision(root,stage,fixed.history)
 }
 const samples=[],rows=[],clouds={},watch={}
 // Resolve credentials only after validating the command, dependencies, and
 // operator-provided material. No process.env inheritance or network fallback.
 for(const n of stage==='roles'||stage.startsWith('turn-')?[10]:[9,10]){
   const v=vs[n]
   const env={QIANJING_V25_BATCH:batchName(batch,n),QIANJING_V25_LIMIT:String(cap(batch,n)),
     ...request?{DEEPSEEK_API_KEY:'LAB_CONTROLLED_PLACEHOLDER'}:{QIANJING_V25_LIVE:'deepseek',QIANJING_V25_KEYCHAIN:'1'}}
   const cloud=clouds[n]=v.cloudChat(args,env,{request,inspectBody:(kind,raw)=>watch[n].inspect(kind,raw)})
   check(cloud.source===source&&same(cloud.initial,v.profile))
   const send=cloud.send
   cloud.send=async(messages,m,...rest)=>{
     const w=watch[n]
     w.pending=m
     const value=await send(messages,m,...rest)
     if(m.kind==='director')w.state.C=value
     return value
   }
 }
 fresh(target)
 save(join(target,'claim.json'),{stage,batch,source,maxCny,started:Date.now(),commits:['752e9c6','9eb2f57'],
   origin:fixed?.origin,choice})
 async function sample(id,n,initial){
   if(!initial){
     samples.push({id,version:n,status:'missing',calls:[],wire:[]})
     rows.push({id,status:'missing'})
     return
   }
   const v=vs[n],cloud=clouds[n],path=file(root,batch,n)
   const continuing=stage.startsWith('turn-'),owner=continuing?'action-10':id
   const state={...initial,history:initial.history??[],D:choice?.player,continuing,summarize:cloud.summarize}
   const {mode,A,history,D}=state
   const plan=D?['chat']:state.C?['open']:['director','open']
   const wire=[]
   let refused=false
   watch[n]={state,inspect(kind,raw){
     try{
       check(!refused)
       if(kind!=='compress')check(plan.shift()===kind)
       else check(continuing&&plan[0]==='chat')
       const checked=verifyWire(v,state,kind,raw,this.pending)
       wire.push(checked)
       save(join(target,this.pending.id+'.json'),checked)
     }catch(e){refused=true;throw e}
   }}
   const offset=ledger(path,batch,n,source).length
   const job={type:'begin',brief:A,ticket:randomUUID(),worldMode:mode}
   let world=initial.world
   if(state.C&&!continuing)world=seed(v,path,cloud,owner,job,state)
   const lib=v.talkLibrary(path,true,cloud.send,{cloud})
   let response
   try{
     if(state.C){
       const prior=await lib.act({type:'restore',id:world},undefined,owner,{sync:true})
       check(same(prior.turns.map(r=>({...r})),history.map((t,i)=>({...t,turn:i+1}))))
     }
     const action=D?{type:'chat',id:world,ticket:randomUUID(),rev:history.length,action:D}:job
     try{response=await lib.act(action,undefined,owner,{sync:true})}
     catch(e){if(!e.status)throw e}
   }finally{lib.close()}
   const calls=ledger(path,batch,n,source).slice(offset)
   const last=calls.at(-1)
   check(!refused&&last&&calls.filter(m=>m.dispatched).every(m=>wire.some(w=>w.id===m.id))&&
     calls.every(m=>m.status!=='pending')&&!!response===(last.status==='ok'))
   const saved=snapshot(path,owner)
   const reply=response?.turns.at(-1).reply
   check((!world||world===saved.world)&&same(saved.history,response?[...history,{player:D??A,reply}]:history))
   if(response)check(!plan.length&&saved.C===state.C)
   const status=response?'ok':last.error??'failed'
   const proof=fingerprint([saved.world,saved.C,saved.history])
   const report={id,version:n,status,proof,calls,wire}
   samples.push(report)
   save(join(target,id+'.json'),report)
   rows.push({id,history,player:D??A,reply,status})
   if(calls.some(m=>m.kind==='director'&&m.status==='ok')){
     check(saved.C===state.C)
     return {mode,A,C:saved.C}
   }
 }
 if(stage==='original'){
   for(const n of [9,10])await sample('original-'+n,n,fixed)
 }else if(stage==='cross'){
   const old=await sample('design-9',9,{A,mode:'explore'})
   const current=await sample('design-10',10,{A,mode:'explore'})
   await sample('cross-10',10,old)
   await sample('cross-9',9,current)
 }else if(stage==='roles'){
   for(const [i,role] of ['皇子','普通工匠子女','宗门弟子'].entries())
     await sample('role-'+(i+1),10,{A:roleInput(role),mode:'create'})
 }else if(stage==='action'){
   for(const n of [9,10])await sample('action-'+n,n,fixed)
 }else await sample(stage,10,fixed)
 const {successes,failed,withheld}=blind(fresh(join(target,'reading')),rows)
 const billing=account(samples.flatMap(s=>s.calls))
 const result={stage,source,samples,comparisons:compareSamples(stage,samples),billing,successes,failed,withheld}
 save(join(target,'result.json'),result)
 return {stage,source,successes,failed,withheld,billing,batch:summary(root,batch,source)}
}

export function approval(argv){
 const [action,batchFlag,countFlag,feeFlag,permission,originalFlag]=argv
 if(!action?.startsWith('--run='))return
 const stage=action.slice(6)
 if(!steps.includes(stage)||permission!=='--approve-deepseek')return
 const batch=batchOf(stage),budget=quote(batch)
 if(batchFlag!=='--batch='+batch||countFlag!=='--calls='+budget.calls)return
 const maxCny=Number(/^--max-cny=(\d+(?:\.\d{1,8})?)$/.exec(feeFlag)?.[1])
 if(!Number.isFinite(maxCny)||maxCny<budget.ceilingCny)return
 if(stage==='original'?argv.length!==6||originalFlag!=='--approve-original':argv.length!==5)return
 return {stage,batch,maxCny}
}

// This export is only usable in a test worker, with a required transport and
// a private test directory. It cannot select either production database.
export async function controlledLab({workspace,dirs,request}){
 check(process.env.NODE_TEST_CONTEXT&&typeof request==='function'&&realpathSync(workspace)===workspace&&
   workspace.startsWith(join(project,'.build','study2510-'))&&/\/study2510-[\da-zA-Z]{6}$/.test(workspace))
 const root=folder(workspace),source='controlled'
 prepare(root)
 const ctx={root,source,versions:await versions(dirs),request,origin:join(root,'synthetic.sqlite')}
 return {
   run:stage=>{check(steps.includes(stage));return run(ctx,stage,quote(batchOf(stage)).ceilingCny)},
   next:stage=>{check(steps.indexOf(stage)>=3);return prompt(root,stage,source)},
   report:batch=>summary(root,batch,source)
 }
}

async function main(argv){
 if(!argv.length){
   console.log('真实对照默认关闭。离线制备使用 --prepare，估算使用 node tools/v25-10-cost.mjs。')
   return
 }
 const sign=approval(argv)
 const next=argv.length===1&&argv[0].startsWith('--next=')?argv[0].slice(7):null
 const single=name=>argv.length===1&&argv[0]===name
 check(sign||single('--prepare')||single('--report')||steps.indexOf(next)>=3)
 check(!process.env.NODE_TEST_CONTEXT&&!process.env.NODE_OPTIONS&&!process.env.NODE_DEBUG&&
   !process.env.NODE_DEBUG_NATIVE&&process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0')
 process.umask(0o077)
 const data=folder(join(project,'.data')),root=join(data,'v25-10-lab'),source='deepseek'
 if(single('--prepare')){
   await versions(await environments())
   prepare(root)
   console.log('已核对两版独立副本及请求配置。真实对照仍关闭，未连接玩家库、钥匙串或模型。')
   return
 }
 for(const sub of ['','inputs','batch-1','batch-2'])folder(join(root,sub))
 if(single('--report'))return [1,2].map(batch=>({batch,...summary(root,batch,source)}))
 if(next)return prompt(root,next,source)
 const ctx={root,source,versions:await versions(await environments()),origin:join(data,'v25-cloud-check.sqlite')}
 return run(ctx,sign.stage,sign.maxCny)
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{
   const result=await main(process.argv.slice(2))
   if(result)console.log(JSON.stringify(result,null,2))
 }catch{
   console.error('已停止。请核对授权、输入、首次记录、批次余量和私有目录。用 --report 查缺项，勿删除记录重跑。')
   process.exitCode=1
 }
}

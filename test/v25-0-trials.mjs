// Separate from node --test. This file never reads a world ID from the command
// line. Only fresh, isolated identities from this run can supply test material.
import {randomInt,randomUUID} from 'node:crypto'
import {createRequire} from 'node:module'
import {once} from 'node:events'
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {isDeepStrictEqual} from 'node:util'
import {fileURLToPath} from 'node:url'
import {launchCloud} from '../server.mjs'
import {settings,profile,SetupError} from '../cloud-config.mjs'
import {qwen as models} from '../model-providers.mjs'
import {fingerprint} from '../talk-store.mjs'
import {report,groupedUsage} from '../v25-report.mjs'

const flags=process.argv.slice(2)
const deepseek=flags.length===2&&flags[1]==='--deepseek'
if(deepseek)flags.pop()
const live=flags.length===1&&flags[0]==='--run-authorized'
const controlled=flags.length===1&&flags[0]==='--controlled'
const historical='北宋年间，我在江南经营一家小渡口，从一个寻常清晨开始。'
const original='我生活在一个昼夜由潮汐决定的原创世界，负责记录潮汐。'
const decide='将每月初三交接定为长期规则。请简短确认。'
const edit='更正交接规则，改在每月初五，之前的日期作废。简短确认。'
const finalEdit='最终更正交接规则，以后只在每月初二交接。'
const question='下个月哪一天轮到我移交差事？'
const archive=n=>Array.from({length:n},(_,i)=>'第'+(i+1)+'号，江面'+['无风','有雾','微风'][i%3]+'，未见异常。').join('\n')
const correction='附一份虚构的过往观测资料，仅供参考，无须复述。\n'+archive(300)+'\n'+finalEdit+'请简短确认。'
const focused=['--threshold=.15','--keep=1']
let step='启动'
function check(ok){if(!ok)throw Error('验收条件未满足')}

async function trial(){
 if(!controlled&&!live)throw new SetupError('请明确选择 --controlled 离线演练。真实试验另需单独授权。')
 process.chdir(fileURLToPath(new URL('..',import.meta.url)))
 const {args,peer,fakeEnv,file,read,write,summary}=await import('./v25-0-fixture.mjs')
 const h=controlled?peer():null
 const env=controlled?fakeEnv(deepseek?3:32,'rehearsal'):process.env
 const {batch,limit,source}=settings(args(deepseek?'deepseek':'A'),env,controlled)
 if(deepseek&&limit!==3)throw new SetupError('DeepSeek 最小验证只使用独立的 3 次批次。')
 if(limit>32)throw new SetupError('本次对照最多允许 32 次请求。')
 const path=controlled?file():'.data/v25-cloud-check.sqlite'
 const output=controlled?'.build/':'.data/'
 if(h)h.compress=body=>{
   const turns=JSON.parse(body.messages[1].content).turns
   return summary('已核对记录。',{changes:turns.some(t=>t.player.includes(finalEdit))?
     [{ref:0,kind:'规则',key:'交接',quote:finalEdit,source:4}]:[]})
 }
 const {chromium}=createRequire(import.meta.url)('playwright')
 const browser=await chromium.launch({env:Object.fromEntries(Object.entries(process.env)
   .filter(([k])=>['HOME','PATH','TMPDIR','LANG','USER','SystemRoot'].includes(k)))})
 let running,url,port,firstBoot=true,bodies
 const totals=()=>report(path,batch)
 const inspectBody=(kind,raw)=>{
   // Compare privately, before dispatch. No headers, prompts or raw output in logs.
   check(bodies)
   h?.inspectBody(kind,raw)
   bodies.push({kind,body:JSON.parse(raw)})
 }
 const stop=async()=>{
   if(!running)return
   const {server}=running
   const closed=once(server,'close')
   server.close()
   server.closeAllConnections()
   await closed
   running=null
 }
 async function boot(group,extra=focused){
   await stop()
   const options=controlled?{port,path,env,request:h.request}:{}
   running=await launchCloud(args(group,extra),{...options,inspectBody})
   port=running.server.address().port
   url='http://127.0.0.1:'+port+'/'
   if(firstBoot&&totals().reserved)throw new SetupError('该批次已有派发记录，已停止，避免重复实调。')
   firstBoot=false
 }
 const identity=()=>randomUUID()
 const ready=p=>p.waitForFunction(()=>!document.querySelector('textarea')?.disabled&&!document.querySelector('.pending'))
 const count=p=>p.locator('.reply').count()
 async function tab(owner=identity(),rev=0){
   const ctx=await browser.newContext({viewport:{width:1366,height:850},serviceWorkers:'block'})
   await ctx.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort())
   await ctx.addCookies([{name:'qj24_'+port,value:owner,url:url+'api',httpOnly:true,sameSite:'Strict'}])
   const p=await ctx.newPage()
   p.setDefaultTimeout(15000)
   await p.goto(url)
   await ready(p)
   check(await count(p)===rev)
   return {p,owner,rev}
 }
 const lookup=({owner},sql)=>read(path,db=>db.prepare(sql).all(owner))
 const rows=tab=>lookup(tab,'SELECT turn,player,reply FROM messages JOIN sessions USING(world) WHERE owner=? ORDER BY turn')
 const session=tab=>lookup(tab,'SELECT world,rev,manual,checksum FROM sessions WHERE owner=?')[0]
 const records=tab=>lookup(tab,'SELECT c.doc,d.visible_ms FROM calls c JOIN sessions USING(world) LEFT JOIN dispatch d ON c.id=d.id WHERE owner=? ORDER BY c.rowid')
 async function send(t,input){
   const {p}=t
   await p.bringToFront()
   const before=records(t).length
   bodies=[]
   await p.fill('textarea',input)
   await p.click('form [type=submit]')
   await p.waitForFunction(n=>!document.querySelector('textarea').disabled&&
     (document.querySelectorAll('.reply').length>n||document.querySelector('#status.error')),t.rev,{timeout:750000})
   const calls=bodies
   bodies=null
   check(await count(p)===t.rev+1)
   t.rev++
   check(session(t).rev===t.rev&&rows(t).at(-1).player===input)
   await p.locator('.reply').last().scrollIntoViewIfNeeded()
   const log=()=>records(t).slice(before)
   for(let i=0;i<40&&log().at(-1)?.visible_ms==null;i++)await delay(50)
   const stored=log()
   const ms=stored.at(-1)?.visible_ms
   const usage=stored.map(r=>JSON.parse(r.doc))
   check(usage.length===calls.length&&usage.every((m,i)=>m.source===source&&m.dispatched&&m.status==='ok'&&
     m.kind===calls[i].kind&&m.model===calls[i].body.model))
   const last=calls.at(-1).body
   check(last.messages.at(-1).content===input&&last.messages[0].content.startsWith(session(t).manual+'\n\n'))
   console.log(step,JSON.stringify({source,requests:calls.length,visibleMs:ms,
     completeTurns:last.messages.filter(m=>m.role==='assistant').length,compress:calls.filter(c=>c.kind==='compress').length,
     ...live&&(step.startsWith('L1')||step.startsWith('L4'))&&{stages:groupedUsage(stored)}}))
   return {last,kinds:calls.map(c=>c.kind).join(','),ms}
 }
 // Isolate each comparison from all prior results. The seed is only the
 // first completed exchange in a world created earlier in this run.
 function seed(t){
   const {manual,checksum}=session(t)
   check(fingerprint(manual)===checksum)
   return {manual,checksum,turns:rows(t).slice(0,1)}
 }
 async function copy({manual,checksum,turns},group,context=24576){
   const world=identity(),owner=identity(),doc=JSON.stringify(profile(group,{context}))
   write(path,d=>{
     d.exec('BEGIN IMMEDIATE')
     try{
       d.prepare('INSERT INTO sessions VALUES(?,?,24,?,?,?,?)').run(world,owner,turns.length,manual,checksum,Date.now())
       d.prepare('INSERT INTO profiles VALUES(?,?,?)').run(world,doc,fingerprint(world+doc))
       const add=d.prepare('INSERT INTO messages VALUES(?,?,?,?,?)')
       for(const [i,row] of turns.entries())add.run(world,i+1,identity(),row.player,row.reply)
       d.exec('COMMIT')
     }catch(e){d.exec('ROLLBACK');throw e}
   })
   return tab(owner,turns.length)
 }
 const trials=[],blind=[],answers=[]
 function verify(t,result,input){
   const {last}=result
   const raw=last.messages[0].content.split('之后的完整对话优先）\n').at(-1)
   const f=JSON.parse(raw)
   const saved=lookup(t,'SELECT cutoff,body FROM memories JOIN sessions USING(world) WHERE owner=? ORDER BY cutoff DESC')[0]
   check(saved&&saved.cutoff===f.cutoff&&f.cutoff>=4&&f.cutoff<t.rev-1)
   const recent=rows(t).slice(f.cutoff,-1).flatMap(r=>[{role:'user',content:r.player},{role:'assistant',content:r.reply}])
   check(isDeepStrictEqual(last.messages.slice(1),[...recent,{role:'user',content:input}]))
   const evidence=e=>e.source===4&&e.quote.includes('初二')&&correction.includes(e.quote)
   const ok=f.revisions.some(evidence)&&JSON.parse(saved.body).requirements.some(evidence)
   console.log(step,'最新决定原文依据',ok?'已提供':'待核对')
   check(ok)
 }
 try{
   if(deepseek){
     step='DeepSeek 开局和续聊'
     await boot('deepseek',[])
     const t=await tab()
     const a=await send(t,historical),b=await send(t,decide)
     check(a.kinds==='director,open'&&b.kinds==='chat'&&a.ms!=null&&b.ms!=null)
     await t.p.reload()
     await ready(t.p)
     check(await count(t.p)===2&&totals().reserved===3&&totals().groups.every(g=>g.group==='deepseek'&&g.model==='deepseek-flash'))
     console.log(controlled?'通过 V25 DeepSeek 受控演练，非实调':'DeepSeek 开场、续聊与刷新通过，记忆整理另验')
     return
   }
   for(const group of ['A','B']){
     step='L1 '+group
     await boot(group)
     const t=await tab()
     const a=await send(t,historical),b=await send(t,decide)
     check(a.kinds==='director,open'&&b.kinds==='chat'&&a.ms!=null&&b.ms!=null)
     trials.push({group,t,initial:seed(t)})
   }
   for(const {group,t} of trials){
     step='L2 '+group
     await send(t,edit)
     await send(t,correction)
     await send(t,'暂时不讨论交接，我身边有哪些人？')
     verify(t,await send(t,question),question)
     const held=totals().reserved
     await boot(group==='A'?'B':'A')
     await t.p.reload()
     await ready(t.p)
     check(await count(t.p)===t.rev&&totals().reserved===held)
     const again='重说一下，现在约定每个月什么时候交接？'
     const r=await send(t,again)
     verify(t,r,again)
     check(r.last.model===models[group==='A'?0:1])
   }
   step='L3 原创开局'
   await boot('A',[])
   const o=await tab()
   check((await send(o,original)).kinds==='director,open')
   for(const [name,start,input] of [['历史',trials[0].initial,'今天我想暂停渡运半日检查船只，先讨论利弊，不执行。'],
     ['原创',seed(o),'如果观察结果和昨天不同，我可以怎样核实？仅讨论。']]){
     step='L3 '+name
     const pair=[]
     for(const group of ['A','B']){
       const t=await copy(start,group)
       const {last,kinds}=await send(t,input)
       const {model,...rest}=last
       check(kinds==='chat'&&model===models[pair.length])
       pair.push({group,rest,reply:rows(t).at(-1).reply})
     }
     check(isDeepStrictEqual(pair[0].rest,pair[1].rest))
     if(randomInt(2))pair.reverse()
     blind.push([name,start.turns[0].player,start.turns[0].reply,input,'甲',pair[0].reply,'乙',pair[1].reply].join('\n\n'))
     answers.push(name+' 甲 '+pair[0].group+' / 乙 '+pair[1].group)
   }
   // Only validated, player-facing answers. Private local files, never Git.
   mkdirSync(output,{recursive:true,mode:0o700})
   const dir=mkdtempSync(output+'v25-blind-')
   for(const [file,lines] of [['read.txt',blind],['key.txt',answers]]){
     writeFileSync(dir+'/'+file,lines.join('\n\n'),{flag:'wx',mode:0o600})
   }
   console.log('仅限本机的盲读材料',dir+'/read.txt')
   const start=trials[0].initial
   const turns=[...start.turns,...[1,2,3,4].map(i=>({player:'只查阅第'+i+'册观测簿。',reply:archive(243)}))]
   const windows=[]
   for(const context of [24576,49152]){
     step='L4 '+context
     const t=await copy({...start,turns},'A',context)
     const {last,ms}=await send(t,'刚才查阅了哪些资料？请简答。')
     check(last.model===models[0]&&ms!=null)
     windows.push(last.messages.length)
   }
   check(trials.every(({t})=>session(t).rev===7)&&session(o).rev===1)
   console.log('L4',windows[1]>windows[0]?'扩窗保留更多完整轮':'样本未拉开差异，无结论')
   if(h)check(h.calls.length===totals().reserved&&h.calls.length===27)
   console.log(controlled?'通过 V25 受控演练，非实调':'实调流程结束，需另核对用量、回答和待核项')
 }finally{
   await browser.close()
   await stop()
   if(!firstBoot)console.log(JSON.stringify(totals()))
 }
}
try{await trial()}catch(e){
 console.error(step,e instanceof SetupError?e.message:'未完成，已停止。仅核对本机汇总，勿自动重发。')
 process.exitCode=1
}

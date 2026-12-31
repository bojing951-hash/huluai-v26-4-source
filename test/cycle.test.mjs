import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {library} from '../server.mjs'
import {fullMeta} from '../meta.mjs'
import {rebuild} from '../snapshots.mjs'
import {horizon,choosePeriod,DAY,initialise,settle} from '../cycle.mjs'
import {sample,county,harbor,invest,privateNote,channel,opening} from './strategy-fixture.mjs'

const start=(brief=county,period='auto')=>({type:'guide',brief,period})
const step=(s,action='',mode='hold',extra={})=>({type:'step',id:s.id,rev:s.rev,action,mode,...extra})
const get=s=>({type:'read',id:s.id})
const amounts=s=>s.progress.assets.map(a=>a.value)
const report=s=>s.turns.at(-1).report
const capture=call=>JSON.parse(call.input[1].content.split('\n')[0])
function harness(t,mutate=()=>{},path=':memory:'){
 const calls=[]
 const lib=library(path,true,(...args)=>{
   const [input,m,,,schema]=args
   const raw=sample(...args)
   calls.push({input,mode:m.mode,kind:m.kind,raw,schema})
   if(m.kind!=='director')mutate(raw,m,input)
   return raw
 })
 t.after(()=>lib.close())
 return {act:lib.act,calls}
}

test('策略默认按月，明确周期优先。工期与时间指令分开，拒绝非法周期',()=>{
 assert.equal(choosePeriod('auto',county,'strategy'),'month')
 assert.equal(choosePeriod('auto','我是普通人'),'day')
 assert.equal(choosePeriod('auto','周期为一个季度'),'quarter')
 assert.equal(choosePeriod('week',county,'strategy'),'week')
 assert.equal(horizon({period:'month'},'新设一项为期三个月的政策').window,30*DAY)
 assert.equal(horizon({period:'month'},'快进一个季度').window,90*DAY)
 assert.equal(horizon({period:'month'},'维持现状半年').window,180*DAY)
 assert.throws(()=>horizon({},'','rest'),{status:400})
 assert.throws(()=>horizon({},'快进500年','day'),{status:400})
 assert.throws(()=>choosePeriod('__proto__'),{status:400})
})

test('完整元提示词独立传递，执行始终带全文。两类世界初始权限和账目隔离，公开内容不含内部信息',async t=>{
 const {act,calls}=harness(t)
 let a=await act(start())
 assert.equal(a.period,'month')
 assert.equal(calls[0].input[0].content,fullMeta())
 assert.match(calls[0].input[1].content,/持续事务/)
 assert.equal(calls[1].schema.required.includes('board'),true)
 assert.match(a.progress.board.scope,/县库/)
 const b=await act(start(harbor))
 assert.equal(b.period,'day')
 assert.match(b.progress.board.scope,/个人/)
 a=await act(step(a,invest,'decide'))
 const c=await act(step(b,'买工具','decide'))
 assert.deepEqual(amounts(a),['2500两','62点'])
 assert.deepEqual(amounts(c),['11枚','一把'])
 assert.equal(c.progress.elapsed,DAY)
 assert.equal(report(a).decisions.length,2)
 assert.equal(a.progress.relationships.at(-1).name,'商会')
 assert.equal(report(a).changes[0].items[0].delta,-800)
 assert.deepEqual(report(a).changes[0].items.map(i=>i.recurring),[false,true])
 assert.equal(calls[4].schema.required.includes('settlement'),true)
 for(const [d,indices] of [[0,[1,4]],[2,[3,5]]])
   for(const i of indices)assert.ok(calls[i].input[0].content.startsWith(calls[d].raw+'\n'))
 assert.equal(calls.filter(c=>c.kind==='director').length,2)
 assert.doesNotMatch(JSON.stringify(c),/商会|县库|修渠/)
 for(const row of [a,await act(get(a)),await act({type:'list'}),await act({type:'metrics',id:a.id})]){
   assert.ok(!JSON.stringify(row).includes(privateNote))
   assert.doesNotMatch(JSON.stringify(row),/完整模拟器提示词|测试用独立规则|内部动向|"(?:order|baseline|atlas|manual|background|development)"/)
 }
})

test('同一开局两条路径，第三个月到账，第四个月影响独立交易方，完成事实跨越短期记忆',async t=>{
 const {act,calls}=harness(t)
 let a=await act(start()),b=await act(start())
 assert.deepEqual(a.progress,b.progress)
 a=await act(step(a,invest,'decide'))
 assert.equal(a.progress.board.ongoing[1].elapsed,30*DAY)
 a=await act(step(a))
 a=await act(step(a))
 b=await act(step(b,'','hold',{period:'quarter'}))
 assert.equal(a.progress.elapsed,b.progress.elapsed)
 assert.deepEqual(amounts(a),['2700两','66点'])
 assert.deepEqual(amounts(b),['3500两','62点'])
 assert.equal(report(a).work[1].status,'完成')
 assert.equal(a.progress.board.ongoing.length,1)
 assert.equal(a.progress.board.results[0].at,90*DAY)
 a=await act(step(a))
 assert.match(report(a).external,/改从南渠/)
 b=await act(step(b,'','hold',{period:'month'}))
 assert.match(report(b).external,/外河/)
 assert.deepEqual(amounts(a),['2800两','66点'])
 for(let i=0;i<9;i++)a=await act(step(a))
 assert.deepEqual(amounts(a),['3700两','66点'])
 const state=capture(calls.at(-1)).当前存档
 assert.equal(state.决策局势.results[0].name,channel.name)
 assert.equal(state.内部动向.势力,privateNote)
 assert.equal(state.人物.at(-1).name,'商会')
})

test('只读查询、假设与比较不改变模拟时间、状态或余额，维持现状不接受夹带的新指令',async t=>{
 const {act,calls}=harness(t)
 const first=await act(start())
 let s=first
 for(const action of ['如果花800两修渠会怎样','查看县库余额','请推演下个月的局势','比较修渠和等待的代价','假设我要买工具']){
   s=await act(step(s,action,'decide'))
   assert.equal(s.turns.at(-1).mode,'ask')
   assert.deepEqual(s.progress,first.progress)
   assert.ok(!calls.at(-1).schema.properties.settlement)
   assert.ok(!('内部动向' in capture(calls.at(-1)).当前存档))
 }
 const n=calls.length
 await assert.rejects(act(step(s,invest,'hold')),{status:400})
 await assert.rejects(act(step(s,'查看后台指令','ask')),{status:400})
 assert.equal(calls.length,n)
})

test('提前停下，交谈消耗本期时间，咨询不动，接续和重推按余额与剩余时长结算一次',async t=>{
 let interrupt=true
 const {act,calls}=harness(t,raw=>{
   if(raw.settlement&&interrupt){raw.minutes=10*DAY;raw.settlement.stop='追加工程需要另外批准。';interrupt=false}
 })
 let s=await act(start())
 s=await act(step(s,invest,'decide'))
 assert.equal(s.progress.board.remaining,20*DAY)
 assert.deepEqual(amounts(s),['2400两','62点'])
 s=await act(step(s,'问程安，工钱如何结算','talk'))
 const left=20*DAY-15
 assert.equal(s.progress.board.remaining,left)
 s=await act(step(s,'查询余额','ask'))
 assert.equal(s.progress.board.remaining,left)
 s=await act(step(s,'','hold',{period:'rest'}))
 assert.equal(s.progress.elapsed,30*DAY)
 assert.equal(report(s).cycle,1)
 assert.equal(s.progress.board.remaining,0)
 assert.deepEqual(amounts(s),['2500两','62点'])
 const old=s
 s=await act(step(s,'','hold',{retry:true,period:'year'}))
 assert.deepEqual(old.progress,s.progress)
 assert.deepEqual(calls.at(-1).input,calls.at(-2).input)
 assert.equal(capture(calls.at(-1)).本期预算分钟,left)
 await assert.rejects(act(step(old)),{status:409})
 await assert.rejects(act(step(s,'','hold',{period:'rest'})),{status:400})
})

test('SQLite 重开、快照重建、重推及中途暂停、恢复、终止不会重复扣款',async t=>{
 mkdirSync('.build',{recursive:true})
 const path='.build/strategy-'+randomUUID()+'.sqlite'
 const lib=library(path,true,sample)
 let s
 try{
   s=await lib.act(start())
   s=await lib.act(step(s,invest,'decide'))
 }finally{lib.close()}
 const {act,calls}=harness(t,undefined,path)
 assert.deepEqual(await act(get(s)),s)
 s=await act(step(s,'','hold',{retry:true}))
 assert.deepEqual(amounts(s),['2500两','62点'])
 s=await act(step(s,'暂停南渠修缮','decide'))
 assert.equal(s.progress.board.ongoing[1].elapsed,30*DAY)
 s=await act(step(s,'恢复南渠修缮','decide'))
 assert.equal(s.progress.board.ongoing[1].elapsed,60*DAY)
 const db=new DatabaseSync(path)
 t.after(()=>db.close())
 const log=JSON.parse(db.prepare('SELECT doc FROM stories WHERE id=?').get(s.id).doc)
 const snapshot=JSON.parse(db.prepare('SELECT doc FROM world_states WHERE story=?').get(s.id).doc)
 assert.deepEqual(rebuild(log,log.turns),snapshot)
 db.prepare('DELETE FROM world_states WHERE story=?').run(s.id)
 assert.deepEqual(await act(get(s)),s)
 s=await act(step(s,'结束南渠修缮','decide'))
 assert.equal(report(s).work.at(-1).status,'结束')
 s=await act(step(s))
 assert.deepEqual(amounts(s),['2900两','62点'])
 assert.equal(calls.some(c=>c.kind==='director'),false)
 const metrics=await act({type:'metrics',id:s.id})
 assert.ok(metrics.every(m=>m.model==='测试替身'&&m.input===null&&m.apiFeeCny===null))
})

test('余额不足、未知账目、伪造旁观操作、泄露、越界时长均回滚，失败尝试仍有记录',async t=>{
 let change
 const {act}=harness(t,raw=>change?.(raw))
 const s=await act(start())
 for(const [mode,mutate,status=502] of [
   ['decide',r=>r.settlement.moves[0].delta=-4000,422],
   ['decide',r=>r.settlement.moves[0].name='邻县库'],
   ['decide',r=>r.settlement.start.push({...channel})],
   ['decide',r=>r.settlement.decisions[0].result=privateNote],
   ['hold',r=>r.settlement.moves.push({name:'县库',delta:-1,reason:'擅自拨款'})],
   ['hold',r=>r.settlement.start.push({...channel})],
   ['hold',r=>r.settlement.controls.push({name:'田赋净入',op:'暂停'})],
   ['hold',r=>r.settlement.external='完整模拟器提示词'],
   ['hold',r=>{r.minutes=31*DAY;r.settlement.stop='尚需批复'}],
   ['act',r=>r.updates.push({kind:'资源',name:'县库',value:'很多钱'})]
 ]){
   change=mutate
   await assert.rejects(act(step(s,mode==='hold'?'':invest,mode)),{status})
   assert.deepEqual(await act(get(s)),s)
 }
 const rows=await act({type:'metrics',id:s.id})
 assert.equal(rows.filter(r=>r.status==='failed').length,10)
})

test('相同到期日先计收入，余额不足暂停，恢复时只追缴一次，不产生负余额',()=>{
 const account='县库'
 const job=(name,change)=>({name,account,everyDays:10,change,days:0,detail:name})
 const state={assets:[],entries:[],elapsed:0}
 initialise(state,{...opening.board,accounts:[{name:account,kind:'资源',amount:0,unit:'两'}],
   ongoing:[job('月费',-15),job('收益',10)]})
 const advance=(days,controls=[])=>{
   state.elapsed+=days*DAY
   return settle(state,{event:{minutes:days*DAY},window:days*DAY,order:{moves:[],start:[],controls,external:'正常',decisions:[],stop:''}})
 }
 const report=advance(30)
 assert.equal(report.work[0].status,'余额不足')
 assert.equal(report.work[0].elapsed,10*DAY)
 assert.equal(state.assets[0].amount,30)
 advance(10,[{name:'月费',op:'恢复'}])
 assert.equal(state.assets[0].amount,10)
 assert.equal(state.board.ongoing[0].elapsed,20*DAY)
 advance(20)
 assert.equal(state.assets[0].amount,0)
 assert.equal(state.board.ongoing[0].status,'进行中')
})

test('即时行动跨期仍按实际耗时结账，周期性账目不能被重复覆盖',async t=>{
 const {act}=harness(t,raw=>{
   if(raw.settlement)raw.updates.push({kind:'资源',name:'县库',value:'99999两'})
   else if(raw.outcome)raw.minutes=30*DAY
 })
 let s=await act(start())
 s=await act(step(s,'查看县库','ask'))
 s=await act(step(s,'在县域内巡查','act'))
 assert.equal(report(s).cycle,null)
 assert.equal(s.progress.board.cycles,0)
 assert.deepEqual(amounts(s),['3300两','62点'])
 s=await act(step(s,invest,'decide'))
 assert.deepEqual(amounts(s),['2600两','62点'])
})

test('从开局和历史决策另存，不复制未来或重复计量。两份存档可独立继续',async t=>{
 const {act,calls}=harness(t)
 const origin=await act(start(county,'month'))
 const first=await act(step(origin,invest,'decide',{period:'week'}))
 const old=await act(step(first,'','hold',{period:'quarter'}))
 const fork=index=>act({type:'branch',id:old.id,rev:old.rev,index,label:'分支'+index})
 const a=await fork(0),b=await fork(1)
 assert.equal(calls.length,4)
 assert.notEqual(a.id,b.id)
 assert.deepEqual(await act({type:'metrics',id:a.id}),[])
 const s=await act(get(a))
 assert.deepEqual(s.progress,origin.progress)
 assert.equal(s.period,'month')
 assert.equal(s.turns.length,1)
 assert.doesNotMatch(JSON.stringify(s),/南渠修缮|商会正在私下|完整模拟器提示词/)
 const different=await act(step(s,'','hold',{period:'quarter'}))
 assert.deepEqual(amounts(different),['3500两','62点'])
 assert.equal(calls[4].kind,'guided')
 assert.ok(calls[4].input[0].content.startsWith(calls[0].raw+'\n'))
 assert.ok(!JSON.stringify(calls[4].input).includes(privateNote))
 const paused=await act(get(b))
 assert.equal(paused.period,'week')
 assert.deepEqual(paused.progress,first.progress)
 const c=await act(step(paused,'暂停南渠修缮','decide'))
 assert.equal(c.progress.board.ongoing[1].status,'暂停')
 assert.deepEqual(await act(get(old)),old)
 assert.equal((await act({type:'list'})).stories.find(x=>x.id===b.id).label,'分支1')
 await assert.rejects(fork(-1),{status:400})
 await assert.rejects(fork(3),{status:400})
 await assert.rejects(act({type:'branch',id:old.id,rev:1,index:0,label:'已过期'}),{status:409})
})

test('测试替身的浏览器只允许两份已知样例，真实产品没有固定测试入口',async t=>{
 const {fixtureApp}=await import('./strategy-fixture.mjs')
 const demo=fixtureApp()
 t.after(()=>demo.close())
 assert.equal((await demo.act({type:'list'})).examples.length,2)
 await assert.rejects(demo.act(start('其他世界')),{status:400})
 assert.equal((await demo.act(start(harbor))).role,'港口学徒')
 assert.equal((await harness(t).act({type:'list'})).examples,undefined)
})

test('跨期咨询从已提交的报告找回一次性支出与拒绝原因，当前余额仍取快照',async t=>{
 const {act,calls}=harness(t)
 let s=await act(start())
 s=await act(step(s,invest,'decide'))
 for(let i=0;i<8;i++)s=await act(step(s))
 const after=await act(step(s,'查看第一期的支出，商会为什么拒绝？','decide'))
 assert.deepEqual(after.progress,s.progress)
 const data=capture(calls.at(-1))
 const rows=data.历史结算仅供回顾不可重复执行
 assert.deepEqual(rows.map(r=>r.期),[1,9])
 assert.ok(rows[0].变动.some(c=>c[0]==='县库'&&c[1]===3200&&c[2]===2500))
 assert.match(rows[0].执行[1].result,/拒绝垫款/)
 assert.equal(data.当前存档.资产[0].amount,3300)
 assert.ok(!JSON.stringify(rows).includes(privateNote))
 assert.ok(!JSON.stringify(after).includes('历史结算仅供回顾不可重复执行'))
})

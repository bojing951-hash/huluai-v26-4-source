import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdirSync} from 'node:fs'
import {library} from '../server.mjs'
import {initialState,evolve,publicProgress,snapshotContext} from '../snapshots.mjs'
import {initial,scenes,network,dialogue,examples,continuation,longRun,exchange} from './dialogue.mjs'

const DAY=1440
const w=scenes[1]
const opening=(edit=()=>{})=>{
 const {board,...profile}=initial(w)
 edit(board)
 return initialState({brief:w.brief,setting:{name:w.name}},profile,board)
}
function run(before,days){
 const t={mode:'pass',event:{minutes:days*DAY,span:days+'天'},window:days*DAY,
   order:{decisions:[],controls:[],moves:[],start:[],stop:'',external:''},updates:[]}
 return evolve(before,t,before.tick+2)
}
const stable=s=>({
 amounts:s.assets.map(a=>a.amount),ongoing:s.board.ongoing,elapsed:s.elapsed,rights:s.society.rights,
 pools:s.society.pools,actors:s.society.factions.slice().sort((a,b)=>a.name.localeCompare(b.name))
})
const neutral=b=>{
 const f=b.factions[0]
 const plan={...f,stock:0,net:5,cost:3,everyDays:1,delta:1,goal:10000,alternatives:[]}
 b.pools[0]={...b.pools[0],amount:1,capacity:1,everyDays:2}
 b.factions=[{...plan,name:'A'},{...plan,name:'B'}]
}
test('争用、轮换、补充与收支守恒，组织次序不改变分配',()=>{
 const s=opening(neutral)
 const first=run(s,1)
 assert.deepEqual(first.society.factions.map(f=>[f.count,f.stock]),[[1,2],[0,5]])
 assert.equal(first.society.pools[0].amount,0)
 assert.equal(first.society.factions[1].status,'等待共同资源')
 const second=run(first,1)
 assert.deepEqual(second.society.factions.map(f=>[f.count,f.stock]),[[1,7],[1,7]])
 const later=run(s,100)
 assert.deepEqual(stable(later),stable(run(opening(b=>{neutral(b);b.factions.reverse()}),100)))
 assert.equal(later.society.factions.reduce((n,f)=>n+f.count,0),51)
 assert.deepEqual(later.society.factions.map(f=>f.count),[26,25])
 assert.equal(later.assets[1].amount,53)
 assert.equal(later.assets[0].amount,3500)
 const scarce=run(opening(b=>{neutral(b);b.pools[0].refill=0}),100)
 assert.equal(scarce.assets[1].amount,3)
 assert.equal(scarce.society.factions[1].count,0)
 const doubled=run(opening(b=>{neutral(b);Object.assign(b.pools[0],{amount:2,capacity:2,refill:2})}),100)
 assert.equal(doubled.assets[1].amount,104)
})
test('同刻不连锁，跨期可响应；争用落败能改做次选且只支出一次',()=>{
 const s=opening(b=>{
   neutral(b)
   const [,second]=b.factions
   second.alternatives=[{activity:'次选',input:w.x,threshold:3,output:w.y,delta:1,goal:9,cost:2,pool:'',units:0}]
   b.pools[0].refill=0
 })
 const first=run(s,1)
 assert.equal(first.assets[1].amount,3)
 assert.equal(first.society.factions[1].count,0)
 const second=run(first,1)
 assert.equal(second.assets[2].amount,3)
 assert.equal(second.society.factions[1].stock,8)
 assert.equal(second.society.factions[1].last.activity,'次选')
 assert.equal(second.society.factions[1].history[0].first,2*DAY)
})
test('同向行动不会越过共同目标，未产生效果的一方不扣款',()=>{
 for(const delta of [-1,1]){
   const s=run(opening(b=>{
     neutral(b)
     for(const f of b.factions)Object.assign(f,{goal:2+delta,delta:4*delta,units:0,pool:''})
   }),1)
   assert.equal(s.assets[1].amount,2+delta)
   assert.deepEqual(s.society.factions.map(f=>f.stock),[2,5])
 }
})
test('长期无干预时一次快进、120个月、非整期分段及反转名单结果一致',()=>{
 const s=opening()
 let monthly=s
 for(let i=0;i<120;i++)monthly=run(monthly,30)
 let uneven=s
 for(const days of [1,14,16,18,119,282,3001,149])uneven=run(uneven,days)
 const long=run(s,3600)
 for(const state of [monthly,uneven,run(opening(b=>b.factions.reverse()),3600)])
   assert.deepEqual(stable(long),stable(state))
 const [a,b,c]=long.society.factions
 assert.ok(a.history.length>1&&b.history.length>1&&c.count>20)
 assert.equal(a.history.reduce((n,h)=>n+h.count,0),a.count)
 assert.equal(long.assets[0].amount,15200)
 assert.ok(long.society.pools[0].amount>=0)
})
test('共用资源不能指向玩家账，非法方案不运行，旧开局保留原算法',()=>{
 const invalid=opening(b=>{neutral(b);b.pools[0].name=w.fund})
 assert.equal(invalid.society.pools.length,0)
 assert.equal(invalid.society.factions.length,0)
 assert.ok(invalid.board.notices.length)
 const old=opening(b=>{
   delete b.pools
   delete b.panels
   const {pool,units,alternatives,...f}=b.factions[0]
   b.factions=[f]
 })
 assert.equal(old.society.pools,undefined)
 assert.equal(run(old,45).society.factions[0].count,2)
 const visible=JSON.stringify([publicProgress({runtime:invalid}),snapshotContext(invalid)])
 assert.doesNotMatch(visible,/stock|units|threshold|plans|capacity|refill|pool|goal|served/)
})
function setup(t,path=':memory:'){
 let raw
 const requests=[]
 const lib=library(path,true,(messages,m)=>{
   if(m.mode==='chat')requests.push(JSON.parse(messages[1].content))
   return m.mode==='chat'&&raw?raw:dialogue(messages,m)
 })
 t.after(()=>lib.close())
 const act=lib.act
 const read=s=>act({type:'read',id:s.id})
 const branch=async(s,index,label)=>read(await act({type:'branch',id:s.id,rev:s.rev,index,label}))
 const create=scene=>act({type:'begin',brief:scene.brief})
 const step=async(s,input)=>{
   raw=typeof input==='object'?exchange('固定测试输出',input):null
   const r=await act({type:'chat',action:raw?'测试输入':input,id:s.id,rev:s.rev})
   if(!r.review)return r
   assert.doesNotMatch(JSON.stringify(r),/threshold|pool|stock|history|capacity|alternatives|plans|served|共同资源/)
   return act({type:'confirm',id:s.id,rev:s.rev,token:r.review.token})
 }
 return {act,create,read,branch,step,requests}
}
const wait=span=>({effect:'时间流逝',span})
for(const scene of scenes)test(scene.tag+' · 面板取值、跨分支因果、重启、对照和内部数据隔离',async t=>{
 mkdirSync('.build',{recursive:true})
 const file='.build/outlook-'+randomUUID()+'.sqlite'
 const a=setup(t,file)
 let s=await a.create(scene)
 const groups=network(scene).panels
 assert.deepEqual(s.panels.map(p=>p.name),groups.map(p=>p.name))
 const origin=s
 for(const line of [...examples(scene),...continuation(scene),longRun])s=await a.step(s,line)
 assert.equal(s.progress.elapsed,240*DAY+120)
 assert.deepEqual(s.progress.factions.map(f=>f.count),[5,9,4])
 assert.deepEqual(s.progress.accounts.map(a=>a.amount),[3100,12,7])
 assert.equal(s.panels[1].rows[0].sinceOpening,-100)
 assert.equal(s.panels[0].rows[1].turn,15)
 assert.match(s.panels[0].rows[1].reason,/ · /)
 const b=setup(t,file)
 assert.deepEqual(await b.read(s),s)
 assert.deepEqual((await b.branch(s,15,'复算')).progress,s.progress)
 const passive=await b.step(await b.branch(s,0,'旁观'),wait('240天2小时'))
 assert.notDeepEqual(passive.progress.factions,s.progress.factions)
 assert.equal(passive.progress.accounts[0].amount,4000)
 const compare=await b.act({type:'compare',id:s.id,at:s.progress.elapsed})
 assert.equal(compare.length,3)
 const first=await b.branch(s,0,'重回原点')
 assert.deepEqual(first.panels,origin.panels)
 assert.deepEqual(first.progress,origin.progress)
 const all=JSON.stringify([s,passive,compare,a.requests,b.requests])
 assert.doesNotMatch(all,/stock|pool|plans|threshold|goal|"net"|capacity|refill|served|alternatives|隐藏动机|私下希望|扩大独立/)
 assert.ok(!all.includes(network(scene).pools[0].name))
})
test('动态重组只引用已有可见值，不能追加账目或修改组织策略',async t=>{
 const a=setup(t)
 let s=await a.create(w)
 const original=s.panels
 s=await a.step(s,{effect:'实际行动',decisions:[{item:'学习',result:'记录',reference:''}],
   updates:[{kind:'能力',name:'装订',value:'熟练'}],
   panels:[{name:'新身份',fields:['装订',w.fund,'不存在',w.fund]},{name:'无对应数据',fields:['未知']}],
   pools:[],factions:[]})
 assert.deepEqual(s.panels[0].rows.map(r=>r.name),['装订',w.fund])
 assert.equal(s.panels[0].rows[0].value,'熟练')
 assert.equal(s.panels[0].rows[1].value,'3200元')
 assert.equal(s.panels.length,2)
 assert.deepEqual((await a.branch(s,0,'原点')).panels,original)
 const r=await a.step(s,wait('半年'))
 assert.equal(a.requests.at(-1).面板[0].name,'新身份')
 assert.ok(r.progress.factions.some(f=>f.count>0))
 assert.equal(r.progress.accounts.length,3)
 await assert.rejects(a.step(r,{panels:[{name:'私改',fields:[w.fund]}]}))
 assert.deepEqual(await a.read(r),r)
})
test('条件等待命中实际抢到份额的组织，长窗口保留首个行动和累计数',async t=>{
 const a=setup(t)
 let s=await a.create(w)
 const actor=s.progress.factions[1].name
 const watch=await a.step(await a.branch(s,0,'等行动'),{...wait('一年'),until:[{name:actor,kind:'行动',value:0}]})
 s=await a.step(s,wait('10年'))
 const activity=s.turns.at(-1).report.activity
 const first=activity.first.find(f=>f.name===actor)
 assert.equal(watch.progress.elapsed,first.at)
 assert.equal(watch.turns.at(-1).watch.met,true)
 assert.equal(watch.progress.factions[1].count,1)
 assert.ok(activity.total>24&&activity.events.length===24)
 assert.ok(s.progress.factions[1].count>24)
 assert.deepEqual((await a.branch(s,1,'重建')).progress,s.progress)
})

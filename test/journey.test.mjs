import test from 'node:test'
import assert from 'node:assert/strict'
import {library} from '../server.mjs'
import {scenes,examples,continuation,dialogue,exchange} from './dialogue.mjs'
import {randomUUID} from 'node:crypto'
import {mkdirSync} from 'node:fs'

const DAY=1440
function setup(t,path=':memory:'){
 let raw
 const calls=[]
 const lib=library(path,true,(messages,m)=>{
   if(m.mode==='chat')calls.push(JSON.parse(messages[1].content))
   return m.mode==='chat'&&raw?raw:dialogue(messages,m)
 })
 t.after(()=>lib.close())
 const act=lib.act
 const read=s=>act({type:'read',id:s.id})
 const fork=async(s,index)=>read(await act({type:'branch',id:s.id,rev:s.rev,index,label:'时间分支'}))
 const propose=(s,data,extra={})=>{
   raw=typeof data==='object'?exchange('测试反馈。',data):null
   return act({type:'chat',id:s.id,rev:s.rev,action:raw?'自由输入':data,...extra})
 }
 const review=(s,r,type='confirm')=>act({type,id:s.id,rev:s.rev,token:r.review.token})
 const step=async(s,data,extra)=>{
   const r=await propose(s,data,extra)
   return r.review?review(s,r):r
 }
 return {calls,read,step,propose,review,fork,begin:(w=scenes[0],preference)=>act({type:'begin',brief:w.brief,preference})}
}
const pass=(span,extra={})=>({effect:'时间流逝',span,...extra})
const act=data=>({effect:'实际行动',decisions:[{item:'安排',reference:'',result:'确认'}],...data})
const focus=(topic='',op='聚焦')=>[{op,topic}]
const until=(name,kind,value=0)=>[{kind,name,value}]

for(const w of scenes)test(w.tag+' · 改约、等到完成、局部时间、回到全局和分支重建',async t=>{
 mkdirSync('.build',{recursive:true})
 const file='.build/journey-'+randomUUID()+'.sqlite'
 const a=setup(t,file)
 let s=await a.begin(w,'简要')
 for(const line of examples(w))s=await a.step(s,line)
 assert.equal(s.view.preferences.length,2)
 assert.equal(s.view.focus.length,1)
 assert.equal(a.calls.at(-1).观察范围[1].topic,'协调会')
 const [edit,wait,inspect,meeting,back]=continuation(w)
 const proposal=await a.propose(s,edit)
 assert.ok(proposal.review.rows.some(x=>x.change==='改约'))
 await a.review(s,proposal,'cancel')
 assert.deepEqual(await a.read(s),s)
 s=await a.step(s,edit)
 const job=s.progress.board.ongoing[1]
 assert.equal(job.days,45)
 assert.equal(job.elapsed,30*DAY+120)
 const check=await a.propose(s,wait)
 assert.match(check.review.rows.at(-1).change,/最多 30天/)
 assert.doesNotMatch(JSON.stringify(check),/14天|已完成/)
 s=await a.review(s,check)
 assert.equal(s.progress.elapsed,45*DAY)
 assert.equal(s.progress.board.remaining,15*DAY+120)
 assert.equal(s.turns.at(-1).watch.met,true)
 assert.equal(s.progress.board.results[0].name,w.a)
 assert.equal(s.progress.board.results[0].at,45*DAY)
 s=await a.step(s,inspect)
 const b=setup(t,file)
 s=await b.read(s)
 assert.equal(s.view.focus.at(-1).topic,w.a+'验收')
 s=await b.step(s,meeting)
 assert.equal(s.progress.board.remaining,15*DAY+60)
 s=await b.step(s,back)
 assert.equal(s.progress.elapsed,60*DAY+120)
 assert.equal(s.progress.board.remaining,0)
 assert.equal(s.view.focus.length,1)
 assert.equal(s.progress.accounts[0].amount,2500)
 assert.equal(s.progress.board.results.length,2)
 assert.deepEqual((await b.fork(s,14)).progress,s.progress)
 assert.equal((await b.fork(s,9)).progress.board.ongoing[1].days,60)
 assert.equal((await b.fork(s,6)).view.preferences.length,1)
})
test('偏好删除、内层中断、返回外层、重推不重复耗时',async t=>{
 const a=setup(t)
 let s=await a.begin(undefined,'通用设置')
 const stop=(span,after,topic)=>pass(span,{stops:[{after,reason:'等待决定'}],focus:focus(topic)})
 s=await a.step(s,stop('20天','5天','会议'))
 s=await a.step(s,stop('一小时','30分钟','休息'))
 assert.equal(s.progress.board.remaining,30)
 s=await a.step(s,{focus:focus('','返回'),preferences:[{name:'通用',value:''}]})
 assert.equal(s.view.preferences.length,0)
 assert.equal(s.progress.board.remaining,15*DAY-30)
 s=await a.step(s,pass('剩余时间'))
 s=await a.step(s,pass('剩余时间'),{retry:true})
 assert.equal(s.progress.elapsed,20*DAY)
 assert.equal(s.view.focus.length,2)
 assert.deepEqual((await a.fork(s,4)).progress,s.progress)
})
test('金额、行动、未达条件与非法条件，不保存过期预测',async t=>{
 const a=setup(t),w=scenes[1],s=await a.begin(w)
 for(const [watch,days,met] of [[until(w.fund,'至少',3400),60,true],[until(w.fund,'至少',3200),0,true],
   [until(w.who,'行动'),30,true],[until(w.x,'至少',4),45,true],[until(w.fund,'至多',12),90,false]]){
   const result=await a.step(await a.fork(s,0),pass('90天',{until:watch}))
   assert.equal(result.progress.elapsed,days*DAY)
   assert.equal(result.turns.at(-1).watch.met,met)
 }
 for(const data of [pass('2天',{until:until('不存在','完成')}),pass('2天',{until:until(w.who,'行动'),external:'未来'}),
   {until:until(w.who,'行动')},{revise:[{name:'收支'}]}]){
   await assert.rejects(a.propose(s,data))
   assert.deepEqual(await a.read(s),s)
 }
})
test('个人计划、支付受阻、额度、未清欠款及无权改约',async t=>{
 const a=setup(t),w=scenes[0]
 let s=await a.begin(w)
 const personal={name:'个人计划',detail:'每日练习',account:'',mandate:'',purpose:'',days:8,everyDays:0,change:0}
 const recurring={...personal,name:'有上限的投入',account:w.fund,mandate:w.fund,purpose:w.u,days:0,change:-600,everyDays:2}
 s=await a.step(s,act({start:[personal,recurring]}))
 const revise=(name,change=-200)=>act({revise:[{name,detail:'变更',days:0,everyDays:2,change}]})
 for(const data of [revise('每月净收入'),revise(personal.name),revise(recurring.name,-1200)])
   await assert.rejects(a.propose(s,data))
 s=await a.step(s,pass('一天'))
 s=await a.step(s,revise(recurring.name,-550))
 s=await a.step(s,pass('半月',{until:until(recurring.name,'受阻')}))
 assert.equal(s.progress.elapsed,4*DAY)
 assert.equal(s.progress.accounts[0].amount,2650)
 assert.equal(s.progress.board.ongoing.at(-1).unpaid,true)
 await assert.rejects(a.propose(s,revise(recurring.name)))
 s=await a.step(s,pass('剩余时间'))
 assert.equal(s.progress.board.results[0].name,personal.name)
 s=await a.step(s,act({controls:[{name:recurring.name,op:'结束'}]}))
 assert.equal(s.progress.board.results.at(-1).status,'结束')
})
test('长历史保留真实决定，按原轮引用，对分支之外的编号拒绝调用',async t=>{
 const a=setup(t),w=scenes[1]
 let s=await a.begin(w)
 const lines=examples(w)
 for(const input of lines.slice(0,4))s=await a.step(s,input)
 s=await a.step(s,{preferences:[{name:'写法',value:'简短'}]})
 for(let i=0;i<52;i++)s=await a.step(s,{reply:'临时讨论'.repeat(160)})
 s=await a.step(s,{}, {quote:1})
 const data=a.calls.at(-1)
 assert.equal(data.引用原轮.ideas[1].id,'D1.2')
 assert.equal(data.往事.find(x=>x.turn===4).decisions[1].reference,'D2.1')
 assert.equal(data.本局偏好[0].value,'简短')
 assert.ok(data.近期交流.every(x=>x.turn>5))
 const b=await a.fork(s,2)
 const n=a.calls.length
 await assert.rejects(a.propose(b,{}, {quote:4}),e=>e.status===400)
 assert.equal(a.calls.length,n)
 assert.equal(b.view.preferences.length,0)
 assert.equal(b.progress.elapsed,0)
})
test('大批历史事实按相关度召回，原始存档、当前账户和在办事务不裁剪',async t=>{
 const a=setup(t),s=await a.begin()
 const updates=Array.from({length:90},(_,i)=>({kind:'事实',name:i?'旧闻'+i:'渡口木牌',value:'记载'.repeat(180)+i}))
 const previous=await a.step(s,pass('1天',{updates}))
 const current=await a.step(previous,'渡口木牌上写了什么？')
 const context=a.calls.at(-1)
 assert.equal(context.历史选取.事实.合计,90)
 assert.ok(context.历史选取.事实.本次引用<90)
 assert.equal(context.当前存档.事实[0].name,'渡口木牌')
 assert.deepEqual(context.当前存档.权属与各方.accounts,current.progress.accounts)
 assert.deepEqual(context.当前存档.决策局势.ongoing,current.progress.board.ongoing)
 assert.equal(current.state.filter(x=>x.kind==='事实').length,90)
})

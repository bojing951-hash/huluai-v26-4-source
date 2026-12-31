import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync} from 'node:fs'
import {library} from '../server.mjs'
import {worlds} from '../worlds.mjs'
import {birth,mockOrigin,originate} from '../origins.mjs'
import {advance,resolveTurn,turnPrompt,view,migrate} from '../life.mjs'
import {prepare} from '../decisions.mjs'

const base={role:'抄书人',place:'小镇',home:'你自小住在镇上。',scene:'屋里有一张书桌。',item:'砚台',skill:'抄书',job1:'木匠',tie1:'邻居',job2:'农人',tie2:'朋友'}
const world=worlds.at(-1)
const seedStory=()=>originate(world,birth(world,'',7757),base)
function open(t,fn){
 const l=library(':memory:',!!fn,async (m,c)=>c.kind==='birth'?base:fn(m,c))
 t.after(()=>l.close())
 return l.act
}
const start={type:'start',world:world.id}
const ask=(s,action,mode='do',retry=false)=>({type:'turn',id:s.id,rev:s.rev,action,mode,retry})
const wait=s=>({type:'wait',id:s.id,rev:s.rev})
const latest=s=>s.turns.at(-1)?.state||s.initial
function step(state,input,result,mode='do'){
 const plan=prepare([],input,mode,state)
 return resolveTurn(state,plan,advance(state,plan),result)
}
test('所有内置环境都没有指定人物、任务、危机或待办',async t=>{
 const act=open(t)
 for(const w of worlds){
   for(const k of ['npc','issue','opening','pressure','roles','deadline'])assert.equal(k in w,false)
   const s=await act({...start,world:w.id,role:'旅人'})
   assert.equal(s.role,'旅人')
   assert.equal(s.initial.people.length,2)
   assert.equal(s.initial.clock.queue,undefined)
   assert.equal(s.issue,undefined)
 }
})
test('同一环境生成多种初始条件，过滤模型擅自布置的任务',()=>{
 const samples=Array.from({length:50},(_,i)=>birth(world,'',1+i*984567))
 assert.ok(new Set(samples.map(x=>x.domain)).size>5)
 assert.ok(new Set(samples.map(x=>x.first)).size>20)
 const s=originate(world,samples[0],{...base,scene:'你必须找回玉佩。你打算出发吗？',item:'剪刀和量尺挂在墙上，随时待用'})
 assert.doesNotMatch(s.opening,/玉佩|出发/)
 assert.deepEqual(s.initial.items,['剪刀'])
})
test('自创只需环境，指定身份物品和既往关系生效，不执行旧倒计时',async t=>{
 const act=open(t,()=>({story:'观察四周。'}))
 const a=await act({type:'create',name:'沙洲',rule:'只有步行。'})
 assert.ok((await act({...start,world:a.id})).role)
 const w=await act({type:'create',name:'山居',rule:'山林',place:'山脚',role:'农民',npc:'山伯',item:'木锄',deadline:'自动追缴'})
 const s=await act({...start,world:w.id})
 assert.equal(s.role,'农民');assert.equal(s.initial.people[0].name,'山伯')
 assert.equal(s.initial.place,'山脚');assert.deepEqual(s.initial.items,['木锄'])
 assert.doesNotMatch(JSON.stringify(await act(wait(s))),/自动追缴/)
})
test('预览消耗一次推理，确认不会重新生成，不能重复创建或篡改',async t=>{
 const act=open(t,()=>assert.fail())
 const d=await act({...start,type:'draw'})
 assert.equal((await act({type:'list'})).stories.length,0)
 const s=await act({...start,draft:d.id,role:'冒用身份'})
 assert.ok(s.updated);assert.deepEqual(s,{...d,updated:s.updated})
 await assert.rejects(act({...start,draft:d.id}),{status:409})
 assert.equal((await act({type:'metrics',id:s.id})).length,1)
})
test('玩家视图隔离动机、资源、行动记录和随机状态',()=>{
 const s=seedStory()
 const text=JSON.stringify(view(s))
 assert.doesNotMatch(text,/energy|reserve|seed|private|regard|sociability|record"/)
})
test('同一时长旁观和练习形成不同能力，模型夸大掌握不写入记忆',()=>{
 const s=seedStory().initial
 const a=step(s,'我花两个小时练习左手写字',{story:'写下名字。',skill:'捕鱼',fact:'已经精通写字。'})
 const b=step(s,'等待两小时',{story:'时间过去。'},'advance')
 assert.equal(a.state.clock.now,120);assert.deepEqual(a.state.clock,b.state.clock)
 assert.deepEqual(a.state.skills.at(-1),{name:'左手写字',hours:2})
 assert.doesNotMatch(a.state.facts.join(''),/精通/)
 assert.deepEqual(b.state.skills,s.skills)
})
test('熟人异地仍生活，玩家没有远程透视，历史按相同种子可重演',()=>{
 const s=seedStory().initial
 const away={...s,place:'外地'}
 const plan=prepare([],'度过一周','advance',s)
 const x=advance(s,plan),y=advance(away,plan)
 assert.deepEqual(x.state.people,y.state.people)
 assert.ok(x.events.length);assert.equal(y.events.length,0)
 assert.notDeepEqual(y.state.people,s.people)
 assert.deepEqual(x,advance(s,plan))
 assert.equal(s.clock.now,0)
})
test('不同精力与匮乏条件会改变自主行为，无体力不能工作',()=>{
 const s=seedStory().initial
 const p=prepare([],'等待6小时','advance',s)
 const weak=structuredClone(s)
 weak.people.forEach(x=>{x.energy=0})
 assert.ok(advance(weak,p).state.people.every(x=>x.activity==='休息'))
})
test('玩家援手能改变被帮助者下一次活动，独立事件不冒认来源',()=>{
 const s=seedStory().initial
 const p=s.people[0];p.energy=0
 let different=0
 for(let i=1;i<70;i++){
   s.private.seed=i*30793
   const help=step(s,'我帮助'+p.name+'分担体力活',{story:'你分担了一部分劳动。',target:p.name,relation:1})
   const stay=step(s,'我独自静坐',{story:'你坐了一会儿。'})
   const plan=prepare([],'等待五小时','advance',help.state)
   const a=advance(help.state,plan),b=advance(stay.state,plan)
   assert.equal(b.state.people[0].activity,'休息')
   if(a.state.people[0].activity!=='休息')different++
   assert.ok(a.events.filter(e=>e.source).every(e=>e.text.includes(p.name)))
 }
 assert.ok(different>0)
})
test('物品转交仅执行一次，对话和否定语句不移交',()=>{
 const st=seedStory().initial,p=st.people[0]
 const r={story:'砚台已经交付。',target:p.name,lost:'砚台'}
 for(const [a,m] of [['交给','say'],['不交给','do']])assert.deepEqual(step(st,'砚台'+a+p.name,r,m).state.items,['砚台'])
 const x=step(st,'我把砚台交给'+p.name,r).state
 assert.deepEqual(x.items,[]);assert.deepEqual(x.people[0].items,['砚台'])
 assert.deepEqual(step(x,'我把砚台交给'+p.name,r).state.people[0].items,['砚台'])
})
test('异地无法当面交谈和送东西',()=>{
 const st=seedStory().initial
 st.place='城外'
 const a=step(st,'我把砚台交给'+st.people[0].name,{story:'已交出。',lost:'砚台'})
 assert.match(a.story,/不在你身边/);assert.deepEqual(a.state.items,['砚台'])
})
test('主动改变职业、迁居、认识新朋友；意愿未执行不算改变',()=>{
 const st=seedStory().initial
 const r={story:'你已经受雇为园丁。',occupation:'园丁'}
 assert.equal(step(st,'我打算改行当园丁',r).state.occupation,st.occupation)
 const a=step(st,'我受雇当园丁',r).state
 assert.equal(a.occupation,'园丁')
 const b=step(a,'我搬到山村',{story:'你抵达山村。',place:'山村'}).state
 const c=step(b,'我去结识邻居',{story:'你认识了邻居王禾。',target:'王禾'}).state
 assert.equal(c.people.at(-1).local,'山村')
})
test('咨询不改变状态，能读到练习，改写不会叠加',async t=>{
 let prompt
 const act=open(t,m=>{prompt=m;return {story:'你尝试了几次。',skill:'临帖',lost:'砚台',place:'远处',relation:1}})
 let s=await act(start)
 s=await act(ask(s,'我花半小时练习临帖'))
 const state=latest(s)
 s=await act(ask(s,'','do',true))
 assert.deepEqual(latest(s),state);assert.equal(state.skills.at(-1).hours,.5)
 s=await act(ask(s,'我能写得多快？','consult'))
 assert.deepEqual(latest(s),state);assert.match(prompt.at(-1).content,/临帖.*0.5/)
 assert.equal((await act({type:'metrics',id:s.id})).length,4)
})
test('生成失败回滚并记录，恢复后能继续',async t=>{
 let n=0
 const act=open(t,()=>++n===2?null:{story:'你向窗外看去。'})
 let s=await act(start)
 s=await act(ask(s,'看看窗外'))
 await assert.rejects(act(ask(s,'','do',true)),{status:502})
 assert.deepEqual(await act({type:'read',id:s.id}),s)
 assert.deepEqual((await act({type:'metrics',id:s.id})).map(m=>m.status),['failed','ok','ok'])
 assert.ok(await act(wait(s)))
})
test('生成中阻止并发写入，时长超限不调用模型',async t=>{
 let finish
 const act=open(t,()=>new Promise(done=>{finish=done}))
 const s=await act(start)
 await assert.rejects(act(ask(s,'等待两年','advance')),{status:400})
 const run=act(ask(s,'听雨'))
 await assert.rejects(act(wait(s)),{status:409})
 finish({story:'雨声很近。'})
 await run
 await assert.rejects(act(wait(s)),{status:409})
})
test('旧世界保留历史和背包，丢弃预排剧情，等待不重放',()=>{
 const old={world:'ming',role:'茶农',id:'1234',issue:'必须出发',opening:'昔日回忆',initial:{items:['茶籽'],place:'山村',facts:['原有记录'],clock:{now:23,queue:[{title:'预定事件'}]}},turns:[]}
 const s=migrate(old,worlds)
 assert.deepEqual(s.initial.items,['茶籽'])
 assert.equal(s.initial.facts[0],'原有记录')
 const sim=advance(s.initial,prepare([],'等待一天','advance',s.initial))
 assert.doesNotMatch(JSON.stringify(sim),/预定事件|必须出发/)
})
test('60次旁观后重新连接文件数据库，不产生额外推理，收藏仍在',async()=>{
 mkdirSync('.build',{recursive:true})
 const path='.build/life-'+randomUUID()+'.sqlite'
 let lib=library(path),s=await lib.act(start)
 await lib.act({type:'star',world:s.world,on:true})
 for(let i=0;i<60;i++)s=await lib.act(wait(s))
 lib.close();lib=library(path)
 try{
   assert.deepEqual(s,await lib.act({type:'read',id:s.id}))
   assert.equal(latest(s).clock.now,60*1440)
   assert.deepEqual((await lib.act({type:'list'})).stars,[s.world])
   assert.equal((await lib.act({type:'metrics',id:s.id})).length,1)
 }finally{lib.close()}
})
test('旧档只在首次继续时备份，后续操作不覆盖原始记录',async()=>{
 mkdirSync('.build',{recursive:true})
 const path='.build/legacy-'+randomUUID()+'.sqlite'
 const lib=library(path)
 const db=new DatabaseSync(path)
 try{
   const doc=JSON.stringify({id:'old',world:'mist',role:'访客',rev:1,turns:[],opening:'原有内容',issue:'旧时间线',initial:{items:['木片'],facts:['以往'],place:'海边',clock:{now:60,queue:[{detail:'自动派单'}]}}})
   db.prepare('INSERT INTO stories VALUES(?,?,?)').run('old',0,doc)
   const s=await lib.act({type:'read',id:'old'})
   assert.equal(db.prepare('select count(*) n from previous_stories').get().n,0)
   const a=await lib.act(wait(s))
   const b=await lib.act(wait(a))
   assert.doesNotMatch(JSON.stringify(b),/自动派单|旧时间线/)
   assert.equal(db.prepare('select doc from previous_stories').get().doc,doc)
   assert.deepEqual(latest(b).items,['木片'])
 }finally{db.close();lib.close()}
})
test('交谈时仅由被问者回忆自己的活动，不向玩家提供另一个人的私下记录',()=>{
 const s=seedStory(),st=s.initial
 st.people[0].record.push({detail:'甲方私下读报'})
 st.people[1].record.push({detail:'乙方私下喝茶'})
 const p=prepare([],st.people[0].name+'最近在忙什么？','say',st)
 const prompt=JSON.stringify(turnPrompt(world,s,st,p,advance(st,p)))
 assert.match(prompt,/甲方私下读报/)
 assert.doesNotMatch(prompt,/乙方私下喝茶/)
})
test('说话模式保留带问号的口头回答，仍拦截强派任务',()=>{
 const st=seedStory().initial
 const t=step(st,'你用哪只手？',{story:'我用右手，你呢？你的任务是去学书法。'},'say')
 assert.equal(t.story,'我用右手，你呢？')
 assert.equal(step(st,'你好',{story:'你的任务是去学书法。'},'say').story,'你没有听到明确答复。')
})

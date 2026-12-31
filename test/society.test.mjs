import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {library} from '../server.mjs'
import {rebuild} from '../snapshots.mjs'
import {fullMeta} from '../meta.mjs'
import {DAY} from '../cycle.mjs'
import {county,harbor,economy} from './strategy-fixture.mjs'
import {canal,warehouse,experiment} from './economy.mjs'

const open=(brief=county)=>({type:'guide',brief})
const command=(s,action='',options={})=>({type:'step',id:s.id,rev:s.rev,action,mode:action?'decide':'hold',...options})
const read=s=>({type:'read',id:s.id})
const confirm=(s,r,type='confirm')=>({type,id:s.id,rev:s.rev,token:r.review.token})
const branch=(s,index=0)=>({type:'branch',id:s.id,rev:s.rev,label:'另一条路',index})
const account=(s,name='县库')=>s.progress.accounts.find(a=>a.name===name)
const names=x=>x.assets.map(a=>a.value)
const metrics=s=>({type:'metrics',id:s.id})
const secret=/"(?:net|next|stock|goal|cost|threshold|lineage|manual|society|order|baseline|revoked)"|模拟器提示词|仅供隔离测试/
function setup(t,change,path=':memory:'){
 const calls=[]
 const lib=library(path,true,(...args)=>{
   const [input,m,,,schema]=args
   const raw=economy(...args)
   calls.push({input,m,schema})
   if(change&&m.kind!=='director')change(raw,m)
   return raw
 })
 t.after(()=>lib.close())
 return {act:lib.act,calls}
}
async function commit(act,s,text,opt){
 const r=await act(command(s,text,opt))
 assert.ok(r.review)
 return act(confirm(s,r))
}

test('同一个开局三条分支，月度对照、自治、延迟与后续影响可复核，无额外模型开局或私有信息',async t=>{
 const {act,calls}=setup(t)
 const id=await experiment(act,county)
 assert.equal(calls.length,20)
 assert.equal(calls.filter(c=>c.m.kind==='director').length,1)
 assert.equal(calls[0].input[0].content,fullMeta())
 assert.ok(calls[1].schema.properties.board.required.includes('factions'))
 const compare=days=>act({type:'compare',id,at:days*DAY})
 const roots=await compare(0)
 assert.equal(roots.length,3)
 assert.equal(new Set(roots.map(x=>x.id)).size,3)
 for(const root of roots){
   assert.deepEqual(root.assets,roots[0].assets)
   assert.deepEqual(root.factions,roots[0].factions)
   assert.equal(root.elapsed,0)
   assert.equal(root.decision,undefined)
 }
 const path=await compare(60)
 assert.deepEqual(path[2].factions.map(f=>f.count),[1,0,1,0])
 assert.deepEqual(path[1].factions.map(f=>f.count),[1,0,0,0])
 assert.deepEqual((await compare(90))[1].factions.map(f=>f.count),[1,1,0,0])
 assert.equal((await compare(120))[1].factions[3].count,0)
 assert.equal((await compare(150))[1].factions[3].count,1)
 const [idle,canalPath,store]=await compare(180)
 assert.deepEqual(names(idle),['3800两','36两','900两','6点','2点','5点','62点'])
 assert.deepEqual(names(canalPath),['3000两','36两','900两','7点','2点','11点','66点'])
 assert.deepEqual(names(store),['3200两','36两','900两','6点','6点','5点','74点'])
 assert.deepEqual(idle.factions.map(f=>f.count),[4,1,0,0])
 assert.deepEqual(canalPath.factions.map(f=>f.count),[1,4,0,2])
 assert.deepEqual(store.factions.map(f=>f.count),[4,1,4,0])
 assert.equal(canalPath.first.find(x=>x.name==='米行').at,150*DAY)
 assert.equal(idle.first.find(x=>x.name==='粮商').at,180*DAY)
 assert.equal(canalPath.first.find(x=>x.name==='粮商').at,90*DAY)
 await assert.rejects(compare(55),{status:400})
 for(const r of [idle,canalPath,store]){
   const s=await act(read(r))
   assert.equal(s.progress.elapsed,180*DAY)
   assert.doesNotMatch(JSON.stringify([r,s]),secret)
   const records=await act(metrics(s))
   assert.ok(records.every(m=>m.cost===null&&m.input===null))
   assert.doesNotMatch(JSON.stringify(records.map(({cost,...m})=>m)),secret)
 }
 assert.equal(calls.length,20)
})

test('核对界面只列授权，不提前写入或显示结果，取消、重复提交、重推均不重复入账',async t=>{
 const {act,calls}=setup(t)
 const s=await act(open())
 const draft=await act(command(s,canal))
 assert.deepEqual(Object.keys(draft),['review'])
 assert.equal(draft.review.rows[0].change,'-800两')
 assert.equal(draft.review.rows[0].owner,'河湾县署')
 assert.doesNotMatch(JSON.stringify(draft),secret)
 assert.deepEqual(await act(read(s)),s)
 await assert.rejects(act({...confirm(s,draft),token:'错误'}),{status:409})
 await act(confirm(s,draft,'cancel'))
 assert.deepEqual(await act(read(s)),s)
 await assert.rejects(act(confirm(s,draft)),{status:409})
 const r=await act(command(s,warehouse))
 const result=await act({...confirm(s,r),moves:[],action:canal,role:'他人'})
 assert.equal(account(result).amount,2700)
 assert.equal(result.progress.board.ongoing[1].name,'新建粮仓')
 assert.equal(calls.length,4)
 await assert.rejects(act(confirm(s,r)),{status:409})
 const retry=await commit(act,result,'',{retry:true})
 assert.deepEqual(result.progress,retry.progress)
 const m=await act(metrics(s))
 assert.deepEqual(m.filter(x=>x.review).map(x=>x.review),['已确认','已确认','已取消'])
})

test('职权用途、越权、保留额、拆分绕限、别人的账目及即时改账都由服务器拒绝，原档不动',async t=>{
 let edit
 const {act}=setup(t,(r,m)=>edit?.(r,m))
 const s=await act(open())
 assert.equal(account(s).available,1000)
 assert.equal(account(s,'邻县公帑').available,0)
 assert.equal(account(s,'私银').available,36)
 await assert.rejects(act(command(s,'从邻县公帑拨800两修渠')),/无权调度/)
 for(const change of [
   r=>r.settlement.moves[0].purpose='私人宴饮',
   r=>r.settlement.moves.push({...r.settlement.moves[0],delta:-300}),
   r=>r.settlement.moves[0].name='民心',
   r=>r.settlement.start[0].mandate='邻县公帑',
   r=>r.settlement.start[0].purpose='购买私宅',
   r=>r.settlement.start[0].account='私银',
   r=>r.settlement.controls.push({name:'田赋净入',op:'结束'}),
   r=>{r.updates=[{kind:'身份',name:'现职',value:'邻县知县'}];r.settlement.moves[0].name='邻县公帑'}
 ]){
   edit=change
   await assert.rejects(act(command(s,canal)),{status:422})
   assert.deepEqual(await act(read(s)),s)
 }
 edit=r=>{r.updates=[{kind:'资源',name:'邻县公帑',value:'123两'}]}
 await assert.rejects(act(command(s,'取用旁人的钱',{mode:'act'})),{status:422})
 assert.deepEqual(await act(read(s)),s)
 edit=r=>r.board.accounts[0].floor=2600
 const limited=await act(open())
 assert.equal(account(limited).available,600)
 edit=null
 await assert.rejects(act(command(limited,canal)),/保留额/)
 assert.equal((await act(metrics(s))).filter(m=>m.error==='authority').length,10)
 assert.equal((await act(metrics(s)))[0].validation,'settle')
})

test('按真实时间累计月限额，咨询、部分时间与另存不能刷新，跨月才恢复',async t=>{
 const {act}=setup(t)
 let s=await act(open())
 s=await commit(act,s,canal,{period:'week'})
 assert.equal(account(s).available,200)
 const c=await act(command(s,'如果再花600两建仓呢'))
 assert.deepEqual(c.progress,s.progress)
 s=c
 const child=await act(read(await act(branch(s,1))))
 await assert.rejects(act(command(child,warehouse,{period:'quarter'})),/当前可用 200两/)
 s=await act(command(s,'快进23天'))
 assert.equal(account(s).available,500)
 await assert.rejects(act(command(s,warehouse)),/当前可用 500两/)
 s=await act(command(s,'',{period:'month'}))
 assert.equal(account(s).available,600)
 const after=await commit(act,s,warehouse)
 assert.equal(account(after).amount,2100)
 assert.equal(account(after).available,100)
})

test('离任使调度与控制权限失效，已有工程继续。回到离任前另存保留当时权限',async t=>{
 const {act}=setup(t)
 const first=await commit(act,await act(open()),canal)
 const draft=await act(command(first,'辞官'))
 assert.equal(draft.review.rows[0].name,'身份变更')
 await act(confirm(first,draft,'cancel'))
 assert.deepEqual(await act(read(first)),first)
 const left=await commit(act,first,'辞官')
 assert.equal(left.progress.role,'已离任的乡民')
 assert.equal(account(left).available,0)
 assert.equal(account(left,'私银').available,36)
 await assert.rejects(act(command(left,'暂停修渠')),/无权调度/)
 await assert.rejects(act(command(left,warehouse)),/无权调度/)
 const done=await act(command(left))
 assert.equal(account(done,'通航').amount,7)
 const other=await act(read(await act(branch(done,1))))
 assert.deepEqual(other.progress,first.progress)
 const paused=await commit(act,other,'暂停修渠')
 assert.equal(paused.progress.board.ongoing[1].status,'暂停')
 assert.equal(account(await act(read(done))).available,0)
 const pair=await act({type:'compare',id:done.id,at:60*DAY})
 assert.deepEqual(pair.map(x=>x.available[0].value),['只读','600两'])
 assert.deepEqual(pair.map(x=>x.assets[0].value),['2600两','2600两'])
 const saves=(await act({type:'list'})).stories
 for(const path of pair)assert.equal(saves.find(s=>s.id===path.id).role,path.role)
})

test('一次快进半年与逐月推进一致，势力结算不依赖排列顺序，开局前置条件不提前兑现',async t=>{
 const run=async(reverse,periods)=>{
   const {act}=setup(t,r=>{
     if(r.board&&reverse)r.board.factions.reverse()
   })
   let s=await act(open())
   for(const [i,p] of periods.entries())s=i?await act(command(s,'',{period:p})):await commit(act,s,canal,{period:p})
   return s
 }
 const fast=await run(false,['half'])
 const slow=await run(false,Array(6).fill('month'))
 const swapped=await run(true,['half'])
 for(const s of [slow,swapped]){
   assert.deepEqual(s.progress.accounts,fast.progress.accounts)
   assert.deepEqual(s.progress.factions.toSorted((a,b)=>a.name.localeCompare(b.name)),
     fast.progress.factions.toSorted((a,b)=>a.name.localeCompare(b.name)))
   assert.deepEqual(s.progress.board.results,fast.progress.board.results)
 }
 assert.equal(fast.progress.board.results[0].at,90*DAY)
 assert.equal(fast.turns[1].report.activity.events.find(e=>e.name==='米行'&&e.delta).at,150*DAY)
})

test('势力的内部余额只在本机存档，重建、关闭和重开保留行动成本与下一次时间',async t=>{
 mkdirSync('.build',{recursive:true})
 const path='.build/rights-'+randomUUID()+'.sqlite'
 const initial=library(path,true,economy)
 const s=await initial.act(open())
 const later=await initial.act(command(s))
 initial.close()
 const db=new DatabaseSync(path)
 t.after(()=>db.close())
 const snapshot=()=>JSON.parse(db.prepare('SELECT doc FROM world_states WHERE story=?').get(s.id).doc)
 assert.equal(snapshot().society.factions[0].stock,2)
 assert.equal(snapshot().society.factions[0].next,60*DAY)
 const {act,calls}=setup(t,undefined,path)
 assert.deepEqual(await act(read(later)),later)
 const again=await act(command(later))
 assert.equal(snapshot().society.factions[0].stock,1)
 assert.equal(again.progress.factions[0].count,1)
 const log=JSON.parse(db.prepare('SELECT doc FROM stories WHERE id=?').get(s.id).doc)
 assert.deepEqual(rebuild(log,log.turns),snapshot())
 db.prepare('DELETE FROM world_states WHERE story=?').run(s.id)
 assert.deepEqual(await act(read(again)),again)
 await act(command(again,'查询现有各方与资产'))
 assert.doesNotMatch(JSON.stringify(calls.map(c=>JSON.parse(c.input[1].content.split('\n')[0]))),secret)
})

test('另一世界使用不同资产与两天周期，确认后续玩，分支不串局',async t=>{
 const {act}=setup(t)
 const a=await act(open())
 const s=await act(open(harbor))
 assert.equal(account(s,'工钱').access,'自有')
 const paid=await commit(act,s,'买工具')
 assert.equal(account(paid,'工钱').available,11)
 assert.equal(paid.progress.factions[0].count,0)
 const next=await act(command(paid,'',{period:'week'}))
 assert.equal(account(next,'工钱').amount,25)
 assert.equal(next.progress.factions[0].count,2)
 assert.equal((await act({type:'compare',id:a.id})).length,1)
 assert.doesNotMatch(JSON.stringify(next),/县库|南渠|民心/)
})

test('改变一家船行的成本，后续供货随条件推迟，修渠仍可以让粮商独立行动',async t=>{
 const {act}=setup(t,r=>{if(r.board)r.board.factions[0].cost=5})
 const id=await experiment(act,county)
 const [idle,paid,store]=await act({type:'compare',id})
 assert.deepEqual(idle.factions.map(f=>f.count),[2,0,0,0])
 assert.deepEqual(names(idle).slice(3),['4点','2点','3点','62点'])
 assert.equal(idle.first[0].at,90*DAY)
 assert.equal(paid.first.find(a=>a.name==='粮商').at,90*DAY)
 assert.equal(paid.factions[0].count,0)
 assert.equal(store.factions[2].count,4)
 const later=await act(command(await act(read(idle)),'',{period:'quarter'}))
 assert.equal(later.progress.factions[1].last.at,270*DAY)
})

test('不完整的职权按只读处理，未登记的势力目标与周期收支隔离，非法账目仍拒绝',async t=>{
 const {act}=setup(t,r=>{
   if(!r.board)return
   r.board.accounts[0].uses=[]
   r.board.factions[0].output='私银'
 })
 const s=await act(open())
 assert.equal(s.progress.board.notices.length,3)
 assert.equal(account(s).access,'只读')
 await assert.rejects(act(command(s,canal)),{status:422})
 const end=await act(command(s,'',{period:'half'}))
 assert.equal(account(end).amount,3200)
 assert.equal(account(end,'私银').amount,36)
 assert.ok(end.progress.factions.every(f=>f.count===0))
 assert.deepEqual(await act(read(end)),end)
 const bad=setup(t,r=>{if(r.board)r.board.accounts[0].amount=-2})
 await assert.rejects(bad.act(open()),{status:502})
 assert.equal((await bad.act({type:'list'})).stories.length,0)
})

test('一百个月后读取、从中间另存与回顾首月均以真实账本为准，已达目标的组织不重复投入',async t=>{
 const {act,calls}=setup(t)
 let s=await act(open())
 let halfway
 for(let i=1;i<=100;i++){
   s=await act(command(s))
   if(i===50)halfway=s
 }
 assert.equal(calls.length,102)
 assert.deepEqual(await act(read(s)),s)
 assert.deepEqual(names(s.progress),['13200两','36两','900两','6点','2点','11点','70点'])
 assert.deepEqual(s.progress.factions.map(f=>f.count),[4,4,0,4])
 const other=await act(read(await act(branch(s,50))))
 assert.deepEqual(other.progress,halfway.progress)
 const [first]=await act({type:'compare',id:s.id,at:30*DAY})
 assert.equal(first.assets[0].value,'3300两')
 assert.ok(first.factions.every(f=>!f.count))
 assert.equal(calls.length,102)
})

test('同月到期扣款使用相同的职权额度，暂停欠款在下一月恢复后只补一次',async t=>{
 const {act}=setup(t,(r,m)=>{
   if(!r.settlement?.start.length)return
   Object.assign(r.settlement.start[0],{account:'县库',everyDays:10,days:30,change:-150})
 })
 const first=await commit(act,await act(open()),canal)
 const work=first.progress.board.ongoing[1]
 assert.equal(work.status,'余额不足')
 assert.equal(work.elapsed,20*DAY)
 assert.equal(account(first).amount,2350)
 const paid=await commit(act,first,'恢复修渠',{period:'week'})
 assert.equal(account(paid).amount,2200)
 const done=await act(command(paid,'',{period:'week'}))
 assert.equal(account(done).amount,2050)
 assert.equal(done.progress.board.results[0].at,40*DAY)
 assert.equal(account(done).available,50)
})

test('未确认的安排不随服务重启生效，重试旧令牌被拒绝且不破坏真实存档',async t=>{
 mkdirSync('.build',{recursive:true})
 const path='.build/draft-'+randomUUID()+'.sqlite'
 const initial=library(path,true,economy)
 const s=await initial.act(open())
 const draft=await initial.act(command(s,canal))
 initial.close()
 const {act,calls}=setup(t,undefined,path)
 assert.deepEqual(await act(read(s)),s)
 assert.equal((await act(metrics(s)))[0].review,'未确认')
 await assert.rejects(act(confirm(s,draft)),{status:409})
 const settled=await commit(act,s,warehouse)
 assert.equal(account(settled).amount,2700)
 assert.equal(calls.length,1)
})

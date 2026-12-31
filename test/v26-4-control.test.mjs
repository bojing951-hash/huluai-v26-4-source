// All identities, replies, secrets, timings and prices in this suite are
// synthetic. Do not include credentials, request bodies or private rows in TAP.
import test from 'node:test'
import assert from 'node:assert/strict'
import {Worker} from 'node:worker_threads'
import {once} from 'node:events'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {sandbox264} from './v26-4-fixture.mjs'
import {pointPlan,pointBalance} from '../cloud-cost.mjs'
import {verifyControl} from '../beta-control.mjs'
import {read,write,first,next,check,same,secret,deferred,stream} from './v26-fixture.mjs'
import {unsafe} from './v25-0-fixture.mjs'

test('V26.4 五档价目独立于派发权限，积分来自原有账本',async t=>{
 const s=await sandbox264(t,{policy:{personal:5,limit:10}}),c=s.client()
 const home=await (await fetch(s.url)).text()
 same(JSON.parse(decodeURIComponent(home.match(/data-tariff="([^"]+)"/)[1])),pointPlan)
 same(pointPlan.items.map(x=>[x.name,x.points]),[['DeepSeek',18],['豆包',3],['千问',7],['腾讯混元',10],['智谱',17]])
 check(pointPlan.active==='deepseek-flash'&&Object.isFrozen(pointPlan)&&pointPlan.items.every(Object.isFrozen))
 check(!home.includes('api.deepseek.com')&&!home.includes('DEEPSEEK_API_KEY')&&!unsafe(home))
 for(const args of [[51,0,1],[1,2,1],[3,-1,1],[5,0,0],[3,0.5,2]])assert.throws(()=>pointBalance(...args))
 await c.register()
 const job=first('模型计分验证。')
 for(const edit of [{model:'hy3-preview'},{points:0},{apiKey:'invalid'},{baseURL:'https://example.test/v1'}])
   check((await c.request({...job,...edit})).status===400)
 check(s.count()===0&&(await usage(c)).points.remaining===90)
 const opened=await c.act(job)
 check((await usage(c)).points.remaining===54)
 const follow=next(opened,'查看。')
 await c.act(follow)
 for(const op of [job,follow,{type:'read',id:opened.id},{type:'usage'}])await c.act(op)
 same((await usage(c)).points,{version:'v264-p1',used:54,limit:90,required:36,remaining:36})
 check(s.count()===3&&status(s).used===3&&s.h.calls.length===3)
})

const day=86400000
const count=(s,table)=>read(s.path,db=>db.prepare('SELECT count(*) n FROM '+table).get().n)
const status=s=>s.admin('status')
const usage=c=>c.act({type:'usage'})
async function estimate(c,state,operation='begin',target={}){
 const data=await c.act({type:'usage',...target})
 same(Object.keys(data).sort(),['end','limit','number','operation','paused','points','remaining','required','state','used'])
 same(data.points,{version:'v264-p1',limit:18*data.limit,used:18*data.used,remaining:18*data.remaining,required:18*data.required})
 check(data.operation===operation&&data.required===(operation==='begin'?2:1)&&data.state===state)
 check(data.remaining===data.limit-data.used&&!unsafe(JSON.stringify(data)))
 return data
}
const trash=(c,{id,rev,meta_rev})=>c.act({type:'trash',id,rev,meta_rev})
const register=(c,username,invite,password=secret())=>c.auth('register',{agreement:'beta-1',username,password,invite})
function ledger(s,expected){
 const rows=read(s.path,db=>db.prepare("SELECT doc FROM calls JOIN dispatch USING(id) ORDER BY dispatch.rowid").all())
 const calls=rows.map(r=>JSON.parse(r.doc))
 const summary=status(s)
 check(calls.every(m=>m.source==='controlled'&&m.dispatched&&m.apiFeeCny===null))
 same(calls.map(m=>m.kind),expected)
 same(s.h.calls.map(m=>m.kind),expected)
 check(s.count()===expected.length&&summary.used===expected.length)
 check(summary.used===summary.erasedUsed+summary.members.reduce((n,m)=>n+m.used,0))
}
async function hold(s,phase,action,checkPending){
 const before=s.h[phase],started=deferred(),finish=deferred()
 s.h[phase]=async()=>{started.resolve();await finish.promise;return before}
 const pending=action()
 try{
   await Promise.race([started.promise,pending.then(()=>check(false,'未到达预期派发阶段'))])
   await checkPending()
 }finally{finish.resolve();s.h[phase]=before}
 return pending
}

test('V26.4 A03 注册协议、过期、撤销、并抢邀请码和最后一席，注销不返还',async t=>{
 let time=Date.now()
 const s=await sandbox264(t,{policy:{seats:2},now:()=>time})
 const a=s.client(),b=s.client()
 const expired=s.admin('invite')
 time=expired.expires
 check((await register(a,'过期测试',expired.code)).status===409)
 const revoked=s.admin('invite')
 s.admin('revoke',revoked.number)
 check((await register(a,'撤销测试',revoked.code)).status===409)
 const ticket=s.admin('invite')
 s.admin('close')
 check((await register(a,'关闭测试',ticket.code)).status===409)
 s.admin('open')
 check((await a.auth('register',{username:'未确认',password:secret(),invite:ticket.code,agreement:'beta-0'})).status===400)
 const password=secret()
 const results=await Promise.all([register(a,'并发甲',ticket.code,password),register(b,'并发乙',ticket.code,password)])
 same(results.map(r=>r.status).sort(),[200,409])
 check(status(s).registered===1&&count(s,'users')===1)
 assert.throws(()=>s.admin('revoke',ticket.number))
 const winner=results[0].status===200?a:b
 const codes=[s.invite(),s.invite(),s.invite()]
 const attempts=await Promise.all(codes.slice(0,2).map((code,i)=>register(s.client(),'末席'+i,code)))
 same(attempts.map(r=>r.status).sort(),[200,409])
 check((await winner.auth('deleteAccount',{password,confirm:true})).status===200)
 check((await register(winner,'名额耗尽',codes[2])).status===409)
 check(count(s,'users')===1&&status(s).registered===2&&!status(s).registration)
 const logs=s.admin('audit')
 check(logs.some(row=>row.action==='revoke'&&!row.ok)&&logs.some(row=>row.action==='revoke'&&row.ok))
 const report=JSON.stringify([status(s),logs])
 check(!unsafe(report)&&![...codes,ticket.code,revoked.code,expired.code,password,'并发甲','末席'].some(v=>report.includes(v)))
})

test('V26.4 A03/A08 跨账号原票与用量隔离，停用撤销所有会话，迟到结果不串号',async t=>{
 const s=await sandbox264(t),a=s.client(),b=s.client(),other=s.client()
 const info=await a.register()
 check((await b.auth('login',info)).status===200)
 const alt=await other.register()
 const job=first('合成测试码头。'),world=await a.act(job)
 const removed=await b.begin('合成回收样本。')
 await trash(b,removed)
 const id=(await usage(a)).number
 for(const c of [a,b]){
   const u=await usage(c)
   check(u.number===id&&u.used===4&&(await c.act({type:'trashList'})).items.length===1)
 }
 check((await usage(other)).used===0)
 for(const body of [job,{type:'read',id:world.id},{type:'restore',ticket:job.ticket},{type:'usage',owner:id}]){
   const r=await other.request(body)
   check([400,404].includes(r.status)&&!r.raw.includes(id)&&!r.raw.includes(job.brief))
 }
 for(const type of ['worlds','trashList'])check(!(await other.act({type})).items.length)
 const reply=await hold(s,'chat',()=>a.request(next(world,'检查迟到回包。'),{stream:true}),async()=>{
   s.admin('disable',id)
   for(const c of [a,b]){
     check((await c.request({type:'worlds'})).status===401)
     check((await c.request(next(world,'停用后尝试。'))).status===401)
   }
   check((await b.auth('login',info)).status===401)
   check((await a.auth('login',alt)).status===200)
 })
 check(reply.status===401&&!reply.raw.includes(s.h.chat)&&!unsafe(reply.raw))
 check((await usage(a)).used===0&&!(await a.act({type:'worlds'})).items.length)
 s.admin('enable',id)
 check((await b.request({type:'worlds'})).status===401)
 check((await b.auth('login',info)).status===200&&(await usage(b)).used===5)
 check((await b.act({type:'read',id:world.id})).id===world.id)
 const report=JSON.stringify([s.admin('audit'),status(s)])
 check(!unsafe(report)&&![s.h.chat,job.brief,info.username,info.password,world.id,job.ticket].some(v=>report.includes(v)))
})

test('V26.4 A06 个人耗尽、重放、软删除、同名重注册、清除及重启不退计数',async t=>{
 let time=Date.now()
 const opts={now:()=>time}
 const s=await sandbox264(t,{...opts,policy:{personal:3,limit:10}}),a=s.client(),b=s.client()
 const info=await a.register(),erased=await b.register()
 const job=first('演练。'),w=await a.act(job),id=(await usage(a)).number
 check((await a.request(first('仅余一次。'))).status===429&&count(s,'sessions')===1)
 const follow=next(w,'看看岸边。'),done=await a.act(follow)
 check((await a.request(next(done,'再看看。'),{stream:true})).status===429)
 check((await usage(a)).remaining===0&&status(s).remaining===7)
 for(const body of [job,follow,{type:'restore',ticket:follow.ticket},{type:'syncHead',id:w.id},{type:'worlds'}])await a.act(body)
 check(count(s,'requests')===2&&count(s,'messages')===2)
 await trash(a,done)
 check((await usage(a)).used===3)
 check((await a.auth('deleteAccount',{password:info.password,confirm:true})).status===200)
 await a.register(info.username)
 check((await usage(a)).used===0&&(await usage(a)).number!==id)
 check(!(await a.act({type:'worlds'})).items.length&&!(await a.act({type:'trashList'})).items.length)
 const doomed=await b.begin('过期样本。')
 await trash(b,doomed)
 const d=s.client(),credentials=await d.register(),saved=await d.begin('只读样本。')
 ledger(s,['director','open','chat','director','open','director','open'])
 check(status(s).erasedUsed===3&&status(s).registered===4&&!status(s).members.some(m=>m.number===id))
 const code=s.invite(),end=status(s).end
 await s.close()
 time=Math.max(end,time+7*day+1)
 const r=await sandbox264(t,{...opts,configFile:s.configFile}),c=r.client()
 check((await c.auth('login',erased)).status===200&&(await usage(c)).used===2)
 check(!(await c.act({type:'trashList'})).items.length)
 check((await c.auth('login',credentials)).status===200&&(await usage(c)).used===2)
 check((await c.act({type:'read',id:saved.id})).rev===1)
 check((await c.request(next(saved,'到期尝试。'))).status===403)
 check((await c.request({type:'trash',id:saved.id,rev:saved.rev,meta_rev:saved.meta_rev})).status===403)
 check((await register(r.client(),'过期用户',code)).status===409)
 check(r.count()===7&&status(r).erasedUsed===3&&count(r,'sessions')===1&&!r.h.calls.length)
 check(status(r).erasedCost.requests===3&&status(r).members.every(m=>m.cost.requests===m.used))
 time=end+r.config.policy.retentionDays*day
 for(const body of [{type:'read',id:saved.id},{type:'worlds'},{type:'restore'},{type:'syncHead'}])
   check((await c.request(body)).status===403)
 check((await c.act({type:'feedback',category:'other'})).ok&&count(r,'sessions')===1)
 check((await c.auth('deleteAccount',{password:credentials.password,confirm:true})).status===200)
 check(r.count()===7&&count(r,'sessions')===0)
})

test('V26.4 A06 超时、手动重试、同票重放，未知成本与请求硬上限分列',async t=>{
 const s=await sandbox264(t,{policy:{amount:0.00001}}),a=s.client()
 await a.register()
 const w=await a.begin('山谷。'),job=next(w,'观察。'),reply=s.h.chat
 s.h.chat=()=>{throw Object.assign(Error(),{name:'TimeoutError'})}
 check((await a.request(job)).status===503)
 check((await usage(a)).used===3&&count(s,'messages')===1)
 s.h.chat=reply
 const done=await a.act(job)
 same((await a.act(job)).turns,done.turns)
 ledger(s,['director','open','chat','chat'])
 const st=status(s)
 check(st.failed===1&&st.failureRate===0.25&&st.rounds===2&&st.opened===1&&st.usagePending===1)
 check(st.failureCost.requests===1&&st.failureCost.unknownCost===1&&st.members[0].cost.unknownCost===1)
 check(st.unknownCost===1&&st.actualCny===null&&st.perRoundCny===null&&st.synthetic&&st.amountWarning&&!st.warning)
 check(st.knownRangeCny.low>0&&st.knownRangeCny.high>=st.knownRangeCny.low)
})

test('V26.4 A06/A07 全站最后一次只有一个账号获得，平台预警、拒绝零新增及已完成票可读',async t=>{
 const s=await sandbox264(t,{policy:{limit:5,personal:5}}),users=[s.client(),s.client()]
 for(const c of users)await c.register()
 const worlds=[await users[0].begin('渡口。'),await users[1].begin('渡口。')]
 check(status(s).warning&&status(s).remaining===1)
 for(const [i,c] of users.entries()){
   await estimate(c,'opening')
   await estimate(c,'ready','chat',{id:worlds[i].id})
 }
 const jobs=worlds.map(w=>next(w,'小心观察。'))
 const results=await Promise.all(users.map((c,i)=>c.request(jobs[i],{stream:true})))
 same(results.map(r=>r.status).sort(),[200,429])
 for(let i=0;i<2;i++){
   const c=users[i],won=results[i].status===200
   check((await usage(c)).remaining===(won?2:3))
   const after=await estimate(c,'platform','chat',{id:worlds[i].id})
   check(after.limit===5&&after.remaining===(won?2:3))
   await estimate(c,'platform')
   check((await c.request(jobs[i])).status===results[i].status)
   check((await c.act({type:'read',id:worlds[i].id})).rev===(won?2:1))
 }
 check(status(s).remaining===0&&count(s,'messages')===3&&count(s,'requests')===3)
 ledger(s,['director','open','director','open','chat'])
})

test('V26.4 P1 并发、暂停、个人不足与耗尽、截止，估算只读且绑定本人',async t=>{
 let time=Date.now()
 const s=await sandbox264(t,{now:()=>time,policy:{personal:3,limit:8,concurrency:1}}),a=s.client(),b=s.client()
 await a.register()
 await b.register()
 const u=await estimate(a,'ready')
 const w=await hold(s,'director',()=>a.begin('合成沙洲。'),async()=>{
   const other=await estimate(b,'busy')
   check(other.number!==u.number&&other.remaining===3&&(await b.request(first('合成岸边。'))).status===429)
   check(s.count()===1&&count(s,'requests')===1)
 })
 const target={id:w.id}
 await estimate(a,'opening')
 check((await a.request(first('另开一局。'))).status===429)
 await estimate(a,'ready','chat',target)
 for(const body of [{id:w.id},{id:w.id,ticket:secret()},{id:secret()}]){
   const r=await b.request({type:'usage',...body})
   check(r.status===404&&!r.raw.includes(w.id)&&!r.raw.includes(u.number))
 }
 for(const body of [{ticket:secret()},{id:42},{id:w.id,required:1},{id:w.id,operation:'chat'},
   {points:{remaining:900}},{model:'hy3-preview'},{unit:'point'},{endpoint:'https://example.test/v1'}])
   check((await a.request({type:'usage',...body})).status===400)
 s.admin('pause')
 await estimate(a,'paused','chat',target)
 s.admin('resume')
 await estimate(a,'ready','chat',target)
 const done=await a.act(next(w,'观察。'))
 await estimate(a,'personal','chat',target)
 await estimate(b,'ready')
 check((await a.request(next(done,'再观察。'))).status===429)
 time=u.end
 await estimate(a,'ended','chat',target)
 check((await a.act({type:'read',...target})).rev===2)
 ledger(s,['director','open','chat'])
})

test('V26.4 P1 开场中断后仅原票补开场需 1 次，修改原稿需 2 次，失败设计仍需 2 次',async t=>{
 const s=await sandbox264(t,{policy:{personal:3}}),a=s.client(),b=s.client()
 await a.register()
 await b.register()
 for(const [c,stage] of [[a,'director'],[b,'open']]){
   const job=first('远山。')
   const saved=s.h[stage]
   s.h[stage]=stream('未完成。',{done:false})
   check((await c.request(job)).status!==200)
   s.h[stage]=saved
   const {id,pending}=await c.act({type:'restore',ticket:job.ticket})
   check(pending.ticket===job.ticket&&pending.state==='failed')
   const before=await estimate(c,'ready',stage==='director'?'begin':'open',{id,ticket:job.ticket})
   check(before.remaining===(stage==='director'?2:1))
   await estimate(c,stage==='director'?'ready':'opening')
   check((await c.request({type:'usage',id,ticket:secret()})).status===404)
   const world=await c.act(job)
   check(world.id===id&&world.rev===1)
   await estimate(c,'personal','chat',{id})
 }
 ledger(s,['director','director','open','director','open','open'])
})

test('V26.4 A06/A07 两阶段间发生余量竞争，保留 C，批次与个人关联不可互换',async t=>{
 const s=await sandbox264(t,{policy:{limit:4,personal:4}}),a=s.client(),b=s.client()
 await a.register()
 await b.register()
 const firstWorld=await a.begin('山中。')
 const job=first('堤岸。')
 const blocked=await hold(s,'director',()=>b.request(job),async()=>{
   const pending=status(s)
   check(pending.used===3&&pending.unfinished===1&&pending.unknownCost===1&&pending.usagePending===1)
   await a.act(next(firstWorld,'看看。'))
 })
 check(blocked.status===429)
 const saved=await b.act({type:'restore',ticket:job.ticket})
 check(saved.rev===0&&saved.pending.state==='failed'&&(await usage(b)).used===1)
 check(read(s.path,db=>db.prepare('SELECT manual FROM sessions WHERE world=?').get(saved.id).manual)===s.h.director)
 check((await b.request(job)).status===429)
 ledger(s,['director','open','director','chat'])
 await s.close()
 write(s.path,db=>{
   const policy=s.config.policy
   verifyControl(db,policy)
   assert.throws(()=>verifyControl(db,{...policy,personal:policy.personal+1}))
   // In a rolled-back synthetic copy of the accounting state, switch two
   // dispatch owners without changing either count. Totals alone do not suffice.
   db.exec('BEGIN IMMEDIATE')
   try{
     const [x,y]=db.prepare('SELECT charge,member FROM beta_charges GROUP BY member').all()
     const change=db.prepare('UPDATE beta_charges SET member=? WHERE charge=?')
     change.run(x.member,y.charge)
     change.run(y.member,x.charge)
     assert.throws(()=>verifyControl(db,policy))
   }finally{db.exec('ROLLBACK')}
   verifyControl(db,policy)
 })
})

for(const stage of ['director','compress'])test('V26.4 A07 '+stage+' 后暂停，仅手动恢复缺失阶段',async t=>{
 const s=await sandbox264(t),a=s.client()
 await a.register()
 const opening=stage==='director'
 let job=first('晨雾。')
 if(!opening){
   s.h.open=s.h.chat='天晴。'.padEnd(4900,'风')
   let w=await a.act(job)
   for(let i=1;i<4;i++)w=await a.act(next(w,'听风。'))
   job=next(w,'望向远处。')
 }
 const result=await hold(s,stage,()=>a.request(job,{stream:true}),()=>{
   s.admin('pause')
   check(status(s).paused&&status(s).unfinished===1)
 })
 check(result.status===429&&result.data.error.includes('暂停'))
 const saved=await a.act({type:'restore',ticket:job.ticket})
 check(saved.rev===(opening?0:4)&&saved.pending.state==='failed')
 await estimate(a,'paused',opening?'open':'chat',{id:saved.id})
 check(read(s.path,db=>db.prepare('SELECT manual FROM sessions').get().manual)===s.h.director)
 check(count(s,'memories')===(opening?0:1))
 const stages=opening?['director']:['director','open','chat','chat','chat','compress']
 check((await a.request(job)).status===429)
 ledger(s,stages)
 s.admin('resume')
 check(!(await usage(a)).paused)
 const u=await estimate(a,'ready',opening?'open':'chat',{id:saved.id})
 check(u.used===stages.length&&u.required===1)
 ledger(s,stages)
 const done=await a.act(job)
 check(done.rev===saved.rev+1)
 ledger(s,[...stages,opening?'open':'chat'])
 check(status(s).compressionCost.requests===(opening?0:1))
})

test('V26.4 A06 同网络不同用户的发送频率分别计时，超频不建世界或原票',async t=>{
 let time=Date.now()
 const s=await sandbox264(t,{policy:{rate:1},now:()=>time}),a=s.client(),b=s.client()
 await a.register()
 await b.register()
 const job=first('海边。')
 await a.act(job)
 await estimate(a,'rate')
 await estimate(b,'ready')
 check((await a.request(first('港口。'))).status===429)
 await a.act(job)
 await b.begin('渡口。')
 check(s.count()===4&&count(s,'requests')===2&&count(s,'sessions')===2)
 time+=60000
 await estimate(a,'ready')
 await a.begin('港口。')
 check(s.count()===6)
})

test('V26.4 A11 管理命令与运行库短事务，敏感输入不回显，非交互终端不发码',async t=>{
 const s=await sandbox264(t),c=s.client()
 const info=await c.register()
 const ticket=first('模拟内部标记。')
 await c.act(ticket)
 const report=await c.act({type:'feedback',category:'privacy'})
 const id=(await usage(c)).number
 const args=[fileURLToPath(new URL('../tools/v26-4-admin.mjs',import.meta.url)),s.configFile]
 const hidden=[info.username,info.password,ticket.brief,ticket.ticket,c.headers().Cookie.slice('qj26_beta='.length)]
 function cli(ok,...argv){
   const r=spawnSync(process.execPath,[...args,...argv],{encoding:'utf8',timeout:10000,env:{
     PATH:process.env.PATH,HOME:process.env.HOME,LANG:'en_US.UTF-8',TMPDIR:process.env.TMPDIR}})
   check(r.status===(ok==='alert'?2:ok?0:1),'本机管理命令状态 '+argv[0]+' '+r.status)
   const all=r.stdout+r.stderr
   check(!unsafe(all)&&!hidden.some(v=>all.includes(v)))
   if(ok)return JSON.parse(r.stdout)
 }
 cli(false,'invite')
 cli(false,'disable',info.password)
 check(cli(true,'status').used===2)
 check(cli(true,'feedback').some(f=>f.number===report.number&&f.category==='privacy'))
 check(cli(true,'disable',id).ok&&(await c.request({type:'usage'})).status===401)
 check(cli(true,'enable',id).ok&&(await c.request({type:'usage'})).status===401)
 check((await c.auth('login',info)).status===200)
 check(cli(true,'pause').ok&&(await usage(c)).paused)
 check(cli(true,'resume').ok&&!(await usage(c)).paused)
 const health=cli('alert','health')
 check(health.alert===true&&health.gap===true&&health.latestEligible===null)
 const audit=cli(true,'audit')
 check(audit.some(e=>e.action==='disable'&&e.target===id&&e.ok)&&audit.some(e=>e.action==='disable'&&!e.ok))
 check(!status(s).invitations.length&&s.count()===2)
})

// A separate, local SQLite writer holds a 75 ms lock. The lock is entirely
// independent of pending model responses and released by its own thread.
async function contention(s){
 const worker=new Worker(`
   const {workerData,parentPort}=require('node:worker_threads')
   const {DatabaseSync}=require('node:sqlite')
   const db=new DatabaseSync(workerData)
   db.exec('BEGIN IMMEDIATE')
   parentPort.postMessage(true)
   Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,75)
   db.exec('ROLLBACK')
   db.close()
 `,{eval:true,workerData:s.path})
 const exited=once(worker,'exit')
 await once(worker,'message')
 const start=performance.now()
 s.admin('pause')
 const elapsed=performance.now()-start
 check((await exited)[0]===0&&status(s).paused)
 s.admin('resume')
 return Math.round(elapsed)
}
test('V26.4 A07/A11 十账号读档、三路满载、一账号单写、重试、次日统计与锁等待',async t=>{
 let time=Date.now()
 const s=await sandbox264(t,{now:()=>time}),users=[],worlds=[],credentials=[]
 for(let i=0;i<10;i++){
   const c=s.client()
   users.push(c)
   credentials.push(await c.register())
   const login=i&&i%3===0?s.client().auth('login',credentials[i-1]):null
   worlds.push(await c.begin('海边。'))
   if(login)check((await login).status===200)
 }
 const extra=await users[0].begin('另一个世界。')
 const jobs=worlds.map(w=>next(w,'查看潮水。'))
 const ready=deferred(),release=deferred(),reply=s.h.chat
 let active=0,peak=0
 s.h.chat=async()=>{
   peak=Math.max(peak,++active)
   if(active===3)ready.resolve()
   await release.promise
   active--
   return reply
 }
 const pending=users.slice(0,3).map((c,i)=>c.request(jobs[i]))
 let readMs,lockMs
 try{
   await Promise.race([ready.promise,Promise.race(pending).then(()=>check(false,'未达到三路并行'))])
   const baseline=s.count()
   const firstBusy=await users[3].request(jobs[3],{stream:true})
   check(firstBusy.status===429&&firstBusy.data.error.includes('手动重试'))
   check((await users[0].request(next(extra,'跨世界。'))).status===409)
   check(count(s,'requests')===14&&s.count()===baseline&&status(s).unfinished===3)
   readMs=await Promise.all(users.map(async(c,i)=>{
     const start=performance.now()
     const w=await c.act({type:'read',id:worlds[i].id})
     check(w.id===worlds[i].id&&w.rev===1)
     return Math.round(performance.now()-start)
   }))
   lockMs=await contention(s)
   check(s.count()===baseline&&active===3)
 }finally{
   release.resolve()
   s.h.chat=reply
 }
 const done=await Promise.all(pending)
 check(done.every(r=>r.status===200)&&peak===3)
 check(s.count()===25&&count(s,'requests')===14)
 await users[3].act(jobs[3])
 await users[3].act(jobs[3])
 check(s.count()===26&&count(s,'requests')===15)
 check(status(s).firstPlayPending===10&&status(s).firstPlayRounds.length===0)
 time+=30*60000
 const today=status(s)
 check(today.registered===10&&today.opened===10&&today.nextDay===0&&today.rounds===15)
 check(today.openingRate===1&&today.firstPlayMedian===1&&today.firstPlayPending===0)
 same(today.firstPlayRange,[1,3])
 same(today.firstPlayRounds,[1,1,1,1,1,1,2,2,2,3])
 time+=day-30*60000
 await users[4].act(jobs[4])
 await users[5].act(jobs[5])
 check(status(s).nextDayEligible===0&&status(s).nextDay===0)
 time+=day
 const tomorrow=status(s)
 check(tomorrow.nextDay===2&&tomorrow.nextDayEligible===10&&tomorrow.failed===0&&tomorrow.used===28)
 same(tomorrow.firstPlayRounds,today.firstPlayRounds)
 check(tomorrow.groups.some(g=>g.times.totalMs?.samples>0)&&tomorrow.perRoundCny.low>0)
 t.diagnostic(JSON.stringify({readCount:readMs.length,readMinMs:Math.min(...readMs),readMaxMs:Math.max(...readMs),
   readMeanMs:Math.round(readMs.reduce((n,v)=>n+v,0)/readMs.length),readFailures:0,
   deliberateRejections:2,activePeak:peak,charged:tomorrow.used,failed:tomorrow.failed,lockMs,
   peakRssKiB:process.resourceUsage().maxRSS}))
})

// Real phase selection, SQLite, authorization, stream decoding and dispatch
// reservation. Only the transport is synthetic. Never print provider data.
import test from 'node:test'
import assert from 'node:assert/strict'
import {unsafe,metrics} from './v25-0-fixture.mjs'
import {check,same,sandbox,next,first,stream,read,deferred} from './v26-fixture.mjs'

const restore=(c,{ticket})=>c.act({type:'restore',ticket})
const number=(s,table)=>read(s.path,d=>d.prepare('SELECT count(*) n FROM '+table).get().n)
const move=(c,{id,rev,meta_rev})=>c.act({type:'trash',id,rev,meta_rev})
function ledger(s){
 const attempts=metrics(s.path)
 const sent=attempts.filter(c=>c.dispatched)
 const ids=read(s.path,db=>db.prepare('SELECT id FROM dispatch ORDER BY rowid').all().map(row=>row.id))
 same(ids,sent.map(c=>c.id),'派发与计量必须逐笔相符')
 check(attempts.every(m=>m.source==='controlled'&&m.batch==='v26-synthetic'&&m.apiFeeCny===null&&
   !unsafe(JSON.stringify(m))&&(!m.dispatched?m.error==='limit':m.model==='deepseek-flash')))
 return sent.map(m=>m.kind)
}
function exhausted(r){
 check(r.status===429&&r.data.error.includes('上限')&&!unsafe(r.raw)&&!r.lines.some(f=>f.result))
}
test('M2/M5 换号前已受理的回复仍归原账号，旧登录、原票与客户端覆盖不串号',async t=>{
 const s=await sandbox(t),a=s.client(),b=s.client()
 const owner=await a.register()
 check((await b.auth('login',owner)).status===200)
 const original=await a.begin('山脚下。','create')
 const job=next(original,'我想问路。')
 const entered=deferred(),release=deferred()
 s.h.chat=async()=>{entered.resolve();await release.promise;return '路边传来马蹄声。'}
 const pending=a.request(job,{stream:true})
 try{
   await Promise.race([entered.promise,pending.then(()=>check(false))])
   check((await a.auth('logout')).status===200)
   await a.register()
   check(!(await a.act({type:'worlds'})).items.length)
   for(const body of [{type:'read',id:original.id},{type:'restore',ticket:job.ticket},job])
     check((await a.request(body)).status===404)
 }finally{release.resolve()}
 const denied=await pending
 check(denied.status===401&&!denied.raw.includes('马蹄声')&&!unsafe(denied.raw))
 const stored=await restore(b,job)
 check(stored.saved&&stored.rev===2&&stored.turns[1].reply.includes('马蹄声'))
 same((await b.act(job)).turns,stored.turns)
 for(const key of ['owner','guideRevision','guide_version','accountMode','source','limit','batch','model','provider']){
   for(const body of [first('另一世界。'),next(stored,'看看。')]){
     const result=await b.request({...body,[key]:'test'},{stream:true})
     check(result.status===400&&!unsafe(result.raw))
   }
 }
 check((await a.request(job)).status===404&&s.count()===3)
 const excluded=[original.id,owner.username,owner.password,job.ticket,b.headers().Cookie.split('=')[1],
   b.headers()['X-Qianjing-Page'],'restore_rev','meta_rev','v26-synthetic']
 for(const {body} of s.h.calls)check(!excluded.some(value=>JSON.stringify(body).includes(value)))
 same(ledger(s),['director','open','chat'])
})

test('M4 两账号争最后一次派发，切号、清除、重启和更改上限均不能补额',async t=>{
 let time=Date.now()
 const opts={now:()=>time,limit:5}
 const s=await sandbox(t,opts),users=[s.client(),s.client()]
 const credentials=await Promise.all(users.map(c=>c.register()))
 const worlds=await Promise.all(users.map(c=>c.begin('渡口。')))
 const jobs=worlds.map(w=>next(w,'试着问路。'))
 const entered=deferred(),release=deferred()
 s.h.chat=async()=>{entered.resolve();await release.promise;return '桥边有人。'}
 const requests=users.map((c,i)=>c.request(jobs[i],{stream:true}))
 let rejected
 try{
   await Promise.race([entered.promise,Promise.all(requests).then(()=>check(false))])
   rejected=await Promise.race(requests)
   exhausted(rejected)
   check(s.count()===5&&s.h.calls.length===5)
 }finally{release.resolve()}
 const results=await Promise.all(requests),i=results.indexOf(rejected),ok=1-i
 check(results[ok].status===200&&number(s,'messages')===3)
 const failed=await restore(users[i],jobs[i])
 check(failed.rev===1&&failed.pending.input===jobs[i].action&&failed.pending.state==='failed')
 const success=await users[ok].act(jobs[ok])
 check(success.rev===2&&s.count()===5)
 await move(users[ok],success)
 time+=7*86400000
 check(s.lib.cleanExpired()===1&&s.count()===5)
 check((await users[ok].auth('logout')).status===200)
 await users[ok].register()
 exhausted(await users[ok].request(first('空账号。')))
 check(number(s,'messages')===1&&s.count()===5&&ledger(s).length===5)
 await s.close()
 const reopen={path:s.path,reopen:true,...opts}
 for(const limit of [4,6])await assert.rejects(sandbox(t,{...reopen,limit}))
 const r=await sandbox(t,reopen),c=r.client()
 check((await c.auth('login',credentials[i])).status===200)
 same((await restore(c,jobs[i])).turns,failed.turns)
 exhausted(await c.request(jobs[i]))
 check(r.count()===5&&!r.h.calls.length&&number(r,'messages')===1&&ledger(r).length===5)
})

// Four full turns fit individually. Together they force the original
// context manager to compact before the fifth continuation can run.
async function longWorld(s,c){
 s.h.open=s.h.chat='今晨。'.padEnd(4900,'风')
 let w=await c.begin('山口。')
 for(let i=1;i<4;i++)w=await c.act(next(w,'听风。'))
 same(ledger(s),['director','open','chat','chat','chat'])
 return w
}
test('M4 设计后恰好耗尽，保留原票、C、输入，不补开场或重复设计',async t=>{
 const s=await sandbox(t,{limit:1}),a=s.client(),job=first('  小镇。\n')
 await a.register()
 for(let i=0;i<2;i++){
   exhausted(await a.request(job,{stream:true}))
   const current=await restore(a,job)
   check(!current.saved&&current.rev===0&&current.pending.input===job.brief)
   check(read(s.path,d=>d.prepare('SELECT manual FROM sessions').get().manual)===s.h.director)
   check(s.h.calls.length===1&&!number(s,'messages'))
   same(ledger(s),['director'])
 }
})
test('M4 整理后恰好耗尽，保存已有记忆，保留旧轮次与原稿，不派发正文',async t=>{
 const s=await sandbox(t,{limit:6}),c=s.client()
 await c.register()
 const w=await longWorld(s,c),job=next(w,'慢慢观察。')
 exhausted(await c.request(job,{stream:true}))
 const old=await restore(c,job)
 same(old.turns,w.turns)
 check(old.pending.input===job.action&&old.rev===4&&number(s,'memories')===1)
 same(ledger(s),['director','open','chat','chat','chat','compress'])
 check(s.h.calls.length===6&&s.count()===6)
})
for(const stage of ['director','open','chat','compress'])test('M5 '+stage+' 超时、断流、错误模型，原票只补缺失步骤',async t=>{
 const s=await sandbox(t),a=s.client()
 await a.register()
 const w=stage==='compress'?await longWorld(s,a):stage==='chat'?await a.begin('庭院。'):undefined
 const job=w?next(w,'看看四周。'):first('小镇。')
 const base=s.count(),original=s.h[stage],prior=w?.rev??0
 let i=0
 for(const [error,reply] of [
   ['timeout',()=>{throw Object.assign(Error('REMOTE_DETAIL'),{name:'TimeoutError'})}],
   ['interrupted',stream('未完成的片段',{done:false})],
   ['unavailable',stream('未完成的片段',{model:'invalid-model'})]
 ]){
   s.h[stage]=reply
   const r=await a.request(job,{stream:true})
   check(r.status===503&&!unsafe(r.raw)&&!r.raw.includes('未完成的片段')&&!r.lines.some(f=>f.result))
   const current=await restore(a,job)
   check(!current.saved&&current.rev===prior&&current.pending.state==='failed'&&
     current.pending.ticket===job.ticket&&number(s,'messages')===prior)
   const expected=base+(stage==='open'?1:0)+ ++i
   check(s.count()===expected&&s.h.calls.length===expected&&ledger(s).at(-1)===stage)
   const metric=metrics(s.path).at(-1)
   check(metric.error===error&&metric.status==='failed'&&metric.dispatched&&number(s,'memories')===0)
 }
 s.h[stage]=original
 const completed=await a.act(job,{stream:true})
 check(completed.rev===prior+1&&number(s,'messages')===prior+1&&number(s,'requests')===prior+1)
 same((await a.act(job)).turns,completed.turns)
 same((await restore(a,job)).turns,completed.turns)
 const expected=[...stage==='open'?['director']:[],stage,stage,stage,stage,
   ...stage==='director'?['open']:stage==='compress'?['chat']:[]]
 same(ledger(s).slice(base),expected)
 check(s.count()===s.h.calls.length&&s.count()===base+expected.length)
})

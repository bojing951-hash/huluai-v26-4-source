import test from 'node:test'
import {spawnSync} from 'node:child_process'
import {unsafe} from './v25-0-fixture.mjs'
import {check,same,first,next,read,deferred} from './v26-fixture.mjs'
import {sandbox264} from './v26-4-fixture.mjs'

test('A01/A05 设计后进程退出。原票失败、保留成功的 C 和两次派发，未决计量单列',async t=>{
 const s=await sandbox264(t),a=s.client()
 const who=await a.register(),job=first('转身听潮')
 await s.close()
 // Transfer synthetic credentials over stdin, never argv, environment or logs.
 const program=[
   "import {sandbox264} from './test/v26-4-fixture.mjs'",
   "import {peer} from './test/v26-fixture.mjs'",
   "import {readFileSync} from 'node:fs'",
   "const {who,job,configFile}=JSON.parse(readFileSync(0,'utf8')),h=peer()",
   "h.open=()=>process.exit(34)",
   "const service=await sandbox264(null,{h,configFile}),a=service.client()",
   "await a.auth('login',who)",
   "await a.request(job)",
   "process.exit(35)"
 ].join('\n')
 const r=spawnSync(process.execPath,['--input-type=module','-e',program],{timeout:15000,encoding:'utf8',
   input:JSON.stringify({who,job,configFile:s.configFile})})
 check(r.status===34&&!unsafe(r.stdout+r.stderr))
 const n=await sandbox264(t,{configFile:s.configFile}),b=n.client()
 check((await b.auth('login',who)).status===200)
 const pending=await b.act({type:'restore',ticket:job.ticket})
 check(pending.rev===0&&pending.pending.state==='failed'&&n.count()===2&&n.h.calls.length===0)
 check(n.admin('status').unfinished===1&&n.admin('status').used===2)
 const w=await b.act(job)
 check(w.rev===1&&n.count()===3&&n.h.calls.length===1&&n.h.calls[0].kind==='open')
})

test('A01/A05 关闭监听后等待在途任务结束，重启仅按原票读取',async t=>{
 const s=await sandbox264(t),a=s.client()
 const who=await a.register(),job=first('潮汐')
 const entered=deferred(),release=deferred()
 s.h.open=async()=>{entered.resolve();await release.promise;return '测试已结束。'}
 const reply=a.request(job,{stream:true})
 await Promise.race([entered.promise,reply.then(()=>check(false))])
 const stopping=s.close()
 try{await fetch(s.url+'healthz',{headers:{Connection:'close'}}).then(r=>check(r.status===503),()=>{})}
 finally{release.resolve()}
 await stopping
 check((await reply).status===200)
 const n=await sandbox264(t,{configFile:s.configFile}),b=n.client()
 check((await b.auth('login',who)).status===200)
 check((await b.act({type:'restore',ticket:job.ticket})).saved&&(await b.act(job)).rev===1&&n.count()===2)
 check(n.h.calls.length===0)
})

for(const streaming of [false,true])test('A08 '+(streaming?'NDJSON':'JSON')+' 输入、输出拦截和超时，先验原票，无重抽，无正文泄漏',async t=>{
 const seen=[],marker='SENSITIVE_CANARY_264'
 let block,timeout
 const s=await sandbox264(t,{moderate:({stage,text})=>{
   seen.push(stage)
   if(timeout===stage)return new Promise(()=>{})
   if(block===stage)return false
   return true
 }})
 const a=s.client(),who=await a.register(),b=s.client(),push=job=>a.request(job,{stream:streaming})
 await b.register()
 const rejected=first('敏感测试输入')
 block='input'
 const fail=await push(rejected)
 check(fail.status===422&&!fail.raw.includes(rejected.brief))
 timeout='input'
 check((await push(rejected)).status===503&&s.count()===0&&!s.h.calls.length)
 check(read(s.path,d=>!d.prepare('SELECT 1 FROM requests').get()&&!d.prepare('SELECT 1 FROM sessions').get()))
 timeout=null
 const job=first('夜风微凉')
 block='open'
 s.h.open=marker
 const out=await push(job)
 check(out.status===422&&!out.raw.includes(marker)&&!unsafe(out.raw)&&s.count()===2)
 const state=await a.act({type:'restore',ticket:job.ticket})
 check(state.pending.state==='failed'&&state.rev===0&&state.turns.length===0)
 check(read(s.path,d=>!d.prepare('SELECT 1 FROM messages').get()&&
   d.prepare('SELECT manual IS NOT NULL AS ok FROM sessions').get().ok))
 block=null
 s.h.open='雾散了。'
 const w=(await push(job)).data
 check(w.rev===1&&s.count()===3)
 const follow=next(w,'等到中午')
 timeout='chat'
 s.h.chat=marker
 const aborted=await push(follow)
 check(aborted.status===503&&!aborted.raw.includes(marker)&&s.count()===4)
 const calls=seen.length
 check((await b.request(job)).status===404&&(await push({...job,brief:'变更'})).status===409)
 block='input'
 check((await push(job)).status===200&&seen.length===calls&&s.count()===4)
 const current=await a.act({type:'restore',id:w.id,ticket:follow.ticket})
 same(current.turns,w.turns)
 check(current.pending.state==='failed'&&!JSON.stringify(current).includes(marker))
 same(s.h.calls.map(c=>c.kind),['director','open','open','chat'])
 const feedback=await a.act({type:'feedback',category:'content'})
 check(s.admin('feedback').some(row=>row.number===feedback.number))
 const session=a.headers()
 const diagnostic=JSON.stringify([s.admin('status'),s.admin('audit'),s.admin('feedback')])
 check(!unsafe(diagnostic)&&![marker,job.brief,rejected.brief,follow.action,who.password,who.username,
   session.Cookie.slice(10),session['X-Qianjing-Page']].some(value=>diagnostic.includes(value)))
 check((await a.auth('deleteAccount',{password:who.password,confirm:true})).status===200)
 check(read(s.path,d=>!d.prepare('SELECT 1 FROM sessions').get()&&!d.prepare('SELECT 1 FROM requests').get()))
 check(s.count()===4)
})

test('A08 基础规则拦截，检查期间另一端能推进，旧输入最终受理前复核版本',async t=>{
 const s=await sandbox264(t),a=s.client()
 await a.register()
 check((await a.request(first('-----BEGIN PRIVATE KEY-----'))).status===422&&s.count()===0)
 s.h.open='Bearer '+('A'.repeat(29))
 const r=await a.request(first('靠岸'))
 check(r.status===422&&!r.raw.includes('Bearer')&&s.count()===2)
 const entered=deferred(),release=deferred()
 const z=await sandbox264(t,{moderate:async({stage,text})=>{
   if(stage==='input'&&text==='搁置检查'){entered.resolve();await release.promise}
   return true
 }})
 const x=z.client(),y=z.client()
 check((await y.auth('login',await x.register())).status===200)
 const w=await x.begin('夜市')
 const slow=x.request(next(w,'搁置检查'))
 await entered.promise
 try{check((await y.act(next(w,'先走一步'))).rev===2)}finally{release.resolve()}
 check((await slow).status===409&&z.count()===3&&z.h.calls.length===3)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {dirname,join} from 'node:path'
import {spawn,spawnSync} from 'node:child_process'
import {sandbox264} from './v26-4-fixture.mjs'
import {first,next,check,same,read,write,secret,stream} from './v26-fixture.mjs'
import {privateC,unsafe} from './v25-0-fixture.mjs'
import {runBackup} from '../tools/v26-4-backup.mjs'
import {history} from '../beta-ledger.mjs'
import {verifyDatabase} from '../tools/v26-4-runtime.mjs'

const dest=(c,n='fresh')=>join(dirname(c.dataDir),n)
const proof=(c,name='beta.changes')=>join(c.proofDir,name)
function lost(s){
 fs.renameSync(s.config.dataDir,s.config.dataDir+'.unavailable')
 check(!fs.existsSync(s.path))
}
async function recover(t,s,name,n='fresh'){
 const c=s.config,dataDir=dest(c,n),configFile=dataDir+'.json'
 const report=await runBackup(c,'restore',name,dataDir)
 check(report.paused&&!report.registration)
 fs.writeFileSync(configFile,JSON.stringify({...c,dataDir}),{flag:'wx',mode:0o600})
 const service=await sandbox264(t,{configFile})
 check(service.h.calls.length===0)
 return {service,report}
}
const health=c=>runBackup(c,'health')
async function blocked(c,name){
 const h=await health(c)
 check(h.gap&&h.alert&&h.latestEligible===null)
 await assert.rejects(runBackup(c,'restore',name,dest(c)))
 check(!fs.existsSync(dest(c)))
}

test('P0 原库消失，跨三次消费、凭据轮换、注册、回收和启停，备份世界重新登录及手动续写，重复恢复不返额',async t=>{
 const s=await sandbox264(t),c=s.config,a=s.client(),b=s.client()
 const who=await a.register(),member=(await a.act({type:'usage'})).number
 const w=await a.begin('只属于测试者的旧港口。','create')
 const old=await a.begin('备份时仍可见的河岸。')
 const rest=await a.begin('待恢复的码头。')
 const unused=s.invite()
 const point=await runBackup(c,'manual')
 check(!(await health(c)).needsReconciliation)
 const job=next(w,'不会写入独立变更记录的私人行动。')
 let current=await a.act(job)
 for(let i=0;i<2;i++)current=await a.act(next(current,'继续等候。'))
 check(s.count()===9&&current.rev===4)
 const trash=({id,rev,meta_rev})=>a.act({type:'trash',id,rev,meta_rev})
 await trash(old)
 const {item:{id,meta_rev}}=await trash(rest)
 await a.act({type:'untrash',id,meta_rev})
 const code=(await a.auth('rotateRecovery',{password:who.password})).data.recovery
 const password=secret()
 check((await a.auth('changePassword',{password:who.password,newPassword:password})).status===200)
 s.admin('disable',member)
 s.admin('enable',member)
 const added=await b.register()
 await b.begin('新加入的账号。')
 check(s.count()===11)
 const prior=s.admin('status')
 const records=JSON.stringify(history(c))
 const raw=fs.readFileSync(proof(c))
 for(const value of [w.turns[0].player,job.action,who.password,unused,code,password,privateC,job.ticket,b.headers().Cookie]){
   check(typeof value==='string'&&value.length>0&&!raw.includes(value)&&!records.includes(value))
 }
 check(!raw.includes(added.username)&&!records.includes('password":')&&!records.includes('manual":'))
 await s.close()
 lost(s)
 const h=await health(c)
 check(h.latestEligible===point.at&&h.lastSuccess===point.at&&!h.alert&&h.needsReconciliation&&!h.gap)
 const {service:r,report}=await recover(t,s,point.name)
 const status=r.admin('status'),x=r.client(),y=r.client()
 check(report.reconciled>0&&report.pending===0&&status.used===11&&status.registered===2&&!status.invitations.length)
 same(status.knownRangeCny,prior.knownRangeCny)
 check(status.members.find(m=>m.number===member).used===9&&status.paused&&!status.registration)
 check((await x.auth('login',who)).status!==200)
 check((await x.auth('login',{username:who.username,password})).status===200)
 check((await y.auth('login',added)).status===200)
 check((await y.act({type:'worlds'})).items.length===0)
 check((await y.act({type:'usage'})).used===2)
 check((await x.act({type:'trashList'})).items[0].id===old.id)
 check((await x.act({type:'restore',id:rest.id})).restore_rev===1)
 const saved=await x.act({type:'restore',id:w.id})
 check(saved.rev===1)
 same(w.turns,saved.turns)
 r.admin('resume')
 check((await x.request(job)).status!==200&&r.count()===11&&!r.h.calls.length)
 const fork=next(saved,'以恢复点继续。')
 check((await x.act(fork)).rev===2&&(await x.act(fork)).rev===2&&r.count()===12)
 same(r.h.calls.map(m=>m.kind),['chat'])
 const rotated=secret()
 check((await x.auth('resetPassword',{username:who.username,recovery:code,newPassword:rotated})).status===200)
 await r.close()
 lost(r)
 const again=(await recover(t,s,point.name,'again')).service
 const z=again.client()
 check((await z.auth('login',{username:who.username,password:rotated})).status===200)
 check(again.count()===12&&(await z.act({type:'usage'})).used===10)
 again.admin('resume')
 check((await z.request(fork)).status!==200&&again.count()===12&&!again.h.calls.length)
 t.diagnostic('备份 6 次 → 原库失效时 11 次 → 对账 9 + 2，剧情第 4 轮回到第 1 轮 → 手动续写后再次恢复 10 + 2')
})

test('P0 派发后子进程中断，原库不可用，待核对单列、封存原票、拒绝自动或重复派发',async t=>{
 const s=await sandbox264(t),a=s.client(),who=await a.register()
 const w=await a.begin('河边。'),job=next(w,'继续。')
 const {name}=await runBackup(s.config,'manual')
 await s.close()
 const program=[
   "import {sandbox264} from './test/v26-4-fixture.mjs'",
   "import {readFileSync} from 'node:fs'",
   "const {configFile,who,job}=JSON.parse(readFileSync(0,'utf8'))",
   "const s=await sandbox264(null,{configFile}),a=s.client()",
   "await a.auth('login',who)",
   "s.h.chat=()=>process.exit(42)",
   "await a.request(job);process.exit(43)"
 ].join('\n')
 const child=spawnSync(process.execPath,['--input-type=module','-e',program],{timeout:15000,encoding:'utf8',
   input:JSON.stringify({configFile:s.configFile,who,job})})
 check(child.status===42&&!unsafe(child.stdout+child.stderr))
 lost(s)
 const {service:r,report}=await recover(t,s,name)
 const st=r.admin('status'),x=r.client()
 check(report.pending===1&&st.unfinished===1&&st.usagePending===1&&st.unknownCost===1&&st.used===3)
 check((await x.auth('login',who)).status===200)
 r.admin('resume')
 check((await x.request(job)).status!==200&&!r.h.calls.length&&r.count()===3)
 check((await x.act({type:'restore',id:w.id})).rev===1)
})

test('P0 已保存 C，明确失败的开场恢复后可手动补开场一次，不重建设计',async t=>{
 const s=await sandbox264(t),a=s.client(),who=await a.register(),job=first('请听潮声。')
 s.h.open=stream('未完成。',{done:false})
 check((await a.request(job)).status!==200&&s.count()===2)
 const {name}=await runBackup(s.config,'daily')
 await s.close()
 lost(s)
 const {service:r}=await recover(t,s,name),x=r.client()
 check((await x.auth('login',who)).status===200)
 check((await x.act({type:'restore',ticket:job.ticket})).pending.state==='failed')
 r.admin('resume')
 check((await x.act(job)).rev===1&&(await x.act(job)).rev===1&&r.count()===3)
 same(r.h.calls.map(m=>m.kind),['open'])
})

test('P0 截断、删行、乱序、错密钥、丢失、权限、格式版本不兼容，恢复与启动均隔离',async t=>{
 const s=await sandbox264(t),c=s.config,a=s.client()
 await a.register()
 const {name}=await runBackup(c,'hourly')
 await a.begin('测试。')
 await s.close()
 const path=proof(c),key=proof(c,'beta.ledger-key'),head=proof(c,'beta.generation')
 const original=fs.readFileSync(path)
 for(const file of [path,key,head]){
   fs.renameSync(file,file+'.missing')
   try{await blocked(c,name)}finally{fs.renameSync(file+'.missing',file)}
   fs.chmodSync(file,0o644)
   try{await blocked(c,name)}finally{fs.chmodSync(file,0o600)}
 }
 const originalKey=fs.readFileSync(key)
 fs.writeFileSync(key,Buffer.alloc(32))
 try{await blocked(c,name)}finally{fs.writeFileSync(key,originalKey)}
 for(const sql of ['DELETE FROM changes WHERE seq=2','DELETE FROM changes WHERE seq=(SELECT max(seq) FROM changes)',
   "UPDATE changes SET parent='bad' WHERE seq=3",'UPDATE changes SET body=zeroblob(length(body)) WHERE seq=3',
   'UPDATE changes SET seq=100 WHERE seq=2','PRAGMA user_version=2']){
   write(path,db=>db.exec(sql))
   try{
     await blocked(c,name)
     await assert.rejects(sandbox264(t,{configFile:s.configFile}))
   }finally{fs.writeFileSync(path,original)}
 }
 write(s.path,db=>{
   for(const sql of ['DROP TRIGGER recovery_0','DROP TABLE beta_delta',"UPDATE calls SET doc=json_set(doc,'$.status','pending')",
     "UPDATE calls SET doc=json_set(doc,'$.output',123456)","UPDATE users SET password_hash='wrong'"]){
     db.exec('BEGIN; '+sql)
     try{assert.throws(()=>verifyDatabase(db,c))}finally{db.exec('ROLLBACK')}
   }
 })
 check(!(await health(c)).alert)
})

test('P0 恢复演练检查最新候选损坏时回退、全部损坏、没有备份和空间不足都告警',async t=>{
 const s=await sandbox264(t),c=s.config,a=s.client()
 check((await health(c)).gap&&(await health(c)).alert)
 await a.register()
 const p=await runBackup(c,'hourly')
 await a.begin('测试。')
 const q=await runBackup(c,'manual')
 await s.close()
 const file=point=>join(c.backupDir,point.name)
 const noSpace=t.mock.method(fs,'statfsSync',()=>({bavail:0n,bsize:4096n}))
 await blocked(c,q.name)
 noSpace.mock.restore()
 for(const point of [q,p]){
   const bytes=fs.readFileSync(file(point))
   bytes[30]^=1
   fs.writeFileSync(file(point),bytes)
   if(point===q){
     const h=await health(c)
     check(h.lastSuccess===q.at&&h.latestEligible===p.at&&h.alert&&!h.gap&&h.needsReconciliation)
   }else await blocked(c,q.name)
 }
})

test('P0 主库已提交但凭据发布遇到 ENOSPC，旧备份、主库及管理写入全部停用',async t=>{
 const s=await sandbox264(t),c=s.config
 const {name}=await runBackup(c,'manual')
 const rename=fs.renameSync
 const full=t.mock.method(fs,'renameSync',(from,to)=>{
   if(to===proof(c,'beta.generation'))throw Object.assign(Error(),{code:'ENOSPC'})
   return rename(from,to)
 })
 try{assert.throws(()=>s.admin('pause'))}finally{full.mock.restore()}
 check(read(s.path,db=>db.prepare('SELECT paused FROM beta_state').get().paused===1))
 assert.throws(()=>s.admin('resume'))
 await s.close()
 await blocked(c,name)
 await assert.rejects(sandbox264(t,{configFile:s.configFile}))
})

test('P0 三账号连续写入时另一进程在线归档，主库失效后两个快照均可核清，证明卷写满不提交',async t=>{
 const s=await sandbox264(t,{policy:{seats:3,personal:15,limit:45}}),c=s.config
 const clients=[s.client(),s.client(),s.client()]
 for(const x of clients)await x.register()
 const worlds=await Promise.all(clients.map(x=>x.begin('合成并发')))
 const point=await runBackup(c,'manual')
 const child=spawn(process.execPath,['tools/v26-4-backup.mjs','--config='+s.configFile,'--hourly'],
   {stdio:['ignore','pipe','pipe'],timeout:30000})
 const archived=new Promise((resolve,reject)=>{
   let response='',error=''
   child.stdout.on('data',chunk=>response+=chunk)
   child.stderr.on('data',chunk=>error+=chunk)
   child.on('error',reject)
   child.on('close',code=>resolve({code,response,error}))
 })
 const [mid,...progress]=await Promise.all([archived,...clients.map(async(x,i)=>{
   let world=worlds[i]
   for(let n=0;n<9;n++)world=await x.act(next(world,'合成推演。'))
   return world
 })])
 check(mid.code===0&&!unsafe(mid.response+mid.error))
 check(progress.every(x=>x.rev===10)&&s.count()===33)
 const stat=fs.statfsSync
 const full=t.mock.method(fs,'statfsSync',(path,opts)=>path===c.proofDir?{bavail:0n,bsize:4096n}:stat(path,opts))
 try{assert.throws(()=>s.admin('pause'))}finally{full.mock.restore()}
 check(!s.admin('status').paused&&s.count()===33)
 await s.close()
 lost(s)
 for(const [i,p] of [point,JSON.parse(mid.response)].entries()){
   const path=dest(c,'restored-'+i)
   const report=await runBackup(c,'restore',p.name,path)
   check(report.pending===0&&report.paused&&!report.registration)
   read(join(path,'beta.sqlite'),db=>{
     verifyDatabase(db,c)
     check(db.prepare('SELECT count(*) n FROM dispatch').get().n===33)
     const rows=db.prepare('SELECT used FROM beta_members').all()
     check(rows.length===3&&rows.every(m=>m.used===11))
   })
 }
})

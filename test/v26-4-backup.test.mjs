// A09. All stores, key material, accounts and replies are synthetic.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {dirname,join} from 'node:path'
import {randomBytes} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {sandbox264} from './v26-4-fixture.mjs'
import {check,same,deferred,next,read,write} from './v26-fixture.mjs'
import {unsafe} from './v25-0-fixture.mjs'
import {backupHealth,flushRecovery,verifyRecovery} from '../beta-recovery.mjs'
import {runBackup} from '../tools/v26-4-backup.mjs'
import {adminLock,verifyDatabase} from '../tools/v26-4-runtime.mjs'
import {checkAccountFile} from '../talk-store.mjs'

const trash=(client,{id,rev,meta_rev})=>client.act({type:'trash',id,rev,meta_rev})
const target=c=>join(dirname(c.dataDir),'restored')
const archive=(c,name)=>join(c.backupDir,name)
const rejected=async(config,name)=>{
 await assert.rejects(runBackup(config,'restore',name,target(config)))
 check(!fs.existsSync(target(config)),'隔离失败副本不能发布')
}
function cli(s,args,code=0){
 const child=spawnSync(process.execPath,['--disable-warning=ExperimentalWarning','tools/v26-4-backup.mjs',
   '--config='+s.configFile,...args],{encoding:'utf8',timeout:30000})
 check(child.status===code,'命令应返回 '+code)
 const output=child.stdout+child.stderr
 check(!unsafe(output)&&!output.includes(s.config.dataDir)&&!output.includes(s.config.proofDir))
 if(code===1){check(!child.stdout&&child.stderr.includes('保持隔离'));return}
 return JSON.parse(child.stdout)
}
test('A09 在途 WAL 在线备份、拒绝不停写恢复、撤销会话与邀请，已完成的缺失轮不得按原票重扣',async t=>{
 const s=await sandbox264(t),c=s.client(),config=s.config
 const owner=await c.register(),oldHeaders=c.headers()
 s.invite()
 const first=await c.begin('沿山路走。','create')
 const {item:{id,meta_rev}}=await trash(c,first)
 await c.act({type:'untrash',id,meta_rev})
 const live=await c.act({type:'restore',id})
 const bin=(await trash(c,await c.begin('沿海而行。'))).item
 const entered=deferred(),release=deferred()
 s.h.chat=async()=>{entered.resolve();await release.promise;return '远方传来脚步声。'}
 const job=next(live,'看看四周。'),pending=c.request(job,{stream:true})
 let saved
 try{
   await Promise.race([entered.promise,pending.then(()=>check(false))])
   check(s.count()===5)
   saved=cli(s,['--hourly'])
   const encrypted=fs.readFileSync(archive(config,saved.name))
   check(!encrypted.includes('SQLite format 3')&&!encrypted.includes(owner.username)&&!encrypted.includes(job.action))
   check(cli(s,['--health']).latestEligible===saved.at)
   await rejected(config,saved.name)
 }finally{release.resolve()}
 check((await pending).status===200)
 await s.close()
 const dest=target(config),args=['--restore='+saved.name,'--target='+dest]
 check(cli(s,args).paused)
 check(backupHealth(config).latestEligible===saved.at&&backupHealth(config).needsReconciliation)
 const nextFile=join(dirname(s.configFile),'restored.json')
 fs.writeFileSync(nextFile,JSON.stringify({...JSON.parse(fs.readFileSync(s.configFile)),dataDir:dest}),{flag:'wx',mode:0o600})
 await assert.rejects(sandbox264(t,{configFile:s.configFile}))
 const restored=await sandbox264(t,{configFile:nextFile}),r=restored.client()
 const status=await restored.admin('status')
 check(status.paused&&!status.registration&&status.invitations.length===0&&status.used===5)
 check(status.unfinished===0&&status.usagePending===0&&status.unknownCost===0&&status.knownRangeCny.high>0)
 check((await r.request({type:'worlds'},{extra:{Cookie:oldHeaders.Cookie,
   'X-Qianjing-Page':oldHeaders['X-Qianjing-Page']}})).status===401)
 check((await r.auth('login',owner)).status===200)
 const before=await r.act({type:'restore',id})
 check(before.rev===1&&before.restore_rev===1&&!before.pending&&!before.saved)
 same(before.turns,live.turns)
 check((await r.act({type:'trashList'})).items[0].purge_at===bin.purge_at)
 check((await r.request(job)).status!==200&&restored.count()===5&&restored.h.calls.length===0)
 await restored.admin('resume')
 check((await r.request(job)).status!==200&&restored.count()===5&&restored.h.calls.length===0)
 check((await r.act(next(before,'另选一条路。'))).rev===2&&restored.count()===6)
 same(restored.h.calls.map(x=>x.kind),['chat'])
})

test('A09 备份后消费、停用、注销、回收、到期清除，缺记录拒绝，完整链每个恢复点都不复活账号或返额',async t=>{
 let clock=Date.now()
 const s=await sandbox264(t,{now:()=>clock}),config=s.config
 const a=s.client(),b=s.client(),x=s.client()
 await a.register()
 const number=(await s.admin('status')).members[0].number
 const user=await b.register()
 await x.register()
 await a.begin('湖边。')
 await b.begin('河岸。')
 const w=await x.begin('码头。')
 const previous=[]
 async function before(fn){
   const result=await runBackup(config,'manual')
   check(backupHealth(config).latestEligible===result.at)
   previous.push(result.name)
   await fn()
   const h=backupHealth(config)
   check(h.latestEligible===result.at&&h.needsReconciliation&&!h.gap&&!h.alert)
 }
 let latest
 await before(async()=>{latest=await x.act(next(w,'在岸边走走。'))})
 await before(()=>s.admin('disable',number))
 await before(async()=>check((await b.auth('deleteAccount',{password:user.password,confirm:true})).status===200))
 await before(()=>trash(x,latest))
 await before(()=>{clock+=7*86400000;check(s.lib.cleanExpired()===1)})
 const current=await runBackup(config,'manual')
 await s.close()
 const ledger=join(config.proofDir,'beta.changes')
 fs.renameSync(ledger,ledger+'.lost')
 try{
   for(const name of previous)await rejected(config,name)
   check(backupHealth(config).gap&&backupHealth(config).alert&&!backupHealth(config).latestEligible)
 }finally{fs.renameSync(ledger+'.lost',ledger)}
 fs.renameSync(config.dataDir,config.dataDir+'.lost')
 for(const [i,name] of previous.entries()){
   const path=target(config)+i
   check((await runBackup(config,'restore',name,path)).reconciled>0)
   read(join(path,'beta.sqlite'),db=>{
     verifyDatabase(db,config)
     check(db.prepare('SELECT count(*) n FROM users').get().n===2&&db.prepare('SELECT count(*) n FROM sessions').get().n===1)
     check(db.prepare('SELECT count(*) n FROM dispatch').get().n===7)
     check(db.prepare('SELECT disabled FROM beta_members WHERE id=?').get(number).disabled===1)
     check(db.prepare('SELECT erased_used FROM beta_state').get().erased_used===2)
   })
 }
 await runBackup(config,'restore',current.name,target(config))
 read(join(target(config),'beta.sqlite'),db=>{
   const count=table=>db.prepare('SELECT count(*) AS n FROM '+table).get().n
   check(count('users')===2&&count('sessions')===1&&count('dispatch')===7)
   check(db.prepare('SELECT disabled FROM beta_members WHERE id=?').get(number).disabled===1)
   const state=db.prepare('SELECT registered,erased_used FROM beta_state').get()
   check(state.registered===3&&state.erased_used===2)
 })
})

test('A09 磁盘不足、错误密钥、损坏、错批次、版本不符、凭据丢失，保留可恢复副本与告警',async t=>{
 const s=await sandbox264(t),config=s.config
 const c=s.client()
 await c.register()
 await c.begin('从港口出发。')
 await s.close()
 const {name,at}=await runBackup(config,'manual')
 const file=archive(config,name),correct=fs.readFileSync(file)
 const release=adminLock(config)
 try{await rejected(config,name)}finally{release()}
 const noSpace=t.mock.method(fs,'statfsSync',()=>({bavail:0n,bsize:4096n}))
 await assert.rejects(runBackup(config,'daily'))
 noSpace.mock.restore()
 const health=cli(s,['--health'],2)
 check(health.alert&&health.lastSuccess===at&&health.latestEligible===at)
 check(fs.readFileSync(file).equals(correct))
 const wrong=join(dirname(config.backupKeyFile),'wrong.bin')
 fs.writeFileSync(wrong,randomBytes(32),{flag:'wx',mode:0o600})
 await rejected({...config,backupKeyFile:wrong},name)
 await assert.rejects(runBackup({...config,backupKeyFile:wrong},'hourly'))
 await rejected({...config,policy:{...config.policy,batch:'bad-batch'}},name)
 await rejected({...config,policy:{...config.policy,limit:config.policy.limit-1}},name)
 const damaged=Buffer.from(correct)
 damaged[damaged.length-1]^=1
 fs.writeFileSync(file,damaged)
 cli(s,['--restore='+name,'--target='+target(config)],1)
 check(!fs.existsSync(target(config)))
 fs.writeFileSync(file,correct)
 const proof=join(config.proofDir,'beta.generation')
 fs.renameSync(proof,proof+'.lost')
 await rejected(config,name)
 fs.renameSync(proof+'.lost',proof)
 await assert.rejects(runBackup(config,'restore',name,config.dataDir))
 write(s.path,db=>db.exec('PRAGMA user_version=262'))
 await assert.rejects(runBackup(config,'hourly'))
 write(s.path,db=>db.exec('PRAGMA user_version=263; UPDATE sessions SET checksum=NULL'))
 await assert.rejects(runBackup(config,'hourly'))
 same(fs.readdirSync(config.backupDir),[name])
 check((await runBackup(config,'restore',name,target(config))).registration===false)
})

test('A09 独立凭据先于事务提交，模拟断电产生的核对缺口必须隔离',async t=>{
 const s=await sandbox264(t)
 await s.close()
 const {name}=await runBackup(s.config,'manual')
 write(s.path,db=>{
   db.exec('BEGIN IMMEDIATE; UPDATE beta_recovery SET dirty=1')
   flushRecovery(db,s.config)
   db.exec('ROLLBACK')
   assert.throws(()=>verifyRecovery(db,s.config))
 })
 await rejected(s.config,name)
 await assert.rejects(sandbox264(t,{configFile:s.configFile}))
})

test('A09 只轮换已发布副本，最近 24 份小时、7 份每日，升级前额外保留七天',async t=>{
 const s=await sandbox264(t),config=s.config
 await s.close()
 const now=Date.now()
 const old=t.mock.method(Date,'now',()=>now-8*86400000)
 const expired=await runBackup(config,'manual')
 old.mock.restore()
 const keep=await runBackup(config,'manual')
 const expected=[keep.name]
 for(const [kind,total] of [['hourly',25],['daily',8]]){
   for(let i=0;i<total;i++){
     const saved=await runBackup(config,kind)
     if(i)expected.push(saved.name)
   }
 }
 same(fs.readdirSync(config.backupDir).sort(),expected.sort())
 check(!fs.existsSync(archive(config,expired.name))&&!backupHealth(config).alert)
 check(fs.readdirSync(dirname(config.dataDir)).every(n=>!n.startsWith('.snapshot-')))
})

test('A09 严格校验世界、长期记忆、版本与所有权，恢复后保留完整快照，不可由旧入口打开',async t=>{
 const s=await sandbox264(t),c=s.client()
 await c.register()
 s.h.open=s.h.chat='雨停了。'.padEnd(4900,'风')
 let w=await c.begin('林中。')
 for(let i=0;i<4;i++)w=await c.act(next(w,'停下来听风。'))
 const {name}=await runBackup(s.config,'hourly')
 await s.close()
 const memory=file=>read(file,db=>db.prepare('SELECT * FROM memories').all())
 const saved=memory(s.path)
 check(saved.length===1)
 for(const wrong of [undefined,0x514a0026,0x514a0126,0x514a0364])
   assert.throws(()=>checkAccountFile(s.path,wrong))
 write(s.path,db=>{
   for(const sql of ['UPDATE memories SET checksum=NULL',"UPDATE memories SET body='{}'",
     'UPDATE sessions SET rev=rev+1',"UPDATE sessions SET owner='wrong'",
     'UPDATE world_meta SET restore_rev=100','UPDATE world_meta SET deleted_at=1,purge_at=2',
     'DELETE FROM calls',"UPDATE dispatch SET batch='bad'","UPDATE beta_members SET used=0",
     'PRAGMA application_id=0x514a0026','PRAGMA user_version=261']){
     db.exec('BEGIN IMMEDIATE; '+sql)
     try{assert.throws(()=>verifyDatabase(db,s.config))}finally{db.exec('ROLLBACK')}
   }
 })
 const dest=target(s.config)
 await runBackup(s.config,'restore',name,dest)
 same(memory(join(dest,'beta.sqlite')),saved)
})

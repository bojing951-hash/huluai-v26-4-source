// Local operator only. No account API, remote service or model credentials.
import fs from 'node:fs'
import {pipeline} from 'node:stream/promises'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {backup,DatabaseSync} from 'node:sqlite'
import {createCipheriv,createDecipheriv,randomBytes,createHash} from 'node:crypto'
import {backupHealth,checkBackupKey,commitRecovery,fileDigest,reconcile,privatePath,RecoveryGap,reportBackup,syncDirectory,verifyRecovery} from '../beta-recovery.mjs'
import {checkAccountFile,eraseWorld} from '../talk-store.mjs'
import {published} from '../beta-ledger.mjs'
import {loadConfig,acquireLock,adminLock,verifyDatabase} from './v26-4-runtime.mjs'

const names=/^(hourly|daily|manual)-(\d{13})-([a-f0-9]{16})-[a-f0-9]{24}\.qj$/
const scope=({policy})=>createHash('sha256').update(JSON.stringify([policy.mode,policy.batch])).digest('hex').slice(0,16)
const guard=ok=>{if(!ok)throw Error('备份校验失败，保持隔离')}
const database=dir=>join(dir,'beta.sqlite')
const exists=path=>!!fs.lstatSync(path,{throwIfNoEntry:false})
const sync=path=>{
 const fd=fs.openSync(path,'r+')
 try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
function space(dir,bytes){
 const {bavail,bsize}=fs.statfsSync(dir,{bigint:true})
 guard(bavail*bsize>BigInt(bytes)+1048576n)
}
function checked(path,config){
 const db=new DatabaseSync(path,{readOnly:true})
 try{
   db.exec('PRAGMA trusted_schema=OFF; BEGIN')
   return verifyDatabase(db,config,{snapshot:true})
 }finally{db.close()}
}
async function snapshot(config,path){
 const {dataDir,backupDir,policy}=config,source=database(dataDir)
 const workspace=dirname(path)
 const sameDisk=privatePath(workspace,true).dev===privatePath(backupDir,true).dev
 for(const ext of ['','-wal','-shm','-journal'])if(!ext||exists(source+ext))privatePath(source+ext)
 // Reject unrelated databases before opening SQLite (which may create sidecars).
 checkAccountFile(source,policy.mode==='controlled'?0x514a0264:0x514a0364)
 const db=new DatabaseSync(source,{readOnly:true})
 try{
   // Pin the WAL read snapshot to the published head. Do not hold the
   // publication lock for the file copy, encryption or archive read-back.
   published(config,()=>{
     db.exec('PRAGMA trusted_schema=OFF; BEGIN')
     verifyRecovery(db,config)
   })
   guard(db.prepare('PRAGMA journal_mode').get().journal_mode==='wal')
   const size=db.prepare('PRAGMA page_size').get().page_size*db.prepare('PRAGMA page_count').get().page_count
   space(workspace,size*(sameDisk?3:2))
   space(backupDir,size)
   await backup(db,path)
   fs.chmodSync(path,0o600)
 }finally{db.close()}
 return checked(path,config)
}

// File format = IV (12) | ciphertext | GCM tag (16). Authenticate the filename
// including its timestamp and rotation class. Never open unauthenticated SQLite.
const aad=name=>Buffer.from('QJ/26.4/1/'+name)
async function encrypt(source,file,key,name){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv)
 cipher.setAAD(aad(name))
 fs.writeFileSync(file,iv,{mode:0o600,flag:'wx'})
 await pipeline(fs.createReadStream(source),cipher,fs.createWriteStream(file,{flags:'a'}))
 fs.appendFileSync(file,cipher.getAuthTag())
 sync(file)
}
async function decrypt(file,dest,key,name){
 const {size}=privatePath(file)
 guard(size>28)
 const iv=Buffer.alloc(12),tag=Buffer.alloc(16),fd=fs.openSync(file,'r')
 try{
   guard(fs.readSync(fd,iv,0,12,0)===12&&fs.readSync(fd,tag,0,16,size-16)===16)
 }finally{fs.closeSync(fd)}
 const cipher=createDecipheriv('aes-256-gcm',key,iv)
 cipher.setAAD(aad(name))
 cipher.setAuthTag(tag)
 await pipeline(fs.createReadStream(file,{start:12,end:size-17}),cipher,
   fs.createWriteStream(dest,{flags:'wx',mode:0o600}))
}

// Only touch archives with the exact application-owned filename pattern.
// An upgrade snapshot expires on the next successful rotation after 7 days.
function rotate(dir,name,now){
 const keep={hourly:24,daily:7}
 const batch=names.exec(name)[3]
 const entries=fs.readdirSync(dir).filter(f=>names.exec(f)?.[3]===batch).sort().reverse()
 for(const f of entries){
   const [,kind,time]=names.exec(f)
   const expired=kind==='manual'?now-Number(time)>=7*86400000:--keep[kind]<0
   if(!expired||f===name)continue
   const path=join(dir,f)
   privatePath(path)
   fs.unlinkSync(path)
 }
 syncDirectory(dir)
}
async function save(config,key,kind){
 const {backupDir,dataDir}=config
 guard(['hourly','daily','manual'].includes(kind))
 const keyId=createHash('sha256').update(key).digest('hex')
 checkBackupKey(config,keyId)
 privatePath(dataDir,true)
 const dir=fs.mkdtempSync(join(dirname(dataDir),'.snapshot-'))
 const plain=join(dir,'copy.sqlite'),check=join(dir,'check.sqlite')
 const at=Date.now(),name=kind+'-'+at+'-'+scope(config)+'-'+randomBytes(12).toString('hex')+'.qj'
 const path=join(backupDir,name),partial=path+'.partial'
 try{
   const generation=await snapshot(config,plain)
   await encrypt(plain,partial,key,name)
   await decrypt(partial,check,key,name)
   guard(checked(check,config)===generation)
   // Publish a new name only after authenticated read-back and DB validation.
   guard(!exists(path))
   fs.renameSync(partial,path)
   syncDirectory(backupDir)
   const {size}=privatePath(path)
   reportBackup(config,{at,name,generation,size,hash:fileDigest(path),keyId})
   rotate(backupDir,name,at)
   return {name,at:new Date(at).toISOString()}
 }finally{
   fs.rmSync(dir,{recursive:true,force:true})
   if(exists(partial))fs.unlinkSync(partial)
 }
}

function isolate(db,config,dry=false){
 db.exec('BEGIN IMMEDIATE')
 const reconciled=reconcile(db,config,eraseWorld)
 verifyDatabase(db,config,{snapshot:dry})
 db.exec(`
   UPDATE beta_state SET paused=1,registration=0 WHERE id=1;
   DELETE FROM auth_sessions;
   DELETE FROM beta_invites WHERE digest IN (SELECT invite_hash FROM invites WHERE used_at IS NULL);
   DELETE FROM invites WHERE used_at IS NULL;
   UPDATE account_sync SET seq=seq+1 WHERE owner IN (SELECT owner FROM requests WHERE state='busy');
   UPDATE requests SET state='failed' WHERE state='busy';
   UPDATE beta_recovery SET dirty=1 WHERE id=1;`)
 // A restored DB must not fork into two writable copies. Retire the original
 // generation under the stopped-service lock before publishing the new one.
 const pending=db.prepare("SELECT count(*) n FROM calls JOIN dispatch USING(id) WHERE doc->>'status'='pending'").get().n
 if(dry)db.exec('ROLLBACK')
 else commitRecovery(db,config)
 return {reconciled,pending}
}
async function restore(config,key,name,target){
 guard(names.exec(name)?.[3]===scope(config)&&target===resolve(target)&&dirname(target)===dirname(config.dataDir)&&
   ![config.backupDir,config.proofDir,config.materialsDir,config.dataDir].includes(target)&&!exists(target))
 guard(fs.realpathSync(dirname(target))===dirname(target))
 const file=join(config.backupDir,name),dest=database(target),staging=join(target,'.quarantine')
 space(dirname(target),privatePath(file).size*2)
 const release=acquireLock(config)
 let created=false,keep=false,unlock,report
 try{
   unlock=adminLock(config)
   fs.mkdirSync(target,{mode:0o700})
   created=true
   await decrypt(file,staging,key,name)
   checked(staging,config)
   sync(staging)
   syncDirectory(target)
   syncDirectory(dirname(target))
   const db=new DatabaseSync(staging)
   try{
     keep=true
     db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL')
     report=isolate(db,config)
     guard(db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get().busy===0)
   }finally{db.close()}
   checked(staging,config)
   if(exists(staging+'-wal'))guard(privatePath(staging+'-wal').size===0)
   for(const suffix of ['-wal','-shm'])if(exists(staging+suffix))fs.unlinkSync(staging+suffix)
   sync(staging)
   fs.renameSync(staging,dest)
   syncDirectory(target)
   return {restored:true,...report,at:new Date(Number(names.exec(name)[2])).toISOString(),paused:true,registration:false}
 }finally{
   try{if(created&&!keep)fs.rmSync(target,{recursive:true,force:true})}
   finally{try{unlock?.()}finally{release()}}
 }
}

// The scheduled health check also authenticates and dry-runs the full restore.
// It never opens the business DB, advances the head, or publishes a copy.
async function health(c){
 const failed=new Set()
 for(;;){
   let candidate
   const result=backupHealth(c,point=>{
     if(failed.has(point.name))return false
     candidate=point
     return true
   })
   if(!candidate)return result
   const {name,generation}=candidate
   let dir,key,db
   try{
     guard(names.exec(name)?.[3]===scope(c))
     const file=join(c.backupDir,name)
     space(dirname(c.dataDir),privatePath(file).size*2)
     dir=fs.mkdtempSync(join(dirname(c.dataDir),'.check-'))
     const path=database(dir)
     key=fs.readFileSync(c.backupKeyFile)
     await decrypt(file,path,key,name)
     guard(checked(path,c)===generation)
     db=new DatabaseSync(path)
     db.exec('PRAGMA trusted_schema=OFF')
     isolate(db,c,true)
     return backupHealth(c,point=>point.name===name)
   }catch{failed.add(name)} // A damaged newest point does not invalidate older intact ones.
   finally{db?.close();key?.fill(0);if(dir)fs.rmSync(dir,{recursive:true,force:true})}
 }
}

// Serialize scheduled and manual jobs, including restore. A killed job releases
// its SQLite lock automatically. Never place plaintext on backup storage.
export async function runBackup(config,action,name,target){
 try{return await job(config,action,name,target)}
 catch(error){
   if(action!=='health')throw error
   return backupHealth(config,()=>false)
 }
}
async function job(config,action,name,target){
 privatePath(config.proofDir,true)
 const path=join(config.proofDir,'beta.backup-lock')
 if(!exists(path)){
   try{fs.closeSync(fs.openSync(path,'wx',0o600))}catch(e){if(e.code!=='EEXIST')throw e}
 }
 privatePath(path)
 const lock=new DatabaseSync(path)
 try{
   lock.exec('PRAGMA busy_timeout=60000; BEGIN IMMEDIATE')
   if(action==='health')return await health(config)
   privatePath(config.backupDir,true)
   guard(privatePath(config.backupKeyFile).size===32)
   const key=fs.readFileSync(config.backupKeyFile)
   try{
     if(action==='restore')return await restore(config,key,name,target)
     return await save(config,key,action)
   }finally{key.fill(0)}
 }catch(error){
   if(!['health','restore'].includes(action)&&lock.isTransaction)reportBackup(config,null)
   throw error
 }finally{lock.close()}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 process.umask(0o077)
 try{
   const [configArg,op,dest,...rest]=process.argv.slice(2)
   const restoreArg=op?.startsWith('--restore=')
   guard(configArg?.startsWith('--config=')&&!rest.length&&
     (restoreArg?dest?.startsWith('--target='):['--manual','--daily','--hourly','--health'].includes(op)&&!dest))
   const result=await runBackup(loadConfig(configArg.slice(9)),restoreArg?'restore':op.slice(2),
     restoreArg?op.slice(10):undefined,dest?.slice(9))
   console.log(JSON.stringify(result))
   if(result.alert)process.exitCode=2
 }catch(error){
   console.error(error instanceof RecoveryGap?
     '独立凭据缺失或不匹配。保持隔离，无法核对备份后的账号、删除和计量变更。':
     '备份或恢复未通过。保持隔离，核对停写锁、空间、权限、版本、密钥和独立变更凭据。')
   process.exitCode=1
 }
}

// V26.4 only. Critical changes are captured by triggers in the same write
// transaction as the user action. The independent append precedes COMMIT;
// only after COMMIT can we publish the new proof. A crash between these steps
// leaves a visible gap. No writer or restore is allowed to guess the outcome.
import fs from 'node:fs'
import {join} from 'node:path'
import {createHash,randomBytes} from 'node:crypto'
import {append,current,history,confirm,digest,guard,privatePath,publish,published,RecoveryGap} from './beta-ledger.mjs'
export {privatePath,syncDirectory,RecoveryGap} from './beta-ledger.mjs'

const status=c=>join(c.proofDir,'beta.backup-status')
const schema=[
 'CREATE TABLE beta_recovery(id INTEGER PRIMARY KEY CHECK(id=1),generation TEXT NOT NULL,dirty INTEGER NOT NULL CHECK(dirty IN (0,1)))',
 'CREATE TABLE beta_delta(kind TEXT NOT NULL,ref TEXT NOT NULL)',
 ...[
  ['INSERT ON users','account','NEW.id'],['UPDATE ON users','account','NEW.id'],['DELETE ON users','account','OLD.id'],
  ['UPDATE OF disabled ON beta_members','access','NEW.owner'],['DELETE ON beta_members','account','OLD.owner'],
  ['UPDATE OF used ON beta_members'],['DELETE ON sessions','world','OLD.world'],
  ['UPDATE OF deleted_at,purge_at,restore_rev ON world_meta','world','NEW.world'],
  ['INSERT ON dispatch','charge','NEW.id'],['DELETE ON dispatch','charge','OLD.id'],
  ['UPDATE OF used_at ON invites','seat','NEW.invite_hash'],['UPDATE ON beta_state'],
  ["UPDATE OF doc ON calls WHEN NEW.doc->>'dispatched'=1 AND OLD.doc->>'status'='pending' AND NEW.doc->>'status'<>'pending'",'result','NEW.id']
 ].map(([on,kind,ref],i)=>'CREATE TRIGGER recovery_'+i+' AFTER '+on+
   ' BEGIN UPDATE beta_recovery SET dirty=1 WHERE id=1; '+
   (kind?"INSERT INTO beta_delta VALUES('"+kind+"',"+ref+"); ":'')+'END')
]
const state=db=>db.prepare('SELECT registered,erased_used,paused,registration FROM beta_state WHERE id=1').get()
// Bind the authenticated balance to the actual account verifiers, seats and
// dispatch attribution. Exclude narrative state and invalidated sessions.
function balance(db){
 const h=createHash('sha256')
 for(const sql of [
   'SELECT registered,erased_used,paused,registration FROM beta_state WHERE id=1',
   'SELECT u.id,username,normalized,password_hash,recovery_hash,credential_version,created_at,m.id member,used,disabled,agreement '+
    'FROM users u JOIN beta_members m ON u.id=m.owner ORDER BY u.id',
   'SELECT invite_hash,expires_at,used_at,id FROM invites JOIN beta_invites ON digest=invite_hash WHERE used_at IS NOT NULL ORDER BY id',
   'SELECT d.id,batch,lease,member,'+
    ['status','kind','model','started','ms','input','output','cached','minCny','maxCny','estimateCny']
     .map(k=>"c.doc->>'"+k+"' AS "+k).join(',')+
    ' FROM dispatch d JOIN calls c USING(id) LEFT JOIN beta_charges ON charge=d.id ORDER BY d.id'
 ])h.update(JSON.stringify(db.prepare(sql).all()))
 return h.digest('hex')
}
const receipt=(owner,ticket)=>digest(JSON.stringify([owner,ticket]))
function capture(db,kind,ref){
 const get=sql=>db.prepare(sql).get(ref)
 switch(kind){
  case 'account':{
   const account=get('SELECT username,normalized,password_hash,recovery_hash,credential_version,created_at,m.id member,disabled,agreement '+
     'FROM users u JOIN beta_members m ON m.owner=u.id WHERE u.id=?')
   return account?{kind,owner:ref,...account}:{kind:'erase',owner:ref}
  }
  case 'access':return {kind,owner:ref,disabled:get('SELECT disabled FROM beta_members WHERE owner=?').disabled}
  case 'seat':return {kind,hash:ref,...get('SELECT expires_at,used_at,id FROM invites JOIN beta_invites ON digest=invite_hash WHERE digest=?')}
  case 'world':{
   const meta=get('SELECT owner,meta_rev,restore_rev,deleted_at,purge_at FROM sessions JOIN world_meta USING(world) WHERE world=?')
   return meta?{kind,world:ref,...meta}:{kind:'purge',world:ref}
  }
  case 'charge':
  case 'result':{
   const row=get("SELECT d.lease,m.owner,m.id member,r.ticket,c.doc->>'kind' stage,c.doc->>'model' model,"+
     "c.doc->>'started' started,c.doc->>'status' status,c.doc->>'input' input,c.doc->>'output' output,"+
     "c.doc->>'cached' cached,c.doc->>'ms' ms,c.doc->>'minCny' minCny,c.doc->>'maxCny' maxCny,c.doc->>'estimateCny' estimateCny "+
     'FROM dispatch d JOIN calls c USING(id) JOIN beta_charges z ON z.charge=d.id JOIN beta_members m ON m.id=z.member '+
     'JOIN requests r ON r.owner=m.owner AND r.lease=d.lease WHERE d.id=?')
   guard(row&&['director','open','chat','compress'].includes(row.stage)&&
     /^[a-zA-Z0-9._-]{1,80}$/.test(row.model)&&['pending','failed','ok'].includes(row.status))
   const {ticket,owner,member,lease,stage,model,status,started,...usage}=row
   guard(Object.values(usage).every(n=>n===null||Number.isFinite(n)))
   return {kind,id:ref,owner,member,lease,stamp:receipt(owner,ticket),stage,model,status,started,...usage}
  }
  default:throw new RecoveryGap('未知的独立记录')
 }
}
function event(db){
 const changes=db.prepare('SELECT DISTINCT kind,ref FROM beta_delta').all().map(({kind,ref})=>capture(db,kind,ref))
 return {version:1,at:Date.now(),changes,state:state(db),balance:balance(db)}
}
export function createRecovery(db,c){
 guard(db.isTransaction)
 for(const sql of schema)db.exec(sql)
 db.prepare('INSERT INTO beta_recovery VALUES(1,?,1)').run('initial')
}
const row=db=>db.prepare('SELECT generation,dirty FROM beta_recovery WHERE id=1').get()
export function beginRecovery(db,c){
 const {generation,dirty}=row(db)
 guard(db.isTransaction&&!dirty&&!db.prepare('SELECT 1 FROM beta_delta').get())
 current(c,generation)
}
export function verifyRecovery(db,c,{snapshot=false}={}){
 guard(schema.every(sql=>db.prepare('SELECT 1 FROM sqlite_master WHERE sql=?').get(sql)))
 const {generation,dirty}=row(db)
 guard(!dirty&&!db.prepare('SELECT 1 FROM beta_delta').get())
 const entries=history(c),point=snapshot?entries.find(e=>e.token===generation):entries.at(-1)
 guard(point?.token===generation&&point.event.balance===balance(db))
 return generation
}
export function flushRecovery(db,c,initial=false){
 guard(db.isTransaction)
 const {generation,dirty}=row(db)
 if(!dirty){current(c,generation);return}
 if(initial)guard(generation==='initial')
 const next=append(c,initial?null:generation,event(db))
 db.exec('DELETE FROM beta_delta')
 db.prepare('UPDATE beta_recovery SET generation=?,dirty=0 WHERE id=1').run(next)
 return next
}
export function commitRecovery(db,c,initial=false){
 published(c,()=>{
   const token=flushRecovery(db,c,initial)
   db.exec('COMMIT')
   if(token)confirm(c,token,initial)
 })
}

// Replay into a private, unpublished copy only. Every transition must match
// its authenticated balance, including every previous recovery fence.
function apply(db,c,x,eraseWorld){
 const run=(sql,...args)=>db.prepare(sql).run(...args)
 const get=(sql,...args)=>db.prepare(sql).get(...args)
 const {kind,owner,member,world,id}=x
 switch(kind){
  case 'account':{
   run('INSERT INTO users VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET '+
     'password_hash=excluded.password_hash,recovery_hash=excluded.recovery_hash,credential_version=excluded.credential_version',
     owner,x.username,x.normalized,x.password_hash,x.recovery_hash,x.credential_version,x.created_at)
   run('INSERT INTO beta_members VALUES(?,?,0,?,?) ON CONFLICT(owner) DO UPDATE SET disabled=excluded.disabled',
     owner,member,x.disabled,x.agreement)
   break
  }
  case 'access':guard(run('UPDATE beta_members SET disabled=? WHERE owner=?',x.disabled,owner).changes===1);break
  case 'erase':{
   const m=get('SELECT id FROM beta_members WHERE owner=?',owner)
   guard(m)
   for(const s of db.prepare('SELECT world FROM sessions WHERE owner=?').all(owner))eraseWorld(db,s.world)
   run('UPDATE beta_events SET member=? WHERE member=?',randomBytes(12).toString('hex'),m.id)
   run('DELETE FROM beta_charges WHERE member=?',m.id)
   for(const table of ['closed_begins','account_sync','beta_members'])run('DELETE FROM '+table+' WHERE owner=?',owner)
   run('DELETE FROM users WHERE id=?',owner)
   break
  }
  case 'seat':
   guard(x.used_at!==null)
   run('INSERT INTO invites VALUES(?,?,?) ON CONFLICT(invite_hash) DO UPDATE SET used_at=excluded.used_at',x.hash,x.expires_at,x.used_at)
   run('INSERT INTO beta_invites VALUES(?,?) ON CONFLICT(id) DO NOTHING',id,x.hash)
   break
  case 'world':
   // A world first created after the snapshot has no recoverable narrative.
   if(get('SELECT 1 FROM sessions WHERE world=?',world)){
     guard(get('SELECT 1 FROM sessions WHERE world=? AND owner=?',world,owner))
     guard(run('UPDATE world_meta SET meta_rev=?,restore_rev=?,deleted_at=?,purge_at=? WHERE world=?',
       x.meta_rev,x.restore_rev,x.deleted_at,x.purge_at,world).changes===1)
   }
   break
  case 'purge':{
   for(const r of db.prepare('SELECT owner,ticket FROM requests WHERE world=? AND base=0').all(world))
     run('INSERT OR IGNORE INTO closed_begins VALUES(?,?)',r.owner,receipt(r.owner,r.ticket))
   eraseWorld(db,world)
   break
  }
  case 'charge':
  case 'result':{
   const {batch,mode}=c.policy
   const {lease,stamp,status,stage,model,started,input,output,cached,minCny,maxCny,estimateCny}=x
   const doc=JSON.stringify({id,batch,source:mode==='live'?'deepseek':'controlled',group:'deepseek',
     kind:stage,model,started,status,dispatched:true,input,output,cached,ms:x.ms,minCny,maxCny,estimateCny})
   if(kind==='charge'){
     guard(status==='pending')
     run('INSERT INTO dispatch VALUES(?,?,?,NULL)',id,batch,lease)
     run('INSERT INTO beta_charges VALUES(?,?)',id,member)
     guard(run('UPDATE beta_members SET used=used+1 WHERE id=? AND owner=?',member,owner).changes===1)
     // The snapshot can contain an undispatched preparation with the same id.
     run("INSERT INTO calls VALUES(?,'',?) ON CONFLICT(id) DO UPDATE SET world='',doc=excluded.doc",id,doc)
   }else{
     guard(get('SELECT 1 FROM dispatch JOIN beta_charges ON charge=id WHERE id=? AND member=? AND lease=?',id,member,lease))
     guard(run("UPDATE calls SET world='',doc=? WHERE id=? AND doc->>'status'='pending'",doc,id).changes===1)
   }
   // Never allow an absent result to run again under its original receipt.
   if(!get("SELECT 1 FROM requests WHERE owner=? AND lease=?",owner,lease))
     run('INSERT OR IGNORE INTO closed_begins VALUES(?,?)',owner,stamp)
   break
  }
  default:throw new RecoveryGap('不支持的恢复记录')
 }
}
export function reconcile(db,c,eraseWorld){
 guard(db.isTransaction)
 const entries=history(c),index=entries.findIndex(e=>e.token===row(db).generation)
 guard(index>=0&&entries[index].event.balance===balance(db))
 db.exec('DELETE FROM auth_sessions')
 const tail=entries.slice(index+1)
 for(const {event} of tail){
   for(const change of event.changes)apply(db,c,change,eraseWorld)
   const {registered,erased_used,paused,registration}=event.state
   db.prepare('UPDATE beta_state SET registered=?,erased_used=?,paused=?,registration=? WHERE id=1')
     .run(registered,erased_used,paused,registration)
   guard(balance(db)===event.balance)
 }
 // A request already in flight at the snapshot may never have reported its
 // outcome. Keep the debit and the pending metric, quarantine the receipt.
 for(const {owner,ticket} of db.prepare("SELECT r.owner,r.ticket FROM requests r JOIN sessions s USING(world) WHERE state<>'done' AND EXISTS "+
   "(SELECT 1 FROM dispatch d JOIN calls c USING(id) WHERE d.lease=r.lease AND (c.doc->>'status'='pending' OR "+
   "(c.doc->>'status'='ok' AND (c.doc->>'kind' IN ('open','chat') OR (c.doc->>'kind'='director' AND s.manual IS NULL)))))").all()){
   db.prepare('INSERT OR IGNORE INTO closed_begins VALUES(?,?)').run(owner,receipt(owner,ticket))
 }
 for(const {owner,ticket} of db.prepare("SELECT owner,ticket FROM requests WHERE state<>'done'").all()){
   if(db.prepare('SELECT 1 FROM closed_begins WHERE owner=? AND digest=?').get(owner,receipt(owner,ticket)))
     db.prepare('DELETE FROM requests WHERE owner=? AND ticket=?').run(owner,ticket)
 }
 db.exec('DELETE FROM beta_delta')
 db.prepare('UPDATE beta_recovery SET generation=?,dirty=0 WHERE id=1').run(entries.at(-1).token)
 return tail.length
}

function lastBackup(c){
 privatePath(c.proofDir,true)
 const path=status(c)
 if(!fs.existsSync(path))return {}
 guard(privatePath(path).size<=1024*1024)
 return JSON.parse(fs.readFileSync(path,'utf8'))
}
export function checkBackupKey(c,keyId){
 const previous=lastBackup(c)
 if(previous.keyId&&previous.keyId!==keyId)throw Error('备份密钥变化，暂缓轮换')
}
export function reportBackup(c,record){
 const prev=lastBackup(c)
 const data=record?{...record,failed:false,points:[record,...(prev.points??[])].filter(p=>
   /^[a-z0-9.-]+\.qj$/.test(p.name)&&fs.existsSync(join(c.backupDir,p.name))).slice(0,2048)}:{...prev,failed:true}
 publish(status(c),JSON.stringify(data))
}
export function fileDigest(file){
 const hash=createHash('sha256'),fd=fs.openSync(file,'r'),buf=Buffer.alloc(65536)
 try{
   for(let n;(n=fs.readSync(fd,buf,0,buf.length,null))>0;)hash.update(buf.subarray(0,n))
   return hash.digest('hex')
 }finally{fs.closeSync(fd)}
}
export function backupHealth(c,eligible=()=>true){
 const failure={lastSuccess:null,latestEligible:null,needsReconciliation:null,gap:true,alert:true}
 try{
   const {at,failed,keyId,points}=lastBackup(c)
   failure.lastSuccess=new Date(at).toISOString()
   privatePath(c.backupDir,true)
   guard(privatePath(c.backupKeyFile).size===32&&fileDigest(c.backupKeyFile)===keyId)
   const entries=history(c)
   for(const [i,point] of points.entries()){
     try{
       const {name,size,generation,hash}=point
       guard(/^[a-z0-9.-]+\.qj$/.test(name)&&entries.some(e=>e.token===generation))
       const path=join(c.backupDir,name)
       guard(privatePath(path).size===size&&fileDigest(path)===hash&&eligible(point))
       return {lastSuccess:failure.lastSuccess,latestEligible:new Date(point.at).toISOString(),
         needsReconciliation:generation!==entries.at(-1).token,gap:false,
         alert:failed!==false||i!==0||Date.now()-point.at>2*3600000||point.at>Date.now()+60000}
     }catch{} // Fall back only to another independently validated point.
   }
 }catch{}
 return failure
}

// V26 only. The caller owns the database, its identity checks and write transaction.
import {createHash,randomBytes,randomUUID,scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'

export function createAccounts(db){
 try{db.exec(
   "CREATE TABLE users(id TEXT PRIMARY KEY NOT NULL,username TEXT NOT NULL,normalized TEXT NOT NULL UNIQUE,"+
   " password_hash TEXT NOT NULL,recovery_hash TEXT NOT NULL,credential_version INTEGER NOT NULL CHECK(credential_version>=1),"+
   " created_at INTEGER NOT NULL);"+
   "CREATE TABLE invites(invite_hash TEXT PRIMARY KEY NOT NULL,expires_at INTEGER NOT NULL,used_at INTEGER);"+
   "CREATE TABLE auth_sessions(token_hash TEXT PRIMARY KEY NOT NULL,user_id TEXT NOT NULL REFERENCES users(id),"+
   " session_id TEXT NOT NULL UNIQUE,credential_version INTEGER NOT NULL,issued_at INTEGER NOT NULL,"+
   " expires_at INTEGER NOT NULL,revoked_at INTEGER);"+
   "CREATE INDEX auth_by_user ON auth_sessions(user_id);"+
   "CREATE TABLE auth_limits(key_hash TEXT PRIMARY KEY NOT NULL,hits INTEGER NOT NULL,until_ms INTEGER NOT NULL);"+
   "CREATE INDEX auth_limit_expiry ON auth_limits(until_ms)")
 }catch{throw failure()}
}

class AuthError extends Error{
 constructor(status,message){super(message);this.status=status}
}
const invalid=()=>new AuthError(400,'请检查填写的内容。')
const missing=()=>new AuthError(401,'请重新登录。')
const rejected=()=>new AuthError(401,'用户名或凭据不正确，请重新检查。')
const unavailable=()=>new AuthError(409,'注册未完成，请检查邀请码和用户名。')
const busy=()=>new AuthError(429,'尝试次数过多，请稍后再试。')
const failure=()=>new AuthError(503,'账户操作未完成，请稍后重试。')
const safe=e=>e instanceof AuthError?e:failure()
const random=n=>randomBytes(n).toString('base64url')
const digest=(domain,value)=>createHash('sha256').update(domain+'\0').update(value).digest('hex')
const same=(a,b)=>a.length===b.length&&timingSafeEqual(Buffer.from(a,'utf8'),Buffer.from(b,'utf8'))
const validToken=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v)
const validCode=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{22}$/.test(v)
const fields={
 register:['username','password','invite'],login:['username','password'],me:[],logout:[],logoutAll:[],
 changePassword:['password','newPassword'],rotateRecovery:['password'],
 resetPassword:['username','recovery','newPassword'],deleteAccount:['password','confirm']
}
function validate(body,control){
 if(!body||typeof body.type!=='string'||!Object.hasOwn(fields,body.type))throw invalid()
 const agreement=control&&body.type==='register'
 if(agreement&&body.agreement!=='beta-1')throw invalid()
 const names=agreement?[...fields.register,'agreement']:fields[body.type]
 if(Object.keys(body).length!==names.length+1||!Object.hasOwn(body,'type')||
   names.some(k=>!Object.hasOwn(body,k)||(k==='confirm'?body[k]!==true:typeof body[k]!=='string'||!body[k].isWellFormed())))throw invalid()
}
const minute=60000,day=1440*minute
const derive=promisify(scrypt)
const params={N:131072,r:8,p:1,maxmem:256*1024*1024}
const prefix=['scrypt',params.N,params.r,params.p].join('$')+'$'
let hashing=0
// Only this module's encoded format is accepted. Never take resource
// limits from a potentially damaged row. Unknown users pay the same cost.
async function passwordHash(password,record){
 let salt=randomBytes(16)
 if(record!==undefined){
   const parts=record.split('$')
   if(parts.length!==6||!record.startsWith(prefix)||!validCode(parts[4])||!validToken(parts[5]))throw failure()
   salt=Buffer.from(parts[4],'base64url')
 }
 const key=await derive(password,salt,32,params)
 return prefix+salt.toString('base64url')+'$'+key.toString('base64url')
}

export function accounts({db,transaction,now=Date.now,removeOwner,control,
 inviteMs=7*day,sessionMs=30*day,failureLimit=5,cooldownMs=5*minute,
 sourceLimit=60,sourceWindowMs=minute,maxConcurrent=2,
 usernameMin=2,usernameMax=24,passwordMin=15,passwordMax=128}){
 if(![inviteMs,sessionMs,failureLimit,cooldownMs,sourceLimit,sourceWindowMs,maxConcurrent,
   usernameMin,usernameMax,passwordMin,passwordMax].every(n=>Number.isSafeInteger(n)&&n>0)||
   usernameMin>usernameMax||passwordMin>passwordMax)throw failure()
 const get=(sql,...args)=>db.prepare(sql).get(...args)
 const run=(sql,...args)=>db.prepare(sql).run(...args)
 const find=id=>get('SELECT * FROM users WHERE id=?',id)
 function invite(){
   try{
     if(control)return control.admin('invite').code
     const code=random(16)
     run('INSERT INTO invites(invite_hash,expires_at) VALUES(?,?)',digest('invite',code),now()+inviteMs)
     return code
   }catch(e){throw safe(e)}
 }
 function requireUser(id){
   try{
     if(typeof id!=='string'||!get('SELECT 1 FROM users WHERE id=?',id)||control&&!control.enabled(id))throw missing()
     return id
   }catch(e){throw safe(e)}
 }
 function current(token,page,bootstrap){
   if(!validToken(token)||(!bootstrap&&(typeof page!=='string'||!/^[0-9a-f]{64}$/.test(page)||
     !same(digest('page',token),page))))throw missing()
   const row=get('SELECT u.id,u.username,a.session_id AS sessionId FROM auth_sessions a JOIN users u ON u.id=a.user_id '+
     'WHERE a.token_hash=? AND a.credential_version=u.credential_version AND a.revoked_at IS NULL AND a.expires_at>?',
     digest('login',token),now())
   if(!row||control&&!control.enabled(row.id))throw missing()
   return row
 }
 function verify(token,page){
   try{return current(token,page,false)}catch(e){throw safe(e)}
 }
 function retire(token){
   if(validToken(token))run('UPDATE auth_sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL',
     now(),digest('login',token))
 }
 function issue(row,previous){
   const {id,username,credential_version}=row
   const token=random(32),sessionId=randomUUID(),issued=now()
   retire(previous)
   run('INSERT INTO auth_sessions VALUES(?,?,?,?,?,?,NULL)',digest('login',token),id,sessionId,
     credential_version,issued,issued+sessionMs)
   return {data:{username,sessionId,page:digest('page',token)},token,maxAge:Math.ceil(sessionMs/1000)}
 }
 // Persist only domain-separated digests for both rate-limit dimensions.
 function sourceGate(source){
   const key=digest('source',typeof source==='string'?source:'local')
   const t=now()
   transaction(()=>{
     run('DELETE FROM auth_limits WHERE until_ms<=?',t)
     const hits=get('SELECT hits FROM auth_limits WHERE key_hash=?',key)?.hits??0
     if(hits>=sourceLimit)throw busy()
     run('INSERT INTO auth_limits VALUES(?,1,?) ON CONFLICT(key_hash) DO UPDATE SET hits=hits+1',key,t+sourceWindowMs)
   })
 }
 function checkLimit(key){
   if(get('SELECT 1 FROM auth_limits WHERE key_hash=? AND hits>=? AND until_ms>?',key,failureLimit,now()))throw busy()
 }
 function wrong(key,error){
   const hits=(get('SELECT hits FROM auth_limits WHERE key_hash=? AND until_ms>?',key,now())?.hits??0)+1
   run('INSERT OR REPLACE INTO auth_limits VALUES(?,?,?)',key,hits,now()+(hits>=failureLimit?cooldownMs:day))
   throw error
 }
 const clear=key=>run('DELETE FROM auth_limits WHERE key_hash=?',key)
 const out=()=>({data:{ok:true},token:null,maxAge:0})
 function revoke(id){
   run('UPDATE users SET credential_version=credential_version+1 WHERE id=?',id)
   run('UPDATE auth_sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL',now(),id)
 }
 function register(username,normalized,password_hash,invite,token,key){
   const recovery=random(16),id=randomUUID()
   try{
     return transaction(()=>{
       const t=now()
       if(control&&!control.registration(t))throw unavailable()
       if(run('UPDATE invites SET used_at=? WHERE invite_hash=? AND used_at IS NULL AND expires_at>?',
         t,digest('invite',invite),t).changes!==1||get('SELECT 1 FROM users WHERE normalized=?',normalized))throw unavailable()
       run('INSERT INTO users VALUES(?,?,?,?,?,1,?)',id,username,normalized,password_hash,digest('recovery',recovery),t)
       control?.registered(id)
       const result=issue({id,username,credential_version:1},token)
       result.data.recovery=recovery
       clear(key)
       return result
     })
   }catch(e){
     if(e instanceof AuthError&&e.status===409)wrong(key,e)
     throw e
   }
 }
 async function perform(body,{token,page,source}){
   validate(body,control)
   const {type,password,newPassword}=body
   if(type==='me'){
     const {username,sessionId}=current(token,page,page===undefined)
     return {data:{username,sessionId,page:digest('page',token)}}
   }
   if(type==='logout'||type==='logoutAll'){
     if(type==='logoutAll')sourceGate(source)
     return transaction(()=>{
       const {id}=verify(token,page)
       if(type==='logout')retire(token)
       else revoke(id)
       return out()
     })
   }
   const authenticated=!Object.hasOwn(body,'username')
   const session=authenticated?verify(token,page):null
   sourceGate(source)
   const username=session?.username??body.username.normalize('NFKC').trim()
   const length=Array.from(username).length
   if(length<usernameMin||length>usernameMax||!/^[\p{Script=Han}A-Za-z0-9_]+$/u.test(username))throw invalid()
   const normalized=username.toLowerCase(),key=digest('failures',normalized)
   checkLimit(key)
   const snapshot=authenticated?find(session.id):get('SELECT * FROM users WHERE normalized=?',normalized)
   const valid=p=>{
     const size=Array.from(p).length
     return size>=passwordMin&&size<=passwordMax
   }
   if((type==='register'&&!valid(password))||(newPassword!==undefined&&!valid(newPassword)))throw invalid()
   if(password!==undefined&&!valid(password))wrong(key,rejected())
   if(type==='register'&&!validCode(body.invite))wrong(key,unavailable())
   if(hashing>=maxConcurrent)throw busy()
   hashing++
   try{
     if(type==='register')return register(username,normalized,await passwordHash(password),body.invite,token,key)
     if(type==='resetPassword'){
       if(!validCode(body.recovery)||!same(digest('recovery',body.recovery),snapshot?.recovery_hash??'0'.repeat(64)))wrong(key,rejected())
     }else{
       const proof=await passwordHash(password,snapshot?.password_hash)
       if(!same(proof,snapshot?.password_hash??'0'.repeat(proof.length)))wrong(key,rejected())
     }
     const replacement=newPassword===undefined?null:await passwordHash(newPassword)
     // No work that can yield inside the transaction. Recheck identity,
     // session, password version and recovery snapshot after every await.
     return transaction(()=>{
       checkLimit(key)
       if(session&&verify(token,page).id!==session.id)throw missing()
       const row=snapshot&&find(snapshot.id)
       if(!row||control&&!control.enabled(row.id)||row.credential_version!==snapshot.credential_version||
         !same(row.recovery_hash,snapshot.recovery_hash))throw rejected()
       clear(key)
       if(type==='login')return issue(row,token)
       if(type==='deleteAccount'){
         try{
           if(typeof removeOwner!=='function'||removeOwner(row.id)?.then)throw failure()
         }catch(e){
           if(e?.status===409)throw new AuthError(409,'还有推演正在进行，请稍后再注销。')
           throw failure()
         }
         run('DELETE FROM auth_sessions WHERE user_id=?',row.id)
         control?.remove(row.id)
         run('DELETE FROM users WHERE id=?',row.id)
         return out()
       }
       const result=type==='rotateRecovery'?{data:{ok:true}}:out()
       if(type==='rotateRecovery'||type==='resetPassword'){
         result.data.recovery=random(16)
         run('UPDATE users SET recovery_hash=? WHERE id=?',digest('recovery',result.data.recovery),row.id)
       }
       if(replacement){
         run('UPDATE users SET password_hash=? WHERE id=?',replacement,row.id)
         revoke(row.id)
       }
       return result
     })
   }finally{hashing--}
 }
 async function auth(body,context={}){
   try{return await perform(body,context)}catch(e){throw safe(e)}
 }
 return {invite,auth,verify,requireUser}
}

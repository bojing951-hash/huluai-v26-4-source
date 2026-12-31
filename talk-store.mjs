// V24 uses its own file. No imports from the simulation or state tables.
import {DatabaseSync} from 'node:sqlite'
import {randomUUID,createHash} from 'node:crypto'
import {basename,join} from 'node:path'
import {createControl,betaControl,verifyControl} from './beta-control.mjs'
import {beginRecovery,createRecovery,commitRecovery,verifyRecovery} from './beta-recovery.mjs'
import {fileURLToPath} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {profile,validateProfile,SetupError} from './cloud-config.mjs'
import {hasAccountTransport} from './cloud-chat.mjs'
import {chmodSync,existsSync,openSync,readSync,closeSync} from 'node:fs'
import {accounts,createAccounts} from './account-store.mjs'
import {worldStore,upgradeWorlds,verifyWorlds} from './world-store.mjs'

export const fingerprint=value=>createHash('sha256').update(value).digest('hex')
export class TalkFault extends Error {}
export const fault=(status,message)=>Object.assign(new TalkFault(message),{status})
const clash=()=>{throw fault(409,'对话已更新，请刷新后再发送。')}
// One entry per execution, including retries of the same receipt. Only
// timings and a fixed stage name can leave the process.
const live=new Map()
function progress(job){
 const active=live.get(job.lease)
 if(!active||active.owner!==job.owner||active.world!==job.world||active.ticket!==job.ticket||!active.phase)return
 const now=Date.now()
 return {phase:active.phase,elapsedMs:Math.max(0,now-active.started),
   quietMs:active.output==null?null:Math.max(0,now-active.output)}
}
function advance(job,kind){
 const active=live.get(job.lease)
 active.phase=kind
 active.output=null
 return {activity:()=>{active.output=Date.now()},timing:()=>progress(job)}
}
function running(job){
 if(job.pid===process.pid)return live.has(job.lease)
 try{process.kill(job.pid,0);return true}catch(e){return e.code!=='ESRCH'}
}
// Opening an unrelated WAL database can itself create sidecars. Refuse
// account/anonymous mix-ups before SQLite opens it, then check again in SQL.
export function checkAccountFile(path,expected){
 if(path===':memory:'||!existsSync(path))return
 const fd=openSync(path,'r')
 try{
   const bytes=Buffer.alloc(4)
   const id=readSync(fd,bytes,0,4,68)===4?bytes.readUInt32BE(0):0
   if((expected!==undefined||[0x514a0026,0x514a0126,0x514a0264,0x514a0364].includes(id))&&id!==expected)
     throw Error('账号数据库与当前入口不匹配')
 }finally{closeSync(fd)}
}
export function talkStore(path,cloud,newModes=true,newGuideRevision,accountMode){
 if(typeof path!=='string'||/^(?:game|verification|v23-check|v23-probes|strategy-fixture)\.sqlite$/.test(basename(path)))throw Error('V24 需要独立数据库')
 const fresh=!existsSync(path)
 const kind=accountMode?.kind===undefined?'controlled':accountMode.kind
 const trial=!!accountMode&&kind==='liveTrial'
 const beta=accountMode?.beta
 const application=beta?(kind==='betaLive'?0x514a0364:0x514a0264):
   accountMode?(trial?0x514a0126:0x514a0026):cloud?0x514a0025:0x514a0024
 const schema=accountMode?263:24
 const now=accountMode?.now??Date.now
 if(accountMode){
   const expected=beta?
     path===join(beta.dataDir,'beta.sqlite')&&cloud?.batch===beta.policy.batch&&cloud.limit===beta.policy.limit&&
     (beta.policy.mode==='live'?kind==='betaLive'&&cloud.source==='deepseek'&&!accountMode.moderate:
      beta.policy.mode==='controlled'&&kind==='betaControlled'&&cloud.source==='controlled'):trial?
     process.argv[1]===fileURLToPath(new URL('./tools/v26-3-trial.mjs',import.meta.url))&&
     path===fileURLToPath(new URL('./.data/v26-3-trial/trial.sqlite',import.meta.url))&&
     cloud?.source==='deepseek'&&cloud.batch==='v263-personal-01':
     kind==='controlled'&&cloud?.source==='controlled'&&cloud.batch==='v26-synthetic'
   if(!expected||accountMode.create!==fresh||newModes!==true||newGuideRevision!=='25.10'||
     !hasAccountTransport(cloud,kind)||!isDeepStrictEqual(cloud.initial,profile('deepseek')))
     throw Error('账号模式需要匹配的独立库、批次和模型通道')
 }
 const unavailable=()=>{throw fault(404,'该世界或发送记录不可用。')}
 let auth,syncStore,cleanup,control
 if(cloud)validateProfile(cloud.initial)
 checkAccountFile(path,accountMode?application:undefined)
 const db=new DatabaseSync(path)
 const stmt=sql=>db.prepare(sql)
 const get=(sql,...args)=>stmt(sql).get(...args)
 const run=(sql,...args)=>stmt(sql).run(...args)
 try{
   const id=get('PRAGMA application_id').application_id
   const version=get('PRAGMA user_version').user_version
   const upgrade=accountMode&&!trial&&!beta&&id===application&&[260,261].includes(version)
   if(!upgrade&&(id!==application||version!==schema)){
     if(accountMode&&!fresh)throw Error('不是有效的 V26 账号库')
     if(id||version||get("SELECT name FROM sqlite_master WHERE type='table'"))throw Error('V24 数据库版本不匹配')
     if(fresh&&path!==':memory:')chmodSync(path,0o600)
     db.exec(`BEGIN IMMEDIATE;
       PRAGMA application_id=${application};
       PRAGMA user_version=${schema};
       CREATE TABLE sessions(world TEXT PRIMARY KEY, owner TEXT NOT NULL, version INTEGER NOT NULL,
         rev INTEGER NOT NULL, manual TEXT, checksum TEXT, updated INTEGER NOT NULL);
       CREATE INDEX latest ON sessions(owner,updated DESC);
       CREATE TABLE messages(world TEXT, turn INTEGER, ticket TEXT, player TEXT NOT NULL, reply TEXT NOT NULL,
         PRIMARY KEY(world,turn), UNIQUE(world,ticket));
       CREATE TABLE requests(owner TEXT, ticket TEXT, world TEXT, base INTEGER, input TEXT, state TEXT,
         lease TEXT, pid INTEGER, PRIMARY KEY(owner,ticket));
       CREATE UNIQUE INDEX one_writer ON requests(owner) WHERE state='busy';
       CREATE TABLE memories(world TEXT, start INTEGER, cutoff INTEGER, edition INTEGER, body TEXT, checksum TEXT,
         PRIMARY KEY(world,cutoff));
       CREATE TABLE calls(id TEXT PRIMARY KEY, world TEXT, doc TEXT NOT NULL);
       ${cloud?`CREATE TABLE profiles(world TEXT PRIMARY KEY, doc TEXT NOT NULL, checksum TEXT NOT NULL);
       CREATE TABLE batches(batch TEXT PRIMARY KEY, source TEXT NOT NULL, cap INTEGER NOT NULL);
       CREATE TABLE dispatch(id TEXT PRIMARY KEY, batch TEXT NOT NULL, lease TEXT NOT NULL, visible_ms INTEGER);
       CREATE INDEX batch_dispatch ON dispatch(batch);
       CREATE INDEX lease_dispatch ON dispatch(lease);`:''}
       `)
     if(accountMode){
       createAccounts(db)
       modeTables()
       run('INSERT INTO batches VALUES(?,?,?)',cloud.batch,cloud.source,cloud.limit)
       upgradeWorlds(db,0)
       if(beta){
         createControl(db,beta.policy)
         createRecovery(db,beta)
       }
     }
     if(beta)commitRecovery(db,beta,true)
     else db.exec('COMMIT')
   }
   if(accountMode){
     for(const name of ['users','invites','auth_sessions','auth_limits','sessions','messages','requests','calls',
       'memories','profiles','world_modes','world_guide_versions','batches','dispatch']){
       if(!get("SELECT 1 FROM sqlite_master WHERE name=? AND type='table'",name))throw Error('V26 账号库不完整')
     }
     const batch=get('SELECT source,cap FROM batches WHERE batch=?',cloud.batch)
     if(!batch||batch.source!==cloud.source||batch.cap!==cloud.limit||get('PRAGMA quick_check').quick_check!=='ok'||
       get('SELECT count(*) n FROM batches').n!==1||get('SELECT 1 FROM dispatch WHERE batch IS NOT ?',cloud.batch)||
       get('SELECT count(*) n FROM dispatch').n>cloud.limit)
       throw Error('账号库或批次校验失败')
     if(upgrade)transaction(()=>upgradeWorlds(db,version))
     else verifyWorlds(db)
     if(beta){
       verifyControl(db,beta.policy)
       verifyRecovery(db,beta)
       control=betaControl({db,now,config:beta.policy,transaction,fault})
     }
     auth=accounts({...accountMode,db,transaction,removeOwner,control})
     syncStore=worldStore({db,now,transaction,erase,expire,fault,unavailable,fingerprint,control})
   }
   db.exec('PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL')
   if(beta)db.exec('PRAGMA synchronous=FULL')
   if(syncStore){
     // Only the exclusive beta process may recover interrupted leases.
     if(beta)transaction(()=>{
       for(const job of stmt("SELECT owner,lease FROM requests WHERE state='busy'").all())markFailed(job)
     })
     syncStore.purge()
     cleanup=setInterval(()=>{
       try{syncStore.purge()}catch{console.error('V26 回收站清理未完成，将在下个周期重试。')}
     },60000).unref()
   }
   if(cloud&&!accountMode)transaction(()=>{
     modeTables()
     run('INSERT OR IGNORE INTO batches VALUES(?,?,?)',cloud.batch,cloud.source,cloud.limit)
     const info=get('SELECT source,cap FROM batches WHERE batch=?',cloud.batch)
     if(info.source!==cloud.source||info.cap!==cloud.limit)throw new SetupError('该批次的来源或请求上限与首次启动不一致。')
   })
 }catch(e){db.close();throw e}
 function modeTables(){
   db.exec("CREATE TABLE IF NOT EXISTS world_modes(world TEXT PRIMARY KEY, world_mode TEXT NOT NULL CHECK(world_mode IN ('explore','create')))")
   db.exec("CREATE TABLE IF NOT EXISTS world_guide_versions(world TEXT PRIMARY KEY, guide_version TEXT NOT NULL CHECK(guide_version='25.10'))")
 }
 // These operations run inside the caller's write transaction. Dispatch
 // reservations survive erasure, but can no longer identify the world.
 function erase(world){eraseWorld(db,world)}
 function removeOwner(owner){
   if(expire(owner))throw fault(409,'推演尚未完成，请稍后再注销。')
   for(const {world} of stmt('SELECT world FROM sessions WHERE owner=?').all(owner))erase(world)
   run('DELETE FROM closed_begins WHERE owner=?',owner)
   run('DELETE FROM account_sync WHERE owner=?',owner)
 }
 function transaction(fn){
   db.exec('BEGIN IMMEDIATE')
   try{
     if(beta)beginRecovery(db,beta)
     const value=fn()
     if(beta)commitRecovery(db,beta)
     else db.exec('COMMIT')
     return value
   }
   catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e}
 }
 function session(owner,world){
   if(syncStore){
     const row=get('SELECT s.*,m.restore_rev FROM sessions s JOIN world_meta m USING(world) '+
       'WHERE s.owner=? AND s.version=24 AND m.deleted_at IS NULL '+
       (world?'AND s.world=?':'AND s.rev>0 ORDER BY s.updated DESC,s.rowid DESC LIMIT 1'),owner,...world?[world]:[])
     if(world&&!row)unavailable()
     return row
   }
   const s=world?get('SELECT * FROM sessions WHERE world=? AND owner=?',world,owner):
     get('SELECT * FROM sessions WHERE owner=? AND version=24 ORDER BY updated DESC,rowid DESC LIMIT 1',owner)
   if((world&&!s)||(s&&s.version!==24))accountMode?unavailable():clash()
   return s
 }
 // Only call with a session selected for the authenticated owner. No row
 // means a pre-mode receipt. A corrupt value must never select a default.
 function modeOf(s){
   const row=get('SELECT world_mode FROM world_modes WHERE world=?',s.world)
   if(!row)return
   if(!['explore','create'].includes(row.world_mode))throw fault(503,'无法核对开局模式，请检查本机存档。')
   return row.world_mode
 }
 function revisionOf(s){
   const row=get('SELECT guide_version FROM world_guide_versions WHERE world=?',s.world)
   if(!row&&!accountMode)return
   if(row?.guide_version!=='25.10'||!modeOf(s))throw fault(503,'无法核对本局版本，请检查本机存档。')
   return row.guide_version
 }
 function expire(owner){
   const job=get("SELECT * FROM requests WHERE owner=? AND state='busy'",owner)
   if(job&&!running(job))markFailed(job)
   else return job
 }
 function markFailed(s){
   const update=()=>{
     if(run("UPDATE requests SET state='failed' WHERE lease=? AND state='busy'",s.lease).changes)syncStore?.tick(s.owner)
   }
   if(syncStore&&!db.isTransaction)transaction(update)
   else update()
 }
 function history(s,from=1,to=s.rev){
   const rows=stmt('SELECT turn,player,reply FROM messages WHERE world=? AND turn BETWEEN ? AND ? ORDER BY turn').all(s.world,from,to)
   if(rows.length!==to-from+1)throw fault(503,'对话记录不完整，已停止续写。')
   return rows
 }
 function worlds(owner){
   auth?.requireUser(owner)
   if(syncStore)return syncStore.list(owner)
   const rows=stmt(`SELECT s.world AS id,s.rev,s.updated,substr(m.player,1,64) AS prefix
     FROM sessions s LEFT JOIN messages m ON m.world=s.world AND m.turn=1
     WHERE s.owner=? AND s.version=24 AND (s.rev>0 OR EXISTS(
       SELECT 1 FROM requests r WHERE r.world=s.world AND r.owner=s.owner AND r.state!='done'))
     ORDER BY s.updated DESC,s.rowid DESC`).all(owner)
   return {items:rows.map(({id,rev,updated,prefix})=>({
     id,rev,updated,label:rev?Array.from((prefix||'').trim().replace(/\s+/g,' ')).slice(0,14).join('')||'未命名世界':'开局未完成'
   }))}
 }
 function view(owner,world,ticket,{sync,after,restore}={}){
   auth?.requireUser(owner)
   const checkFailure=sync&&restore&&world&&ticket
   // Resolve a receipt before selecting a session. Another tab may have
   // advanced a different world since this request was submitted.
   if(ticket){
     const prior=get('SELECT world FROM requests WHERE owner=? AND ticket=?',owner,ticket)
     if(!prior||world&&prior.world!==world){
       if(accountMode)unavailable()
       throw fault(409,'未能核对这次发送，请确认世界和最新进度。')
     }
     world=prior.world
   }
   expire(owner)
   const s=session(owner,world)
   if(!s)return {simVersion:24,rev:0,turns:[],...syncStore&&{seq:syncStore.seq(owner)}}
   const delta=after!==undefined
   if(delta&&after>s.rev)clash()
   const next=get(`SELECT ticket,input,state,lease FROM requests WHERE owner=? AND world=? AND base=? AND state!='done'
     ORDER BY (state='busy') DESC,(ticket=?) DESC,rowid DESC LIMIT 1`,owner,s.world,s.rev,ticket??null)
   if(next){
     if(cloud&&!s.rev){
       const mode=modeOf(s)
       if(mode)next.worldMode=mode
     }
     if(next.state==='busy'){
       if(sync)Object.assign(next,progress({...next,owner,world:s.world}))
       if(delta&&next.ticket===ticket)delete next.input
     }
     delete next.lease
   }
   // A previous failure and a pending message at the current revision
   // are independent. Only the original, explicitly addressed restore
   // may receive the old draft. Never infer success from a newer revision.
   const receipt=ticket&&get('SELECT state,base,input FROM requests WHERE owner=? AND world=? AND ticket=?',owner,s.world,ticket)
   const superseded=checkFailure&&receipt?.state==='failed'&&receipt.base>=1&&receipt.base<s.rev
     ?{ticket,base:receipt.base,...!delta&&{input:receipt.input}}:undefined
   const turns=after===s.rev?[]:history(s,(after??0)+1,s.rev)
   return {simVersion:24,id:s.world,rev:s.rev,turns,...syncStore?.detail(owner,s.world),...delta&&{mode:'delta',fromRev:after},
     ...next&&{pending:next},...receipt?.state==='done'&&{saved:true},...superseded&&{superseded}}
 }
 function claim(owner,b,input,login,source,preflight=false){
   const {ticket,id}=b,base=b.type==='begin'?0:b.rev
   const lease=randomUUID()
   const job=transaction(()=>{
     if(auth&&auth.verify(login?.token,login?.page).id!==owner)unavailable()
     const busy=expire(owner)
     const prior=get('SELECT * FROM requests WHERE owner=? AND ticket=?',owner,ticket)
     if(accountMode){
       syncStore.checkTicket(owner,ticket)
       if(!prior&&get('SELECT 1 FROM requests WHERE ticket=? AND owner!=?',ticket,owner))unavailable()
       // A begin carrying a recovery counter must be an existing receipt.
       // An untouched original begin can be retried only at counter zero.
       if(!base&&!prior&&Object.hasOwn(b,'restore_rev'))unavailable()
       if(prior&&base&&prior.world!==id)session(owner,prior.world)
       const target=base?session(owner,id):prior&&session(owner,prior.world)
       if(target&&target.restore_rev!==(b.restore_rev??0))clash()
     }
     let worldMode
     if(prior){
       if(cloud&&!base){
         worldMode=modeOf(session(owner,prior.world))
         if(worldMode?(b.worldMode??'explore')!==worldMode:Object.hasOwn(b,'worldMode'))clash()
       }
       const original=prior.input??get('SELECT player FROM messages WHERE world=? AND ticket=?',prior.world,ticket)?.player
       if(original!==input||prior.base!==base||base&&prior.world!==id)clash()
       if(prior.state==='done')return {done:true,world:prior.world}
     }
     if(busy)throw fault(409,'上一条消息仍在处理，请稍候。')
     let s=session(owner,prior?.world||(base?id:undefined))
     if(!base&&!prior){
       if(b.id===null&&s?.rev)clash()
       if(cloud&&!newModes&&Object.hasOwn(b,'worldMode'))clash()
       if(preflight)return
       control?.claim(owner,{opening:true,source})
       const world=randomUUID()
       run('INSERT INTO sessions VALUES(?,?,24,0,NULL,NULL,?)',world,owner,now())
       syncStore?.create(owner,world)
       if(cloud){
         const doc=JSON.stringify(validateProfile(cloud.initial))
         run('INSERT INTO profiles VALUES(?,?,?)',world,doc,fingerprint(world+doc))
         if(newModes){
           worldMode=b.worldMode??'explore'
           run('INSERT INTO world_modes VALUES(?,?)',world,worldMode)
           if(newGuideRevision)run('INSERT INTO world_guide_versions VALUES(?,?)',world,newGuideRevision)
         }
       }
       s=session(owner,world)
     }
     if(!s||s.rev!==base||accountMode&&s.restore_rev!==(b.restore_rev??0))clash()
     if(preflight)return
     if(base||prior)control?.claim(owner,{opening:!base&&s.manual===null,source})
     // A new chat ticket has no mode. Look up its world after owner validation.
     if(cloud)s.guideRevision=revisionOf(s)
     if(prior)run("UPDATE requests SET state='busy',lease=?,pid=? WHERE owner=? AND ticket=?",lease,process.pid,owner,ticket)
     else run("INSERT INTO requests VALUES(?,?,?,?,?,'busy',?,?)",owner,ticket,s.world,base,input,lease,process.pid)
     syncStore?.tick(owner)
     return {...s,ticket,input,lease,retry:!!prior,...worldMode&&{worldMode}}
   })
   if(job&&!job.done)live.set(lease,{owner,world:job.world,ticket,started:Date.now()})
   return job
 }
 function current(s){
   const saved=session(s.owner,s.world)
   if(!get("SELECT 1 FROM requests WHERE world=? AND state='busy' AND lease=?",s.world,s.lease)||
     saved.rev!==s.rev||saved.restore_rev!==s.restore_rev||saved.manual!==s.manual||saved.checksum!==s.checksum)clash()
 }
 function verifyManual(s){
   if(s.manual===null&&s.checksum===null&&!s.rev){
     // An opening attempt also proves that a checkpoint existed, even if
     // both columns have since been lost. A failed first step is retryable.
     if(!s.retry||!get(`SELECT 1 FROM calls WHERE world=? AND json_valid(doc)
       AND (doc->>'kind'='open' OR (doc->>'kind'='director' AND doc->>'status'='ok')) LIMIT 1`,s.world))return
   }else if(typeof s.manual==='string'&&s.manual.trim()&&fingerprint(s.manual)===s.checksum)return
   throw Object.assign(fault(503,'世界设定不完整或已损坏，无法核对，已停止生成。请检查本机备份。'),{reason:'integrity'})
 }
 function checkpoint(s,manual){
   const checksum=fingerprint(manual)
   transaction(()=>{
     current(s)
     if(run('UPDATE sessions SET manual=?,checksum=? WHERE world=? AND manual IS NULL',manual,checksum,s.world).changes!==1)clash()
   })
   s.manual=manual
   s.checksum=checksum
 }
 function commit(s,reply){
   transaction(()=>{
     current(s)
     control?.commit(s.owner,!s.rev)
     run('INSERT INTO messages VALUES(?,?,?,?,?)',s.world,s.rev+1,s.ticket,s.input,reply)
     run("UPDATE requests SET state='done',input=NULL WHERE lease=?",s.lease)
     const updated=syncStore?Math.max(now(),1+(get('SELECT max(updated) ts FROM sessions WHERE owner=? AND rev>0',s.owner).ts??-1)):now()
     run('UPDATE sessions SET rev=rev+1,updated=? WHERE world=?',updated,s.world)
     syncStore?.tick(s.owner)
   })
 }
 function release(s){
   live.delete(s.lease)
   markFailed(s)
 }
 function memory(s,validate){
   const rows=stmt('SELECT * FROM memories WHERE world=? AND cutoff<=? ORDER BY cutoff DESC').iterate(s.world,s.rev)
   for(const row of rows){
     try{
       if(![1,2].includes(row.edition)||row.start<1||row.start>row.cutoff||fingerprint(JSON.stringify([s.world,row.start,row.cutoff,row.edition,row.body]))!==row.checksum)continue
       return {cutoff:row.cutoff,...validate(JSON.parse(row.body),row.cutoff,row.edition)}
     }catch{} // Corrupt snapshot. The full transcript remains authoritative.
   }
   return null
 }
 function remember(s,start,cutoff,data){
   const body=JSON.stringify(data)
   const edition=2
   const hash=fingerprint(JSON.stringify([s.world,start,cutoff,edition,body]))
   transaction(()=>{
     current(s)
     if(start<1||start>cutoff||cutoff>s.rev)clash()
     run('INSERT OR REPLACE INTO memories VALUES(?,?,?,?,?,?)',s.world,start,cutoff,edition,body,hash)
   })
 }
 function metric(s,m){
   if(beta&&m.dispatched&&!db.isTransaction)return transaction(()=>metric(s,m))
   run('INSERT INTO calls VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET doc=excluded.doc',m.id,s.world,JSON.stringify(m))
 }
 function configuration(s){
   current(s)
   const row=get('SELECT doc,checksum FROM profiles WHERE world=?',s.world)
   try{
     if(row&&row.checksum===fingerprint(s.world+row.doc))return validateProfile(JSON.parse(row.doc))
   }catch{}
   throw Object.assign(fault(503,'本局的模型配置缺失或不兼容，已保留原记录，无法继续生成。'),{reason:'profile'})
 }
 function reserve(s,m){
   transaction(()=>{
     current(s)
     const {batch,limit}=cloud
     if(get('SELECT 1 FROM dispatch WHERE id=?',m.id))clash()
     if(get('SELECT count(*) n FROM dispatch WHERE batch=?',batch).n>=limit)
       throw Object.assign(fault(429,'本批请求已达上限，进度已保留。仍可阅读已有对话。'),{reason:'limit'})
     control?.reserve(s.owner,m)
     run('INSERT INTO dispatch(id,batch,lease) VALUES(?,?,?)',m.id,batch,s.lease)
     metric(s,{...m,dispatched:true})
   })
   m.dispatched=true
 }
 // Only a committed attempt from this identity can record its first
 // visible frame. Never attribute an old receipt to its later replay.
 function visible(owner,id,ticket,ms){
   if(auth){
     auth.requireUser(owner)
     session(owner,id)
     if(!get("SELECT 1 FROM requests WHERE owner=? AND world=? AND ticket=? AND state='done'",owner,id,ticket))unavailable()
   }
   if(!cloud||!Number.isSafeInteger(ms)||ms<0||ms>86400000){
     if(auth)throw fault(400,'耗时无效。')
     return
   }
   run(`UPDATE dispatch SET visible_ms=? WHERE visible_ms IS NULL AND lease IN
     (SELECT lease FROM requests WHERE owner=? AND world=? AND ticket=? AND state='done')
     AND id IN (SELECT id FROM calls WHERE world=? AND doc->>'kind' IN ('open','chat') AND doc->>'status'='ok')`,
     ms,owner,id,ticket,id)
 }
 function manage(owner,body){
   auth.requireUser(owner)
   if(body.type==='syncHead')return syncStore.head(owner,body.id)
   if(body.type==='trashList')return syncStore.list(owner,true)
   return syncStore.edit(owner,body)
 }
 return {claim,advance,verifyManual,checkpoint,commit,release,view,worlds,history,memory,remember,metric,configuration,
   reserve,visible,auth,control,manage,purge:syncStore?.purge,close:()=>{clearInterval(cleanup);db.close()}}
}

export function eraseWorld(db,world){
 const stmt=sql=>db.prepare(sql)
 const run=(sql,...args)=>stmt(sql).run(...args)
 const keep=['id','kind','status','dispatched','source','batch','group','model','returnedModel','started',
   'firstMs','ms','input','inputEstimate','output','cached','priceDate','estimateCny','minCny','maxCny','apiFeeCny']
 for(const {id,doc} of stmt('SELECT id,doc FROM calls WHERE world=?').all(world)){
   const m=JSON.parse(doc)
   const billing=Object.fromEntries(keep.filter(k=>Object.hasOwn(m,k)).map(k=>[k,m[k]]))
   run("UPDATE calls SET world='',doc=? WHERE id=?",JSON.stringify(billing),id)
 }
 for(const table of ['messages','requests','memories','profiles','world_modes','world_guide_versions','world_meta','sessions'])
   run('DELETE FROM '+table+' WHERE world=?',world)
}

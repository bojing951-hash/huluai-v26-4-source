// V26.4 only. The database owner validates the application id, files and
// recovery ledger. Account writes, claims, reservations and commits use the
// caller's BEGIN IMMEDIATE. Never await the network while holding this lock.
import {createHash,randomBytes} from 'node:crypto'
import {price,priceDate,pointBalance} from './cloud-cost.mjs'
import {groupedUsage} from './v25-report.mjs'

const minute=60000,day=1440*minute
const number=()=>randomBytes(12).toString('hex')
const digest=(domain,value)=>createHash('sha256').update(domain+'\0').update(value).digest('hex')
const policy=config=>JSON.stringify(config,Object.keys(config).sort())
const schema={
 beta_state:'id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL CHECK(version=1),config TEXT NOT NULL,'+
   'registered INTEGER NOT NULL CHECK(registered>=0),erased_used INTEGER NOT NULL CHECK(erased_used>=0),'+
   'paused INTEGER NOT NULL CHECK(paused IN (0,1)),registration INTEGER NOT NULL CHECK(registration IN (0,1)),'+
   'isolated INTEGER NOT NULL CHECK(isolated IN (0,1))',
 beta_members:'owner TEXT PRIMARY KEY NOT NULL REFERENCES users(id),id TEXT NOT NULL UNIQUE,'+
   'used INTEGER NOT NULL CHECK(used>=0),disabled INTEGER NOT NULL CHECK(disabled IN (0,1)),'+
   "agreement TEXT NOT NULL CHECK(agreement='beta-1')",
 beta_charges:'charge TEXT PRIMARY KEY NOT NULL,member TEXT NOT NULL REFERENCES beta_members(id)',
 beta_events:'id INTEGER PRIMARY KEY,member TEXT NOT NULL,at INTEGER NOT NULL,opening INTEGER NOT NULL CHECK(opening IN (0,1))',
 beta_invites:'id TEXT PRIMARY KEY NOT NULL,digest TEXT UNIQUE NOT NULL',
 beta_feedback:"id TEXT PRIMARY KEY NOT NULL,at INTEGER NOT NULL,category TEXT NOT NULL CHECK(category IN ('content','privacy','other'))",
 beta_audit:'id INTEGER PRIMARY KEY,at INTEGER NOT NULL,action TEXT NOT NULL,target TEXT,ok INTEGER NOT NULL CHECK(ok IN (0,1))'
}
const ddl=table=>'CREATE TABLE '+table+'('+schema[table]+')'
export function createControl(db,config){
 for(const table of Object.keys(schema))db.exec(ddl(table))
 db.prepare('INSERT INTO beta_state VALUES(1,1,?,0,0,0,?,0)').run(policy(config),Number(config.mode==='controlled'))
}
export function verifyControl(db,config){
 const get=(sql,...args)=>db.prepare(sql).get(...args)
 const invalid=()=>{throw Error('内测控制记录与批次不符，不能开放。')}
 for(const table of Object.keys(schema))
   if(get("SELECT sql FROM sqlite_master WHERE type='table' AND name=?",table)?.sql!==ddl(table))invalid()
 const state=get('SELECT * FROM beta_state WHERE id=1 AND version=1')
 const totals=get('SELECT count(*) n,coalesce(sum(used),0) used FROM beta_members')
 const sent=get('SELECT count(*) n FROM dispatch').n
 if(!state||state.isolated||state.config!==policy(config)||state.registered>config.seats||
   state.registered!==get('SELECT count(*) n FROM invites WHERE used_at IS NOT NULL').n||
   state.registered<totals.n||get('SELECT count(*) n FROM users').n!==totals.n||
   totals.used+state.erased_used!==sent||sent>config.limit||
   get('SELECT 1 FROM beta_members m WHERE used>? OR used<>(SELECT count(*) FROM beta_charges WHERE member=m.id) '+
     'OR NOT EXISTS(SELECT 1 FROM users WHERE users.id=m.owner)',config.personal)||
   get('SELECT 1 FROM beta_charges z LEFT JOIN dispatch d ON d.id=z.charge LEFT JOIN beta_members m ON m.id=z.member '+
     'WHERE d.id IS NULL OR m.id IS NULL')||
   get('SELECT 1 FROM dispatch d LEFT JOIN calls c USING(id) LEFT JOIN sessions s ON s.world=c.world '+
     'LEFT JOIN beta_charges z ON z.charge=d.id LEFT JOIN beta_members m ON m.id=z.member '+
     "WHERE d.batch IS NOT ? OR c.id IS NULL OR (c.world<>'' AND (m.owner IS NULL OR m.owner IS NOT s.owner)) OR "+
     "c.doc->>'dispatched' IS NOT 1 OR c.doc->>'id' IS NOT d.id OR c.doc->>'batch' IS NOT d.batch",config.batch)||
   get('SELECT 1 FROM invites i LEFT JOIN beta_invites b ON b.digest=i.invite_hash WHERE b.id IS NULL OR i.expires_at>?',config.end))invalid()
}

// First play ends at the first gap >=30 min. D+1 uses China calendar days,
// not 24-hour buckets. Wait until D+2 before reporting a D+1 outcome.
function activity(db,now){
 const localDay=ms=>Math.floor((ms+480*minute)/day)
 const players=new Map()
 let rounds=0
 for(const {member,opening,at} of db.prepare('SELECT member,opening,at FROM beta_events ORDER BY id').iterate()){
   rounds++
   const p=players.get(member)??{opened:false,firstDay:localDay(at),last:at,first:0,closed:false,returned:false}
   if(opening)p.opened=true
   if(at-p.last>=30*minute)p.closed=true
   if(!p.closed)p.first++
   if(localDay(at)===p.firstDay+1)p.returned=true
   p.last=at
   players.set(member,p)
 }
 const rows=Array.from(players.values()).filter(p=>p.opened)
 const eligible=rows.filter(p=>p.firstDay+1<localDay(now))
 const first=rows.filter(p=>p.closed||now-p.last>=30*minute).map(p=>p.first).sort((a,b)=>a-b)
 const mid=Math.floor(first.length/2)
 return {rounds,opened:rows.length,firstPlayRounds:first,firstPlayPending:rows.length-first.length,
   firstPlayMedian:first.length?(first[mid]+first[Math.floor((first.length-1)/2)])/2:null,
   firstPlayRange:first.length?[first[0],first.at(-1)]:null,
   nextDay:eligible.filter(p=>p.returned).length,nextDayEligible:eligible.length}
}
function metering(db,config,rounds,members){
 const synthetic=config.mode==='controlled'
 const bucket=()=>({requests:0,knownRangeCny:null,unknownCost:0})
 const total=bucket(),failureCost=bucket(),compressionCost=bucket(),erasedCost=bucket()
 const personal=new Map()
 for(const m of members){
   m.cost=bucket()
   personal.set(m.number,m.cost)
 }
 function add(target,p){
   target.requests++
   const low=p.estimateCny??p.minCny,high=p.estimateCny??p.maxCny
   if(!Number.isFinite(low)||!Number.isFinite(high)){target.unknownCost++;return}
   const range=target.knownRangeCny??={low:0,high:0}
   range.low+=low
   range.high+=high
 }
 // The legacy report remains version-locked. Reuse its field allowlists,
 // pass reservations only, and never serialize an individual call.
 const rows=db.prepare('SELECT doc,visible_ms,member FROM dispatch d JOIN calls USING(id) '+
   'LEFT JOIN beta_charges z ON z.charge=d.id').all()
 for(const {doc,member} of rows){
   const m=JSON.parse(doc),p=synthetic?price(m):m
   add(total,p)
   add(personal.get(member)??erasedCost,p)
   if(m.status==='failed')add(failureCost,p)
   if(m.kind==='compress')add(compressionCost,p)
 }
 const groups=groupedUsage(rows)
 const sum=k=>groups.reduce((n,g)=>n+g[k],0)
 const failed=sum('failed'),unfinished=sum('unfinished'),finished=failed+sum('ok')
 const {knownRangeCny:estimate,unknownCost:unknown}=total
 let amountWarning=null
 if(estimate&&config.amount!=null){
   if(estimate.high>=config.amount)amountWarning=true
   else if(!unknown)amountWarning=false
 }
 return {failed,unfinished,failureRate:finished?failed/finished:null,usagePending:sum('usagePending'),
   priceDate,synthetic,unknownCost:unknown,knownRangeCny:estimate,actualCny:null,failureCost,compressionCost,erasedCost,
   perRoundCny:rounds&&estimate&&!unknown?{low:estimate.low/rounds,high:estimate.high/rounds}:null,
   thresholdCny:config.amount,amountWarning,groups}
}

export function betaControl({db,now,config,transaction,fault}){
 const get=(sql,...args)=>db.prepare(sql).get(...args)
 const run=(sql,...args)=>db.prepare(sql).run(...args)
 const state=()=>get('SELECT * FROM beta_state WHERE id=1')
 const member=owner=>get('SELECT * FROM beta_members WHERE owner=?',owner)
 const enabled=owner=>member(owner)?.disabled===0&&!state().isolated
 const sent=()=>get('SELECT count(*) n FROM dispatch').n
 const within=t=>t>=config.start&&t<config.end
 function registration(t=now()){
   const s=state()
   return !!s.registration&&!s.isolated&&s.registered<config.seats&&within(t)
 }
 function registered(owner){
   run("INSERT INTO beta_members VALUES(?,?,0,0,'beta-1')",owner,number())
   run('UPDATE beta_state SET registered=registered+1')
 }
 function remove(owner){
   const m=member(owner)
   // Keep only the batch total and unlink even the public support number
   // from the historical, content-free session series.
   run('UPDATE beta_state SET erased_used=erased_used+?',m.used)
   run('UPDATE beta_events SET member=? WHERE member=?',number(),m.id)
   run('DELETE FROM beta_charges WHERE member=?',m.id)
   run('DELETE FROM beta_members WHERE owner=?',owner)
   run('DELETE FROM auth_limits WHERE key_hash IN (?,?)',digest('send',owner),digest('feedback',owner))
 }
 function readable(){
   if(now()>=config.end+config.retentionDays*day||state().isolated)
     throw fault(403,'存档阅读期已结束，可在账号设置中反馈或注销。')
 }
 function writable(){
   if(!within(now())||state().isolated)throw fault(403,'当前不在内测开放期，存档仅供阅读。')
 }
 function current(owner){
   const m=member(owner)
   if(!m||m.disabled||state().isolated)throw fault(401,'请重新登录。')
   return m
 }
 // The estimate is read-only. Never expose a platform counter or rely on an
 // earlier estimate to admit a claim or reserve a dispatch.
 function availability(m,required,paused){
   const t=now()
   if(t>=config.end)return 'ended'
   if(t<config.start)return 'early'
   if(paused)return 'paused'
   const remaining=config.personal-m.used,platform=config.limit-sent()
   if(platform<=0)return 'platform'
   if(remaining<=0)return 'personal'
   if(remaining<required||platform<required)return 'opening'
   return 'ready'
 }
 const full=()=>get("SELECT count(*) n FROM requests WHERE state='busy'").n>=config.concurrency
 function usage(owner,{id,ticket}={},source){
   const m=current(owner)
   let operation='begin'
   if(id){
     const s=get('SELECT s.rev,s.manual IS NOT NULL AS designed FROM sessions s JOIN world_meta w USING(world) '+
       'WHERE s.owner=? AND s.world=? AND w.deleted_at IS NULL',owner,id)
     if(!s||ticket&&!get("SELECT 1 FROM requests WHERE owner=? AND world=? AND ticket=? AND base=0 AND state='failed'",
       owner,id,ticket))throw fault(404,'未能核对当前世界。')
     if(s.rev)operation='chat'
     else if(s.designed)operation='open'
   }
   // A chat may require extra memory work. Only the actual context builder
   // knows how many summaries will be needed after receiving the draft.
   const required=operation==='begin'?2:1,paused=!!state().paused
   let status=availability(m,required,paused)
   if(status==='ready'){
     if(full()||get("SELECT 1 FROM requests WHERE owner=? AND state='busy'",owner))status='busy'
     else if(limited('send',owner,config.rate)||limited('sendSource',source??'local',config.rate*config.seats))status='rate'
   }
   // Audit counters remain dispatches. Points use this same atomic ledger.
   return {points:pointBalance(config.personal,m.used,required),number:m.id,
     limit:config.personal,used:m.used,remaining:config.personal-m.used,
     end:config.end,paused,operation,required,state:status}
 }
 function check(owner,required){
   const m=current(owner)
   const status=availability(m,required,state().paused)
   if(status==='ready')return m
   if(status==='ended'||status==='early')throw fault(403,'当前不在内测开放期，存档仅供阅读。')
   const message={
     paused:'已暂停生成，请稍后手动重试，仍可阅读已有进度。',
     platform:'平台额度已耗尽，仍可阅读已有进度。',
     personal:'葫芦积分已用完，仍可阅读已有进度。',
     opening:'新开局需要 '+pointBalance(config.personal,m.used,2).required+' 积分，当前可用额度不足。'
   }[status]
   throw Object.assign(fault(429,message),{reason:'limit'})
 }
 function limited(domain,value,limit){
   return !!get('SELECT 1 FROM auth_limits WHERE key_hash=? AND until_ms>? AND hits>=?',digest(domain,value),now(),limit)
 }
 function gate(domain,value,limit){
   const key=digest(domain,value),t=now()
   run('DELETE FROM auth_limits WHERE until_ms<=?',t)
   const hits=get('SELECT hits FROM auth_limits WHERE key_hash=?',key)?.hits??0
   if(hits>=limit)throw fault(429,'操作过于频繁，请稍后手动重试。')
   run('INSERT INTO auth_limits VALUES(?,1,?) ON CONFLICT(key_hash) DO UPDATE SET hits=hits+1',key,t+minute)
 }
 function claim(owner,{opening,source}){
   check(owner,opening?2:1)
   if(full())
     throw fault(429,'当前推演人数已满，输入已保留，请稍后手动重试。')
   gate('send',owner,config.rate)
   gate('sendSource',source??'local',config.rate*config.seats)
 }
 function reserve(owner,m){
   const account=check(owner,1)
   run('INSERT INTO beta_charges VALUES(?,?)',m.id,account.id)
   run('UPDATE beta_members SET used=used+1 WHERE owner=?',owner)
 }
 function commit(owner,opening){
   run('INSERT INTO beta_events(member,at,opening) VALUES(?,?,?)',member(owner).id,now(),Number(opening))
 }
 function feedback(owner,body){
   if(!body||Object.keys(body).length!==1||!['content','privacy','other'].includes(body.category))
     throw fault(400,'请选择反馈类别。')
   return transaction(()=>{
     current(owner)
     gate('feedback',owner,3)
     const id=number()
     run('INSERT INTO beta_feedback VALUES(?,?,?)',id,now(),body.category)
     return {number:id}
   })
 }
 function status(){
   const s=state(),used=sent(),stats=activity(db,now())
   const members=db.prepare('SELECT id AS number,used,? - used AS remaining,disabled FROM beta_members').all(config.personal)
   const meter=metering(db,config,stats.rounds,members)
   return {mode:config.mode,start:config.start,end:config.end,registered:s.registered,seats:config.seats,
     registration:registration(),paused:!!s.paused,isolated:!!s.isolated,limit:config.limit,used,
     remaining:config.limit-used,warning:used*5>=config.limit*4,erasedUsed:s.erased_used,
     members,openingRate:s.registered?stats.opened/s.registered:null,
     invitations:db.prepare('SELECT id AS number,expires_at AS expires FROM beta_invites JOIN invites ON invite_hash=digest '+
       'WHERE used_at IS NULL AND expires_at>?').all(now()),
     ...stats,...meter}
 }
 // Only an operator with access to the private configuration and store can
 // invoke this. Never echo arbitrary CLI input, even in rejected audit rows.
 function admin(action,target){
   if(action==='status')return transaction(status)
   if(action==='audit'||action==='feedback')return db.prepare(action==='audit'
     ?'SELECT at,action,target,ok FROM beta_audit ORDER BY id DESC'
     :'SELECT id AS number,at,category FROM beta_feedback ORDER BY rowid DESC').all()
   const targeted=['revoke','disable','enable'].includes(action)
   if(!targeted&&!['invite','open','close','pause','resume'].includes(action))throw fault(400,'管理命令无效。')
   const result=transaction(()=>{
     const t=now()
     function record(ok,id=null,data={}){
       run('INSERT INTO beta_audit(at,action,target,ok) VALUES(?,?,?,?)',t,action,id,Number(ok))
       return {ok,...data}
     }
     if(state().isolated||(targeted?typeof target!=='string'||!/^[a-f0-9]{24}$/.test(target):target!==undefined))return record(false)
     if(action==='invite'){
       if(!registration(t))return record(false)
       const code=randomBytes(16).toString('base64url'),id=number(),expires=Math.min(t+day,config.end)
       const hash=digest('invite',code)
       run('INSERT INTO invites VALUES(?,?,NULL)',hash,expires)
       run('INSERT INTO beta_invites VALUES(?,?)',id,hash)
       return record(true,id,{number:id,code,expires})
     }
     if(action==='revoke'){
       const row=get('SELECT digest FROM beta_invites WHERE id=?',target)
       if(!row)return record(false)
       const removed=run('DELETE FROM invites WHERE invite_hash=? AND used_at IS NULL',row.digest)
       if(removed.changes)run('DELETE FROM beta_invites WHERE id=?',target)
       return record(removed.changes===1,target)
     }
     if(targeted){
       const account=get('SELECT owner FROM beta_members WHERE id=?',target)
       if(!account)return record(false)
       const disabled=action==='disable'
       run('UPDATE beta_members SET disabled=? WHERE id=?',Number(disabled),target)
       if(disabled){
         run('UPDATE users SET credential_version=credential_version+1 WHERE id=?',account.owner)
         run('UPDATE auth_sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL',t,account.owner)
       }
       return record(true,target)
     }
     if(action==='open'||action==='close'){
       if(action==='open'&&(t>=config.end||state().registered>=config.seats))return record(false)
       run('UPDATE beta_state SET registration=?',Number(action==='open'))
     }else{
       if(action==='resume'&&t>=config.end)return record(false)
       run('UPDATE beta_state SET paused=?',Number(action==='pause'))
     }
     return record(true)
   })
   if(!result.ok)throw fault(409,'管理操作未生效，请核对批次、对象及状态。')
   return result
 }
 return {enabled,registration,registered,remove,readable,writable,claim,reserve,commit,usage,feedback,admin}
}

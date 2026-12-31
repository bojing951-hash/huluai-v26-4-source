// One process, one persistent local volume. No discovery of old stores.
import {createServer} from 'node:http'
import {once} from 'node:events'
import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {join,resolve} from 'node:path'
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,lstatSync,readdirSync} from 'node:fs'
import {randomBytes,randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {bindBetaMaterials} from '../meta.mjs'
import {library,webHandler} from '../server.mjs'
import {checkAccountFile,fault,fingerprint} from '../talk-store.mjs'
import {verifyWorlds} from '../world-store.mjs'
import {validateMemory} from '../talk-memory.mjs'
import {profile} from '../cloud-config.mjs'
import {cloudChat,ownerChannel,fitsOwnerBudget} from '../cloud-chat.mjs'
import {flash} from '../model-providers.mjs'
import {betaControl,verifyControl} from '../beta-control.mjs'
import {backupHealth,commitRecovery,privatePath,verifyRecovery} from '../beta-recovery.mjs'
export {privatePath as protectedPath}
const root=resolve(fileURLToPath(new URL('../',import.meta.url)))
const check=ok=>{if(!ok)throw Error('内测配置、权限、运行状态或库校验失败')}
const integer=(x,max,min=1)=>Number.isSafeInteger(x)&&x>=min&&x<=max
const keys=(o,names)=>o&&isDeepStrictEqual(Object.keys(o).sort(),names.split(' ').sort())
const absolute=p=>typeof p==='string'&&p!=='/'&&resolve(p)===p&&!/[\x00-\x1f]/.test(p)
const exists=file=>!!lstatSync(file,{throwIfNoEntry:false})
const id=c=>c.policy.mode==='live'?0x514a0364:0x514a0264
const database=c=>join(c.dataDir,'beta.sqlite')
const separate=(a,b)=>a!==b&&!a.startsWith(b+'/')&&!b.startsWith(a+'/')
export function loadConfig(file){
 check(absolute(file)&&privatePath(file).size<=8192)
 return validateConfig(JSON.parse(readFileSync(file,'utf8')),file)
}
export function validateConfig(c,file){
 check(keys(c,'policy origin local port dataDir proofDir backupDir backupKeyFile materialsDir keyFile'))
 const p=c.policy
 check(keys(p,'mode batch limit personal seats start end concurrency rate amount retentionDays'))
 const live=p.mode==='live'
 check((live||p.mode==='controlled')&&typeof p.batch==='string'&&
   (live?/^v264-owner-[a-z0-9_-]{1,44}$/:/^v264-test-[a-z0-9_-]{1,44}$/).test(p.batch))
 check(integer(p.seats,live?1:10)&&integer(p.limit,500)&&integer(p.personal,50)&&integer(p.concurrency,3)&&
   integer(p.start,8640000000000000,0)&&integer(p.end,8640000000000000)&&integer(p.end-p.start,7*86400000)&&
   integer(p.rate,100)&&integer(p.retentionDays,365)&&(p.amount===null||Number.isFinite(p.amount)&&p.amount>0))
 const site=new URL(c.origin)
 check(typeof c.local==='boolean'&&site.protocol==='https:'&&c.origin===site.origin&&
   /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(site.hostname)&&
   (!live&&c.port===0||integer(c.port,65535,1024)&&!(c.port>=4177&&c.port<=4183)&&c.port!==18672))
 check(live?!c.local&&!!c.keyFile&&fitsOwnerBudget(p,flash,1,1):c.keyFile===null)
 const paths=[c.dataDir,c.proofDir,c.backupDir,c.materialsDir,c.backupKeyFile,file,...live?[c.keyFile]:[]]
 check(paths.every(absolute))
 paths.forEach((a,i)=>check(absolute(a)&&(!live||separate(a,root))&&paths.slice(i+1).every(b=>separate(a,b))))
 Object.freeze(p)
 return Object.freeze(c)
}
export function preflight(config){
 check(process.versions.node.split('.')[0]==='24'&&typeof process.getuid==='function')
 privatePath(config.materialsDir,true)
 bindBetaMaterials(config.materialsDir,privatePath)
}
export function prepareControlled({policy={},now=Date.now,origin='https://beta.test',local=true}={}){
 const build=join(root,'.build')
 if(!exists(build))mkdirSync(build,{mode:0o700})
 privatePath(build,true)
 const dir=mkdtempSync(join(build,'beta-'))
 const sub=name=>{const path=join(dir,name);mkdirSync(path,{mode:0o700});return path}
 const start=policy.start??now()
 const config={origin,local,port:0,dataDir:sub('data'),proofDir:sub('proof'),backupDir:sub('archive'),
   backupKeyFile:join(sub('keys'),'backup.key'),materialsDir:join(root,'.data'),keyFile:null,
   policy:{batch:'v264-test-'+randomUUID(),start,end:start+7*86400000,limit:500,personal:50,seats:10,rate:100,
     concurrency:3,amount:null,retentionDays:7,...policy,mode:'controlled'}}
 const file=join(dir,'beta.json')
 writeFileSync(config.backupKeyFile,randomBytes(32),{flag:'wx',mode:0o600})
 writeFileSync(file,JSON.stringify(config),{flag:'wx',mode:0o600})
 return file
}
// SQLite advisory ownership survives PID reuse and releases on process death.
function lock(c,name){
 privatePath(c.proofDir,true)
 const filename=join(c.proofDir,name)
 if(!exists(filename))writeFileSync(filename,'',{flag:'wx',mode:0o600})
 privatePath(filename)
 const db=new DatabaseSync(filename)
 try{db.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE')}catch(e){db.close();throw e}
 return ()=>db.close()
}
export const acquireLock=c=>lock(c,'beta.lock')
export const adminLock=c=>lock(c,'beta.admin-lock')

function verifyBatch(db,c,options){
 const get=(sql,...args)=>db.prepare(sql).get(...args)
 const p=c.policy,source=p.mode==='live'?'deepseek':'controlled'
 check(get('PRAGMA application_id').application_id===id(c)&&get('PRAGMA user_version').user_version===263&&
   get('SELECT count(*) n FROM batches').n===1&&
   get('SELECT 1 FROM batches WHERE batch=? AND cap=? AND source=?',p.batch,p.limit,source))
 verifyControl(db,p)
 return verifyRecovery(db,c,options)
}
export function verifyDatabase(db,c,options){
 const get=(sql,...args)=>db.prepare(sql).get(...args)
 const p=c.policy,source=p.mode==='live'?'deepseek':'controlled'
 check(get('PRAGMA integrity_check').integrity_check==='ok')
 const token=verifyBatch(db,c,options)
 for(const name of ['users','auth_sessions','auth_limits','invites','requests','calls','memories','dispatch','closed_begins'])
   check(get("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",name))
 check(get("SELECT 1 FROM sqlite_master WHERE name='one_writer' AND sql LIKE 'CREATE UNIQUE INDEX one_writer ON requests(owner)%'"))
 verifyWorlds(db)
 check(!get('SELECT 1 FROM world_meta WHERE deleted_at IS NOT NULL AND purge_at-deleted_at<>604800000')&&
   !get("SELECT 1 FROM requests WHERE state NOT IN ('done','failed','busy') OR state IS NULL OR base<0")&&
   !get('SELECT 1 FROM messages m LEFT JOIN requests r USING(world,ticket) WHERE r.state IS NOT \'done\' OR r.base+1<>m.turn')&&
   !get("SELECT 1 FROM requests r LEFT JOIN messages m USING(world,ticket) WHERE r.state='done' AND m.turn IS NULL")&&
   !get('SELECT 1 FROM calls c LEFT JOIN dispatch d USING(id) LEFT JOIN sessions s USING(world) '+
     "WHERE c.doc->>'source' IS NOT ? OR c.doc->>'batch' IS NOT ? OR c.doc->>'id' IS NOT c.id OR "+
     "(c.doc->>'dispatched'=1 AND d.id IS NULL) OR (c.world<>'' AND s.world IS NULL)",source,p.batch))
 for(const row of db.prepare('SELECT doc FROM profiles').iterate())
   check(isDeepStrictEqual(JSON.parse(row.doc),profile('deepseek')))
 const turn=db.prepare('SELECT turn,player,reply FROM messages WHERE world=? AND turn=?')
 for(const row of db.prepare('SELECT m.*,s.rev FROM memories m LEFT JOIN sessions s USING(world)').iterate()){
   const {world,start,cutoff,edition,body}=row
   check(integer(start,cutoff)&&integer(cutoff,row.rev)&&[1,2].includes(edition)&&
     row.checksum===fingerprint(JSON.stringify([world,start,cutoff,edition,body])))
   validateMemory(JSON.parse(body),cutoff,i=>turn.get(world,i),edition)
 }
 return token
}
function inspectPath(c){
 privatePath(c.dataDir,true)
 const names=readdirSync(c.dataDir)
 check(names.includes('beta.sqlite')&&names.every(n=>/^beta\.sqlite(?:-wal|-shm)?$/.test(n)))
 for(const name of names)privatePath(join(c.dataDir,name))
 checkAccountFile(database(c),id(c))
 return names.length===1
}
function inspect(c){
 const clean=inspectPath(c),path=database(c)
 const db=new DatabaseSync(clean?pathToFileURL(path).href+'?mode=ro&immutable=1':path,{readOnly:true})
 try{
   db.exec('PRAGMA trusted_schema=OFF; BEGIN')
   verifyDatabase(db,c)
 }finally{db.close()}
}
export function openAdmin(configFile){
 const config=loadConfig(configFile)
 const unlock=adminLock(config)
 let db
 try{
   inspectPath(config)
   db=new DatabaseSync(pathToFileURL(database(config)).href+'?mode=rw')
   db.exec('PRAGMA busy_timeout=3000; PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL')
   function transaction(fn){
     db.exec('BEGIN IMMEDIATE')
     try{
       verifyRecovery(db,config)
       const result=fn()
       commitRecovery(db,config)
       return result
     }catch(e){if(db.isTransaction)db.exec('ROLLBACK');throw e}
   }
   // Do not scan any transcript, manual or memory inside a short admin lock.
   transaction(()=>verifyBatch(db,config))
   const {admin}=betaControl({db,now:Date.now,config:config.policy,transaction,fault})
   return {admin:(action,target)=>action==='health'?backupHealth(config):admin(action,target),
     close(){db.close();unlock()}}
 }catch(e){db?.close();unlock();throw e}
}
export async function startBeta(configFile,{create=false,live=false,h,now,moderate,timeoutMs}={}){
 const config=loadConfig(configFile),p=config.policy
 check(typeof create==='boolean'&&live===(p.mode==='live'))
 if(live)check(process.platform==='linux'&&process.argv[1]===join(root,'tools/v26-4-beta.mjs')&&
   process.argv[2]==='--approve-live-owner'&&!process.execArgv.length&&process.getuid()!==0&&
   !Object.keys(process.env).some(name=>/^(?:NODE_|SSLKEYLOGFILE|DEEPSEEK_|QIANJING_|HTTPS?_PROXY|ALL_PROXY)/i.test(name))&&
   ![h,now,moderate,timeoutMs].some(x=>x!==undefined))
 else check(typeof h?.request==='function')
 preflight(config)
 const path=database(config),unlock=acquireLock(config)
 const pending=new Set()
 let handle,lib,closing
 const server=createServer(async(req,res)=>{
   if(!handle)return res.writeHead(503,{'Cache-Control':'no-store','Connection':'close'}).end()
   if(req.url==='/healthz'&&req.method==='GET'&&req.headers.host==='127.0.0.1:'+req.socket.localPort&&
      req.socket.remoteAddress==='127.0.0.1'&&!req.headers.origin&&!req.headers['x-real-ip'])
     return res.writeHead(200,{'Cache-Control':'no-store','Content-Type':'text/plain'}).end('ok\n')
   const task=handle(req,res)
   pending.add(task)
   try{await task}catch{res.destroy()}finally{pending.delete(task)}
 })
 async function drain(){
   handle=undefined
   try{
     if(server.listening){
       const done=once(server,'close')
       server.close()
       await done
     }
     await Promise.allSettled(pending)
   }finally{try{lib?.close()}finally{unlock()}}
 }
 const close=()=>closing??=drain()
 try{
   server.listen(config.port,'127.0.0.1')
   await once(server,'listening')
   const url='http://127.0.0.1:'+server.address().port+'/'
   const release=adminLock(config)
   try{
     privatePath(config.dataDir,true)
     privatePath(config.backupDir,true)
     if(create)check(readdirSync(config.dataDir).length===0&&!exists(join(config.proofDir,'beta.generation')))
     else inspect(config)
     const cloud=live?ownerChannel(config):cloudChat(['--test-store','--v25','--profile=deepseek'],{
       DEEPSEEK_API_KEY:'DS_CONTROLLED_PLACEHOLDER',QIANJING_V25_BATCH:p.batch,QIANJING_V25_LIMIT:String(p.limit)
     },{request:h.request,inspectBody:h.inspectBody,timeoutMs})
     const accountMode={kind:live?'betaLive':'betaControlled',beta:config,create,now:now??Date.now,moderate}
     lib=library(path,true,cloud.send,undefined,{newVersion:24,cloud,accountMode})
     check(lib.accounts&&lib.version===24&&lib.worldModes)
     handle=webHandler(lib,{sectionBreaks:true,worldModes:true,beta:{...p,origin:config.origin,local:config.local}})
   }finally{release()}
   return {config,configFile,path,url,close,agreement:'beta-1',...!live&&{lib,
     admin:(action,target)=>action==='health'?backupHealth(config):lib.admin(action,target),
     invite:()=>lib.admin('invite').code}}
 }catch(e){await close();throw e}
}

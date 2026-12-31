// Local safeguards shared with offline tests. No model transport, credentials,
// CLI startup or reading of a database at module load time.
import {once} from 'node:events'
import {closeSync,constants,lstatSync,mkdirSync,openSync,readFileSync,readdirSync,readSync,realpathSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {userInfo} from 'node:os'
import {join,resolve} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {profile} from '../cloud-config.mjs'
import {providerFor,stages} from '../model-providers.mjs'
import {fullMeta,fullMeta257,fullMeta258,guides258,guides259,guides2510} from '../meta.mjs'
import {worldModes,newGuideRevision} from '../talk-context.mjs'
import {verifyWorlds} from '../world-store.mjs'
import {webHandler} from '../server.mjs'
import {groupedUsage} from '../v25-report.mjs'

const root=resolve(fileURLToPath(new URL('../',import.meta.url)))
const batch='v263-personal-01'
const check=ok=>{if(!ok)throw Error('真人试玩环境、材料或独立批次核对失败。')}
const validLimit=n=>Number.isSafeInteger(n)&&n>0

export function trialOptions(argv){
 const [flag,mode,quota]=argv
 const digits=/^--limit=([1-9]\d*)$/.exec(quota)?.[1]
 check(argv.length===3&&flag==='--approve-live-trial'&&['--new','--reopen'].includes(mode)&&validLimit(Number(digits)))
 return {create:mode==='--new',limit:Number(digits)}
}
export function trialConfig(limit){
 check(validLimit(limit))
 return {args:['--test-store','--v25','--profile=deepseek'],env:{
   QIANJING_V25_LIVE:'deepseek',QIANJING_V25_KEYCHAIN:'1',
   QIANJING_V25_BATCH:batch,QIANJING_V25_LIMIT:String(limit)}}
}
function directory(path){
 const st=lstatSync(path)
 check(st.isDirectory()&&st.uid===process.getuid()&&(st.mode&0o7777)===0o700&&realpathSync(path)===path)
}
function regular(path){
 const st=lstatSync(path)
 check(st.isFile()&&st.nlink===1&&st.uid===process.getuid()&&(st.mode&0o7777)===0o600)
 return st
}
function header(path,n){
 const fd=openSync(path,constants.O_NOFOLLOW|constants.O_RDONLY)
 try{
   const bytes=Buffer.alloc(n)
   check(readSync(fd,bytes,0,n,0)===n)
   return bytes
 }finally{closeSync(fd)}
}
export function checkStatic(){
 const options=trialOptions(['--approve-live-trial','--new','--limit=1'])
 const {args,env}=trialConfig(options.limit)
 const provider=providerFor('deepseek'),config=profile('deepseek')
 check(options.create&&env.QIANJING_V25_LIVE===provider.approval&&env.QIANJING_V25_KEYCHAIN==='1'&&
   args.join(' ')==='--test-store --v25 --profile=deepseek')
 check(worldModes===true&&newGuideRevision==='25.10'&&config.group==='deepseek'&&
   provider.source==='deepseek'&&provider.approval==='deepseek'&&
   provider.endpoint()==='https://api.deepseek.com/chat/completions'&&
   stages.every(k=>config.models[k]==='deepseek-flash'))
 const data=join(root,'.data')
 directory(data)
 // Check existence and permissions BEFORE loading. Never invoke the historical
 // document extraction fallback for a missing original.
 for(const name of ['meta-v17.txt','meta-v25-7.txt','meta-v25-8.txt','guides-v25-8.json','guides-v25-9.json','guides-v25-10.json'])
   regular(join(data,name))
 for(const load of [fullMeta,fullMeta257,fullMeta258,guides258,guides259,guides2510])check(load())
}
export function checkTerminal({stdin,stdout,stderr,execArgv,env}){
 // macOS adds __CF_USER_TEXT_ENCODING even to env -i when starting Node.
 check(stdin.isTTY&&stdout.isTTY&&stderr.isTTY&&!execArgv.length&&env.LANG==='en_US.UTF-8'&&
   env.PATH&&env.HOME===userInfo().homedir&&Object.keys(env).every(k=>
     ['PATH','HOME','LANG','__CF_USER_TEXT_ENCODING'].includes(k)))
}
export function trialHome(){
 const project=join(userInfo().homedir,'Documents','Skydive','AI互动叙事产品')
 check(process.platform==='darwin'&&process.cwd()===root&&root===join(project,'.build','v26','run02','src'))
 directory(root)
 regular(join(root,'.git'))
 check(readFileSync(join(root,'.git'),'utf8').startsWith('gitdir: '+join(project,'.git','worktrees')+'/'))
 return join(root,'.data')
}

function inspect(file,limit,full,clean){
 // Even readOnly SQLite can create empty -wal/-shm beside a closed database.
 // Only use immutable on a clean close: a real WAL must never be ignored.
 const db=new DatabaseSync(clean&&full?pathToFileURL(file).href+'?mode=ro&immutable=1':file,{readOnly:true})
 try{
   db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; BEGIN')
   const get=sql=>db.prepare(sql).get()
   check(get('PRAGMA application_id').application_id===0x514a0126&&get('PRAGMA user_version').user_version===263)
   const rows=db.prepare('SELECT batch,source,cap FROM batches').all()
   check(rows.length===1&&rows[0].batch===batch&&rows[0].source==='deepseek'&&rows[0].cap===limit)
   const used=get('SELECT count(*) AS n FROM dispatch').n
   check(Number.isSafeInteger(used)&&used<=limit&&!db.prepare('SELECT 1 FROM dispatch WHERE batch IS NOT ?').get(batch))
   if(full){
     check(get('PRAGMA integrity_check').integrity_check==='ok')
     for(const name of ['users','invites','auth_sessions','auth_limits','sessions','messages','requests','calls',
       'memories','profiles','world_modes','world_guide_versions','batches','dispatch','world_meta','account_sync','closed_begins'])
       check(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name))
     verifyWorlds(db)
     // A failed dispatch still counts. Deletion keeps its billing row.
     check(!get("SELECT 1 FROM dispatch d LEFT JOIN calls c ON c.id=d.id WHERE c.doc->>'dispatched' IS NOT 1")&&
       !db.prepare("SELECT 1 FROM calls c LEFT JOIN dispatch d ON d.id=c.id WHERE c.doc->>'source' IS NOT 'deepseek' "+
       "OR c.doc->>'batch' IS NOT ? OR (c.doc->>'dispatched'=1 AND d.id IS NULL)").get(batch))
     return
   }
   const groups=groupedUsage(db.prepare('SELECT c.doc,d.visible_ms FROM dispatch d JOIN calls c USING(id)').iterate())
   check(groups.reduce((n,g)=>n+g.dispatched,0)===used)
   return {limit,used,remaining:limit-used,groups}
 }finally{db.close()}
}

// The exclusive marker is a sibling of the trial directory. Losing that
// directory must not make the same grant usable as a fresh allowance.
export function trialStore(data,{create,limit}){
 check(typeof create==='boolean'&&validLimit(limit))
 const folder=join(data,'v26-3-trial'),file=join(folder,'trial.sqlite')
 const marker=folder+'.batch',grant=batch+' '+limit+'\n'
 function fresh(){
   directory(data)
   for(const path of [folder,marker])check(!lstatSync(path,{throwIfNoEntry:false}))
 }
 function saved(full){
   directory(data)
   directory(folder)
   regular(marker)
   check(readFileSync(marker,'utf8')===grant)
   const names=readdirSync(folder)
   check(names.includes('trial.sqlite'))
   regular(file)
   if(names.length!==1){
     check(names.length===3&&names.includes('trial.sqlite-wal')&&names.includes('trial.sqlite-shm'))
     const wal=regular(file+'-wal'),shm=regular(file+'-shm')
     check(shm.size>=32768&&shm.size%32768===0)
     if(full&&wal.size)check(wal.size>=32&&[0x377f0682,0x377f0683].includes(header(file+'-wal',4).readUInt32BE()))
   }
   return inspect(file,limit,full,names.length===1)
 }
 if(create)fresh()
 else saved(true)
 return {file,usage:()=>saved(false),prepare(){
   if(!create)return saved(true)
   fresh()
   writeFileSync(marker,grant,{flag:'wx',mode:0o600,flush:true})
   mkdirSync(folder,{mode:0o700})
   directory(folder)
 }}
}

// Reserve the socket before entering the credential-dependent part. While
// waiting, no authentication or anonymous API is attached to this socket.
export async function accountGate(port,open){
 let handle,lib
 const pending=new Set()
 const server=createServer(async(req,res)=>{
   if(handle){
     const task=handle(req,res)
     pending.add(task)
     try{await task}catch{res.destroy()}finally{pending.delete(task)}
     return
   }
   res.writeHead(503,{'Cache-Control':'no-store','Connection':'close'}).end()
 })
 server.listen(port,'127.0.0.1')
 await once(server,'listening')
 const url='http://127.0.0.1:'+server.address().port+'/'
 async function close(){
   if(!server.listening)return
   handle=undefined
   const done=once(server,'close')
   server.close()
   await done
   // A disconnected browser may leave an accepted generation running.
   await Promise.allSettled(pending)
   lib?.close()
 }
 try{
   lib=await open(url)
   check(lib?.accounts&&lib.version===24&&lib.worldModes===true)
   handle=webHandler(lib,{sectionBreaks:true,worldModes:true})
   return {url,invite:()=>lib.accounts.invite(),close}
 }catch(error){
   await close()
   throw error
 }
}

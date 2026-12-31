// The launcher is opt-in. Importing this file never starts a service or selects a key.
import {once} from 'node:events'
import {lstatSync,mkdirSync,readdirSync} from 'node:fs'
import {basename,dirname,isAbsolute,join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {environments} from './v25-10-env.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const batch='v2510-personal-01'
const args=['--test-store','--v25','--profile=deepseek']
function requireSafe(ok){
 if(!ok)throw Error('试玩环境或独立批次核对失败，已停止。')
}
export function approvedLimit(argv){
 if(argv.length!==2||argv[0]!=='--approve-live-trial')return
 const match=/^--limit=([1-9]\d{0,6})$/.exec(argv[1])
 if(match&&Number(match[1])<=1000000)return Number(match[1])
}
function directory(path){
 const st=lstatSync(path)
 requireSafe(st.isDirectory()&&st.uid===process.getuid()&&(st.mode&0o777)===0o700)
}
// Only the dedicated store may be reopened, with its original cap. A missing
// database in an existing trial directory must never silently reset spending.
function existingStore(folder,limit,source,DatabaseSync){
 if(!lstatSync(folder,{throwIfNoEntry:false}))return false
 directory(folder)
 const names=readdirSync(folder)
 requireSafe(names.includes('trial.sqlite'))
 for(const name of names){
   requireSafe(/^trial\.sqlite(?:-wal|-shm|-journal)?$/.test(name))
   const st=lstatSync(join(folder,name))
   requireSafe(st.isFile()&&st.nlink===1&&st.uid===process.getuid()&&(st.mode&0o777)===0o600)
 }
 const db=new DatabaseSync(join(folder,'trial.sqlite'),{readOnly:true})
 try{
   requireSafe(db.prepare('PRAGMA application_id').get().application_id===0x514a0025)
   requireSafe(db.prepare('PRAGMA user_version').get().user_version===24)
   const rows=db.prepare('SELECT batch,source,cap FROM batches').all()
   requireSafe(rows.length===1&&rows[0].batch===batch&&rows[0].source===source&&rows[0].cap===limit)
 }finally{db.close()}
 return true
}
async function start(candidate,parent,limit,transport){
 const controlled=transport!==undefined
 requireSafe(Number.isSafeInteger(limit)&&limit>0&&limit<=1000000)
 const source=controlled?'controlled':'deepseek'
 const folder=join(parent,'v25-10-trial')
 const load=name=>import(pathToFileURL(join(candidate,name+'.mjs')))
 const [{web,library},{cloudChat},{worldModes,newGuideRevision},{DatabaseSync}]=await Promise.all([
   load('server'),load('cloud-chat'),load('talk-context'),import('node:sqlite')])
 requireSafe(worldModes&&newGuideRevision==='25.10')
 directory(parent)
 const exists=existingStore(folder,limit,source,DatabaseSync)
 // launchCloud's live mode hardcodes 4178 and its store. Use exactly its
 // constituent modules here, reserving our own port before credential access.
 let lib
 const server=web({version:24,act:(...a)=>lib.act(...a)},{sectionBreaks:true,worldModes})
 server.once('close',()=>lib?.close())
 server.listen(controlled?0:4179,'127.0.0.1')
 await once(server,'listening')
 try{
   const env={QIANJING_V25_BATCH:batch,QIANJING_V25_LIMIT:String(limit),
     ...controlled?{DEEPSEEK_API_KEY:'DS_CONTROLLED_PLACEHOLDER'}:{QIANJING_V25_LIVE:'deepseek',QIANJING_V25_KEYCHAIN:'1'}}
   const cloud=cloudChat(args,env,transport)
   requireSafe(cloud.source===source)
   if(!exists)mkdirSync(folder,{mode:0o700})
   lib=library(join(folder,'trial.sqlite'),true,cloud.send,undefined,{newVersion:24,cloud})
   return server
 }catch(error){
   server.close()
   throw error
 }
}

// This test entry cannot select the live store, a fixed port or a real transport.
export async function controlledTrial({candidate,workspace,request,inspectBody,limit}){
 requireSafe(isAbsolute(candidate)&&typeof request==='function'&&typeof inspectBody==='function')
 const build=join(root,'.build')
 requireSafe(dirname(workspace)===build&&/^trial2510-[a-zA-Z0-9]{6}$/.test(basename(workspace)))
 requireSafe(lstatSync(build).isDirectory())
 directory(workspace)
 return start(candidate,workspace,limit,{request,inspectBody})
}

async function live(){
 const limit=approvedLimit(process.argv.slice(2))
 if(!limit){
   console.log('V25.10 真人试玩默认关闭。须单独确认真实派发及次数后才能启用。')
   if(process.argv.length>2)process.exitCode=1
   return
 }
 requireSafe(!process.env.NODE_TEST_CONTEXT&&!process.env.NODE_OPTIONS&&!process.env.NODE_DEBUG&&
   !process.env.NODE_DEBUG_NATIVE&&process.env.NODE_TLS_REJECT_UNAUTHORIZED!=='0')
 process.umask(0o077)
 const dirs=await environments()
 const server=await start(dirs[10],join(root,'.data'),limit)
 console.log('千境 V25.10 · http://127.0.0.1:4179 · DeepSeek Flash · 独立批次 '+batch+' 累计上限 '+limit+' 次，重启不重置。')
 console.log('玩家发送后才派发。世界设定、提示、对话及所需记忆会交给模型服务，可能按量扣费。按 Ctrl+C 结束。')
 for(const signal of ['SIGINT','SIGTERM','SIGHUP'])process.once(signal,()=>server.close())
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{await live()}catch(e){
   console.error(e.code==='EADDRINUSE'?'4179 已占用，未启动试玩。':'试玩启动失败。请核对独立副本、存档、原批次上限及本机授权。')
   process.exitCode=1
 }
}

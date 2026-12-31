// Local account sandbox only. Explicit transport is mandatory. Neither the
// service nor its command line has a branch for real credentials or models.
import {once} from 'node:events'
import {lstatSync,mkdirSync,mkdtempSync,realpathSync} from 'node:fs'
import {basename,dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createInterface} from 'node:readline'
import {library,web} from '../server.mjs'
import {cloudChat} from '../cloud-chat.mjs'

const root=resolve(fileURLToPath(new URL('../',import.meta.url)))
const build=join(root,'.build'),stores=join(build,'v26-stores')
const check=ok=>{if(!ok)throw Error('V26 仅接受独立受控库和本机测试配置。')}
function directory(path,create=false){
 if(create&&!lstatSync(path,{throwIfNoEntry:false}))mkdirSync(path,{mode:0o700})
 const s=lstatSync(path)
 check(s.isDirectory()&&s.uid===process.getuid()&&realpathSync(path)===path)
 if(path!==build)check((s.mode&0o777)===0o700)
}
function storage(path,reopen){
 directory(build,true)
 directory(stores,true)
 if(!reopen){
   check(path===undefined)
   return join(mkdtempSync(join(stores,'run-')),'trial.sqlite')
 }
 check(typeof path==='string'&&path===resolve(path)&&dirname(dirname(path))===stores&&
   /^run-[A-Za-z0-9]{6}$/.test(basename(dirname(path)))&&basename(path)==='trial.sqlite')
 directory(dirname(path))
 for(const suffix of ['','-wal','-shm','-journal']){
   const s=lstatSync(path+suffix,{throwIfNoEntry:false})
   if(!s&&suffix)continue
   check(s?.isFile()&&s.nlink===1&&s.uid===process.getuid()&&(s.mode&0o777)===0o600)
 }
 return path
}
export async function startV26({testStore,request,inspectBody,path,reopen=false,host='127.0.0.1',port=0,
 now=Date.now,limit=1000,...other}={}){
 check(testStore===true&&typeof request==='function'&&typeof now==='function'&&
   !Object.keys(other).length&&typeof reopen==='boolean'&&host==='127.0.0.1'&&
   Number.isInteger(port)&&(port===0||port>=1024&&port<=65535&&![4177,4178,4179,4181,4182,4183,18672].includes(port)))
 const cloud=cloudChat(['--test-store','--v25','--profile=deepseek'],{
   QIANJING_V25_BATCH:'v26-synthetic',QIANJING_V25_LIMIT:String(limit),DEEPSEEK_API_KEY:'DS_CONTROLLED_PLACEHOLDER'
 },{request,inspectBody})
 check(cloud.source==='controlled')
 const file=storage(path,reopen)
 const lib=library(file,true,cloud.send,undefined,{newVersion:24,cloud,accountMode:{kind:'controlled',create:!reopen,now}})
 const server=web(lib,{sectionBreaks:true,worldModes:lib.worldModes})
 server.once('close',lib.close)
 try{
   server.listen(port,host)
   await once(server,'listening')
 }catch(error){lib.close();throw error}
 const url='http://127.0.0.1:'+server.address().port+'/'
 async function close(){
   if(!server.listening)return
   const done=once(server,'close')
   server.close()
   await done
 }
 return {url,path:file,close,invite:()=>lib.accounts.invite(),lib}
}

async function command(){
 const [flag,mode,portArg,...rest]=process.argv.slice(2)
 check(flag==='--test-store'&&process.stdin.isTTY&&process.stdout.isTTY&&rest.length===0&&
   (mode==='--new'||/^--reopen=run-[a-zA-Z0-9]{6}$/.test(mode))&&
   (!portArg||/^--port=\d{4,5}$/.test(portArg)))
 process.umask(0o077)
 const {peer}=await import('../test/v25-0-fixture.mjs')
 const h=peer()
 const service=await startV26({testStore:true,request:h.request,inspectBody:h.inspectBody,
   port:portArg?Number(portArg.slice(7)):0,...mode!=='--new'&&{path:join(stores,mode.slice(9),'trial.sqlite'),reopen:true}})
 const id=basename(dirname(service.path))
 console.log('千境 V26.3 本机测试 · 模拟回复',service.url,id)
 console.log('输入 invite 领取一次性测试邀请码，输入 stop 关闭本次服务。请勿记录终端。')
 const rl=createInterface({input:process.stdin,output:process.stdout})
 rl.on('line',line=>{
   if(line==='invite')process.stdout.write(service.invite()+'\n')
   if(line==='stop')rl.close()
 })
 for(const signal of ['SIGTERM','SIGINT','SIGHUP'])process.once(signal,()=>rl.close())
 await once(rl,'close')
 await service.close()
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{await command()}catch{
   console.error('请检查隔离目录、版本、端口和启动参数，使用交互终端执行 --test-store --new 或 --test-store --reopen=run-编号。')
   process.exitCode=1
 }
}

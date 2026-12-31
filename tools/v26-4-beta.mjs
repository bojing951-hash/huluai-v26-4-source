// Stop by default. No stdin, keychain, model traffic or database discovery.
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {prepareControlled,preflight,loadConfig,startBeta,validateConfig} from './v26-4-runtime.mjs'
import {verifyBundle} from './v26-4-pack.mjs'
const root=fileURLToPath(new URL('../',import.meta.url))
const file=arg=>{
 if(!arg?.startsWith('--config=/'))throw Error()
 return arg.slice(9)
}
async function main(args){
 process.umask(0o077)
 const [mode,arg,operation]=args
 if(!mode){
   console.log('V26.4 未启动。离线检查用 --check，本机受控演练用 --controlled --new。')
   return
 }
 if(mode==='--check'&&args.length<=2){
   verifyBundle()
   validateConfig(JSON.parse(readFileSync(join(root,'deploy/v26-4/beta.example.json'),'utf8')),'/etc/qianjing-beta/beta.json')
   preflight(arg?loadConfig(file(arg)):{materialsDir:join(root,'.data')})
   console.log('V26.4 离线预检通过。未打开账号库、模型凭据或监听端口。')
   return
 }
 const live=mode==='--approve-live-owner'
 if(!live&&mode!=='--controlled')throw Error()
 const fresh=!live&&arg==='--new'&&args.length===2
 if(!fresh&&(args.length!==3||!['--init','--serve'].includes(operation)))throw Error()
 verifyBundle()
 const configFile=fresh?prepareControlled():file(arg)
 const s=await startBeta(configFile,{live,create:fresh||operation==='--init',
   ...!live&&{h:(await import('./v26-4-peer.mjs')).rehearsal()}})
 if(operation==='--init'){
   await s.close()
   console.log('独立内测库初始化完成，服务已关闭。')
   return
 }
 const stop=()=>s.close().catch(()=>{process.exitCode=1})
 process.on('SIGTERM',stop)
 process.on('SIGINT',stop)
 if(s.config.local){
   console.log('V26.4 本机受控模拟入口 '+s.url+'v26/')
   console.log('受控配置 '+configFile)
 }else console.log(live?'产品方独立入口已就绪。':'受控模拟服务已就绪。')
}
try{await main(process.argv.slice(2))}
catch{
 console.error('V26.4 未启动，请检查模式、授权、文件权限、材料、批次、库状态及端口。')
 process.exitCode=1
}

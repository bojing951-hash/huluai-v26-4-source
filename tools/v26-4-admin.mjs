// Operator console only. No credentials, SQL or arbitrary paths in output.
import {runBackup} from './v26-4-backup.mjs'
import {openAdmin,loadConfig} from './v26-4-runtime.mjs'
const [file,action,target,...extra]=process.argv.slice(2)
const actions=['status','audit','feedback','health','invite','revoke','disable','enable','open','close','pause','resume']
let service
try{
 if(!file||!actions.includes(action)||extra.length||
   (['revoke','disable','enable'].includes(action)?!target:target!==undefined))
   throw Error()
 if(action==='invite'&&(!process.stdin.isTTY||!process.stdout.isTTY))throw Error()
 if(action!=='health')service=await openAdmin(file)
 const result=service?await service.admin(action,target):await runBackup(loadConfig(file),'health')
 if(result.alert)process.exitCode=2
 console.log(JSON.stringify(result,null,2))
}catch{
 console.error('管理操作未完成。请核对私有配置、权限和命令。领取邀请码需使用交互终端。')
 process.exitCode=1
}finally{
 try{await service?.close()}catch{process.exitCode=1}
}

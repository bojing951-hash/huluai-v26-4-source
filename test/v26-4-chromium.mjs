// Run only in an isolated test process. Never print browser arguments, paths,
// environment, stderr or model traffic in the launch diagnostics.
import {createRequire} from 'node:module'
import {mkdirSync,mkdtempSync,lstatSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

function reason(error){
 const message=String(error?.message)
 if(/MachPortRendezvousServer|bootstrap_check_in/.test(message)&&/Permission denied|1100/.test(message))
   return 'macOS 拒绝 Chromium 注册 Mach 端口，请在已授权的本机环境运行'
 if(error?.code==='MODULE_NOT_FOUND')return '找不到已安装的 Playwright'
 if(/Executable doesn't exist/.test(message))return '找不到配套的 Chromium'
 if(/EACCES|EPERM|Permission denied/.test(message))return '缺少浏览器或临时目录访问权限'
 if(/ENOSPC/.test(message))return '临时目录空间不足'
 if(/Timeout/.test(message))return '启动超时'
 return '启动异常，原因未确认'
}

export function isolatedChromium(prefix='v26-4-browser'){
 if(!/^[a-z0-9-]+$/.test(prefix))throw Error('隔离目录名异常')
 process.chdir(fileURLToPath(new URL('../',import.meta.url)))
 process.umask(0o077)
 mkdirSync('.build',{recursive:true})
 if(!lstatSync('.build').isDirectory())throw Error('隔离目录异常')
 const home=process.env.HOME
 const evidence=mkdtempSync(join(process.cwd(),'.build',prefix+'-')),tmp=join(evidence,'tmp')
 mkdirSync(tmp)
 process.env={HOME:tmp,TMPDIR:tmp,PATH:process.env.PATH,LANG:'en_US.UTF-8',
   PLAYWRIGHT_BROWSERS_PATH:join(home,'Library/Caches/ms-playwright')}
 async function launch(){
   try{
     const {chromium}=createRequire(import.meta.url)(join(home,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'))
     return await chromium.launch({env:process.env,args:['--disable-background-networking','--no-proxy-server',
       '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']})
   }catch(error){
     const diagnostic=reason(error)
     console.error('Chromium 启动失败',diagnostic)
     throw Error(diagnostic)
   }
 }
 return {evidence,launch}
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 if(process.argv.length!==3||process.argv[2]!=='--check')throw Error('仅支持 --check')
 const {launch}=isolatedChromium('v26-4-chromium')
 try{
   const browser=await launch()
   const version=browser.version()
   await browser.close()
   console.log('隔离 Chromium 启停通过',version)
 }catch{
   console.error('隔离 Chromium 启停未通过')
   process.exitCode=1
 }
}

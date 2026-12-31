// Only direct, explicitly authorized interactive use can reach the live path.
// No transport, address, path, key, model, or environment overrides.
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {fileURLToPath} from 'node:url'

async function main(argv){
 if(!argv.length){
   console.log('千境 V26.3 真人试玩默认关闭。须先单独获准读取钥匙串、发送游戏材料、承担费用及累计请求上限。')
   return
 }
 const {trialOptions,trialConfig,checkStatic,checkTerminal,trialHome,trialStore,accountGate}=
   await import('./v26-3-runtime.mjs')
 if(argv.length===1&&argv[0]==='--check'){
   checkStatic()
   console.log('V26.3 静态核对通过 · V25.10 双模式 · DeepSeek deepseek-flash · 未启用真人试玩。')
   return
 }
 const options=trialOptions(argv)
 checkTerminal(process)
 process.umask(0o077)
 const data=trialHome()
 checkStatic()
 const {args,env}=trialConfig(options.limit)
 const {cloudChat}=await import('../cloud-chat.mjs')
 const {library}=await import('../server.mjs')
 let store
 const service=await accountGate(4183,()=>{
   store=trialStore(data,options)
   const cloud=cloudChat(args,env)
   if(cloud.source!=='deepseek'||cloud.initial.group!=='deepseek'||cloud.batch!==env.QIANJING_V25_BATCH||
     cloud.limit!==options.limit)throw Error('模型配置不匹配。')
   store.prepare()
   return library(store.file,true,cloud.send,undefined,{newVersion:24,cloud,
     accountMode:{kind:'liveTrial',create:options.create}})
 })
 const status=()=>{
   const {limit,used,remaining,groups}=store.usage()
   console.log('全库累计上限 '+limit+' 次，已派发 '+used+' 次，剩余 '+remaining+' 次。')
   for(const g of groups){
     const usage=g.usagePending?'未知':g.knownInput+' 入 / '+g.knownOutput+' 出 / '+g.knownCached+' 缓存'
     const estimate=g.pricePending?'未知':g.knownEstimateCny.toFixed(6)+' 元'
     console.log(g.source,g.stage??'未知阶段',Object.keys(g.returnedModels).join('、'),
       '已派发 '+g.dispatched+'，成功 '+g.ok+'，失败 '+g.failed+'，未完成 '+g.unfinished+'。',
       '用量 '+usage+'，估算 '+estimate+'，实际账单未知。')
   }
 }
 try{
   console.log('千境 V26.3 本机真实试玩 · 发送会消耗模型额度',service.url,'DeepSeek deepseek-flash')
   console.log('玩家发送后，所需游戏指引、输入、世界规则和对话上下文会按阶段交给模型服务，可能产生费用。')
   status()
   console.log('输入 invite 领取一次性邀请码，status 查看额度，stop 关闭本次服务。请勿记录终端。')
   const rl=createInterface({input:process.stdin,output:process.stdout,historySize:0})
   const stop=()=>rl.close()
   const signals=['SIGINT','SIGHUP','SIGTERM']
   for(const signal of signals)process.once(signal,stop)
   try{
     rl.on('line',line=>{
       try{
         if(line==='invite')process.stdout.write(service.invite()+'\n')
         if(line==='status')status()
         if(line==='stop')stop()
       }catch{
         console.error('本机操作失败，试玩停止。请保留原库和批次。')
         process.exitCode=1
         stop()
       }
     })
     await once(rl,'close')
   }finally{
     for(const signal of signals)process.off(signal,stop)
     stop()
   }
 }finally{await service.close()}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{await main(process.argv.slice(2))}catch(error){
   console.error(error.code==='EADDRINUSE'?'4183 已占用，未启用真人试玩。':
     '真人试玩未就绪。请检查授权、交互终端、启动参数、材料、钥匙串和原批次。请勿删除或重建存档。')
   process.exitCode=1
 }
}

// Server-only. The browser can neither supply a model nor change a world's budget.
import {isDeepStrictEqual} from 'node:util'
import {execFileSync} from 'node:child_process'
import {stages,SetupError,providerFor} from './model-providers.mjs'
export {SetupError}

const defaults={context:24576,margin:1024,threshold:.7,keep:2}
const caps={director:8192,open:5120,chat:5120,compress:2048}
const valid=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max
function check(ok,message='V25 模型组或上下文配置无效。'){
 if(!ok)throw new SetupError(message)
}
export function profile(group,options={}){
 const provider=providerFor(group)
 check(provider)
 const {outputs,...window}=options
 const limits={...caps,...outputs}
 const params={...defaults,...window,outputs:limits}
 const {context,margin,threshold,keep}=params
 check(Object.keys(params).length===5&&Object.keys(limits).length===stages.length)
 check(valid(context,4096,1000000)&&valid(margin,256,context-1)&&valid(keep,1,1000)&&
   Number.isFinite(threshold)&&threshold>0&&threshold<=1)
 check(stages.every(k=>valid(limits[k],1,Math.min(65536,context-margin-1))))
 const ids={...provider.profiles[group]}
 check(stages.every(k=>typeof ids[k]==='string'&&ids[k]))
 return {version:1,provider:provider.id,group,models:ids,budget:params}
}
export function validateProfile(value){
 check(isDeepStrictEqual(value,profile(value?.group,value?.budget)))
 return value
}
// Estimate only. CJK and punctuation get at least one unit per code point,
// ASCII runs use three characters per unit. Message overhead is in budget().
export function estimate(text){
 let n=0,ascii=0
 for(const ch of text){
   if(/[A-Za-z0-9 ]/.test(ch)){ascii++;continue}
   n+=Math.ceil(ascii/3)+(ch.length>1?3:1)
   ascii=0
 }
 return n+Math.ceil(ascii/3)
}

function deepSeekKeychain(){
 try{
   return execFileSync('/usr/bin/security',['find-generic-password','-s','com.qianjing.v25.deepseek.local',
     '-a','qianjing-v25','-w'],{stdio:['ignore','pipe','ignore'],encoding:'utf8',timeout:15000}).trimEnd()
 }catch{
   throw new SetupError('无法读取千境的 DeepSeek 钥匙串项目，请检查本机登录钥匙串是否已解锁。')
 }
}

export function settings(args,env,controlled=false){
 const flags=new Set(),values=new Map()
 for(const arg of args){
   if(['--test-store','--v25'].includes(arg)){
     check(!flags.has(arg))
     flags.add(arg)
     continue
   }
   const match=/^--(profile|window|margin|threshold|keep|max-director|max-open|max-chat|max-compress)=([^=]+)$/.exec(arg)
   check(match&&!values.has(match[1]),'V25 启动参数无效，不能混用其他版本、本机或模拟参数。')
   values.set(match[1],match[2])
 }
 check(flags.size===2,'V25 必须使用 --test-store --v25。')
 const options={outputs:{}}
 for(const [k,str] of values){
   if(k==='profile')continue
   check(/^(?:\d+|\d*\.\d+)$/.test(str))
   if(k.startsWith('max-'))options.outputs[k.slice(4)]=Number(str)
   else options[k==='window'?'context':k]=Number(str)
 }
 const initial=profile(values.get('profile'),options)
 const provider=providerFor(initial.group)
 check(controlled||env.QIANJING_V25_LIVE===provider.approval&&!process.env.NODE_TEST_CONTEXT,
   'V25 未明确启用本批真实调用。未连接云端，请先确认授权范围和次数。')
 const url=provider.endpoint(env)
 const target=new URL(url)
 check(target.protocol==='https:'&&!target.username&&!target.password&&!target.search&&!target.hash)
 const useKeychain=!controlled&&provider.id==='deepseek'&&env.QIANJING_V25_KEYCHAIN==='1'
 const key=useKeychain?deepSeekKeychain():env[provider.keyEnv]
 const batch=env.QIANJING_V25_BATCH,limit=Number(env.QIANJING_V25_LIMIT)
 check(typeof key==='string'&&/^[\x21-\x7e]{8,512}$/.test(key),'服务端密钥缺失或无效，请检查 '+provider.keyEnv+'。')
 check(typeof batch==='string'&&/^[A-Za-z0-9_-]{1,64}$/.test(batch)&&/^[1-9]\d*$/.test(env.QIANJING_V25_LIMIT)&&
   valid(limit,1,Number.MAX_SAFE_INTEGER),'请配置已获准的批次 QIANJING_V25_BATCH 和请求上限 QIANJING_V25_LIMIT。')
 return {initial,batch,limit,key,url,provider,source:controlled?'controlled':provider.source}
}

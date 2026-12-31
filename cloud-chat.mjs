import {request as https} from 'node:https'
import {dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {readFileSync} from 'node:fs'
import {privatePath} from './beta-recovery.mjs'
import {settings} from './cloud-config.mjs'
import {accepts,stages,flash} from './model-providers.mjs'
import {memorySchema,summarizeV25 as summarize} from './talk-memory.mjs'

const notices={
 balance:'云端账户可用余额不足，请检查服务端账户。',
 auth:'云端鉴权未通过，请检查服务端配置。',rate:'云端限流，请稍后再试。',service:'云端服务暂不可用。',
 timeout:'等待云端回复超时。',transport:'未能连接云端服务。',refusal:'云端未接受本次内容。',
 unavailable:'本局指定的云端模型暂不可用。',invalid:'云端未接受请求参数。',
 interrupted:'云端回复中断。',empty:'云端没有返回正文。',truncated:'云端回复未完整生成。',
 budget:'已触及本次内测的费用保护，未发送请求。',
 redirect:'已阻止云端请求跳转。',memory:'云端返回的整理结果无法读取。'
}
export class ProviderError extends Error{
 constructor(code){super(notices[code]);this.code=code}
}
function stop(code){throw new ProviderError(code)}
function post(url,{headers,body,signal}){
 // Native HTTPS makes one request. No redirect handling, retries or local discovery.
 return new Promise((resolve,reject)=>{
   const req=https(url,{method:'POST',agent:false,headers,signal},resolve)
   req.on('error',reject)
   req.end(body)
 })
}
function category(status,code){
 if(status>=300&&status<400)return 'redirect'
 if(status===401||status===403)return 'auth'
 if(status===402)return 'balance'
 if(status===429)return 'rate'
 if(status===408||status===504)return 'timeout'
 if(status>=500)return 'service'
 if(status===404||/model.*(?:notfound|notexist|unavailable)/i.test(code))return 'unavailable'
 if(/datainspection|content[_-]?filter|inappropriate|safety|riskcontrol/i.test(code))return 'refusal'
 if(/invalidapikey|unauthorized/i.test(code))return 'auth'
 if(/ratelimit|throttling/i.test(code))return 'rate'
 return status===400||status===422?'invalid':'service'
}
const count=n=>Number.isSafeInteger(n)&&n>=0
function usage(m,u){
 if(!u)return
 const {prompt_tokens:i,completion_tokens:o,total_tokens:t}=u
 const nested=u.prompt_tokens_details?.cached_tokens
 const hit=u.prompt_cache_hit_tokens,miss=u.prompt_cache_miss_tokens
 if(!count(i)||!i||!count(o)||t!=null&&t!==i+o)return
 m.input=i
 m.output=o
 const cached=nested??hit??(count(miss)?i-miss:null)
 m.cached=count(cached)&&cached<=i&&(hit==null||hit===cached)&&(miss==null||count(miss)&&miss+cached===i)?cached:null
}
async function decode(response,m,provider){
 const status=response.statusCode??response.status
 if(status!==200){
   let code=''
   if(status===400||status===422){
     let data=''
     for await(const chunk of response.body??response){
       data+=Buffer.from(chunk).toString('utf8')
       if(data.length>16384)break
     }
     try{const obj=JSON.parse(data);code=obj.error?.code??obj.code}catch{}
   }
   response.destroy?.()
   stop(category(status,code))
 }
 const decoder=new TextDecoder('utf-8',{fatal:true})
 let partial='',content='',finished=false,done=false,failed
 function line(raw){
   const row=raw.trim()
   if(!row||row.startsWith(':'))return
   if(done||!row.startsWith('data:'))stop('interrupted')
   const data=row.slice(5).trim()
   if(data==='[DONE]'){done=true;return}
   let packet
   try{packet=JSON.parse(data)}catch{stop('interrupted')}
   if(packet?.error||packet?.code)stop(category(packet.status_code,packet.error?.code??packet.code))
   if(packet?.model){
     const name=packet.model
     if(!accepts(provider,m.model,name))stop('unavailable')
     m.returnedModel=name
   }
   if(!Array.isArray(packet?.choices)||packet.choices.length>1)stop('interrupted')
   usage(m,packet.usage)
   if(!packet.choices.length)return
   const choice=packet.choices[0]
   if(finished||!choice||choice.index!=null&&choice.index!==0)stop('interrupted')
   const delta=choice.delta,finish=choice.finish_reason
   if(delta?.refusal||finish==='content_filter')failed='refusal'
   const text=delta?.content
   if(text!=null){
     if(typeof text!=='string')stop('interrupted')
     content+=text
     if(text.length){
       m.firstMs??=Date.now()-m.started
       m.onActivity()
     }
   }
   // A rejected or truncated answer can still have billable usage in
   // a separate tail frame. Never accept its content.
   if(finish==='length')failed='truncated'
   if(finish!=null&&finish!=='stop'&&!failed)stop('interrupted')
   finished=finish!=null
 }
 for await(const chunk of response.body??response){
   partial+=decoder.decode(chunk,{stream:true})
   const lines=partial.split('\n')
   partial=lines.pop()
   for(const row of lines)line(row)
 }
 line(partial+decoder.decode())
 if(failed)stop(failed)
 if(!finished||!done)stop('interrupted')
 if(!content.trim())stop('empty')
 if(m.kind!=='compress')return content
 try{return JSON.parse(content)}catch{stop('memory')}
}

// JSON mode needs an explicit structure in the message. Prepare it before
// measuring or splitting history, without modifying director/open/chat.
function jsonSummary(...args){
 const [header,material]=summarize(...args)
 const example='{"summary":"摘要","changes":[],"aliases":[],"corrections":[]}'
 return [{...header,content:header.content+'\n只输出一个合法的 JSON 对象，不加代码围栏。结构示例 '+example+
   '。示例仅说明结构，按材料填写。遵守以下 JSON Schema\n'+JSON.stringify(memorySchema)},material]
}
// Account trials must use the original transport. A source string alone
// cannot prove that a caller did not replace an injected peer or sender.
const accountTransports=new WeakMap()
// Guard the owner-only batch before dispatch. Split its cap equally across
// all authorised slots, even on timeout or lost usage. Peak uncached text
// rates are 2/8 micro-CNY per token. Budget one input token per wire byte
// plus headroom for provider framing. This does not set a provider cap.
export function fitsOwnerBudget(policy,model,bytes,output){
 const {amount,limit,personal}=policy
 if(model!==flash||policy.mode!=='live'||policy.seats!==1||
   !Number.isSafeInteger(limit)||limit<1||limit>6||!Number.isSafeInteger(personal)||personal<1||personal>limit||
   !Number.isFinite(amount)||amount<=0||amount>1||
   !Number.isSafeInteger(bytes)||bytes<=0||bytes>100000||
   !Number.isSafeInteger(output)||output<1||output>8192)return false
 return ((bytes+8192)*2+output*8)*limit<=Math.floor(amount*1000000)
}
export function hasAccountTransport(cloud,kind){
 const c=accountTransports.get(cloud)
 return !!c&&c.kind===kind&&c.send===cloud.send&&c.summarize===cloud.summarize&&
   c.batch===cloud.batch&&c.limit===cloud.limit&&c.source===cloud.source
}
export function cloudChat(args,env,{request,timeoutMs=180000,inspectBody}={}){
 const injected=typeof request==='function'
 const {initial,batch,limit,key,url,source,provider}=settings(args,env,injected)
 const strict=provider.memory==='json_schema'
 const format=strict?{type:'json_schema',json_schema:{name:'memory',strict:true,schema:memorySchema}}:{type:'json_object'}
 const transport=injected?request:post
 async function send(messages,m,_,preview,schema){
   if(!stages.includes(m.kind)||!Object.hasOwn(provider.profiles,m.group)||m.model!==provider.profiles[m.group][m.kind])stop('unavailable')
   if(m.kind==='compress'&&schema!==memorySchema)stop('invalid')
   const body=JSON.stringify({...provider.parameters,model:m.model,messages,stream:true,stream_options:{include_usage:true},
     max_tokens:m.config.max_tokens,
     ...m.kind==='compress'&&{response_format:format}})
   const channel=accountTransports.get(cloud)
   if(channel?.kind==='betaLive'&&!fitsOwnerBudget(channel.policy,m.model,Buffer.byteLength(body),m.config.max_tokens))stop('budget')
   const headers={'Content-Type':'application/json',Accept:'text/event-stream',Authorization:'Bearer '+key}
   const signal=AbortSignal.timeout(timeoutMs)
   // In-process acceptance checks only. No URL, request headers or credentials.
   inspectBody?.(m.kind,body)
   m.onDispatch()
   let response
   try{
     response=await transport(url,{method:'POST',headers,body,signal,redirect:'error'})
     return await decode(response,m,provider)
   }catch(e){
     response?.destroy?.()
     if(e instanceof ProviderError)throw e
     stop(signal.aborted||e?.name==='TimeoutError'?'timeout':response?'interrupted':'transport')
   }
 }
 const cloud={initial,batch,limit,source,send,summarize:strict?summarize:jsonSummary}
 if(initial.group==='deepseek'){
   if(injected)accountTransports.set(cloud,{...cloud,kind:batch.startsWith('v264-test-')?'betaControlled':'controlled'})
   else if(request===undefined&&inspectBody===undefined&&env.QIANJING_V25_KEYCHAIN==='1')
     accountTransports.set(cloud,{...cloud,kind:'liveTrial'})
 }
 return cloud
}

// A beta transport is branded only here, with no injectable sender, URL,
// environment or observer. Activation also requires the dedicated Linux CLI.
export function ownerChannel({policy,keyFile}){
 if(process.platform!=='linux'||process.argv[1]!==fileURLToPath(new URL('./tools/v26-4-beta.mjs',import.meta.url))||
   process.argv[2]!=='--approve-live-owner'||process.env.NODE_TEST_CONTEXT||policy.mode!=='live'||
   !fitsOwnerBudget(policy,flash,1,1)||!policy.batch.startsWith('v264-owner-')||privatePath(keyFile).size>514)throw Error('正式通道未获授权')
 privatePath(dirname(keyFile),true)
 const key=readFileSync(keyFile,'utf8').replace(/\r?\n$/,'')
 const cloud=cloudChat(['--test-store','--v25','--profile=deepseek'],{
   DEEPSEEK_API_KEY:key,QIANJING_V25_LIVE:'deepseek',QIANJING_V25_BATCH:policy.batch,QIANJING_V25_LIMIT:String(policy.limit)})
 accountTransports.set(cloud,{...cloud,kind:'betaLive',policy:Object.freeze({...policy})})
 return Object.freeze(cloud)
}

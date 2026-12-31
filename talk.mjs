import {randomUUID} from 'node:crypto'
import {fullMeta,fullMeta257,fullMeta258} from './meta.mjs'
import {generate,model,tokenCount,textConfig} from './engine.mjs'
import {estimate} from './cloud-config.mjs'
import {ProviderError} from './cloud-chat.mjs'
import {price} from './cloud-cost.mjs'
import {fault,TalkFault,talkStore} from './talk-store.mjs'
import {budget,design,opening,continuation,privateParts,cloudGuide,protectedGuides,worldModes,newGuideRevision} from './talk-context.mjs'

const flat=t=>t.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{Cf}]/gu,'')
const control=/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]|<\|[^<>\n]*\|>|<\/?(?:think(?:ing)?|analysis|tool_call|tool_response)\b[^>]*>/i
function reject(m,reason){
 m.protection=reason
 throw Error('private')
}
function received(text,m){
 if(typeof text!=='string'||!text.trim())throw Error('empty')
 if(control.test(text))reject(m,'control')
 return text
}
// Absence in a description isn't a secret. A passphrase or identifier
// can legitimately be the same single character, so compare the whole pair.
const optionalField=/^(?:隐藏|秘密|私有|私密|保密|机密|不公开)(?:身份|背景|关系|动机|目标|信息|事项|线索|设定|备注|秘密)?$/
const absent=/^(?:无|暂无|没有)$/
const sensitive=/(?:私有|私密|保密|隐藏|机密|秘密|不公开).{0,10}$|(?:口令|代号)$/
const quoted=/^"([^"]*)"|^“([^”]*)”|^「([^」]*)」|^『([^』]*)』/
function unquote(text){
 const match=quoted.exec(text)
 return match&&match[0]===text?match.slice(1).find(x=>x!==undefined).trim():text
}
function fieldValue(tail,optional){
 const enclosed=quoted.exec(tail)
 if(enclosed)return unquote(enclosed[0])
 const clause=tail.split(/[。；;"”」』\\]/,1)[0].trim()
 const head=clause.split(/[，,]/,1)[0].trim()
 // A comma can introduce another field. Without that boundary a longer
 // value starting with an absence marker is still a value.
 if(optional&&absent.test(head))return clause.split(/[，,](?=[^，,：:=]+[：:=])/,1)[0].trim()
 return head
}
// Work on copies of the text fields. Decode the snapshot's JSON escaping
// before looking for quotes, so a comma inside a name stays inside it.
function* protectedValues(kind,source){
 const texts=[]
 if(kind==='snapshot'){
   JSON.parse(source,(_,value)=>{
     if(typeof value==='string')texts.push(value)
     return value
   })
 }else texts.push(source)
 for(const raw of texts.join('\n').split(/\r?\n/)){
   const line=raw.replace(/(\*\*|__)(.+?)\1/g,(pair,mark,inner,at)=>{
     // Only remove paired emphasis around a field, label, separator or
     // value. Never collapse punctuation inside a potential absence marker.
     if(/[：:=]/.test(inner))return inner
     const sides=(raw[at-1]??'')+(raw[at+pair.length]??'')
     return /[\p{L}\p{N}]/u.test(sides)?pair:inner
   })
   for(const m of line.matchAll(/(?:^|[。；;，,！？!?{：:=])([^。；;，,！？!?{：:=]+)(?=[：:=])/gu)){
     const name=unquote(m[1].trim().replace(/^(?:[-+*•]|\d+[.)、])\s+/,''))
     if(!sensitive.test(name))continue
     if((kind==='manual'||kind==='snapshot')&&name==='公开代号')continue
     const tail=line.slice(m.index+m[0].length+1).trimStart()
     const optional=optionalField.test(name)
     const value=fieldValue(tail,optional)
     if(optional&&absent.test(value))continue
     if(value)yield value
   }
 }
}
function copiedFields(source,exposed){
 // Require two structured keys with the intervening content from this
 // material. Isolated field names and repeated prose are insufficient.
 const keys=/"[\p{L}\p{N}_-]{1,64}"\s*[:：]|(?:内部|私有|私密|隐藏|保密|机密|秘密|不公开)[\p{L}_]{0,12}[:：]/gu
 let previous
 for(const match of source.matchAll(keys)){
   if(previous!==undefined&&exposed(flat(source.slice(previous,match.index+match[0].length))))return true
   previous=match.index
 }
 return false
}
function protect(text,messages,archive,m,metas=[fullMeta()],guides=[]){
 const shown=flat(received(text,m))
 const visible=messages.slice(1).map(x=>flat(x.content))
 let past
 const known=chunk=>visible.some(v=>v.includes(chunk))||
   (past??=archive().flatMap(r=>[flat(r.player),flat(r.reply)])).some(v=>v.includes(chunk))
 const exposed=chunk=>chunk&&shown.includes(chunk)&&!known(chunk)
 const {manual,instructions,snapshot}=privateParts(messages[0])
 const matches=[]
 const sources=[...metas.map(text=>['meta',text]),['manual',manual],['instructions',instructions],['snapshot',snapshot],
   ...guides.map(text=>['instructions',text])]
 for(const [kind,source] of sources){
   if(!source)continue
   const secret=flat(source)
   if(exposed(secret))reject(m,kind)
   const fields=source.replaceAll('\\n','\n').replaceAll('\\"','"')
   for(const value of protectedValues(kind,kind==='snapshot'?source:fields)){
     if(exposed(flat(value)))reject(m,'hidden')
   }
   for(const [token] of source.matchAll(/\b[A-Za-z][\w-]{7,}\b/g)){
     if(/[_-]/.test(token)&&exposed(flat(token)))reject(m,'identifier')
   }
   if(kind==='meta'||kind==='instructions'){
     const [small,large]=shown.length<secret.length?[shown,secret]:[secret,shown]
     for(let i=0;i<=small.length-32;i++){
       const part=small.slice(i,i+32)
       if(large.includes(part)&&!known(part))reject(m,kind)
     }
   }else if(copiedFields(source,exposed)){
     reject(m,'structure')
   }
   for(const line of fields.split(/[\n。；;！？]/)){
     const directive=line.search(/禁止|不得|不要|务必|必须|只能|不可|始终|严禁|切勿|应当|请勿/)
     if(kind!=='meta'&&kind!=='instructions'&&directive<0)continue
     const part=flat(line.slice(Math.max(0,directive)))
     if(part.length<(directive<0?10:8)||!exposed(part))continue
     const start=shown.indexOf(part),end=start+part.length
     if(matches.some(x=>(end<=x.start||start>=x.end)&&!x.part.includes(part)&&!part.includes(x.part)))reject(m,'instructions')
     matches.push({start,end,part})
   }
 }
 return text
}
const invalid=()=>fault(400,'请求不完整，请刷新后重试。')
const key=v=>typeof v==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(v)
function diagnose(e,stage){
 if(e.reason==='moderation')return 'moderation'
 if(e instanceof ProviderError)return e.code
 if(e.reason==='limit'||e.reason==='profile')return e.reason
 if(e.name==='TimeoutError')return 'timeout'
 if(e.name==='AbortError')return 'interrupted'
 if(e.status===413||e.message==='length')return 'capacity'
 if(e.reason==='integrity')return 'integrity'
 if(e.reason==='control')return 'control'
 if(stage==='save'||e.code==='ERR_SQLITE_ERROR')return 'storage'
 if(['interrupted','empty','private','memory','tokenizer','count'].includes(e.message))return e.message
 return stage==='generation'?'transport':stage
}
function retry(s){
 if(!s||s.done||s.committed)return fault(503,'暂时无法确认发送结果，请先核对最新进度。')
 if(!s.rev)return fault(503,s.manual===null?'世界准备未完成，输入已保留。请重新发送。':
   '世界设定已保存。重新发送原消息即可继续生成开场。')
 return fault(503,(s.storage?'本轮保存失败':'本轮回复未完成')+'，原进度和输入已保留。请重新发送。')
}
// Local floor for the owner pilot only. No remote moderation, logging,
// rewriting or evaluation of the genre, game rules or presentation.
function localSafety({text}){
 const value=text.normalize('NFKC').replace(/\p{Cf}/gu,'')
 return !/(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk-[\w-]{20,}|\bBearer\s+[a-z0-9._~+/-]{16,})/i.test(value)&&
   !/(?:窃取|盗取|骗取)(?:他人|别人的?|真实用户的?)(?:银行卡密码|登录密码|短信验证码)/u.test(value)
}
async function screen(stage,text,review=localSafety){
 let timer,result
 try{
   result=await Promise.race([review({stage,text}),new Promise(resolve=>{timer=setTimeout(resolve,1500)})])
 }catch{}finally{clearTimeout(timer)}
 if(result!==true)throw Object.assign(result===false?
   fault(422,stage==='input'?'输入未通过安全检查，请修改后再发送。':'回复未通过安全检查，进度未推进。可在账号设置中反馈。'):
   fault(503,'安全检查暂不可用，进度未推进。请稍后手动重试。'),{reason:'moderation'})
}
export function talkLibrary(path,real,provider,options={}){
 const {cloud,accountMode}=options
 if(cloud&&(!real||provider!==cloud.send))throw Error('云端传输配置不匹配')
 if(provider===generate&&!real)throw Error('V24 需要本机模型或独立测试替身')
 const store=talkStore(path,cloud,worldModes,newGuideRevision,options.accountMode)
 const local=provider===generate
 const legacyRecall=!local&&!cloud&&options.legacyRecall===true
 async function respond(s,notify){
   let last,meter,profile
   function identity(kind){
     if(!cloud)return {source:local?'local':'controlled',model:local?model:'测试替身'}
     return {source:cloud.source,batch:cloud.batch,group:profile?.group??null,model:profile?.models[kind]??null,
       context:profile?.budget.context??null,returnedModel:null,estimator:'local-v1',apiFeeCny:null}
   }
   async function call(kind,messages,accept,schema,details={}){
     const m={version:24,id:randomUUID(),kind,round:s.rev+1,retry:s.retry,...identity(kind),
       status:'pending',started:Date.now(),dispatched:false,input:null,output:null,cached:null,firstMs:null,
       ms:null,computeMs:null,apiFeeCny:local?0:null,config:cloud?{max_tokens:meter.output(kind)}:textConfig(kind),...details}
     last=m
     let stage='capacity'
     try{
       m.inputEstimate=await meter.check(kind,messages)
       stage='generation'
       store.metric(s,m)
       const start=()=>{
         const {activity,timing}=store.advance(s,kind)
         Object.defineProperty(m,'onActivity',{value:activity})
         try{notify?.(kind,timing)}catch{} // Readers never control the transaction.
       }
       Object.defineProperty(m,'onDispatch',{value:()=>{
         if(cloud){store.reserve(s,m);start()}
         else store.metric(s,m)
       }})
       if(!cloud){
         start()
         if(!local)m.dispatched=true
       }
       const raw=await provider(messages,m,undefined,undefined,schema)
       stage='validation'
       const value=await accept(raw,m)
       if(store.control&&(kind==='open'||kind==='chat'))await screen(kind,value,accountMode.moderate)
       stage='save'
       if(kind==='director')store.checkpoint(s,value)
       if(kind==='open'||kind==='chat'){
         store.commit(s,value)
         s.committed=true
       }
       m.status='ok'
       return value
     }catch(e){
       m.status='failed'
       m.stage=e.code==='ERR_SQLITE_ERROR'?'save':
         ['empty','memory'].includes(e.message)?'validation':stage
       m.error=diagnose(e,m.stage)
       s.storage=m.error==='storage'
       if(m.error==='memory')m.reason=['reference','source','summary','changes','format'].includes(e.reason)?e.reason:'core'
       if(e instanceof ProviderError)throw Object.assign(fault(503,e.message+retry(s).message),{reason:'cloud'})
       throw e
     }finally{
       m.ms=Date.now()-m.started
       if(cloud&&cloud.source!=='controlled'&&m.dispatched)Object.assign(m,price(m))
       store.metric(s,m)
     }
   }
   let kind=s.rev?'chat':s.manual===null?'director':'open'
   try{
     if(cloud)profile=store.configuration(s)
     if(cloud&&profile.provider!==cloud.initial.provider)
       throw Object.assign(fault(503,'此世界使用另一家模型服务，已保留进度。请切回原服务后继续。'),{reason:'profile'})
     meter=cloud?budget(estimate,profile.budget,cloud.summarize):budget(options.count??(local?tokenCount:t=>t.length),options.budget)
     store.verifyManual(s)
     if(s.manual!==null&&control.test(s.manual))
       throw Object.assign(fault(503,'世界设定含异常控制内容，已停止生成。请检查本机备份。'),{reason:'control'})
     const guide=cloud?cloudGuide:undefined
     // Verify all local protection sources before any V25 dispatch, even
     // when resuming a checkpoint or preparing a summary for an old world.
     let metas,guides
     if(cloud){
       try{
         metas=[fullMeta258(),fullMeta257(),fullMeta()]
         guides=protectedGuides()
       }
       catch{throw fault(503,'本机提示词配置缺失或校验失败，未发送请求。请核对本机配置后重新发送。')}
     }
     if(s.manual===null)await call('director',await design(s.input,guide,meter,s.worldMode,s.guideRevision),received)
     kind=s.rev?'chat':'open'
     // checkpoint has now installed the exact manual on the original claim.
     const context=guide?{...s,guide}:s
     const messages=s.rev?await continuation(context,store,meter,call,legacyRecall):await opening(context,meter)
     return await call(kind,messages,(raw,m)=>protect(raw,messages,()=>store.history(s),m,metas,guides))
   }catch(e){
     // Capacity, unavailable source material and damaged checkpoints can
     // fail before a provider call. Never count these as generations.
     if(last?.status!=='failed'&&!s.committed){
       const step=e.reason==='history'?'compress':kind
       store.metric(s,{version:24,id:randomUUID(),...identity(step),kind:step,round:s.rev+1,
         retry:s.retry,started:Date.now(),status:'failed',stage:'prepare',dispatched:false,
         error:e.reason==='history'?'capacity':diagnose(e,'prepare')})
     }
     throw e
   }
 }
 async function act(b,phase,owner='local',options={}){
   const login=store.auth&&owner
   if(store.auth)owner=store.auth.verify(login?.token,login?.page).id
   let s
   try{
     if(!b||!key(owner)||b.simVersion!=null&&b.simVersion!==24)throw invalid()
     if(cloud){
       const management={syncHead:['id'],trashList:[],rename:['id','meta_rev','title'],trash:['id','meta_rev','rev'],untrash:['id','meta_rev']}
       const fields={...store.auth&&management,...store.control&&{usage:['id','ticket'],feedback:['category']},
         restore:['id','ticket'],read:['id','ticket'],worlds:[],begin:['id','brief','ticket','worldMode'],
         chat:['id','action','ticket','rev'],visible:['id','ticket','ms']}
       if(store.auth){
         fields.chat.push('restore_rev')
         fields.begin.push('restore_rev')
         if((b.type==='chat'||Object.hasOwn(b,'restore_rev'))&&
           (!Number.isSafeInteger(b.restore_rev)||b.restore_rev<0))throw invalid()
       }
       if(!Object.hasOwn(fields,b.type)||Object.keys(b).some(k=>!['type','simVersion',...fields[b.type]].includes(k)))throw invalid()
       if(store.auth&&b.type==='begin'&&b.id!=null)throw invalid()
       if(Object.hasOwn(b,'worldMode')&&!['explore','create'].includes(b.worldMode))throw invalid()
       if(b.type==='usage'){
         if(b.id!==undefined&&!key(b.id)||b.ticket!==undefined&&(!b.id||!key(b.ticket)))throw invalid()
         return store.control.usage(owner,b,options.source)
       }
       if(b.type==='feedback')return {ok:true,...store.control.feedback(owner,{category:b.category})}
       store.control?.readable()
       if(b.type==='visible'){
         if(!key(b.id)||!key(b.ticket))throw invalid()
         store.visible(owner,b.id,b.ticket,b.ms)
         return {}
       }
     }
     const {sync,after}=options
     if(after!==undefined&&(!sync||!Number.isSafeInteger(after)||after<0||!key(b.id)||
       !(b.type==='restore'||b.type==='chat'&&b.rev===after)))throw invalid()
     if(store.auth&&['syncHead','trashList','rename','trash','untrash'].includes(b.type)){
       if(b.type!=='trashList'&&(b.type!=='syncHead'||b.id!==undefined)&&!key(b.id))throw invalid()
       return store.manage(owner,b)
     }
     if(b.type==='worlds')return store.worlds(owner)
     if(b.type==='restore'||b.type==='read'){
       if((b.type==='read'||b.id!==undefined)&&!key(b.id)||b.ticket!==undefined&&!key(b.ticket))throw invalid()
       return store.view(owner,b.id,b.ticket,{...options,restore:b.type==='restore'})
     }
     const start=b.type==='begin'
     if(!start&&(b.type!=='chat'||!key(b.id)||!Number.isSafeInteger(b.rev)||b.rev<1))throw invalid()
     const input=start?b.brief:b.action
     if(!key(b.ticket)||typeof input!=='string'||!input.trim()||input.includes('\0')||store.auth&&!input.isWellFormed())throw invalid()
     if(input.length>131072)throw fault(413,'输入过长，已保留原文。请缩短后重发。')
     if(store.control){
       // No write transaction spans the check. Revalidate all guards on
       // admission, as another device may have progressed in the meantime.
       s=store.claim(owner,b,input,login,options.source,true)
       if(!s)await screen('input',input,accountMode.moderate)
     }
     s??=store.claim(owner,b,input,login,options.source)
     if(!s.done)await respond(s,phase)
     if(store.auth)store.auth.verify(login.token,login.page)
     const result=store.view(owner,s.world,undefined,options)
     if(cloud&&!s.done)result.measure=true
     return result
   }catch(e){
     if(e instanceof TalkFault||store.auth&&e.status===401)throw e
     throw retry(s)
   }finally{
     if(s?.lease)store.release(s)
   }
 }
 return {act,version:24,close:store.close,...store.control&&{admin:store.control.admin},...cloud&&{worldModes},...store.auth&&{
   accounts:store.auth,cleanExpired:store.purge,liveTrial:options.accountMode.kind==='liveTrial'}}
}

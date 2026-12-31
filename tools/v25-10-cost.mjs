// Offline only. No database, credentials, provider or environment lookups.
import {fileURLToPath} from 'node:url'
import {profile} from '../cloud-config.mjs'
import {price,priceDate} from '../cloud-cost.mjs'
import {accepts,providerFor} from '../model-providers.mjs'

const model='deepseek-flash',provider=providerFor('deepseek')
// ECONOMICS.md, V25.0, one anonymized DeepSeek sample per stage. Reuse
// the provider counts, never the local estimates or a controlled usage tail.
const example={
 director:{input:5332,output:2855,cached:0},
 open:{input:3051,output:297,cached:0},
 chat:{input:3421,output:32,cached:2688}
}
const amount=n=>Number.isSafeInteger(n)&&n>=0
// One unit is CNY 0.00000001. Keep signed-off rates to their full precision.
const units=n=>Math.round(n*1e8)
const cny=n=>n/1e8
const rounded=n=>cny(units(n))

export function quote(batch){
 if(batch!==1&&batch!==2)throw RangeError('实验批次只接受数字 1 或 2')
 const counts=batch===1?{director:2,open:6,chat:0}:{director:3,open:3,chat:6}
 const {models,budget:{context,margin,outputs}}=profile('deepseek')
 let calls=0,input=0,output=0,cached=0,outputCap=0,ceiling=0
 for(const [kind,n] of Object.entries(counts)){
   if(models[kind]!==model)throw Error('实验模型已变，请先复核价表')
   calls+=n
   input+=n*example[kind].input
   output+=n*example[kind].output
   cached+=n*example[kind].cached
   outputCap+=n*outputs[kind]
   // Count the entire context as input AND add the full output cap, even
   // though the local window already reserves output and a safety margin.
   const high=price({model,input:context,output:outputs[kind],cached:0}).maxCny
   if(!Number.isFinite(high)||high<=0)throw Error('无法核定当前配置的估算上界')
   ceiling+=n*units(high)
 }
 const ref=price({model,input,output,cached})
 const hit=price({model,input,output,cached:input})
 const miss=price({model,input,output,cached:0})
 // Sensitivity case, not observed usage. Include longer openings and chats
 // than the historical 297/32-token example, with no assumed cache discount.
 const longer={input:6000*counts.director+4500*counts.open+9000*counts.chat,
   output:3000*counts.director+1500*counts.open+1000*counts.chat,cached:0}
 const scenario=price({model,...longer})
 return {batch,model,priceDate,counts,calls,context,margin,outputCap,
   reference:{input,output,cached,offPeakCny:rounded(ref.minCny),peakCny:rounded(ref.maxCny),
     allCachedOffPeakCny:rounded(hit.minCny),noCachePeakCny:rounded(miss.maxCny)},
   longer:{...longer,offPeakCny:rounded(scenario.minCny),peakCny:rounded(scenario.maxCny)},
   floorCny:0,ceilingCny:cny(ceiling),actualCny:null,
   assumptions:[
     '按本机价表估算人民币。历史参考取 ECONOMICS.md 中 V25.0 各阶段一次用量，续聊仅输出 32 个词元。',
     '参考区间两端保持同一用量，分别假设空闲时段全部命中缓存、高峰全部未命中。未派发时费用下限为零。',
     '长回复情形假设每次设计、开场、续聊输入和输出分别为 6000/3000、4500/1500、9000/1000，全部未命中。',
     '审核上界按高峰每次全窗口输入、零缓存、另加各阶段输出上限估算。分词、计费和模型若变化需复核，无法硬性限制账单。',
     '仅含计划派发。失败、重试和整理均占用派发次数，不能另行追加。',
     batch===1?'假设固定世界已获准复用，无额外设计。':'假设可以沿用第一批丁组。若缺失，另建一局需另行核准。'
   ]}
}

// Supply raw stage metrics, including failed attempts. No identifiers,
// request bodies or arbitrary supplier strings pass through this summary.
export function account(records){
 if(!Array.isArray(records))throw TypeError('请提供派发计量数组')
 const sources=new Set(),names=new Set()
 const result={priceDate,model,dispatched:0,failed:0,unfinished:0,missingUsage:0,missingCache:0,missingModel:0,
   knownInput:null,knownOutput:null,knownCached:null,aliasResponses:0,unsupportedModel:0,
   periodPending:0,unpriced:0,priced:0,actualCny:null}
 let low=0,high=0,known=0
 for(const m of records){
   if(typeof m?.dispatched!=='boolean')throw TypeError('记录缺少派发标志')
   if(!m.dispatched)continue
   result.dispatched++
   if(m.status==='failed')result.failed++
   else if(m.status!=='ok')result.unfinished++
   const live=m.source==='deepseek'
   sources.add(live||m.source==='controlled'?m.source:'unknown')
   const usage=amount(m.input)&&m.input>0&&amount(m.output)
   const cache=usage&&amount(m.cached)&&m.cached<=m.input
   if(!usage)result.missingUsage++
   else{
     result.knownInput=(result.knownInput??0)+m.input
     result.knownOutput=(result.knownOutput??0)+m.output
     if(cache)result.knownCached=(result.knownCached??0)+m.cached
     else result.missingCache++
   }
   const missing=m.returnedModel==null||m.returnedModel===''
   const supported=m.model===model&&(missing||accepts(provider,model,m.returnedModel))
   if(missing)result.missingModel++
   if(!supported)result.unsupportedModel++
   if(!missing&&supported){
     names.add(m.returnedModel)
     if(m.returnedModel!==model)result.aliasResponses++
   }
   if(!live||!usage||missing||!supported){result.unpriced++;continue}
   // The price helper preserves period uncertainty. If only cache usage
   // is missing, bound it by all hits and all misses, never impute zero.
   const a=price(cache?m:{...m,cached:m.input}),b=cache?a:price({...m,cached:0})
   const min=a.estimateCny??a.minCny,max=b.estimateCny??b.maxCny
   if(!Number.isFinite(min)||!Number.isFinite(max)){result.unpriced++;continue}
   low+=units(min)
   high+=units(max)
   if(a.pricePending==='period')result.periodPending++
   if(cache&&Number.isFinite(a.estimateCny)){
     known+=units(a.estimateCny)
     result.priced++
   }
 }
 return {...result,source:sources.size>1?'mixed':[...sources][0]??null,
   returnedModels:[...names],modelChanged:names.size>1,
   minCny:result.unpriced?null:cny(low),maxCny:result.unpriced?null:cny(high),
   knownEstimateCny:result.priced?cny(known):null,
   estimateCny:result.priced===result.dispatched?cny(known):null}
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2)
 if(args.length===0)console.log(JSON.stringify([quote(1),quote(2)],null,2))
 else if(args.length===1&&['1','2'].includes(args[0]))console.log(JSON.stringify(quote(Number(args[0])),null,2))
 else{
   console.error('用法 node tools/v25-10-cost.mjs [1|2]')
   process.exitCode=1
 }
}

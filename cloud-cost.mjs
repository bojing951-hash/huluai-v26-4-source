import {qwen as models,flash} from './model-providers.mjs'

// V26.4 beta. Fixed player points per dispatch, independently of the
// provider invoice. Prices below use tenths of CNY per million tokens.
// Reference size is 5k uncached input + 1k output, rounded up to 0.001 CNY.
// Keep v1 fixed for existing batches. A different provider requires a
// distinct per-dispatch tariff snapshot before enabling mixed routing.
const card=(id,name,edition,input10,output10)=>Object.freeze({
 id,name,edition,points:Math.ceil((5*input10+output10)/10)
})
const activeCard=card(flash,'DeepSeek','Flash',20,80)
export const pointPlan=Object.freeze({
 version:'v264-p1',active:activeCard.id,items:Object.freeze([
   activeCard,
   card('doubao-seed-2.0-mini','豆包','Seed 2.0 Mini',2,20),
   card(models[1],'千问','3.8 Flash',8,27),
   card('hy3-preview','腾讯混元','Hy3 Preview',12,40),
   card('glm-5.3-flashx','智谱','GLM-5.3-FlashX',20,70)
 ])
})
export function pointBalance(limit,used,required){
 if(!Number.isSafeInteger(limit)||limit<1||limit>50||!Number.isSafeInteger(used)||used<0||used>limit||
   ![1,2].includes(required))throw Error('积分数据无效')
 const rate=activeCard.points
 return {version:pointPlan.version,limit:limit*rate,used:used*rate,remaining:(limit-used)*rate,required:required*rate}
}

// Beijing standard online rates, CNY / million tokens. No discount is
// inferred from a missing usage field or a provider-specific cache rate.
export const priceDate='2026-12-28'
// Chinese holiday exceptions are not inferred. During possible peak
// periods report both endpoints until the provider statement is available.
function offPeak(start,ms){
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(ms)||ms<0||ms>=86400000)return false
 const local=new Date(start+8*3600000)
 const day=local.getUTCDay()
 if(!Number.isFinite(day))return false
 const hour=local.getUTCHours()+local.getUTCMinutes()/60+local.getUTCSeconds()/3600+local.getUTCMilliseconds()/3600000
 const end=hour+ms/3600000
 if(end>=24)return false
 return day===6||day===0||end<9||hour>=12&&end<14||hour>=18
}
export function price({model,input,output,cached,started,ms}){
 const result={priceDate,estimateCny:null,listCny:null}
 const unknown=reason=>({...result,pricePending:reason})
 if(!Number.isSafeInteger(input)||input<=0||!Number.isSafeInteger(output)||output<0)return unknown('usage')
 if(model===flash&&input<=1000000){
   if(!Number.isSafeInteger(cached)||cached<0||cached>input)return unknown('cacheUsage')
   const low=((input-cached)+cached*.02+output*4)/1e6
   if(!offPeak(started,ms))return {...unknown('period'),minCny:low,maxCny:2*low}
   return {...result,estimateCny:low,listCny:(input+output*4)/1e6}
 }
 if(!models.includes(model)||input>1000000)return unknown('price')
 // The published bands use K/M. Leave ambiguous boundary cases for
 // reconciliation instead of assigning the lower tier optimistically.
 if(model===models[0]&&(input>32000&&input<=32768||input>256000&&input<=262144))return unknown('tier')
 const [i,o]=model===models[1]?[.8,2.7]:input<=32000?[.2,.8]:input<=256000?[.6,2.4]:[1.2,4.8]
 result.listCny=(input*i+output*o)/1e6
 if(!Number.isSafeInteger(cached)||cached<0||cached>input)return unknown('cacheUsage')
 if(cached&&model===models[1])return unknown('cachePrice')
 result.estimateCny=((input-cached)*i+cached*i*.2+output*o)/1e6
 return result
}

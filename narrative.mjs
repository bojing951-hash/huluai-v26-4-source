import {checkPublicText,relativePeriod} from './director.mjs'
import {checkHoldings} from './memory.mjs'
export const textSchema={type:'object',properties:{story:{type:'string',minLength:1,maxLength:450}},required:['story'],additionalProperties:false}
const openingFields={when:80,place:80,role:96,resources:300,contact:80,ties:220,situation:350,story:450}
// Only resolve explicit initial possession conflicts. A later acquisition
// remains possible and must never be undone by the original brief.
function initialResources(value,brief=''){
 for(const [,name] of brief.matchAll(/(?:^|[，。；,\s])(?:我)?(?:没有|不持有|无)([一-龥]{2,12})(?=[，。；,\s]|$)/gu)){
   value=value.split(/([，。；、,\s])/).map(part=>
     new RegExp('^(?:我)?(?:拥有|持有|有|有限|获准|获得|已取得|持有有限的?)?(?:的)?'+name+'$').test(part)?'没有'+name:part
   ).join('')
 }
 if(value.length>openingFields.resources)throw Error('format')
 return value
}
export const openingSchema={...textSchema,properties:Object.fromEntries(Object.entries(openingFields).map(([k,maxLength])=>[k,{type:'string',minLength:1,maxLength}])),required:Object.keys(openingFields)}
const atlasKeys=['institutions','physics','neighbor','route','figure','drive','faction','interest']
const atlas={type:'object',properties:Object.fromEntries(atlasKeys.map(k=>[k,{type:'string',maxLength:240}])),required:atlasKeys,additionalProperties:false}
export const indexedOpening={...openingSchema,properties:{...openingSchema.properties,atlas},required:[...openingSchema.required,'atlas']}
export function render(s,p,raw,event,system){
 if(typeof raw?.story!=='string'||!raw.story.trim()||raw.story.length>450)throw Error('format')
 let story=raw.story.trim(),profile
 const recent=s.turns.slice(0,p.retry?-1:undefined).filter(t=>t.mode!=='ask'&&t.mode!=='open').slice(-2)
 if(s.bible?.edition===2&&['open','pass'].includes(p.mode)){
   const scene=[story,raw.situation,raw.speech].join('\n')
   if(/(?:我|你)(?:又|随即|连忙|立刻|主动|悄悄|死死|偷偷|小心翼翼地)?(?:咬住|强迫自己|摸了摸|伸手|掏出|选择了|下定决心|转身|拔出|蹲下|躲到|决定|屏住|[^。！？\n]{0,10}窥探)|(?:你|我)的结局只有一个|必须立刻做出反应/.test(scene))throw Error('format')
 }
 if(p.mode==='ask'&&recent.some(t=>t.action===story||(story.length>=16&&t.story===story)))throw Error('format')
 if(p.mode==='pass'&&recent.some(t=>t.story.split(/[。！？]/).some(line=>line.length>=24&&story.includes(line))))throw Error('format')
 if(p.mode==='pass'&&/(?:我|你)(?:们)?(?:又|随即|继续|便|立刻|共同|一起|主动|重新)?(?:接过|收下|交给|答应|支付|付了|购买|整理|完成了|出发|动身|前往|签下|签了|同意了)/.test(story))throw Error('format')
 if(p.mode==='open'){
   profile={}
   for(const [key,max] of Object.entries(openingFields)){
     const v=raw[key]
     if(typeof v!=='string'||!v.trim()||v.length>max)throw Error('format')
     if(/^[{\[]/.test(v.trim())||(/(?:[a-z]+\s+){4}/i.test(v)&&!/[\u4e00-\u9fff]/.test(v)))throw Error('format')
     profile[key]=relativePeriod(v.trim(),s)
   }
   if(s.bible?.edition===2){
     const supplied=[s.brief,s.setting.rule,s.setting.background].join('\n')
     if(!/任务|委托|差事|使命/.test(supplied)&&/(?:今日|今天的?|本次|你的|我的)任务(?:是|为|[：:])|(?:你|我)已(?:经)?接下/.test(profile.situation+story))throw Error('format')
     // Mark an unsourced fictional calendar as a simulation detail.
     const date=profile.when.match(/[^，。·、\n]{2,16}历\s*\d+\s*年/)?.[0]
     if(date&&!/公历|农历|阳历|阴历|模拟/.test(date)&&!supplied.includes(date))
       profile.when=profile.when.replace(date,date+'（模拟纪年）')
   }
   profile.resources=initialResources(profile.resources,s.brief)
   story=profile.story
 }
 if(p.mode==='talk'){
   const reply=story.replace(/我(?:点点头，)?(?:说|回答|答道)[：，]“[^”]*”/g,'')
     .replace(/，?“[^”]*”\s*我(?:回答道?|答道|说)。(?:\s*)/g,'')
     .split(/(?<=[。！？])(?!”)|(?<=”)/).filter(line=>!/^\s*我(?:回答|点头|点点头|同意|表示同意|决定|答应|打算|承诺|接受|选择|接过|付了)/.test(line)).join('').trim()
   if(!reply||/我(?:表示同意|决定要|下定决心)/.test(reply))throw Error('format')
   story=reply
 }else if(p.mode!=='ask'){
   const safe=story.split(/(?<=[。！？!?\n])/).map(v=>{
     if(/(?:是否|要不要|要我|你想|你愿意|你会|你打算|接下来|该如何|怎么做|继续前进).*[？?]$/.test(v))return ''
     const cut=v.search(/(?:[，,](?:我|你)?|我|你)(?:便|最终|于是|立刻|只好|不得不)?(?:决定|打算|答应|许诺|承诺|发誓|选择了|下定决心)|你的任务是|接下来你必须|(?:^|，)继续前进[？?]/)
     return cut<0?v:cut>1&&/[，,]/.test(v[cut])?v.slice(0,cut)+'。':''
   }).join('').trim()
   if(!safe)throw Error('format')
   story=safe
 }
 story=checkHoldings(s,p,story)
 const adjusted=story!==raw.story.trim()||!!profile&&Object.keys(profile).some(k=>profile[k]!==raw[k].trim())
 if(profile){
   profile.story=story
   story=[profile.role+' · '+profile.when+' · '+profile.place,profile.situation,profile.resources,profile.contact,profile.ties,story].join('\n')
 }
 if(event&&raw.speech.trim()&&!adjusted){
   const quote=raw.speech.trim().replace(/^[“「‘]|[”」’]$/g,'')
   const heard=quote.length>=8&&s.turns.slice(0,p.retry?-1:undefined).slice(-2).some(t=>t.story.includes(quote))
   const repeated=quote.length>=12&&story.includes(quote.slice(0,12))
   if(!heard&&!repeated&&!story.includes(quote))story+='\n“'+quote+'”'
 }
 checkPublicText(story,s,system)
 return {story,adjusted,...(profile?{profile}:{})}
}

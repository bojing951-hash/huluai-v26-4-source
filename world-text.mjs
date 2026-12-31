import {timeText} from './time.mjs'
import {checkPublicText} from './director.mjs'
import {ensure,entity,perception,numeric,available,seen,valueOf} from './world-state.mjs'

// Resolve only a fixed field on an observed object. Never evaluate model text.
const ref=/\{\{([\p{L}][\p{L}\p{N}_-]{0,39})\.(\w+)\}\}/gu
const actual=/\d|[零〇一二两三四五六七八九十百千万亿半壹贰叁肆伍陆柒捌玖拾佰仟]+个?(?:分钟|小时|日后|天|周|月|年|元|%|％)/
export function display(s,before,after,system){
 const privateValues=new Set()
 const units=new Set()
 for(const n of after.nodes){
   if(!seen(n)){
     const old=perception(after,n.id)
     for(const key of ['name','value'])if(n[key]&&old?.[key]!==n[key])privateValues.add(n[key])
   }else if(numeric(n))units.add(n.unit)
 }
 const guard=value=>{
   checkPublicText(value,s,system)
   for(const word of privateValues)if(word.length>=2)ensure(!value.includes(word),'knowledge')
   return value
 }
 function plain(text){
   const flat=text.normalize('NFKC').replace(/^\s*\d+\.\s+/gm,'')
     .replace(/(?:第\s*(\d+)\s*轮|(?:轮次|turn)\s*[:#：]?\s*(\d+))/gi,(m,i,j)=>s.turns[Number(i||j)]?'':m)
     .replace(/[\s,*_\x60~，]/g,'')
   ensure(!/[{}]/.test(flat),'reference')
   ensure(!actual.test(flat)&&!/[零〇一二两三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟]{4,}/.test(flat),'number')
   for(const unit of units)for(const m of flat.matchAll(/[零〇一二两三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟]+/g)){
     ensure(!flat.slice(m.index+m[0].length).startsWith(unit),'number')
   }
 }
 function field(_,id,key){
   if(id==='time'){
     const times={elapsed:after.elapsed-before.elapsed,total:after.elapsed,remaining:after.remaining}
     ensure(Object.hasOwn(times,key),'reference')
     return times[key]?timeText(times[key]):'0分钟'
   }
   const n=perception(after,id),old=perception(before,id)
   ensure(n,'reference')
   if(key==='name')return n.name
   if(key==='value')return valueOf(n)
   ensure(numeric(n),'reference')
   if(key==='after')return valueOf(n)
   if(key==='available')return available(after,n)+n.unit
   ensure(numeric(old)&&old.unit===n.unit,'reference')
   if(key==='before')return valueOf(old)
   ensure(key==='change','reference')
   const d=n.amount-old.amount
   return (d>0?'+':'')+d+n.unit
 }
 function render(text,hypothesis=false){
   ensure(typeof text==='string')
   for(const line of text.split('\n')){
     if(hypothesis&&/^(假设|报价|预测)｜[^|｜]+$/.test(line)&&!/[{}]/.test(line))continue
     plain(line.replace(ref,''))
   }
   return guard(text.replace(ref,field))
 }
 return {guard,render,plain}
}
export function checkVisible(s,before,after,system,stage){
 const d=display(s,before,after,system)
 const lines=[]
 const add=(label,...items)=>{
   stage?.('field.'+label)
   for(const text of items)d.plain(text)
   lines.push(...items)
 }
 add('identity',after.role,after.place)
 for(const n of after.nodes){
   if(!seen(n)||n===entity(before,n.id)&&before!==after)continue
   add('name',n.name,n.group,...n.aliases)
   add('meaning',n.meaning)
   add('reason',n.reason,...(n.uses||[]))
   if(numeric(n))add('unit',n.unit)
   else add('value',n.value)
 }
 for(const term of after.terms)add('term',term.name,term.detail)
 stage?.('field.privacy')
 d.guard(lines.join('\n'))
 return d
}

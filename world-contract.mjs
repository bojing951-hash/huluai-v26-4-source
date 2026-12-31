// Model contract for V23 only. No client or model-supplied executable code.
import {chatOpening} from './chat.mjs'
import {ensure,canUse,seen} from './world-state.mjs'
const obj=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const list=(items,maxItems=32)=>({type:'array',items,maxItems})
const text=(minLength=1,maxLength=120)=>({type:'string',minLength,maxLength})
const choice=(...values)=>({type:'string',enum:values})
const int=(minimum=-1e12,maximum=1e12)=>({type:'integer',minimum,maximum})
const id=text(1,40),optional=text(0,40),description=text(1,480),body=text(1,32000)
const visibility={scope:choice('公开','限知','传闻','认知'),known:list(id)}
// The opening's descriptive name defines the field. A later change of
// meaning is an explicit, versioned event rather than another copy of value.
const field={id,name:text(1,60),owner:id,group:text(1,50),...visibility}
// Exclude unescaped JSON string terminators as well as literal digits.
// A separate numeric field carries quantities. These are short text states.
const qualitative={...description,pattern:'^[^"0-9０-９]+$'}
const thing=obj({...field,kind:choice('人物','组织','关系','状态','阶段','技能','依据','事实','协议'),value:qualitative,aliases:list(id),link:optional})
// A new record may be historical at the time we first encounter it.
thing.properties.valid={type:'boolean'}
const account={anyOf:['资源','指标'].map(kind=>obj({kind:choice(kind),...field,amount:kind==='资源'?int(0):int(),unit:text(1,12),
 access:kind==='资源'?choice('自有','职权','只读'):choice('只读'),floor:int(0),limit:int(0),uses:list(id)}))}
const term=obj({id,name:id,detail:description,target:optional,delta:int(),unit:optional,
 first:optional,interval:optional,purpose:optional,party:optional})
const activity={name:id,kind:choice('流入','消耗','损耗','他方'),limit:int(1),purpose:optional,actor:id}
const basis=obj({id,target:id,...activity})
const personal=obj({kind:choice('本人自由支配'),id,name:id,group:id,amount:int(0),unit:text(1,12),
 bases:list(obj({name:id,kind:choice('流入','消耗','损耗'),limit:int(1)}))})
const permit=obj({id,role:id,limit:int(1),uses:list(id)})
const initialAccount={anyOf:[personal,...account.anyOf.map(schema=>obj({...schema.properties,bases:list(obj(activity)),
 ...(schema.properties.kind.enum.includes('资源')?{permits:list(permit)}:{})}))]}
const {when,role,place,contact,ties,title,atlas,story,situation}=chatOpening.properties
// Do not ask for a second balance or permission summary. Both projections
// are derived from the opening accounts.
const opening=obj({title,role,when,place,board:obj({accounts:list(initialAccount),items:list(thing),
 terms:list(term)}),contact,ties,situation:{...situation,pattern:qualitative.pattern},
 atlas,story:{...story,pattern:qualitative.pattern}})
const expense=obj({target:id,amount:int(1),unit:id,purpose:optional})
const meta={ideas:list(obj({name:id,detail:description,expenses:list(expense)})),withdraw:list(id),
 preferences:list(obj({name:id,value:text(0,500)})),focus:list(obj({op:choice('聚焦','返回','全局'),topic:text(0,80)}),4)}
const length=rest=>obj({unit:choice('分钟','小时','天','周','月','季度','年',...rest),
 amount:{type:'number',minimum:0,maximum:52560000}})
const duration=length([])
const common={id,after:duration,actor:id,ref:optional,reason:description,...visibility,uses:list(id)}
const event=(types,fields={})=>obj({op:choice(...types),...common,...fields})
const target={target:id}
const events=list({anyOf:[
 event(['增减'],{...target,delta:int(),unit:id,purpose:optional}),
 event(['到期','暂停','恢复','解除','豁免','失效','回归','归档','通知','授权','撤权','完成','受阻'],target),
 event(['变更','更正','改名','分组','含义','单位','身份','位置','行动','回忆'],{...target,value:description}),
 event(['新增'],{item:thing}),
 event(['登记'],{account}),
 event(['设立'],{basis}),
 event(['约定','改约'],{term})
]},100)
const decision=obj({id,item:description,reference:optional,result:description})
const time={span:length(['剩余时间']),stops:list(obj({after:duration,reason:description}),1),
 until:list(obj({kind:choice('至少','至多','到期','行动','完成','受阻'),target:id,value:int()}),1)}
const tail={events,external:text(0,2000),reply:body}
const turn={anyOf:[
 obj({effect:choice('仅交流'),reply:body}),
 obj({effect:choice('讨论'),...meta,reply:body}),
 obj({effect:choice('时间流逝','人物交谈'),...time,...meta,...tail}),
 obj({effect:choice('实际行动'),...time,...meta,decisions:list(decision),...tail})
]}
// A model may refer to a registered source rather than copying its immutable
// actor, target, purpose and reason into every line of a routine report.
export function worldSchema(open,before){
 if(open)return opening
 if(!before)return turn
 const variants=[]
 const reply=before.nodes.some(n=>/\d/.test(n.id))?body:{...body,pattern:qualitative.pattern}
 const assets=before.nodes.filter(n=>seen(n)&&canUse(before,n))
 if(assets.length)variants.push(obj({effect:choice('即时支出'),id,item:qualitative,reference:optional,
   target:choice(...assets.map(n=>n.id)),amount:int(1),unit:id,purpose:optional,reply}))
 if(before.bases.length){
   const flow=obj({id,ref:choice(...before.bases.map(b=>b.id)),delta:int(),unit:id})
   variants.push(obj({effect:choice('自然推进'),span:time.span,flows:list(flow),reply}))
 }
 return {anyOf:[...turn.anyOf.slice(0,2),...variants,...turn.anyOf.slice(2)]}
}
export function parse(schema,raw){
 if(schema.anyOf){
   const type=schema.anyOf.find(x=>['effect','op','kind'].some(k=>x.properties[k]?.enum.includes(raw?.[k])))
   ensure(type)
   return parse(type,raw)
 }
 if(schema.type==='object'){
   ensure(raw&&typeof raw==='object'&&!Array.isArray(raw))
   ensure(Object.keys(raw).every(k=>Object.hasOwn(schema.properties,k)))
   return Object.fromEntries(Object.entries(schema.properties).filter(([k])=>Object.hasOwn(raw,k)||schema.required.includes(k))
     .map(([k,field])=>[k,parse(field,raw[k])]))
 }
 if(schema.type==='array'){
   ensure(Array.isArray(raw)&&raw.length<=schema.maxItems)
   return raw.map(v=>parse(schema.items,v))
 }
 if(schema.type==='boolean'){
   ensure(typeof raw==='boolean')
   return raw
 }
 if(schema.type==='integer'||schema.type==='number'){
   ensure((schema.type==='integer'?Number.isSafeInteger(raw):Number.isFinite(raw))&&raw>=schema.minimum&&raw<=schema.maximum)
   return raw
 }
 ensure(typeof raw==='string')
 const v=raw.trim(),size=[...v].length
 ensure(schema.enum?schema.enum.includes(v):!(size<schema.minLength||size>schema.maxLength))
 return v
}

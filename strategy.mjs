// Contract for the execution stage. It never constrains the generated manual.
import {checkPublicText} from './director.mjs'
import {transferConstraint} from './memory.mjs'

const text=(maxLength,minLength=1)=>({type:'string',minLength,maxLength})
const choice=(...values)=>({type:'string',enum:values})
const integer=(minimum=-1e12,maximum=1e12)=>({type:'integer',minimum,maximum})
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const list=(items,maxItems=6)=>({type:'array',items,maxItems})
const name=text(24)
const account=object({name,kind:choice('资源','指标'),amount:integer(),unit:text(10)})
const work=object({name,detail:text(100),days:integer(0,36500),account:text(24,0),everyDays:integer(0,36500),change:integer()})
const board=object({scope:text(150),accounts:list(account,10),ongoing:list(work)})
const owned=object({...account.properties,owner:name,access:choice('自有','职权','只读'),
  floor:integer(0),limit:integer(0),uses:list(name)})
const faction=object({name,activity:text(50),stock:integer(0),net:integer(),cost:integer(0),
  everyDays:integer(1,3650),input:text(24,0),threshold:integer(),output:name,delta:integer(),goal:integer()})
const governed=object({...board.properties,accounts:list(owned,12),factions:list(faction,5)})
// Opening only. No turn can issue new drawing rights or edit these rules.
export const panels=list(object({name,fields:list(name,12)}),6)
const pool=object({name,amount:integer(0),capacity:integer(1),refill:integer(0),everyDays:integer(1,3650)})
const supply={pool:text(24,0),units:integer(0)}
const alternative=object({...Object.fromEntries(['activity','cost','input','threshold','output','delta','goal']
  .map(k=>[k,faction.properties[k]])),...supply})
const adaptive=object({...faction.properties,...supply,alternatives:list(alternative,3)})
export const livingBoard=object({...governed.properties,panels,pools:list(pool,6),factions:list(adaptive,5)})
const decision=object({item:text(60),result:text(140)})
const move=object({name,delta:integer(),reason:text(70)})
const control=object({name,op:choice('暂停','恢复','结束')})
const settlement=object({decisions:list(decision,10),external:text(220),stop:text(130,0),
  moves:list(move,12),start:list(work),controls:list(control,10)})

const managedSettlement=object({...settlement.properties,
 moves:list(object({...move.properties,purpose:text(24,0)}),12),
 start:list(object({...work.properties,mandate:name,purpose:text(24,0)}))})
export const strategyOpening=schema=>object({...schema.properties,board:governed})
export function cycleSchema(schema,p,managed=false){
 if(!p.window)return schema
 const properties={...schema.properties,settlement:managed?managedSettlement:settlement}
 if(p.mode==='pass'){
   // No discretionary project creation, cancellation or orders while waiting.
   const noOrders={...properties.settlement.properties}
   for(const key of ['decisions','controls','start'])noOrders[key]={...noOrders[key],maxItems:0}
   if(managed)noOrders.moves={...noOrders.moves,maxItems:0}
   properties.settlement=object(noOrders)
 }
 return object(properties)
}

// Validate and whitelist generated fields even if a provider ignores its schema.
export function read(schema,value,publish){
 if(schema.type==='object'){
   if(!value||typeof value!=='object'||Array.isArray(value))throw Error('format')
   return Object.fromEntries(Object.entries(schema.properties).map(([k,field])=>[k,read(field,value[k],publish)]))
 }
 if(schema.type==='array'){
   if(!Array.isArray(value)||value.length>schema.maxItems)throw Error('format')
   return value.map(v=>read(schema.items,v,publish))
 }
 if(schema.type==='integer'){
   if(!Number.isSafeInteger(value)||value<schema.minimum||value>schema.maximum)throw Error('format')
   return value
 }
 if(typeof value!=='string')throw Error('format')
 const v=value.trim()
 if(schema.enum?!schema.enum.includes(v):v.length<schema.minLength||v.length>schema.maxLength)throw Error('format')
 if(v)publish(v)
 return v
}
// Reuse the exact account and project contracts. Chat may mix several
// decisions, edits and questions in a single model response.
export function chatLedger(managed){
 const {moves,start,controls}=(managed?managedSettlement:settlement).properties
 // The chat output budget bounds each array. The engine separately enforces
 // the total number of concurrent jobs and all per-account limits.
 const items=field=>({type:'array',items:field.items})
 const task=managed?object({...start.items.properties,mandate:text(24,0)}):start.items
 return {moves:items(moves),start:list(task,40),controls:items(controls),
   revise:list(object({name,detail:text(180),days:integer(0,36500),everyDays:integer(0,36500),change:integer()}),40)}
}
const unique=rows=>{if(new Set(rows.map(r=>r.name)).size!==rows.length)throw Error('format')}
function normalize(rows){
 unique(rows)
 for(const w of rows){
   if(!w.change){w.account='';w.everyDays=0}
   else if(!w.everyDays||!w.account)throw Error('format')
 }
}
function guard(s,system){
 return v=>checkPublicText(v,s,system)
}
export function readBoard(raw,s,system,living=false){
 if(!raw.board)return
 const enhanced=living&&Array.isArray(raw.board.factions)&&('pools' in raw.board||'panels' in raw.board||
   raw.board.factions.some(f=>f&&('pool' in f||'units' in f||'alternatives' in f)))
 const value=enhanced?{panels:[],pools:[],...raw.board,factions:raw.board.factions.map(f=>({
   pool:'',units:0,alternatives:[],...f}))}:raw.board
 const data=read(enhanced?livingBoard:Object.hasOwn(raw.board,'factions')?governed:board,value,guard(s,system))
 if(enhanced)unique(data.pools)
 if(data.factions)unique(data.factions)
 unique(data.accounts)
 normalize(data.ongoing)
 return data
}
export function readOrder(raw,s,p,system){
 if(!p.window)return
 const data=read(s.runtime?.society?managedSettlement:settlement,raw.settlement,guard(s,system))
 normalize(data.start)
 unique(data.controls)
 const accounts=s.runtime.assets
 if(p.mode==='pass'&&data.decisions.length)throw Error('format')
 if(p.mode==='act'&&!data.decisions.length)throw Error('format')
 if(p.mode==='pass'||raw.outcome==='未成'){
   if(data.start.length||data.controls.length||data.moves.some(m=>!accounts.some(a=>a.name===m.name&&a.kind==='指标')))throw Error('format')
 }
 const transfer=transferConstraint(s,p)
 if(transfer&&raw.outcome!=='未成'){
   const moves=data.moves.filter(m=>m.name===transfer.name)
   if(moves.length!==1||moves[0].delta!==transfer.left-transfer.amount)throw Error('format')
 }
 if(data.stop&&raw.minutes===p.window)data.stop=''
 if(!data.stop)raw.minutes=p.window
 return data
}

const workRule='持续事项用 name 唯一命名，detail 写依据和持续影响。days 是总工期天数，长期有效填 0。若有明确的固定收支，account 必须是账上原名，everyDays 为间隔天数，change 为每次的有符号整数变动，收入正支出负。无收支填空串、0、0。'
export const openingRule='【期初局势】用 board 给玩家决策依据。scope 说明角色能调动什么、权力止于何处。accounts 只列已知可计量的资源和与身份有关的公开指标，amount 是期初整数，unit 为单位。未知不填，公私分开。ongoing 只列原本就存在的事务或稳定收支。'+workRule+'没有就填空数组，禁止替玩家设定目标或任务。'+`
每个账户名唯一。owner 为所有者。本人资源填本人、自有。受托财物填机构名、职权、正整数月限额 limit 与非空用途列表 uses。floor 是保留额。无保留或无限额填 0，无用途限制填 []。他人资源和指标均只读，limit 和 floor 填 0。
为世界中有依据的独立组织设置 factions，各自按自己的周期行动。只提供可见的活动名称 activity。stock 是内部行动资源，net 是每周期净补充，cost 是每次投入，everyDays 是周期间隔。可选前提 input 必须是公开指标原名，达到 threshold 才行动，无前提填空串和 0。output 为已列的公开指标原名，按非零 delta 改变，达到 goal 暂停。没有合理依据可留空数组。不能虚构玩家拥有这些组织。`
export const authorityRule='权属与各方由程序维护。一次变化 moves 只用于自有或职权范围的资源，purpose 须逐字取自该账目用途，无限制填空串。每项新事务 start 另填授权账目名 mandate 与用途 purpose。只能作用于相同资源或通过实际进展影响公开指标。不得直接改指标或改写已登记资产。各方自行结算，禁止在 moves、updates 中重复结算或披露其内部数据。'
export const cycleRule=`【本期结算】从最近存档出发。先评估权限、一次性成本、现行政策与他人意愿，再让各方在同一时段独立发展。只汇报有依据的变化，平稳也可。禁止强制事件和路线。story 只概括新局势与后续影响，不复述数字表。后台动机绝不对外展示。
settlement 中所有内容都给玩家看。decisions 逐项写出玩家明确下达的决策 item 与执行结果 result；external 写可获知的外部发展及原因。不需新授权时 stop 填空串，按指定的分钟数结束。需要另行决断时提前停下，stop 说明要玩家决定什么，minutes 写实际耗时。
moves 只记本期一次性变化，name 使用现有账目原名、delta 为整数增减量，reason 为依据。余额由程序计算，别重复写入 updates。未成或旁观时不得动用玩家资源。updates 仍记人物、位置、事实等已知变化。
start 仅写本期获准新设的持续事务。已有事务自动运行，不能重复启动、扣费或直接改进度。controls 只记录玩家明确要求暂停、恢复或结束的已有事务。无变化一律用 []。\n`+workRule

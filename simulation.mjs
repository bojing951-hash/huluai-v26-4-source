import {duration} from './time.mjs'
import {updatesSchema,transferConstraint} from './memory.mjs'
import {worldContext} from './bible.mjs'
import {snapshotContext} from './snapshots.mjs'

// The model proposes a ruling before writing any prose. Resolve it locally
// against the saved clock, action permissions and cast, in the same request.
const outcomes=['成立','部分成立','未成','交谈','经过']
const actors=['人物','联系人','势力','环境','无']
const text=(maxLength,minLength=0)=>({type:'string',minLength,maxLength})
const fields={
 outcome:{type:'string',enum:outcomes},minutes:{type:'integer',minimum:0,maximum:52560000},
 cause:text(100,1),actor:{type:'string',enum:actors},development:text(100),updates:updatesSchema,
 story:text(450,1),speech:text(160)
}
function allowed(mode){
 return mode==='act'?outcomes.slice(0,3):mode==='talk'?['交谈']:['经过']
}
export function eventSchema(p){
 const properties={...fields,outcome:{type:'string',enum:allowed(p.mode)},
   minutes:{type:'integer',minimum:p.mode==='pass'?1:0,maximum:Math.min(52560000,bound(p))}}
 return {type:'object',properties,required:Object.keys(properties),additionalProperties:false}
}
export const rulingRule=`按顺序生成中文 JSON。先裁定，再演绎。
outcome：实际行动按权限、地图、学习门槛、资产、他人利益和过去承诺裁定为成立、部分成立或未成。交谈只填交谈，旁观只填经过。
minutes：本轮实际经过的整数分钟，服从时间上限，遇到需要玩家抉择时提前停。cause：一句具体客观原因，禁止推理过程。
actor：选择一个自主变化来源，人物指设定人物，联系人指开局实际接触的熟人，另可选势力、环境或无。不同姓名视作不同个体。development：该方目前的实际动向，无则空串。结合上一动向、动机与时间决定延续、变化或结束，不能预排剧情。动向为后台信息，不能直接透露。
updates：只写可见且已经成立的事实。不要给观察、谈判、失败或等待虚构交易。金额为余额。
story：只把刚才的裁定写成玩家能感知的简短场景，不复述过往，不替玩家再作决定。speech：如有在场人物说话，单独写一句对方的原话，否则空串。不要把对白重复写入场景。`
export function classify(mode,action){
 if(mode==='ask')return mode
 const q=action.trim().replace(/^(?:请|帮我|我想|我先|我只想|我|只|先|\s)+/,'')
 if(/^(?:查看|查阅|对比|比较|估算|算算|了解|模拟|预估|分析一下|制定计划|假使|倘若|如果|本期还有|现在还有|当前还有|目前还有)/.test(q))return 'ask'
 if(/^(?:[【/]?(?:咨询|查询|询问一下|思考|推演|模拟一下|假设|假如|如果|分析|评估|游戏外|查看状态|查看存档|回顾|问一下|了解一下|若是|若我|假定|预测|预演|打算|计划|考虑|查看(?:当前|我的|资产|人物关系|时间|背包|库存))|能否|可否|能不能|可不可以|是否|还有多少|还剩几|还剩多少)/.test(q)||
    /(?:不要执行|不执行|不实际|仅讨论|仅推演|只是假设|会怎样|会发生什么|会怎么样|有哪些后果|可行吗|可以吗|行不行|能做到吗)/.test(q)||
    /^(?:知道|看看(?:我|自己|现在|当前|资产|状态)|了解|算一下|设想|能否|有没有|现在有几|现在有多少|预判|问问系统|帮忙推演|先做个推演|【询问】|【游戏外交流】)/.test(q))return 'ask'
 if(mode!=='act')return mode
 if(/^(?:我)?(?:等待|旁观|静观其变|什么都不做|不干预|快进|度过|推进时间|时间推进|【时间推进】)/.test(action))return 'pass'
 if(/^(?:【对话】|我?只?(?:对.{1,15}说|问|询问|向.{1,15}打听))/.test(action))return 'talk'
 if(/[？?]$/.test(q))return 'ask'
 return mode
}
function bound(p){
 if(p.mode==='ask')return 0
 if(p.window)return p.window
 const explicit=p.mode==='pass'||/最多|用时|花费|花上|用时不超过|持续|用(?:半|\d|[一二三四五六七八九十])/.test(p.action)?duration(p.action):0
 return explicit|| (p.mode==='talk'?60:p.pace==='close'?60:p.pace==='fast'?52560000:525600)
}
export function prepareSimulation(s,p){
 const state=s.runtime
 if(!state)return {}
 const current=snapshotContext(state)
 if(p.mode==='ask') {
   delete current.内部动向
   delete current.最近裁定
 }
 const payment=transferConstraint(s,p)
 return {当前存档:current,地理和角色:worldContext(s.bible,state,p.mode),本轮类型:p.mode,时间上限分钟:bound(p),
   账面余额优先:state.assets.filter(a=>Number.isFinite(a.amount)&&p.action.includes(a.name)).map(a=>{
     const right=current.权属与各方?.accounts.find(r=>r.name===a.name)
     return a.name+(right?'归'+right.owner+'，当前账面':'当前持有')+a.amount+a.unit+
        (right?'，'+right.access+'，可用'+right.available+right.unit:'')+'。被拒绝的转交不扣款，清点与查询必须按此数。'
   }),
   转交校验:payment&&(payment.left<0?'余额不足，必须判为未成':payment.name+'若完成转交则剩余'+payment.left+payment.unit)}
}
export function resolve(s,p,raw){
 if(p.mode==='ask'||p.mode==='open')return
 const {minutes,outcome,cause,actor,development,speech}=raw
 const payment=transferConstraint(s,p)
 if(payment?.left<0&&outcome!=='未成')throw Error('format')
 const valid=allowed(p.mode)
 if(!valid.includes(outcome)||!actors.includes(actor)||!Number.isSafeInteger(minutes)||minutes<0||
    minutes>Math.min(52560000,bound(p))||(p.mode==='pass'&&!minutes))throw Error('format')
 if(typeof cause!=='string'||!cause.trim()||cause.length>100||typeof development!=='string'||development.length>100||
    typeof speech!=='string'||speech.length>160)throw Error('format')
 const actorName=actor==='人物'?s.bible.people[0]?.name:actor==='联系人'?s.runtime.known.contacts[0]:actor==='势力'?s.bible.factions[0]?.name:'环境'
 if(actor!=='无'&&(!actorName||!development.trim()))throw Error('format')
 return {outcome,minutes,cause,actor:actor==='无'?'':actor,actorName:actor==='无'?'':actorName,
   development:actor==='无'?'':development}
}

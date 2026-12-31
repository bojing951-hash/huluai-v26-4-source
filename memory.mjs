// An append-only change log per turn; recompute the current view before a
// retry, so a discarded turn cannot leave facts in a parallel snapshot.
import {checkPublicText} from './director.mjs'
const kinds=['资源','能力','关系','承诺','势力','位置','时间','身份','事实']
const scalar=k=>['时间','位置','身份'].includes(k)
const string=maxLength=>({type:'string',minLength:1,maxLength})
export const updatesSchema={type:'array',maxItems:4,items:{type:'object',properties:{
   kind:{type:'string',enum:kinds},name:string(20),value:string(70)
 },required:['kind','name','value'],additionalProperties:false}}
export const stateRule='同时填 updates 数组。只记录正文中明确发生、玩家可知的持久变化，无变化填 []。kind 从资源、能力、关系、承诺、势力、位置、时间、身份、事实中选；name 为沿用的对象短名；value 写变化后的具体状态。没有实际发生的事不能入账。'
export function changes(s,p,raw,adjusted,system){
 if(['open','ask'].includes(p.mode))return []
 if(!Array.isArray(raw.updates)||raw.updates.length>4)throw Error('format')
 const rows=[]
 const blocked=raw.outcome==='未成'
 const balance=p.window||adjusted||blocked?null:transfer(s,p,raw.story)
 const observing=/只数|清点|数一遍|只看|只检查|盘点|登记|核对|核实|查账/.test(p.action)&&
    !/交给|赠予|卖出|买入|支付|花费|借出|收下|领取|换取|消耗/.test(p.action)
 for(const u of raw.updates){
  if(!kinds.includes(u?.kind)||typeof u.name!=='string'||typeof u.value!=='string'||
    !u.name.trim()||!u.value.trim()||u.name.length>20||u.value.length>70)throw Error('format')
  checkPublicText(u.name+' '+u.value,s,system)
  if(checkHoldings(s,p,u.value)!==u.value)continue
  if(blocked&&!['关系','事实','势力'].includes(u.kind))continue
  const asset=u.kind==='资源'&&s.runtime?.assets.find(a=>a.name===u.name.trim()&&Number.isFinite(a.amount))
  if(asset&&(p.window||asset.kind==='指标'))continue
  if(u.kind==='时间'&&raw.minutes!=null)continue
  if(balance&&u.kind==='资源')continue
  if(observing&&['资源','能力'].includes(u.kind))continue
  if(adjusted||/可能|假如|如果|预计|建议|也许/.test(u.value))continue
  if(p.mode==='talk'&&!['关系','事实'].includes(u.kind))continue
  if(p.mode==='pass'&&!['关系','事实','势力'].includes(u.kind))continue
  const entry={kind:u.kind,name:scalar(u.kind)?'当前':u.name.trim(),value:u.value.trim()}
  if(u.kind==='资源'){
    const m=entry.value.match(/^(?:仅剩|还有|还剩|剩余|余下|只剩|剩|现有|共)?\s*([0-9]{1,6}|[半零一二两三四五六七八九十])\s*([张枚本颗袋瓶块支件把个盒份双只卷条两斤匹粒])([^。]*)。?$/u)
    if(m&&(!m[3]||m[3]===entry.name))entry.balance={name:entry.name,amount:count(m[1]),unit:m[2]}
    if(asset&&s.runtime.board&&(!entry.balance||entry.balance.unit!==asset.unit||!Number.isInteger(entry.balance.amount)))throw Error('format')
  }
  rows.push(entry)
 }
 if(balance)rows.push(balance)
 return rows
}
export function ledger(turns){
 const current=new Map()
 let round=0
 for(const turn of turns){
  round++
  if(turn.mode==='ask')continue
  for(const item of turn.updates||[]){
    const key=item.kind+'/'+item.name
    current.delete(key)
    current.set(key,{...item,round})
  }
 }
 return [...current.values()]
}
export function activeState(turns){
 const state=ledger(turns)
 return state.length?state.map(u=>[u.kind,u.name,u.value]):undefined
}
// Preserve the complete host, original brief, opening, live ledger and this
// action. Evict only optional history. Never send a clipped binding rule.
export function fit(system,data,suffix,limit=4800){
 const format=()=>JSON.stringify(data)+suffix
 while(system.length+format().length>limit&&data.经历?.length)data.经历.shift()
 if(system.length+format().length>limit)delete data.历史结算仅供回顾不可重复执行
 if(system.length+format().length>limit)
   throw Object.assign(Error('当前规则与有效状态过长，本轮未执行。请缩短输入，存档仍保留。'),{status:422})
 return [{role:'system',content:system},{role:'user',content:format()}]
}

// For an explicit transfer of a countable item, simple integer arithmetic is
// more reliable than prose. Leave ambiguous trades to the ordinary ledger.
const digits='零一二三四五六七八九十'
const count=x=>x==='半'?0.5:/^\d+$/.test(x)?Number(x):digits.indexOf(x.replace('两','二'))
const quantity=/(?<![\d一二两三四五六七八九十百千万])([0-9]{1,6}|[半一二两三四五六七八九十])([张枚本颗袋瓶块支件把个盒份双只卷条两斤匹粒])/gu
export function inventoryFrom(s,p){
 const held=new Map()
 for(const text of [p?.resources,s.setting?.item,s.brief]){
   if(!text)continue
   for(const m of text.matchAll(quantity)){
     const name=text.slice(m.index+m[0].length).match(/^[\u4e00-\u9fff]{1,12}?(?=[，。、！？；：,\s]|[和与及][半一二两三四五六七八九十\d]|$)/)?.[0]
     if(!name||/(?:没有|想要|希望|需要|还缺|欠|目标|消耗|花费|支付|每人|每天|售价|换取)$/.test(text.slice(0,m.index)))continue
     if(text===s.brief&&!/(?:有|持|带|携带|剩|手头|身上|起始|初始|资产|仅|共|为|是|配给|带着|持有)[：为是]?\s*$/.test(text.slice(0,m.index)))continue
     held.set(name,{name,unit:m[2],amount:count(m[1]),value:m[0]})
   }
 }
 return [...held.values()]
}
export function transferConstraint(s,p){
 if(p.mode!=='act'||/如果|考虑|打算|假装|暂不|不交|不送|不想|能否|是否|拒绝/.test(p.action))return
 if(!/交给|送给|递给|赠给|赠予/.test(p.action))return
 const inventory=(s.runtime?.assets||[]).filter(u=>u.kind!=='指标'&&Number.isInteger(u.amount)&&p.action.includes(u.name))
 if(inventory.length!==1)return
 const [{name,amount,unit}]=inventory
 const values=[...p.action.matchAll(quantity)].filter(x=>x[2]===unit)
 const one=values.length===1&&values[0].index+values[0][0].length===p.action.indexOf(name)
 const part=values.length===2&&count(values[0][1])===amount&&p.action.includes(name+'的'+values[1][0])
 if(!one&&!part)return
 const left=amount-count(values.at(-1)[1])
 return {name,amount,unit,left}
}
function transfer(s,p,story){
 const proposed=transferConstraint(s,p)
 if(!proposed)return
 const {name,left,unit}=proposed
 const outcome=story.replace(/(?:并)?(?:未|没有)收取(?:任何)?(?:费用|报酬|酬劳)/g,'')
 if(/没能|未能|未交|无法|拒绝|不肯|不能|未收|不足|不够|失败|打算|准备|退回|没有(?:给|收|交)/.test(outcome))return
 if(!/交给|交了|给了|递给|送给|收下|接过|转交|交到|递到|交出|递出|给[\p{L}]{1,6}[，。]/u.test(story))return
 if(left<0)throw Error('format')
 return {kind:'资源',name,value:'剩余'+left+unit,balance:{name,amount:left,unit}}
}

// Scope numeric checks to the player's known holdings. Quoted prices, future
// trades, and third-party inventories cannot establish a new balance.
export function checkHoldings(s,p,text){
 if(!s.runtime||!['ask','act'].includes(p.mode)||/推演|假设|如果|假如|打算|预计|会剩|换取|交给|送给|花费|付出|消耗|兑换/.test(p.action))return text
 if(p.mode==='act'&&!/只数|清点|数一遍|盘点|核对|查账/.test(p.action))return text
 const balances=s.runtime.assets.filter(a=>Number.isFinite(a.amount)&&p.action.includes(a.name))
 for(const a of balances){
   const noun=a.name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
   const unit=a.unit.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')
   const re=new RegExp('(剩下的|剩余的?|只剩|还剩|手里(?:现在)?有|手中(?:持有|有|的)|持有|身上有|现有|共计|共有|一共|当前有|数出|数了数[，,]?|你(?:现在)?有|我(?:现在)?有)\\s*([零一二两三四五六七八九十半]|[0-9]{1,6})\\s*('+unit+'[一-龥]{0,4}?'+noun+')','gu')
   text=text.replace(re,(full,prefix,n,tail,index)=>{
     if(count(n)===a.amount||/(?:他|她|别人|对方|若|假如|如果|需要|可能|必须)[^，。！？]{0,6}$/.test(text.slice(0,index)))return full
     return prefix+String(a.amount)+tail
   })
 }
 return text
}

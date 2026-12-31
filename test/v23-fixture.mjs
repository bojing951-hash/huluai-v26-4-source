import {library} from '../server.mjs'
import {handbook} from './fixtures.mjs'
import {quantityMinutes} from '../time.mjs'

const visible={scope:'公开',known:[]}
export function node(id,name,value,fields={}){
 return {id,name,value,owner:'本人',group:'见闻',...visible,kind:'事实',aliases:[],link:'',...fields}
}
export function cash(fields={}){
 return {id:'cash',name:'现金',owner:'本人',group:'账目',...visible,kind:'资源',amount:85000,
   unit:'元',access:'自有',floor:0,limit:0,uses:[],...fields}
}
export function term(fields={}){
 return {id:'rent',name:'店租',detail:'按约支付',target:'cash',delta:-2500,unit:'元',first:'7天',interval:'30天',purpose:'租金',party:'',...fields}
}
export function open(board={},fields={}){
 const {accounts=[],bases=[],permits=[],...rest}=board
 return {title:'海边旧城',role:'居民',place:'南门',when:'初春',contact:'',ties:'',situation:'平静',
   atlas:{institutions:'',physics:'',neighbor:'',route:'',figure:'',drive:'',faction:'',interest:''},
   board:{accounts:accounts.map(a=>({...a,bases:bases.filter(b=>b.target===a.id).map(({target,id,...b})=>b),
     ...(a.kind==='资源'?{permits:permits.filter(p=>p.target===a.id&&p.issuer===a.owner).map(({target,issuer,...p})=>p)}:{})})),
     items:[],terms:[],...rest},story:'天光渐亮。',...fields}
}
export const book=(first='7天',amount=-2500)=>open({accounts:[cash()],terms:[term({first,delta:amount}),term({id:'buy',name:'已批准采购',delta:-7000,first:'4天',interval:'',purpose:'进货'})],
 bases:[{id:'sale',name:'零售',target:'cash',kind:'流入',limit:20000,purpose:'营业',actor:'环境'},
        {id:'cost',name:'日常开支',target:'cash',kind:'消耗',limit:3000,purpose:'日常',actor:'环境'}]},
 {role:'店主',title:'街边书店',story:'现有 **{{cash.after}}**。'})
export const idea=(name,detail,expenses=[])=>({name,detail,expenses})
const meta={ideas:[],withdraw:[],preferences:[],focus:[]}
export const ask=reply=>({effect:'仅交流',reply})
export const discuss=(reply,fields)=>({effect:'讨论',...meta,...fields,reply})
export const pass=(span,events=[],fields={})=>({effect:'时间流逝',span,stops:[],until:[],...meta,events,external:'',reply:'这次经过 {{time.elapsed}}。',...fields})
export const decide=(id,item,reference='')=>({id,item,reference,result:'照约完成。'})
export const act=(decisions,events=[],fields={})=>pass('0分钟',events,{effect:'实际行动',decisions,...fields})
export const ev=(id,op,target,fields={})=>({op,id,after:'0分钟',actor:'环境',ref:'',reason:'现场见证',...visible,uses:[],...target?{target}:{},...fields})
export const debit=(id,delta,fields={})=>ev(id,'增减','cash',{actor:'本人',ref:'pay',reason:'付货款',purpose:'进货',unit:'元',delta,...fields})
export const spent=(delta=-100,fields={})=>act([decide('pay','购买材料')],[debit('paid',delta)],{reply:'余额 {{cash.after}}。',...fields})
export const income=()=>ev('sales','增减','cash',{after:'3天',delta:4000,unit:'元',purpose:'营业',reason:'零售',ref:'source1'})
export const cost=()=>ev('out','增减','cash',{after:'10天',delta:-1000,unit:'元',purpose:'日常',reason:'日常开支',ref:'source2'})
export const advance=()=>pass('半个月',[income(),cost(),ev('once','到期','rent',{after:'7天'}),ev('twice','到期','rent',{after:'7天'})],
 {reply:'## 本期\n\n| 项目 | 余额 |\n| --- | --- |\n| 可用 | {{cash.after}} |',external:'与期初相比 {{cash.change}}。'})
export const bookBrief='在小城经营书店'
export const talk=(s,action,extra={})=>({type:'chat',id:s.id,rev:s.rev,action,...extra})
export async function send(lib,s,action,opts={}){
 const result=await lib.act(talk(s,action,opts))
 return result.review?lib.act({type:'confirm',id:s.id,rev:s.rev,token:result.review.token}):result
}
export async function branch(lib,s,index,label='另存'){
 const {id}=await lib.act({type:'branch',id:s.id,rev:s.rev,index,label})
 return lib.act({type:'read',id})
}
export function fixture(initial=book(),path=':memory:',manual='这是虚构的测试世界。',version=23){
 const f={calls:0}
 const lib=library(path,true,(req,m)=>{
   f.calls++
   if(m.kind==='director')return handbook(manual)
   if(m.mode==='open')return structuredClone(initial)
   f.request=JSON.parse(req[1].content)
   const r=typeof f.response==='function'?f.response(f.request):structuredClone(f.response)
   if(r.span){
     const duration=v=>typeof v==='object'?v:v==='剩余时间'?{amount:0,unit:v}:v==='半个月'?{amount:0.5,unit:'月'}:
       v==='半年'?{amount:0.5,unit:'年'}:{amount:quantityMinutes(v),unit:'分钟'}
     r.span=duration(r.span)
     for(const e of [...(r.stops||[]),...(r.events||[])])e.after=duration(e.after)
   }
   return r
 },undefined,{newVersion:version})
 return Object.assign(f,lib,{
   open:(brief=bookBrief)=>lib.act({type:'begin',brief}),
   read:s=>lib.act({type:'read',id:s.id}),
   branch:(s,i)=>branch(lib,s,i),
   send(s,response,action='继续',opts){f.response=response;return send(lib,s,action,opts)},
   preview(s,response,action='执行'){f.response=response;return lib.act(talk(s,action))}
 })
}

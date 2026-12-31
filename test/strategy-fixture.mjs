// Deterministic contract examples for integration and browser tests only.
// Production never imports this file. All accounting uses the real application.
import {fileURLToPath} from 'node:url'
import {mkdirSync} from 'node:fs'
import {library,web} from '../server.mjs'
import {handbook,ruling} from './fixtures.mjs'
import {economyProvider,experiment,canal,warehouse} from './economy.mjs'
import {dialogue,templates,exchange,continuation,scenes,longRun} from './dialogue.mjs'

export const county='万历江南，我是河湾县知县，每月决策'
export const harbor='潮汐城，我是港口学徒，按天安排工作'
export const invest='拨800两修渠，同时请商会分摊费用'
export const privateNote='商会正在私下筹划改走北线'
export const channel={name:'南渠修缮',detail:'修通引水口，工期满后改善沿岸灌溉。',days:90,account:'民心',everyDays:90,change:4}
export const opening={
 role:'河湾县知县',place:'江南 · 河湾县署',when:'万历年间 · 初春',contact:'程安',ties:'县中主簿，负责核验钱粮。',
 resources:'公帑可用于本县水利和民生，征调邻县人手须另获批准。',
 situation:'南渠淤积，船户改走外河。商会有自己的船队和账房。',
 story:'县署案上放着新送来的河道图，图南端圈出了淤塞的引水口。',
 atlas:{institutions:'县署支用公帑须登记。',physics:'河水随汛期涨落。',neighbor:'渡口',route:'走堤道可达。',
   figure:'程安',drive:'不愿未经核对直接签字',faction:'商会',interest:'希望节省转运支出'},
 board:{scope:'可调配县库修缮水利。商会独立决策，无权直接调取商会资金。',
   accounts:[{name:'县库',kind:'资源',amount:3200,unit:'两'},{name:'民心',kind:'指标',amount:62,unit:'点'}],
   ongoing:[{name:'田赋净入',detail:'扣除日常开销后，余款由县库收存。',days:0,account:'县库',everyDays:30,change:100}]}
}
const dock={
 role:'港口学徒',place:'潮汐城 · 浮船坞',when:'换班前',contact:'阿青',ties:'带教师傅，负责排班。',
 resources:'按日领工钱。',situation:'船坞在招短工。',story:'当班名册挂在工棚外墙上。',
 atlas:{institutions:'工钱日结',physics:'退潮后可修船',neighbor:'东岸',route:'渡船往来',figure:'阿青',drive:'赶在落潮前验收',faction:'船厂',interest:'控制修缮费用'},
 board:{scope:'可支配个人工钱，不能调动船厂库存。',accounts:[{name:'工钱',kind:'资源',amount:12,unit:'枚'}],
   ongoing:[{name:'当班收入',detail:'现有学徒合同。',days:0,account:'工钱',everyDays:1,change:2}]}
}
export function sample(input,m,_request,_preview,schema){
 const text=input[1].content
 if(m.kind==='director')return handbook('测试用独立规则。'+JSON.parse(text.split('\n').at(-1)).玩家原话)
 if(m.mode==='open')return structuredClone(text.includes('潮汐城')?dock:opening)
 const state=JSON.parse(text.split('\n')[0]).当前存档
 const sea=state.身份==='港口学徒'
 const account=state.资产[0]
 if(m.mode==='ask')return {story:account.name+'目前为'+account.value+'。这里只作估算，不会实际划账。'}
 if(m.mode==='talk')return ruling(m.mode,{minutes:15,story:'对方指了指账册。',speech:'新账要等本期结束才结。'})
 const result=ruling(m.mode,{actor:sea?'环境':'势力',development:sea?'水位正随潮汐回升':privateNote,story:sea?'码头的水位线在上升。':'船户照常在渡口装货。'})
 if(!schema.properties.settlement)return result
 const board=state.决策局势
 const action=text.split('\n本期决策：')[1]||''
 const done=board.results?.some(r=>r.name===channel.name&&r.status==='完成')
 const data=result.settlement={decisions:[],moves:[],controls:[],start:[],stop:'',
   external:sea?'海湾涨潮，东岸加开渡船。':done?'商会改从南渠运粮，运距缩短。':board.cycles?'商会仍由外河转运，运价未变。':'南渠不畅，商会自行增加了外河船次。'}
 if(m.mode==='pass')return result
 const job=board.ongoing.find(j=>j.name===channel.name)
 const op=action.match(/暂停|恢复|结束/)?.[0]
 if(sea&&/买|购/.test(action)){
   data.decisions.push({item:'购置工具',result:'用个人工钱支付，工具归学徒所有。'})
   data.moves.push({name:'工钱',delta:-3,reason:'工具费'})
   result.updates.push({kind:'资源',name:'扳手',value:'一把'})
 }else if(!sea&&op&&job){
   data.controls.push({name:channel.name,op})
   data.decisions.push({item:channel.name,result:'已'+op+'施工。'})
 }else if(!sea&&!job&&!done&&/修渠|修缮|水利|疏浚/.test(action)){
   data.decisions.push({item:'修缮南渠',result:'支取县库 800 两，一次付清工料，预计 90 天完工。'})
   data.moves.push({name:'县库',delta:-800,reason:'工料预付'})
   data.start.push({...channel})
   result.story='工料已定，船户暂时仍需绕行。'
   if(/商会/.test(action)){
     result.outcome='部分成立'
     data.decisions.push({item:'请商会分摊',result:'商会尚未见到通航成效，拒绝垫款。'})
     result.updates.push({kind:'关系',name:'商会',value:'谢绝垫款，愿在通航后重议。'})
   }
 }else{
   result.outcome='未成'
   data.decisions.push({item:'本期指令',result:'固定测试只演示修渠、施工调整和港口购置工具。其他输入不执行。'})
 }
 // The provider proposes changes, never a final balance or progress percentage.
 return result
}

export const economy=economyProvider(opening,dock)
// Keep the original chart of accounts when reopening an old isolated save.
function chatExample(input,m){
 const data=JSON.parse(input[1].content)
 if(templates.some(t=>t.brief===data.玩家开局&&(m.mode==='open'||t.name===data.世界.name)))
   return dialogue(input,m)
 const state=data.当前存档
 const adapter=state&&!state.权属与各方?sample:economy
 if(m.mode==='open')return {...adapter(input,m),title:data.世界.name}
 const action=data.本次玩家原话
 const ask=/查询|情况|多少钱|多少资金|情报|状态面板|认识谁/.test(action)
 const pass=/半月|半个月|推进|维持现状/.test(action)
 const mode=ask?'ask':pass?'pass':'act'
 const frame=[input[0],{content:input[1].content+'\n本期决策：'+action}]
 const row=adapter(frame,{...m,mode},null,null,{properties:{settlement:true}})
 if(ask)return exchange(row.story)
 const span=/半月|半个月/.test(action)?'半个月':state.身份==='港口学徒'?'一天':'一个月'
 const {stop,...order}=row.settlement
 return exchange(row.story,{...order,span,effect:pass?'时间流逝':'实际行动',updates:row.updates,
   decisions:row.settlement.decisions.map(d=>({...d,reference:''}))})
}
export function fixtureApp(path=':memory:'){
 const lib=library(path,true,(input,m,...rest)=>{
   if(m.protocol===20)return chatExample(input,m)
   const modern=m.kind==='director'||m.mode==='open'||input[1].content.includes('"权属与各方"')
   return (modern?economy:sample)(input,m,...rest)
 })
 const examples=[{brief:county,action:canal,alternative:warehouse},{brief:harbor,action:'买工具'}]
 return {close:lib.close,async act(b,phase){
   if(b.type==='experiment')return {id:await experiment(lib.act,county)}
   if(b.type==='begin'&&!templates.some(t=>t.brief===b.brief?.trim()))
     throw Object.assign(Error('隔离页仅支持下方四个场景。自由输入请使用本机模型入口。'),{status:400})
   if(b.type==='guide'&&!examples.some(e=>e.brief===b.brief))
     throw Object.assign(Error('当前为固定测试，请选择一个测试场景。'),{status:400})
   const data=await lib.act(b,phase)
   if(b.type==='list')return {...data,examples,templates:templates.map((t,i)=>({...t,lines:[...t.lines,...continuation(scenes[i]),longRun]}))}
   return data
 }}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 mkdirSync('.build',{recursive:true})
 const lib=fixtureApp('.build/strategy-fixture.sqlite')
 web(lib).listen(4175,'127.0.0.1',()=>console.log('测试替身，无模型调用 http://127.0.0.1:4175'))
}

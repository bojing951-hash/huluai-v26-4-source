// Fixed inputs only. The fixture never proposes a faction response, decides
// whether thresholds have been reached, or writes a final amount or date.
import {handbook,ruling} from './fixtures.mjs'
export const canal='拨800两修渠'
export const warehouse='拨600两建仓'
const personal=(name,amount,unit)=>({name,amount,unit,kind:'资源',owner:'本人',access:'自有',floor:0,limit:0,uses:[]})
const metric=(name,amount)=>({...personal(name,amount,'点'),kind:'指标',access:'只读',owner:'全县'})
function actor(name,activity,input,threshold,output,delta,goal,options={}){
 return {name,activity,input,threshold,output,delta,goal,everyDays:30,stock:0,net:2,cost:3,...options}
}
export function economyProvider(countyOpening,dockOpening){
 return (request,m,_request,_preview,schema)=>{
   const input=request[1].content
   if(m.kind==='director')return handbook('仅供隔离测试。'+JSON.parse(input.split('\n').at(-1)).玩家原话)
   if(m.mode==='open'){
     const dock=input.includes('潮汐城')
     const o=structuredClone(dock?dockOpening:countyOpening)
     if(dock){
       o.board.accounts=[personal('工钱',12,'枚'),{...metric('码头运力',3),owner:'港口'}]
       o.board.factions=[actor('船厂','增开泊位','',0,'码头运力',1,12,{everyDays:2})]
     }else{
       o.board.scope='在任可调度县库用于水利和仓储。私银归本人，邻县财物只能查看。'
       o.situation='南渠淤积，粮船绕行。船行自行筹资清障，粮商在等航道好转。仓地空置，善堂缺少存粮的地方。'
       o.board.accounts=[
         {...personal('县库',3200,'两'),access:'职权',owner:'河湾县署',floor:2000,limit:1000,uses:['水利','仓储']},
         personal('私银',36,'两'),{...personal('邻县公帑',900,'两'),access:'只读',owner:'邻县'},
         metric('通航',2),metric('仓容',2),metric('市集供货',3),metric('民心',62)]
       o.board.factions=[
         actor('船行','自筹工料清理浅滩','',0,'通航',1,6),
         actor('粮商','增派货船进城','通航',5,'市集供货',2,11,{stock:1}),
         actor('善堂','开仓周济乡里','仓容',5,'民心',3,74),
         actor('米行','增设平价摊位','市集供货',7,'民心',2,70)]
     }
     return o
   }
   const state=JSON.parse(input.split('\n')[0]).当前存档
   const sea=state.身份==='港口学徒'
   if(m.mode==='ask')return {story:state.权属与各方.accounts.filter(a=>a.kind==='资源').map(a=>a.name+'归'+a.owner+'，当前可用'+a.available+a.unit).join('。')+'。'}
   if(m.mode==='talk')return ruling('talk',{minutes:15,story:'对方指着账册。',speech:'得先核对可用的数目。'})
   const r=ruling(m.mode,{story:sea?'当班工钱照例结清。':'县署沿用现有安排。'})
   if(!schema.properties.settlement)return r
   const data=r.settlement={moves:[],controls:[],start:[],decisions:[],stop:'',external:sea?'船坞照常运转。':'渡口和集市按各自条件运转。'}
   if(m.mode==='pass')return r
   const action=input.split('\n本期决策：')[1]||''
   const op=action.match(/暂停|恢复|结束/)?.[0]
   if(!sea&&op){
     const name=/仓/.test(action)?'新建粮仓':'南渠修缮'
     data.controls.push({name,op})
     data.decisions.push({item:name,result:op+'工程。'})
   }else if(!sea&&/修渠|水利|疏浚|建仓|粮仓/.test(action)){
     const fund=/邻县/.test(action)?'邻县公帑':/私银/.test(action)?'私银':'县库'
     const build=(name,days,account,purpose,base)=>{
       const amount=Number(action.match(/(\d+)两/)?.[1]||base)
       data.decisions.push({item:name,result:'工料一次付清，预计 '+days+' 天完工。'})
       data.moves.push({name:fund,delta:-amount,reason:name+'工料',purpose})
       data.start.push({name,days,account,everyDays:days,change:4,mandate:fund,purpose,
         detail:'工期届满改善'+account+'条件。'})
     }
     if(/修渠|水利|疏浚/.test(action))build('南渠修缮',90,'通航','水利',800)
     if(/建仓|粮仓/.test(action))build('新建粮仓',60,'仓容','仓储',600)
     if(/商会/.test(action)){
       r.outcome='部分成立'
       data.decisions.push({item:'请商会分摊',result:'商会暂不承诺垫款。'})
       r.updates.push({kind:'关系',name:'商会',value:'未同意垫款。'})
     }
     r.story='工料已安排，完工前仍按现有条件运行。'
   }else if(sea&&/买|购/.test(action)){
     data.decisions.push({item:'购买工具',result:'已购置一把扳手。'})
     data.moves.push({name:'工钱',delta:-3,reason:'工具费',purpose:''})
     r.updates.push({kind:'资源',name:'扳手',value:'一把'})
   }else if(!sea&&/辞官|离任/.test(action)){
     data.decisions.push({item:'辞官',result:'交还县印。'})
     r.updates.push({kind:'身份',name:'当前',value:'已离任的乡民'})
     r.story='县署将照原约履行已签事项。'
   }else{
     r.outcome='未成'
     data.decisions.push({item:'本期指令',result:'本测试只支持修渠、建仓、调整工程、离任和学徒买工具。'})
   }
   return r
 }
}

// Branch once at time zero. Exercise exactly the public APIs available in play.
// Automatic confirmation is confined to these explicit, isolated test orders.
export async function experiment(act,brief){
 const origin=await act({type:'guide',brief,period:'month'})
 const tracks=[{s:origin,order:''}]
 for(const [label,order] of [['修渠',canal],['建仓',warehouse]]){
   const {id}=await act({type:'branch',id:origin.id,rev:origin.rev,index:0,label})
   tracks.push({s:await act({type:'read',id}),order})
 }
 for(const t of tracks)for(let i=0;i<6;i++){
   const {id,rev}=t.s
   const action=i?'':t.order
   const step=await act({type:'step',id,rev,mode:action?'decide':'hold',action,period:'month'})
   t.s=step.review?await act({type:'confirm',id,rev,token:step.review.token}):step
 }
 return origin.id
}

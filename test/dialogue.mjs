// Deterministic language adapter for the isolated page only. Unlike the
// accounting engine, this vocabulary deliberately covers just these examples.
import {handbook} from './fixtures.mjs'
export const scenes=[
 ['河湾县','万历江南，我是河湾县知县，每月决策','ming','地方治理','河湾县知县','县库','两','程安','主簿','修缮南渠','新建粮仓','通航','仓容','水利','仓储','船行','自筹清淤','渡口仍在绕行，空地可以用来存粮。'],
 ['松桥书店','我在山城经营一家独立书店','mist','商业经营','书店店主','店款','元','阿原','合伙人','扩充书架','建立配送站','藏书量','配送能力','采购','营运','读书会','整理捐赠书籍','附近开了新校区，旧书架已接近满载。'],
 ['岛上生活','我搬到海岛生活，靠摄影谋生','mars','个人生活','自由摄影师','积蓄','元','林乔','邻居','修整暗房','学习航拍','冲印能力','航拍能力','器材','学习','影友会','共享冲印设备','洗印一卷照片需要坐船去对岸，邻居常来借器材。'],
 ['浮岛信站','我在自创的浮岛群经营风帆信站，岛与岛之间靠风力运信','sky','原创世界','信站站长','风晶','枚','岚','领航员','修复风帆','铺设信标','航程','定位精度','维修','建设','航路公会','补绘风图','岛群正在向北漂移，船员靠旧图和星位辨认航路。']
].map(([name,brief,art,tag,role,fund,unit,contact,ties,a,b,x,y,u,v,who,activity,situation])=>({name,brief,art,tag,role,fund,unit,contact,ties,a,b,x,y,u,v,who,activity,situation}))

export function examples(w){
 return [
  '我有两个想法，'+w.a+'投入600'+w.unit+'，'+w.b+'投入400'+w.unit+'。先讨论利弊，不要执行，也不要推进时间。',
  '第二项改成300'+w.unit+'，第一项不变。先把两个方案整理给我。',
  '我目前能用多少钱？认识哪些人？当地局势怎么样？',
  '综合之前讨论的内容，按修改后的方案执行两项，今天先启动。',
  '第二项暂缓，第一项正常进行。',
  '继续推演半个月，要求覆盖国内外，要求全面',
  '以后每次推演都要覆盖国内外局势，不要给行动建议。',
  '详细推演眼下这场协调会，只看两个小时内发生的事。',
  '回到之前的长期发展，恢复第二项，再往前推半个月。'
 ]
}
export function continuation(w){
 return [
   w.a+'的总工期改成45天，原来的进展保留，完工时效果保持不变。',
   '最多等一个月，'+w.a+'一完成就停下来。',
   '聚焦验收过程，先和我讨论验收情况，不要推进时间。',
   '只看验收过程中的一个小时，其他安排照常。',
   '回到全局，继续走完上次剩余的时间。'
 ]
}
export const templates=scenes.map(w=>({name:w.name,brief:w.brief,tag:w.tag,art:w.art,lines:examples(w)}))
export const observe=span=>'维持现状，观察'+span+'。'
export const longRun='不再追加指令，继续推演半年，观察各方的长期变化。'
export function network(w){
 const [heading,pool,alternate,other,primary,fallback,pressure,consume]=[
   ['河运与仓储','船坞工时','协运公粮','粮商','增设转运点','疏通支流','商队','占用仓位'],
   ['选书与流通','周末场地','互助送书','社区图书馆','开设取书点','整理馆藏','学校','集中借阅'],
   ['影像创作','公共机位','分享航拍经验','摄影社','合拍海岸','整理底片','制片组','租用机位'],
   ['风路与信标','空港泊位','校验星图','远帆商团','布设引航标','补充航线图','驿船队','占用导航带宽']
 ][scenes.indexOf(w)]
 const needs={input:w.x,threshold:6}
 const shared={pool,units:1}
 const plan={cost:2,...needs,...shared,output:w.y,delta:1,goal:16}
 return {
   panels:[{name:heading,fields:[w.x,w.y]},{name:w.role+'的账目',fields:[w.fund]}],
   pools:[{name:pool,amount:2,capacity:2,refill:1,everyDays:30}],
   factions:[
     {name:w.who,activity:w.activity,stock:0,net:2,cost:3,everyDays:15,input:'',threshold:0,output:w.x,delta:1,goal:6,...shared,
       alternatives:[{activity:alternate,...plan}]},
     {name:other,activity:primary,stock:0,net:2,everyDays:15,...plan,goal:18,
       alternatives:[{activity:fallback,cost:2,...needs,output:w.x,delta:1,goal:12,pool:'',units:0}]},
     {name:pressure,activity:consume,stock:0,net:1,cost:1,everyDays:60,...needs,output:w.y,delta:-2,goal:2,pool:'',units:0,alternatives:[]}
   ]
 }
}
export function initial(w){
 const account={name:w.fund,kind:'资源',unit:w.unit,amount:3200,owner:'本人',floor:0,limit:0,uses:[],access:'自有'}
 if(w.art==='ming'||w.art==='sky')Object.assign(account,{owner:w.name+'公署',access:'职权',floor:2000,limit:1000,uses:[w.u,w.v]})
 return {title:w.name,role:w.role,place:w.name,when:'初春 · 上午',resources:w.fund+'可按现有额度调度。',contact:w.contact,ties:w.ties,situation:w.situation,
 story:'## '+w.name+'\n\n'+w.situation+'\n\n'+w.ties+w.contact+'正在核对本月的收支。'+w.fund+'有 **3200'+w.unit+'**，每月可净增100'+w.unit+'。\n\n> '+w.who+'也在筹集自己的资源。你可以先了解情况，或直接说说打算。',
 atlas:{institutions:'定期结算',physics:'受现实条件约束',neighbor:'',route:'',figure:w.contact,drive:'私下希望控制风险',faction:w.who,interest:'扩大独立影响范围'},
 board:{scope:account.access==='自有'?'个人可自主安排。':'在任可用于'+account.uses.join('、')+'。',accounts:[account,...[w.x,w.y].map(name=>({...account,kind:'指标',name,unit:'点',amount:2,uses:[],floor:0,limit:0,access:'只读',owner:'地方'}))],
 ongoing:[{name:'每月净收入',detail:'沿用既有安排。',account:w.fund,change:100,days:0,everyDays:30}],
 ...network(w)}}
}
export function exchange(reply,patch={}){
 return {effect:'仅交流',ideas:[],decisions:[],span:'0分钟',stops:[],moves:[],start:[],controls:[],updates:[],external:'',reply,...patch}
}
export function dialogue(input,m){
 if(m.kind==='director')return handbook('隔离样例，仅供本机测试。')
 const data=JSON.parse(input[1].content)
 const w=scenes.find(x=>x.brief===data.玩家开局)||scenes[0]
 if(m.mode==='open')return initial(w)
 const action=data.本次玩家原话
 const state=data.当前存档
 const [a,b]=[w.a,w.b]
 const lines=[...examples(w),...continuation(w)]
 const span=action.match(/^维持现状，观察([0-9天小时]+)。$/)?.[1]
 if(span)return exchange('没有追加新的安排。',{effect:'时间流逝',span})
 if(action===longRun)return exchange('半年内沿用现有安排。账目和各方行动已按实际时点结算，可在「局势」查看。',{effect:'时间流逝',span:'半年'})
 const at=lines.indexOf(action)
 const proposal=(name,n)=>({name,detail:'投入'+n+w.unit+'，工期'+(name===a?60:45)+'天'})
 const execute=entries=>{
   const items=entries.map(({name,detail,id})=>({name,amount:Number(detail.match(/\d+/)[0]),id,first:name===a}))
   const purpose=first=>state.权属与各方?.accounts[0].uses[first?0:1]||''
   return exchange('## 已落实的安排\n\n'+items.map(i=>'- **'+i.name+'** 已启动，预付 '+i.amount+w.unit+'。').join('\n')+'\n\n工期届满后才能看到实际效果。',{
     effect:'实际行动',
     decisions:items.map(i=>({item:i.name,reference:i.id||'',result:'已支付工料。'})),
     moves:items.map(i=>({name:w.fund,delta:-i.amount,reason:i.name,purpose:purpose(i.first)})),
     start:items.map(i=>({name:i.name,detail:'按约在工期结束时生效。',days:i.first?60:45,everyDays:i.first?60:45,
       account:i.first?w.x:w.y,change:4,mandate:w.fund,purpose:purpose(i.first)}))
   })
 }
 if(at===9)return exchange('工期缩短到45天。按原进展结算，不再预付。',{effect:'实际行动',
   decisions:[{item:'调整'+a,reference:'',result:'保留已完成部分。'}],
   revise:[{name:a,detail:'改约后完工时一次生效。',days:45,everyDays:45,change:4}]})
 if(at===10)return exchange('等待'+a+'完工，其他安排照常。',{effect:'时间流逝',span:'一个月',
   until:[{kind:'完成',name:a,value:0}]})
 if(at===11)return exchange('现在只谈验收，其他事务仍沿用原计划。',{focus:[{op:'聚焦',topic:a+'验收'}]})
 if(at===12)return exchange('核对完成情况，用了一个小时。',{effect:'人物交谈',span:'一小时'})
 if(at===13)return exchange('回到整体进展，按中断前的计划继续。',{effect:'时间流逝',span:'剩余时间',focus:[{op:'全局',topic:''}]})
 if(at===0)return exchange('## 两项投入怎么权衡\n\n| 方案 | 预算 | 影响 |\n| --- | ---: | --- |\n| '+a+' | 600'+w.unit+' | 改善'+w.x+' |\n| '+b+' | 400'+w.unit+' | 提高'+w.y+' |\n\n两项一起需要 **1000'+w.unit+'**。第一项见效较慢，第二项会占用眼下的周转资金。\n\n> 还在讨论，没有扣款。',{ideas:[proposal(a,600),proposal(b,400)]})
 if(at===1&&data.讨论稿.some(d=>d.name===a))return exchange('仅修改第二项。\n\n1. '+a+'仍为 600'+w.unit+'。\n2. '+b+'改为 300'+w.unit+'。\n\n合计 **900'+w.unit+'**，比原方案少 100'+w.unit+'。',{ideas:[proposal(b,300)]})
 if(at===2||/查询|情况|多少钱|多少资金|情报|状态面板|认识谁/.test(action)){
   const money=state.权属与各方?.accounts[0]
   return exchange('## 眼下的情况\n\n'+w.fund+'账面 **'+state.资产[0].value+'**'+(money?'，当前可用 **'+money.available+money.unit+'**':'')+'。\n\n'+w.contact+'是你的'+w.ties+'。'+w.situation)
 }
 if(at===3||/采纳|按.*执行|只执行第一项/.test(action)){
   const drafts=data.讨论稿.filter(d=>[a,b].includes(d.name)&&(!action.includes('只执行第一项')||d.name===a))
   return drafts.length?execute(drafts):exchange('没有待采用的讨论稿。已有安排不会重复执行。')
 }
 if(at===4||at===8||/暂停|恢复|结束/.test(action)){
   const name=action.includes(a)?a:b
   const job=state.决策局势.ongoing.find(j=>j.name===name)
   if(!job)return exchange('暂时没有找到对应的在办事项。')
   const op=action.includes('恢复')?'恢复':action.includes('结束')?'结束':'暂停'
   return exchange('**'+name+'** 已'+op+'，其他事项按原安排运行。'+(at===8?'这半个月已经纳入同一份账目。':''),{effect:'实际行动',
     decisions:[{item:op+name,reference:'',result:op+'在办事项'}],controls:[{name,op}],focus:at===8?[{op:'返回',topic:''}]:[],span:at===8?'半个月':'0分钟'})
 }
 if(at===6||/以后|每次推演都要/.test(action))return exchange('已记下你的展示要求。世界时间没有改变。',{preferences:[{name:'反馈范围',value:'覆盖国内外局势，不给行动建议'}]})
 if(at===7||/详细描述|协调会/.test(action))return exchange('### 协调会\n\n'+w.contact+'摊开账目，指出剩余资金还要支撑日常运作。\n\n> “没得到新的同意前，我们照原来的安排做。”\n\n会议用了两小时，没有追加支出。',{effect:'人物交谈',span:'两个小时',focus:[{op:'聚焦',topic:'协调会'}],updates:[{kind:'事实',name:'协调会',value:'原预算保持不变'}]})
 if(/半月|半个月|推进|维持现状/.test(action)){
   const half=/半月|半个月/.test(action)
   return exchange('### '+(half?'半个月':'一个月')+'后\n\n'+w.name+'的既有事务按实际用时推进。\n\n- 当地 · '+w.who+'依靠自己的资源活动。\n- 外部 · 还没有可核实的新消息。',{effect:'时间流逝',span:half?'半个月':'一个月'})
 }
 return exchange('这是隔离测试，当前这句话没有对应样例。可以点输入框旁的「试一句」继续。未改变任何进度。')
}

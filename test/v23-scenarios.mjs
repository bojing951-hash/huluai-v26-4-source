import {open,node,cash,term,ev,act,decide,pass,discuss,idea,ask} from './v23-fixture.mjs'

export const seal='南街旧契约的暗记是青色纸封。'
export const revisit='我们回到南街的旧契约'
export const follow='那怎么辨别它的真伪？'
export const direct='南街的旧契约有什么暗记？'
export async function memory(f){
 let s=await f.open('我是看管契约的档案员。')
 s=await f.send(s,ask(seal),'南街的旧契约，先记下暗记。')
 s=await f.send(s,ask('北街旧契约的暗记是红色印泥。'),'核实北街的旧契约。')
 for(let i=0;i<40;i++)s=await f.send(s,ask('暂时不调整归档方式。'.repeat(80)),'讨论文库编排方法'+i)
 return f.send(s,ask('好，继续查验这份文件。'),revisit)
}
export const correction=pass('1分钟',[ev('sign','新增','',{item:node('mark','南街旧契约暗记','白绢夹层'),reason:'复核原件'})],{reply:'复核后，南街旧契约暗记更正为白绢夹层。'})
const actor=(id,name,fields)=>node(id,name,'健在',{kind:'人物',...fields})
export const sect=()=>open({items:[actor('master','前辈',{aliases:['先生']}),node('house','云门','存续',{kind:'组织'})],
 accounts:[cash({id:'vault',name:'门库',unit:'石',owner:'house',access:'只读',amount:50,floor:5})],
 permits:[{id:'seal',role:'宗主',issuer:'house',target:'vault',uses:['修缮'],limit:10}]},{role:'普通人'})
export const ascend=()=>pass('1天',[
 ev('begin','身份','本人',{value:'修士'}),
 ev('ranked','新增','',{item:node('rank','境界','初境',{group:'修行',kind:'阶段'})}),
 ev('learn','新增','',{item:node('method','吐纳','熟悉',{group:'修行',kind:'技能'})}),
 ev('teach','新增','',{item:node('kin','师徒','亲近',{group:'交往',kind:'关系',link:'master'})})
])
export const rise=()=>pass('1天',[
 ev('lead','身份','本人',{value:'宗主'}),
 ev('entrust','授权','vault',{actor:'house',ref:'seal',after:'1小时'}),
 ev('rename','改名','method',{value:'吐纳心法',after:'1小时'}),
 ev('move','分组','vault',{value:'宗门',after:'2小时'}),
 ev('pupil','新增','',{item:node('student','弟子','门人',{kind:'人物',group:'宗门'})})
])
export const resign=()=>pass('1天',[ev('retire','身份','本人',{value:'散修'}),ev('hide','归档','student')])
export const other=()=>open({}, {title:'无声浮陆',role:'引航人'})
export const add=()=>pass('1小时',[ev('newSky','新增','',{item:node('echo','回声色','靛蓝',{kind:'状态',group:'天象'})})])
export const prelude='分析对方的立场，先讨论修桥和修路两项方案，先不执行。'
export const requests='只执行第二项，第一项暂缓。往后推半年，遇到要我拍板的事就停。以后别给行动建议。'
export const draft=discuss('对方更看重通行效率。',{ideas:[idea('修桥','恢复桥面'),idea('修路','加固路基')]})
export const launch=()=>act([decide('go','修路','D1.2')],[ev('road','行动','本人',{actor:'本人',ref:'go',value:'动工'})],
 {span:'半年',stops:[{after:'10天',reason:'需决定线路'}],preferences:[{name:'建议',value:'不给行动建议'}],reply:'路基已加固，线路尚待商议。'})
export const meeting=()=>pass('两小时',[],{effect:'人物交谈',focus:[{op:'聚焦',topic:'会议'}],reply:'与会者说明各自的理由，等你发言。'})
export const resume=()=>pass('剩余时间',[],{focus:[{op:'返回',topic:''}]})
export const fatal=()=>open({items:[actor('a','甲'),actor('b','乙'),actor('c','丙')],
 accounts:[cash()],terms:[term({name:'互助协议',party:'c',first:'2天'})]},{role:'甲'})
export const loss=()=>pass('1天',[
 ev('death','失效','c',{scope:'限知',known:['本人','a'],reason:'甲在场见证'}),
 ev('exit','解除','rent',{actor:'本人',ref:'end',scope:'限知',known:['本人','a']})],
 {effect:'实际行动',decisions:[decide('end','解除互助协议')],reply:'丙已故，协议解除。乙尚未收到消息。'})
export const notify=()=>pass('1分钟',[ev('note','通知','c',{actor:'a',scope:'限知',known:['b'],uses:['c']})])
export const deadAction=()=>pass('1小时',[ev('wrong','行动','c',{actor:'c',value:'前来洽谈'})])
export const belief=(id,which)=>pass('1分钟',[ev(id,'行动','b',{actor:'b',uses:[which],value:'按所知安排拜访',scope:'限知',known:['b']})])

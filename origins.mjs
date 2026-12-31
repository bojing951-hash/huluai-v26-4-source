import {randomInt} from 'node:crypto'

const string=maxLength=>({type:'string',maxLength})
export function object(properties){
  return {type:'object',properties,required:Object.keys(properties),additionalProperties:false}
}
export const originSchema=object({
  role:string(10),place:string(32),home:string(70),skill:string(20),item:string(18),
  job1:string(16),tie1:string(12),job2:string(16),tie2:string(12),
  scene:string(72)
})
export function dice(x){
  x.seed=(Math.imul(x.seed,1664525)+1013904223)>>>0
  return x.seed/4294967296
}
export function birth(w,role='',seed=randomInt(1,0x100000000)){
  const x={seed}
  const n=m=>Math.floor(dice(x)*m)
  const age=18+n(38)
  const date=w.era==='万历'?'万历'+(1+n(47))+'年':w.era==='唐代'?'唐代':w.era?w.era+(1+n(90))+'年':'当地'
  const time=date+' '+(1+n(12))+'月'+(1+n(28))+'日 · '+(6+n(15))+'时'
  const resources=['家计紧张','收支相抵','略有积蓄','家境宽裕'][n(4)]
  const pick=chars=>chars[n(chars.length)]
  const name=()=>pick('沈叶陆顾周方秦严施傅何徐王刘赵孟林谢邵陈程宋朱丁许')+pick('清明元小永思如文春秋长怀景平知玉南青安素')+pick('宁玉林云亭元岚月松成舟华平秀山明秋和竹兰')
  const domain=['食物生产','运送与往来','教育与记录','照料与服务','建筑与修缮','物资交易','公共事务','艺术与表演','水土与环境','地方制造'][n(10)]
  const first=w.npc||name()
  let second=name()
  while(second===first)second=name()
  return {seed:x.seed,age,date:time,resources,domain,role:role||w.roles?.[0]||'',place:w.place||'',item:w.item||'',first,second,background:w.opening||''}
}
export function originPrompt(w,b){
  return [{role:'system',content:`生成中文世界中一位普通成年人的生活截面。只填 JSON。没有主线或指定任务。只写过去和现在，不写行动计划、请求、抉择、悬念、突发事件、危机或问题。尊重给定身份和社会技术条件。
role 只填一种具体职业名称，2至6个字，不含地名、人名或年龄。place 为所在街区或村落。home 仅用一句20字内陈述家庭出身，以你开头，不写后代。skill 为一项已会的手艺。item 仅填一个随身物的名词，不用量词或动词。job1、job2 只填职业名，tie1、tie2 只填称谓，不含姓名，均不超过六字。scene 写所在地点能观察到的物体或环境，限一句20字，不能出现人物或亲属，禁止对白和未来安排。`},
    {role:'user',content:JSON.stringify({世界:w.name,边界:w.rule,时间:b.date,年龄:b.age,家境:b.resources,身份:b.role||'围绕'+b.domain+'领域创造一种符合环境的具体身份',地点:b.place,物品:b.item,第一位熟人:b.first,第二位熟人:b.second,既有背景:b.background})}]
}
export function mockOrigin(b){
  return {role:b.role||'当地居民',place:b.place||'居住区',home:'',item:b.item,skill:'',first:b.first||'阿禾',job1:'手艺人',tie1:'邻居',second:'林远',job2:'商贩',tie2:'旧识',scene:''}
}
const empty=/^(?:无|暂无|没有|null|不详|未知)$/
export function short(s,max=80){
  if(typeof s!=='string')return ''
  s=s.trim()
  return empty.test(s)?'':s.slice(0,max)
}
function current(s){
  return short(s,150).split(/(?<=[。？！!?])/).filter(v=>!/[？?]|任务|必须|你需要|你应该|请你|你将|你决定|你打算|你准备|你可以|突然|亟待|即将|有待|迫在眉睫|接下来|等你|面临|请求你|委托你|目标是/.test(v)).join('')
}
export function person(x,name,job,tie){
  return {name,job,tie,energy:3+Math.floor(dice(x)*7),reserve:Math.floor(dice(x)*6),
    ambition:dice(x),sociability:dice(x),practice:0,contact:0,regard:0,history:[],items:[],activity:'',record:[]}
}
export function originate(w,b,r){
  const role=b.role||current(r.role).replace(w.name,'').replace(/^(一名|一位)?普通成年人?$/,'当地居民'),place=b.place||current(r.place)
  const first=b.first,second=b.second
  if(!role||!place||!first||!second||first===second)throw Error('format')
  const x={seed:b.seed}
  const tie=(name,v)=>current(v).replace(name,'').replace(/^[一-龥](掌柜|师傅|先生|大夫|老板)$/,'$1').replace(/^(?:是)?(?:他|她|我|你|主人公|玩家)的?/,'').replace(/[，,。]$/,'')
  const people=[person(x,first,current(r.job1),tie(first,r.tie1)),person(x,second,current(r.job2),tie(second,r.tie2))]
  const item=b.item||current(r.item).split(/挂在|放在|摆在|带着|放着|和|与|及|[、，。]/)[0].replace(/^一[个件把双枚支本根]/,'')
  const skill=current(r.skill).replace(/^(擅长|会)/,'').split(/[，,。]/)[0]
  const brief=v=>current(v).split(/(?<=[。！])/)[0].replace(/^我/,'你').replace(/我的/g,'你的').replace(/我们/g,'你们')
  const home=brief(r.home)
  const scene=brief(r.scene)
  const opening=[b.background,...[home,scene].filter(v=>v&&!/孙女|孙子|孙儿|后代|[；，、]$/.test(v)&&v.length<66)].filter(Boolean).join('\n')
  const state={stage:0,occupation:role,items:item?[item]:[],place,skills:skill?[{name:skill,hours:0}]:[],facts:[],
    clock:{now:0,pace:60},people,private:{seed:x.seed,local:place,stock:2+Math.floor(dice(x)*6),records:[]}}
  return {life:1,world:w.id,role,opening,arrival:{date:b.date,age:b.age,resources:b.resources,place},initial:state,turns:[],rev:0}
}

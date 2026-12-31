import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {mkdirSync} from 'node:fs'
import {library} from '../server.mjs'
import {verifyLocalModel,model,generate} from '../engine.mjs'

import {handbook,ruling} from './fixtures.mjs'

const tag='仅后台保存尚未公开的盐仓增储安排'
const scene=sea=>({
 role:sea?'修泵工':'驿卒',place:sea?'西港':'旧关',when:'初夏',contact:sea?'阿青':'石叔',ties:'一起做过工',
 resources:sea?'三张氧气券':'两匹马',situation:'城中调整出入时间。',story:'门口新贴了告示。'
})
function rules(p){
 return {...Object.fromEntries('canon intent world timeline identity actors cost freedom causal memory'.split(' ').map(k=>[k,p.place+'的具体设定'+k])),
   region:p.place,neighbor:'集市',figure:p.contact,rival:'行会',drive:'关心自己能否按期收到工钱',route:'需通行凭据，步行一小时可达'}
}
const open=brief=>({type:'guide',brief})
const sea='海底城，我是修泵工，只有三张氧气券，没有出城许可。'
const move=(s,action,params={})=>({type:'step',id:s.id,rev:s.rev,action,...params})
const row=(kind,name,value)=>({kind,name,value})
function harness(t,respond,path=':memory:'){
 const calls=[]
 const lib=library(path,true,async(input,m)=>{
   calls.push({input,mode:m.mode,kind:m.kind})
   const p=scene(input[1].content.includes('海底城'))
   if(m.kind==='director')return handbook(JSON.parse(input[1].content.split('\n').at(-1)).玩家原话)
   if(m.mode==='open')return {...p,atlas:{...rules(p),physics:rules(p).cost,faction:rules(p).rival}}
   return respond(m,input)
 })
 t.after(()=>lib.close())
 return {calls,act:lib.act}
}
function inspectDb(t,path){
 const db=new DatabaseSync(path,{readOnly:true})
 t.after(()=>db.close())
 return (table,id)=>JSON.parse(db.prepare('select doc from '+table+' where '+(table==='stories'?'id':'story')+'=?').get(id).doc)
}
const file=()=>{mkdirSync('.build',{recursive:true});return '.build/layers-'+randomUUID()+'.sqlite'}
test('独立世界手册、地图与人物落库，两个世界续玩互不串档，叙事拼接对白',async t=>{
 const path=file()
 const {calls,act}=harness(t,()=>ruling('talk',{story:'对方摇了摇头。',speech:'我也刚来。'}),path)
 const get=inspectDb(t,path)
 for(const [brief,place,person] of [[sea,'西港','阿青'],['古驿道，我是驿卒。','旧关','石叔']]){
   let s=await act(open(brief))
   const b=get('world_bibles',s.id)
   assert.ok(b.manual.includes(brief)&&b.manual.includes('读档')&&b.manual.includes('等待'))
   assert.equal(b.map.routes[0].from,place)
   assert.equal(b.people[0].name,person)
   assert.equal(b.setting.physics,rules(scene(place==='西港')).cost)
   assert.ok(!('host' in get('stories',s.id)))
   s=await act(move(s,'我问'+person+'，什么时候贴的告示？'))
   assert.match(s.turns.at(-1).story,/摇了摇头。\n“我也刚来。”/)
   const msg=calls.at(-1).input
   assert.ok(msg[0].content.startsWith(b.manual))
   assert.ok(!JSON.stringify(msg).includes(place==='西港'?'旧关':'西港'))
   assert.equal(s.progress.tick,1)
   assert.equal(s.progress.elapsed,1)
 }
 assert.equal(calls.length,6)
})
test('重开 SQLite 后延续已知资产、关系、承诺、角色动向与时间。推演和查询不进入时间线',async t=>{
 const path=file()
 const {act}=harness(t,()=>ruling('act',{minutes:17,actor:'势力',development:tag,
   story:'我交给阿青一张氧气券。他答应周五来帮忙。',updates:[row('关系','阿青','信任增加'),row('承诺','阿青','周五帮忙')]}),path)
 let s=await act(open(sea))
 s=await act(move(s,'我把一张氧气券交给阿青'))
 const get=inspectDb(t,path)
 const saved=get('world_states',s.id)
 assert.equal(saved.assets[0].amount,2)
 assert.equal(saved.relationships[0].value,'信任增加')
 assert.equal(saved.background.势力,tag)
 const other=harness(t,m=>m.mode==='ask'?{story:'仅是假设。',minutes:10000,updates:[row('资源','氧气券','一万张')]}:
    ruling(m.mode,{minutes:60,story:'潮位涨了一点。',actor:'环境',development:'水位比上一时段略高'}),path)
 s=await other.act({type:'read',id:s.id})
 for(const q of ['推演我再交两张券的后果','查询资产','如果等五年呢','我计划交出所有氧气券','我能不能出城？','【思考】是否值得付费','先帮我分析下一步']){
   s=await other.act(move(s,q))
   assert.equal(s.turns.at(-1).mode,'ask')
   assert.ok(!JSON.stringify(other.calls.at(-1).input).includes(tag))
   assert.deepEqual(get('world_states',s.id),saved)
 }
 for(let i=0;i<45;i++)s=await other.act(move(s,'旁观一小时'))
 assert.equal(s.progress.elapsed,2717)
 assert.equal(s.progress.tick,46)
 assert.ok(other.calls.every(c=>c.kind==='guided'))
 assert.equal(s.progress.assets[0].value,'剩余2张')
 const last=other.calls.at(-1).input[1].content
 for(const term of [tag,'周五帮忙','信任增加','剩余2张','没有出城许可'])assert.ok(last.includes(term))
 for(const type of ['read','metrics','list']){
   const json=JSON.stringify(await other.act({type,id:s.id}))
   assert.ok(!json.includes(tag))
   assert.doesNotMatch(json,/"(bible|manual|host|runtime|event|cause|development|background|modules|actorName)":/)
 }
})
test('重推从上次裁定前重新计时，越过上限、旁观代行动和复述隐情均原子回滚',async t=>{
 const path=file()
 let n=0
 const {act}=harness(t,m=>{
   const plan=[
     {minutes:30,story:'灯亮了。'},
     {minutes:55,story:'门开了。',actor:'势力',development:tag},
     {minutes:61,story:'大门关上。'},
     {minutes:10,story:'我签下了协议。'},
     {minutes:1,story:tag}
   ]
   return ruling(m.mode,plan[n++])
 },path)
 let s=await act(open(sea))
 s=await act(move(s,'旁观一小时'))
 s=await act(move(s,'',{retry:true}))
 assert.equal(s.progress.elapsed,55)
 const get=inspectDb(t,path),saved=get('world_states',s.id)
 for(let i=0;i<3;i++){
   await assert.rejects(act(move(s,'旁观一小时')),{status:502})
   assert.deepEqual(get('world_states',s.id),saved)
   assert.deepEqual(await act({type:'read',id:s.id}),s)
 }
 assert.equal(get('stories',s.id).turns.length,2)
})
test('测试替身不冒充真实模型，9B 请求拒绝旧模型标识',async t=>{
 const {act}=harness(t,()=>{})
 const s=await act(open(sea))
 assert.ok((await act({type:'metrics',id:s.id})).every(m=>m.model==='测试替身'&&m.input===null&&m.apiFeeCny===null))
 const local=id=>async()=>Response.json({data:[{id}]})
 await assert.rejects(verifyLocalModel(local('Qwen2.5-3B-Instruct-Q4_K_M')))
 await verifyLocalModel(local(model))
 await generate([],{},async(_,req)=>{
  const body=JSON.parse(req.body)
  assert.equal(body.model,'Qwen3.5-9B-Q4_K_M')
  assert.equal(body.chat_template_kwargs.enable_thinking,false)
  return new Response('data: {"choices":[{"delta":{"content":"{}"}}]}\ndata: [DONE]\n')
 })
})
test('核对余额后拒绝超额转交，模型误报成功不写入资产或历史',async t=>{
 let n=0
 const {act,calls}=harness(t,()=>++n===1?
   ruling('act',{story:'我将一张氧气券交给阿青。'}):
   ruling('act',{story:'我交给阿青三张氧气券。',outcome:n===2?'成立':'未成',updates:[row('资源','氧气券','剩余0张')]}))
 let s=await act(open(sea))
 s=await act(move(s,'我把一张氧气券交给阿青'))
 assert.equal(s.progress.assets[0].value,'剩余2张')
 await assert.rejects(act(move(s,'我把三张氧气券交给阿青')),{status:502})
 assert.match(calls.at(-1).input[1].content,/余额不足/)
 assert.deepEqual(await act({type:'read',id:s.id}),s)
})
test('第十五版本手册不重复生成，续玩后独立保存，旧记录按原样保留',async t=>{
 const path=file()
 const {act,calls}=harness(t,m=>ruling(m.mode,{story:'老人从西港走来。'}),path)
 const db=new DatabaseSync(path)
 const host=Object.fromEntries(Object.entries(rules(scene(true))).slice(0,10))
 const old={id:'prior',guided:true,world:'free',setting:{name:'海底城'},style:'immersive',pace:'auto',rev:2,
   role:'修泵工',brief:sea,host,turns:[{profile:scene(true),mode:'open',story:'西港起点',action:''},
   {mode:'act',story:'邻居帮忙修好了水泵。',action:'修理水泵',updates:[row('关系','阿青','合作过')]}]}
 db.prepare('insert into stories values(?,?,?)').run(old.id,1,JSON.stringify(old))
 db.close()
 const s=await act({type:'read',id:old.id})
 const next=await act(move(s,'观察西港'))
 assert.deepEqual(calls.map(x=>x.kind),['guided'])
 assert.equal(next.progress.relationships[0].value,'合作过')
 const get=inspectDb(t,path)
 assert.deepEqual(get('stories',s.id).turns.slice(0,2),old.turns)
 assert.deepEqual(get('world_bibles',s.id).modules,host)
})
test('联系人与底稿人物分开，地点扩充可回放，上一轮已说过的对白不重复',async t=>{
 const path=file()
 const oldLine='鱼市明天早晨才会重新开放。'
 const local={...scene(true),place:'北街',contact:'林姨（旧友）',resources:'一件旧斗篷和半袋干粮。',story:'林姨说：“'+oldLine+'”'}
 const lib=library(path,true,async(_,m,a,b,schema)=>{
  if(m.kind==='director')return handbook('海中小镇')
  if(m.mode==='open')return {...local,atlas:rules(scene(true))}
  assert.deepEqual(schema.properties.outcome.enum,['交谈'])
  return ruling('talk',{story:'林姨摇摇头。',speech:oldLine,actor:'联系人',development:'打算先整理仓库'})
 })
 t.after(()=>lib.close())
 const begin=await lib.act(open('海中小镇'))
 const next=await lib.act(move(begin,'我问林姨，鱼市开了吗？'))
 assert.equal(next.turns.at(-1).story,'林姨摇摇头。')
 assert.equal(next.progress.assets.length,2)
 const get=inspectDb(t,path)
 assert.equal(get('world_bibles',next.id).people[0].name,'阿青')
 assert.equal(get('stories',next.id).turns.at(-1).event.actorName,'林姨')
 assert.deepEqual(get('world_states',next.id).known,{places:['北街'],contacts:['林姨']})
})
test('角色拒收后不减余额，查询不计时，重推可改为接受并只结算一次',async t=>{
 const {act}=harness(t,m=>m.mode==='ask'?{story:'只是推测。'}:ruling('act',{
   outcome:m.retry?'成立':'未成',minutes:12,
   story:m.retry?'我把一张氧气券交给阿青，她收下了。':'阿青担心违规，挥手拒绝了。',
   updates:[row('资源','氧气券','剩余2张')]
 }))
 const start=await act(open(sea))
 const rejected=await act(move(start,'我将一张氧气券交给阿青'))
 assert.equal(rejected.progress.assets[0].value,'三张')
 assert.equal(rejected.progress.elapsed,12)
 const accepted=await act(move(rejected,'',{retry:true}))
 assert.equal(accepted.progress.assets[0].value,'剩余2张')
 assert.equal(accepted.progress.elapsed,12)
 const question=await act(move(accepted,'如果继续送呢？'))
 assert.deepEqual(question.progress,accepted.progress)
})
test('清点以已结算数量为准，正文和事实都不把遭拒的转交记作成功',async t=>{
 const {act}=harness(t,m=>{
   if(m.mode==='ask')return {story:'你手里现在有 2 张标准氧气券。'}
   if(m.round===2)return ruling('act',{outcome:'未成',story:'对方挥手拒收。'})
   return ruling('act',{story:'你将剩下的两张橙色氧气券拿出来。',updates:[
     row('事实','当前状态','你手中持有两张标准氧气券。')
   ]})
 })
 let s=await act(open(sea))
 s=await act(move(s,'我把一张氧气券交给阿青'))
 s=await act(move(s,'我把剩余氧气券放在桌上数一遍。'))
 assert.match(s.turns.at(-1).story,/3张橙色氧气券/)
 assert.deepEqual(s.state,[])
 const before=s.progress
 s=await act(move(s,'我手里现在有几张氧气券？'))
 assert.match(s.turns.at(-1).story,/3张标准氧气券/)
 assert.deepEqual(s.progress,before)
})
test('重推开局可更换索引并重开数据库，专属文档逐字不变且未公开',async t=>{
 const path=file()
 const manual=handbook('海底社会。'+tag)
 const lib=library(path,true,async(_,m)=>{
   if(m.kind==='director')return manual
   const p=scene(!m.retry)
   return {...p,atlas:{figure:p.contact,drive:tag,neighbor:'集市',route:'步行可达'}}
 })
 t.after(()=>lib.close())
 let s=await lib.act(open(sea))
 s=await lib.act(move(s,'',{retry:true}))
 const get=inspectDb(t,path)
 const b=get('world_bibles',s.id)
 assert.ok(b.manual===manual)
 assert.equal(b.people[0].name,'石叔')
 assert.equal(b.map.origin,'旧关')
 const other=harness(t,()=>ruling('act',{story:'街道很安静。'}),path)
 const next=await other.act(move(s,'看看街道'))
 assert.ok(!JSON.stringify(next).includes(tag))
 assert.ok(other.calls[0].input[0].content.startsWith(manual))
 assert.deepEqual(get('world_bibles',s.id),b)
 const q=harness(t,()=>({story:tag}),path)
 await assert.rejects(q.act(move(next,'询问一下街道情况',{mode:'ask'})),{status:502})
 assert.ok(!q.calls[0].input[1].content.includes(tag))
})
test('随机开局没有联系人时，缺省说明不成为真实人物或关系',async t=>{
 const path=file()
 const l=library(path,true,async(_,m)=>m.kind==='director'?handbook('荒岛'):
   {...scene(true),contact:'暂无已知联系人',ties:'暂无羁绊关系'})
 t.after(()=>l.close())
 const s=await l.act(open('我想进入一个荒岛世界，随机开局'))
 const get=inspectDb(t,path)
 assert.deepEqual(s.progress.relationships,[])
 assert.deepEqual(get('world_states',s.id).known.contacts,[])
 assert.deepEqual(get('world_bibles',s.id).people,[])
})
test('新局不允许私自替玩家作出主动反应或规定唯一结局，旁观越权不写入',async t=>{
 for(const story of ['你透过缝隙向外窥探。','你的结局只有一个。']){
   const lib=library(':memory:',true,async(_,m)=>m.kind==='director'?handbook('集市'):{...scene(false),story})
   await assert.rejects(lib.act(open('古城')),{status:502})
   assert.equal((await lib.act({type:'list'})).stories.length,0)
   lib.close()
 }
 const {act}=harness(t,()=>ruling('pass',{minutes:1,story:'你死死咬住舌尖，强迫自己藏进暗处。'}))
 const s=await act(open('古城'))
 await assert.rejects(act(move(s,'旁观一分钟')),{status:502})
 assert.deepEqual(await act({type:'read',id:s.id}),s)
})
test('未经指定的开局任务不能生效，自定委托与纪年照原话保留',async t=>{
 const when='潮汐历 13 年'
 const lib=library(':memory:',true,async([,input],m)=>m.kind==='director'?handbook('潮汐城'):{
   ...scene(true),when,situation:input.content.includes('自由生活')?'店里正在交班。':'今日任务是清理仓库。'
 })
 t.after(()=>lib.close())
 await assert.rejects(lib.act(open('潮汐城随机开局')),{status:502})
 const s=await lib.act(open('潮汐城自由生活'))
 assert.match(s.turns[0].profile.when,/模拟纪年/)
 assert.ok(s.turns[0].adjusted)
 const custom=await lib.act(open('潮汐历 13 年，我的任务是清理仓库'))
 assert.equal(custom.turns[0].profile.when,when)
 assert.match(custom.turns[0].profile.situation,/任务是清理仓库/)
})

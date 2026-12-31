import {handbook,ruling} from './fixtures.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {library} from '../server.mjs'
import {identify,messages} from '../session.mjs'
import {worlds} from '../worlds.mjs'
const design=handbook('星河社会规则测试')
const result={contact:'阿松，邻居',situation:'城南印书的纸涨价了。',resources:'一把刻刀，无钱买纸。',ties:'邻居阿松在等纸。',role:'刻工',place:'城南',when:'春日清晨',story:'我手里只有一把刻刀。'}
function fixture(t,fn=()=>result){
 const calls=[]
 const l=library(':memory:',true,async (m,c)=>{
   if(c.kind==='director')return design
   calls.push(m)
   return ruling(c.mode,fn(c))
 })
 t.after(()=>l.close())
 return {calls,act:l.act}
}
const start={type:'guide',brief:'我想随机进入星河世界'}
const step=(s,action,extra={})=>({type:'step',id:s.id,rev:s.rev,action,...extra})
test('本地识别自选世界、内置环境和三类玩法，保留手选',()=>{
 assert.equal(identify(start.brief,worlds).setting.name,'星河')
 assert.equal(identify('进入《山岚》',worlds).setting.name,'山岚')
 assert.equal(identify('万历江南，经营茶行',worlds).world,'ming')
 assert.equal(identify('万历江南，经营茶行',worlds).style,'strategy')
 assert.equal(identify('假如我改变进货方式',worlds).style,'inference')
 assert.equal(identify('在河边生活',worlds).style,'immersive')
 assert.equal(identify('开店',worlds,null,'immersive').style,'immersive')
})
test('先建立规则，随后开局、行动和重推各一次模型请求，重推不继承作废的反馈',async t=>{
 const {act,calls}=fixture(t,c=>c.round===1?result:{story:c.retry?'重推后记录。':'旧记录已作废。'})
 let s=await act(start)
 assert.match(s.turns[0].story,/刻工 · 春日清晨 · 城南/)
 s=await act(step(s,'打磨刻刀',{pace:'close',style:'strategy'}))
 s=await act(step(s,'',{retry:true}))
 assert.equal(calls.length,3)
 assert.match(calls[1][0].content,/放慢/)
 assert.match(calls[1][0].content,/策略模拟/)
 assert.deepEqual(calls[1],calls[2])
 assert.equal(s.turns.length,2)
 assert.equal(s.turns[1].story,'重推后记录。')
 assert.deepEqual(await act({type:'read',id:s.id}),s)
 assert.equal((await act({type:'metrics',id:s.id})).length,4)
 assert.equal((await act({type:'list'})).stories[0].setting,'星河')
})
test('明确咨询不传入经历，旁观快进没有本地活动结算或固定时长',async t=>{
 const {act,calls}=fixture(t,c=>c.mode==='ask'?{story:'假设得到三十枚银币。'}:result)
 let s=await act(start)
 s=await act(step(s,'如果有人资助呢？'))
 assert.equal(s.turns[1].mode,'ask')
 s=await act(step(s,'旁观一周',{pace:'fast'}))
 assert.equal(s.turns[2].mode,'pass')
 assert.match(calls[2][0].content,/快进/)
 assert.doesNotMatch(calls[2][1].content,/三十枚/)
 assert.equal(s.turns[2].state,undefined)
 assert.equal(calls.length,3)
})
test('只给本轮必要的近期和相关经历，长存档不整份转发',()=>{
 const s={brief:'测试',setting:{name:'星河'},turns:Array.from({length:100},(_,i)=>({mode:'act',action:'查看',story:(i===23?'玉簪':'')+'第'+i+'天'+'字'.repeat(400)}))}
 const prompt=messages(s,{mode:'act',pace:'auto',style:'strategy',action:'检查玉簪'})[1].content
 assert.match(prompt,/玉簪第23天/)
 assert.match(prompt,/第99天/)
 assert.doesNotMatch(prompt,/第78天/)
 assert.ok(prompt.length<1200)
})
test('模拟模式拒绝伪造模型，非法选项不计费，失败不覆盖旧档',async t=>{
 const mock=library(':memory:')
 t.after(()=>mock.close())
 await assert.rejects(mock.act(start),{status:400})
 const {act,calls}=fixture(t,c=>c.round===1?result:{story:'我决定立即离开。'})
 await assert.rejects(act({...start,style:'constructor'}),{status:400})
 const s=await act(start)
 await assert.rejects(act(step(s,'看看四周',{pace:'bad'})),{status:400})
 await assert.rejects(act(step(s,'看看四周')),{status:502})
 assert.equal(calls.length,2)
 assert.deepEqual(await act({type:'read',id:s.id}),s)
 assert.equal((await act({type:'metrics',id:s.id}))[0].status,'failed')
})
test('本人没下决定就截去明显越权句，旧版本接口不能混写',async t=>{
 const {act}=fixture(t,c=>c.round===1?result:{story:'街上安静。我决定立即离开。'})
 let s=await act(start)
 await assert.rejects(act({type:'wait',id:s.id,rev:s.rev}),{status:400})
 const a=step(s,'问路人现在几点')
 s=await act(a)
 assert.equal(s.turns[1].mode,'talk')
 await assert.rejects(act(a),{status:409})
 s=await act(step(s,'观察周围'))
 assert.equal(s.turns[2].story,'街上安静。')
 assert.equal(s.turns[2].adjusted,true)
})
test('收住引导提问和擅自决策，保留可观察到的状态',async t=>{
 const {act}=fixture(t,c=>c.round===1?result:{story:'瓷器有划痕。你是否决定询问来历？周围很安静，我决定买下来。'})
 const s=await act(start)
 const next=await act(step(s,'只检查，不买。'))
 assert.equal(next.turns.at(-1).story,'瓷器有划痕。周围很安静。')
})
test('第零回合要求身份、时期、权限、熟人与局势，后续保留完整起点而不重复开局提示',async t=>{
 const {act,calls}=fixture(t,c=>c.mode==='open'?result:{story:'阿松说纸还没有到。'})
 let s=await act(start)
 assert.deepEqual(s.turns[0].profile,result)
 assert.match(calls[0][0].content,/星河社会规则测试/)
 assert.equal(JSON.parse(calls[0][1].content).玩家原话,start.brief)
 for(let i=0;i<5;i++)s=await act(step(s,'看一眼街道'))
 s=await act(step(s,'我问阿松，纸到了吗？',{mode:'talk'}))
 const [system,data]=calls.at(-1)
 assert.doesNotMatch(system.content,/第零回合/)
 assert.match(system.content,/不能把讨论/)
 const context=JSON.parse(data.content.split('\n')[0])
 assert.deepEqual(context.最初条件,result)
 assert.equal(context.交谈对象,'阿松')
 assert.ok(context.经历.length<=3)
 assert.equal(calls.length,7)
})
test('重推开局不用旧人物资料，缺少身份条件的回复不能写入',async t=>{
 const {act,calls}=fixture(t,c=>c.retry?{...result,resources:''}:result)
 const s=await act(start)
 await assert.rejects(act(step(s,'',{retry:true})),{status:502})
 assert.deepEqual(calls[0],calls[1])
 assert.deepEqual(await act({type:'read',id:s.id}),s)
})
test('旧版无分栏的开局作为历史保留，明确身份不会被默认随机化',()=>{
 const s={setting:{name:'河湾'},brief:'我是一名刻工',turns:[{mode:'open',action:'',story:'旧记录有一笔欠款'}]}
 const open=messages(s,{mode:'open',style:'strategy',pace:'auto'})
 assert.doesNotMatch(open[0].content,/我选择随机开局/)
 const next=messages(s,{mode:'act',style:'strategy',pace:'auto',action:'看账本'})
 assert.match(next[1].content,/旧记录有一笔欠款/)
})
test('指定题材只提供社会和能力背景，不覆盖用户同名自创世界',()=>{
 const input='我想进入火影世界，随机开局'
 const free=identify(input,worlds)
 assert.equal(free.setting.rule,identify('我想进入山海世界，随机开局',worlds).setting.rule)
 assert.equal(free.setting.role,undefined)
 const chosen={id:'mine',name:'火影',rule:'海上的岛屿'}
 assert.equal(identify(input,[chosen]).setting.rule,chosen.rule)
})

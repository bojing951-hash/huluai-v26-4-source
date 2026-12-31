import test from 'node:test'
import assert from 'node:assert/strict'
import {waitForLocalSlot} from '../engine.mjs'
import {fixture,open,cash,ev,act,decide,pass,ask,discuss,idea,debit,node,term} from './v23-fixture.mjs'

test('单槽模型忙时只等状态，不重发生成请求',async()=>{
 const m={}
 let polls=0,pauses=0
 await waitForLocalSlot(m,async url=>{
   assert.equal(url,'http://127.0.0.1:18672/slots')
   return {ok:true,json:async()=>[{is_processing:++polls<=2}]}
 },async()=>pauses++)
 assert.equal(pauses,2)
 assert.equal(polls,3)
 assert.ok(m.queueMs>=0)
})
test('归档只影响展示，已确认条款继续执行，旧余额仍可追溯',async t=>{
 const f=fixture(open({accounts:[cash()],terms:[term()]}))
 t.after(f.close)
 const s=await f.open()
 const a=await f.send(s,pass('1天',[ev('file','归档','cash')]))
 assert.deepEqual(a.panels,[])
 const b=await f.send(a,pass('6天',[],{reply:'余额 {{cash.after}}。'}))
 assert.equal(b.turns.at(-1).story,'余额 82500元。')
 assert.deepEqual(b.panels,[])
 assert.equal((await f.branch(b,0)).panels[0].rows[0].amount,85000)
})
test('首次记录就已故的人物只能作为往事，不能以当下主体行动',async t=>{
 const f=fixture(open({items:[node('historical','先人','已故',{kind:'人物',valid:false})]}))
 t.after(f.close)
 const s=await f.open()
 const scene=op=>pass('1天',[ev('now',op,'historical',{actor:'historical',value:'临别赠言'})])
 await assert.rejects(f.preview(s,scene('行动')),{status:422})
 assert.equal((await f.send(s,scene('回忆'))).turns.at(-1).report.facts[0].value,'临别赠言')
})
test('改名和分组不能公开未获知的资料，受限事实须由知情者通知',async t=>{
 const quiet={scope:'限知',known:['messenger']}
 const f=fixture(open({items:[node('messenger','信使','在场',{kind:'人物'}),node('letter','来信','密信已送达',quiet)]}))
 t.after(f.close)
 const s=await f.open()
 for(const op of ['改名','分组','含义']){
   await assert.rejects(f.preview(s,pass('1天',[ev('leak',op,'letter',{value:'新标题'})])),{status:422})
 }
 const hidden=await f.send(s,pass('1天',[ev('rename','改名','letter',{...quiet,value:'新标题'})]))
 assert.doesNotMatch(JSON.stringify(hidden),/新标题|密信已送达/)
 const revealed=await f.send(hidden,pass('1天',[ev('tell','通知','letter',{actor:'messenger',scope:'限知',known:['本人']})]))
 assert.match(JSON.stringify(revealed.panels),/密信已送达/)
})
test('不能把有扣款义务的条款标成已完成或受阻来跳过支付',async t=>{
 const f=fixture(open({accounts:[cash()],terms:[term()]}))
 t.after(f.close)
 const s=await f.open()
 for(const op of ['完成','受阻']){
   await assert.rejects(f.preview(s,pass('7天',[ev('skip',op,'rent')])),{status:422})
 }
 assert.equal((await f.send(s,pass('7天'))).progress.accounts[0].amount,82500)
})
test('明确为本人自由支配时只有本人知道余额，收入仍按登记来源与额度核算',async t=>{
 const start=open()
 start.board.accounts=[{kind:'本人自由支配',id:'cash',name:'现款',group:'随身',amount:10,unit:'元',
   bases:[{kind:'流入',limit:8,name:'收入'}]}]
 const f=fixture(start)
 t.after(f.close)
 const s=await f.open()
 assert.equal(s.progress.accounts[0].scope,'限知')
 assert.equal(s.progress.accounts[0].access,'自有')
 assert.equal(s.turns[0].profile.resources,'现款 10元')
 const delta=ev('work','增减','cash',{delta:7,unit:'元',scope:'限知',known:['本人'],reason:'收入',purpose:'',ref:'source1'})
 const a=await f.send(s,pass('1天',[delta]))
 assert.equal(a.progress.accounts[0].available,17)
 await assert.rejects(f.preview(a,pass('1天',[{...delta,id:'again'}])),{status:422})
})

test('新增账户从零开始，新业务先核对授权，再按实际发生增减。换单位留史',async t=>{
 const f=fixture(open())
 t.after(f.close)
 const s=await f.open()
 const account=cash({amount:0})
 const register=ev('register','登记','',{account})
 const basis={id:'stream',name:'翻译报酬',kind:'流入',target:'cash',limit:1000,purpose:'',actor:'环境'}
 const approve=ev('create','设立','',{actor:'本人',ref:'approve',basis,after:'1分钟'})
 await assert.rejects(f.preview(s,pass('1天',[{...register,account:cash()}])),{status:422})
 await assert.rejects(f.preview(s,pass('1天',[register,approve])),{status:422})
 const w=await f.send(s,pass('1天',[register]))
 const z=await f.send(w,pass('1天',[ev('unit','单位','cash',{value:'角'})]))
 assert.equal(z.progress.accounts[0].unit,'角')
 const old=await f.branch(z,1)
 assert.equal(old.progress.accounts[0].unit,'元')
 const r=await f.preview(old,act([decide('approve','设立翻译业务')],[approve],{span:'1分钟'}))
 assert.match(JSON.stringify(r.review),/1000元/)
 const v=await f.act({type:'confirm',id:old.id,rev:old.rev,token:r.review.token})
 const income=ev('work','增减','cash',{delta:600,unit:'元',reason:'翻译报酬',purpose:'',ref:'stream'})
 const a=await f.send(v,pass('1小时',[income]))
 assert.equal(a.progress.accounts[0].amount,600)
 await assert.rejects(f.preview(a,pass('1小时',[{...income,id:'more'}])),{status:422})
 const b=await f.send(a,pass('30天',[{...income,id:'next',after:'30天'}]))
 assert.equal(b.progress.accounts[0].amount,1200)
})
test('引用预算不可移到其他账户、用途或凭空跳过付款，账户改名沿用同一余额',async t=>{
 const f=fixture(open({accounts:[cash(),cash({name:'零钱',id:'coins'})]}))
 t.after(f.close)
 const s=await f.open()
 const a=await f.send(s,discuss('只是讨论。',{ideas:[idea('采购','参考另一种可能',[{target:'cash',amount:100,unit:'元',purpose:'进货'}])]}))
 for(const rows of [[],[debit('bad',-100,{target:'coins'})],[debit('bad',-100,{purpose:'其他'})]]){
   await assert.rejects(f.preview(a,act([decide('pay','按稿执行','D1.1')],rows)),{status:422})
 }
 const b=await f.send(a,act([decide('pay','按稿执行','D1.1')],[debit('paid',-100)]))
 const c=await f.send(b,pass('1天',[ev('title','改名','cash',{value:'余款'})]))
 assert.equal(c.panels[0].rows[0].id,'cash')
 assert.equal(c.panels[0].rows[0].value,'84900元')
 assert.deepEqual(c.panels[0].rows[0].points,[85000,84900])
 await assert.rejects(f.preview(c,pass('1天',[ev('again','登记','',{account:cash({id:'third',amount:0})})])),{status:422})
})
test('讨论不改变数据，歧义由模型澄清；失败阶段不包含原始响应，来源轮和事实值分开',async t=>{
 const f=fixture(open({items:[node('a','北辰','在任',{kind:'人物',aliases:['阿星']}),node('b','南辰','在任',{kind:'人物',aliases:['阿星']})]}))
 t.after(f.close)
 const s=await f.open()
 const a=await f.send(s,ask('你指的是北辰还是南辰？'),'按阿星的说法办。')
 assert.deepEqual(s.progress,a.progress)
 assert.equal(a.turns.at(-1).mode,'ask')
 assert.equal(f.request.当前存档.可见.filter(n=>n.aliases.includes('阿星')).length,2)
 const b=await f.send(a,ask('可以查第 1 轮。'))
 assert.match(b.turns.at(-1).story,/第 1 轮/)
 await assert.rejects(f.preview(b,ask('来源是第 99 轮，内容不得进入日志。')),{status:422})
 const [m]=await f.act({type:'metrics',id:b.id})
 assert.equal(m.validation,'world.number')
 assert.doesNotMatch(JSON.stringify(m),/内容不得进入日志/)
})

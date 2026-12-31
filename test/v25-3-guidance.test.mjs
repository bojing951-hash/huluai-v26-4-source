// All replies and manuals here are synthetic. Assert on the actual transport,
// not on the wording of a model's answer or on fields prescribed for a world.
import test from 'node:test'
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {estimate} from '../cloud-config.mjs'
import {fingerprint} from '../talk-store.mjs'
import {summarizeV25 as summarize} from '../talk-memory.mjs'
import {fixture,metrics,read,summary,unsafe} from './v25-0-fixture.mjs'
import {instruction,comparable} from './v25-2-check.mjs'

const same=(a,b,label)=>assert.ok(isDeepStrictEqual(a,b,true),label)
const kinds=h=>h.calls.map(c=>c.kind)
const wire=(h,i=-1)=>h.calls.at(i).body.messages
const pairs=rows=>rows.flatMap(({player,reply})=>[{role:'user',content:player},{role:'assistant',content:reply}])
const user=content=>({role:'user',content})
const marker='之后的完整对话优先）\n'
const snapshot=m=>JSON.parse(m[0].content.split(marker)[1])
const cost=ms=>estimate(ms.map(m=>m.content).join('\n'))+ms.length*12
const small=['--keep=1','--threshold=.20']
function run(t,options){
 const seen=[]
 const a=fixture(t,{...options,inspect:(kind,ms)=>seen.push({kind,ms})})
 t.after(()=>{
   const log=metrics(a.path)
   const {calls}=a.h
   assert.ok(!unsafe(JSON.stringify(log))&&log.length===calls.length&&seen.length===calls.length)
   for(const [i,{kind,secure,body}] of calls.entries()){
     const m=log[i]
     same(seen[i],{kind,ms:body.messages},'派发前后 '+i)
     assert.ok(secure&&m.dispatched&&m.kind===kind&&m.source==='controlled'&&m.status==='ok')
     assert.equal(m.inputEstimate,cost(body.messages))
     assert.equal(m.config.max_tokens,body.max_tokens)
   }
   t.diagnostic('设定/开场/续聊/整理 '+['director','open','chat','compress'].map(k=>log.filter(m=>m.kind===k).length).join('/'))
 })
 return a
}

test('E1 同一设定、快照与近期原文，和 V25.4 整包只差核准指引',async t=>{
 // de6d9e5 with these same synthetic inputs. comparable checks each guide
 // before masking it and leaves all evidence, separators and parameters.
 const old=[
   '788bf32344b745eb5ead9ceb490694016f35cc8e513d714492664d01900231ce',
   '8ee28dce865c4be73e7fd3532f67407af71c24816e67218a9ef39e43ef634445',
   '0632f2937bb4e1a6b128d6ff14ac8a7066c8fe88da8d59ebb30e829b778a33d5',
   '2b7f181ebb529521123b76f591165b32239d8fafd733884a316e84af28c8dc3e',
   '9b06eba739feabc2d7cc7baa94843be905979454aac258381bbd3bc69de186e1',
   '8fa689a77e7e074a75d43b291c67e7ad465c631e84d840277c9f0435fa62aa96'
 ]
 const a=run(t,{group:'deepseek',extra:small})
 const {h}=a,first='  随机。\r\n保留未知。  '
 h.director='  西线只在中午发车。\r\n秘密代号：霜灯。  '
 h.open='枕木尚湿。'.padEnd(3700,'纹')
 h.compress=summary('清晨还没有发车。')
 let s=await a.begin(first)
 for(const x of ['先看一眼。','走到窗前。',' 现在看见了什么？\n'])s=await a.send(s,x)
 same(kinds(h),['director','open','chat','chat','compress','chat'])
 assert.ok(snapshot(wire(h)).cutoff===2&&wire(h).length===4)
 for(const [i,{kind,body}] of h.calls.entries()){
   const copy=comparable(body,kind,i?h.director:first)
   if(kind!=='compress'){
     const prefix=kind==='director'
     const part=instruction(body.messages,kind,prefix?first:h.director)
     assert.equal(estimate(part)+Number(prefix),{director:840,open:947,chat:365}[kind])
   }
   assert.ok(fingerprint(JSON.stringify(copy))===old[i],kind+' '+i)
 }
})

test('E2 同一输入，三种合成世界使用相同指引，原样保存可变分节或一句话',async t=>{
 const a=run(t),{h}=a
 const first='  全部随机。\r\n',second='先等等。'
 const examples=[
   ['  砚工用砚面水痕判断打磨余量。以水线记和磨工簿呈现。\r\n秘密代号：霜灯。  ',
     '### 水线记\n水珠铺开了。\n### 磨工簿\n尚可轻磨。','水痕慢慢干了。'],
   ['  鸣沙地窖只靠回响认路。以低鸣图、尾音差和岔声分辨距离。\n',
     '### 低鸣图\n近处有风。\n### 尾音差\n已听不到。\n### 岔声\n还不能确定。','风停了。'],
   ['  雪落在窗台上。\r\n','“早。”','“我不急。”']
 ]
 let reference
 for(const [i,[manual,open,chat]] of examples.entries()){
   Object.assign(h,{director:manual,open,chat})
   const s=await a.begin(first)
   const r=await a.send(s,second)
   assert.ok(s.rev===1&&r.rev===2&&s.turns[0].reply===open&&r.turns[1].reply===chat)
   const ms=h.calls.slice(i*3).map(c=>c.body.messages)
   same(kinds(h).slice(i*3),['director','open','chat'])
   const guides=ms.map((m,j)=>instruction(m,['director','open','chat'][j],j?manual:first))
   reference??=guides
   same(guides,reference,'指引一致')
   same(ms[1].slice(1),[user(first)])
   same(ms[2].slice(1),[...pairs(s.turns),user(second)])
   assert.ok(!ms[2][0].content.includes(marker))
   const row=read(a.path,d=>d.prepare('SELECT manual,checksum FROM sessions WHERE world=?').get(s.id))
   assert.ok(row.manual===manual&&row.checksum===fingerprint(manual))
   same((await a.restore(s.id)).turns,r.turns)
 }
})

for(const short of [false,true]){
 test('E1/E5 设定与开场首句同名，整段历史整理后仍识别为续聊 '+(short?'短版':'完整版'),async t=>{
   const caps=[9176,512,660]
   const extra=short?['director','open','chat'].map((k,i)=>'--max-'+k+'='+(24576-1024-caps[i])):[]
   const a=run(t,{extra}),{h}=a
   const first='  随机。 \n',query='等一会儿。'
   h.director='  旧文中引用主持语。\r\n现在只初始化一次。\n日出，山路通行。  '
   h.open='风'.repeat(19000)
   h.chat='还在原地。'
   const s=await a.send(await a.begin(first),query)
   same(kinds(h),['director','open','compress','chat'])
   assert.ok(s.rev===2&&s.turns[1].reply===h.chat)
   same(wire(h,2),summarize(null,s.turns.slice(0,1)))
   const sizes=[0,1,3].map(i=>estimate(instruction(wire(h,i),h.calls[i].kind,i?h.director:first,short))+Number(i===0))
   same(sizes,short?[107,228,72]:[840,947,365])
   same(wire(h,1).slice(1),[user(first)])
   same(wire(h).slice(1),[user(query)])
   assert.equal(snapshot(wire(h)).cutoff,1)
 })
}

test('E3 从临时要求到撤销、连续更正、部分授权和另行行动，跨两次整理再换局',async t=>{
 const a=run(t,{group:'B',extra:small}),{h,path}=a
 const hide='仅这次不要建议。',prefer='以后只看纯叙事，不要个人面板。'
 const once='只这次列表。',cancel='撤销之前的纯叙事偏好。'
 const final='再更正，借阅期限是五天。',wait='送书要等我确认。'
 const offer='也可以托驿站代送。'
 const turns=[
   ['在书铺帮工，借阅期限是七天。','你可以清点书目，或到邻铺询价。'+offer],
   ['我在哪？'+hide,'旧书铺。'],
   [prefer,'柜门开着。'.padEnd(3800,'页')],
   [once,'- 书柜\n- 账册'],
   [cancel,'好。'],
   ['更正，借阅期限是三天。','记下了。'],
   [final,'期限改为五天。'],
   ['只讨论清点和送书是否可行，不执行。','清点可行，送书需要有人守柜。'],
   ['只清点书目。'+wait,'已点完。没有送书。'],
   ['都不选。我自己在门框上量身高。','你在门框旁画了一条线。'.padEnd(3800,'光')],
   ['我只问，线在哪？','在门框上。'],
   ['  那借书能借多久？还要等什么？\n','五天。送书还在等你确认。']
 ]
 const manual='  书铺由掌柜管账。\r\n借书要登记。  '
 const early='在书铺，尚未行动。',late='已清点书目，在门框旁量了身高，尚未送书。'
 const corrections=[{earlier:1,source:6},{earlier:6,source:7}]
 h.director=manual
 let s,previous=null
 for(const [i,[input,reply]] of turns.entries()){
   const n=i+1,prior=s?.turns??[],start=h.calls.length
   if(n===5)h.compress=summary(early,{changes:[{kind:'偏好',key:'表达',source:3,quote:prefer,ref:0}]})
   if(n===12)h.compress=summary(late,{corrections,changes:[
     {kind:'撤销',key:'表达',source:5,quote:cancel,ref:previous.requirements[0].id},
     {kind:'规则',key:'借期',source:7,quote:final,ref:0},
     {kind:'待续',key:'送书',source:9,quote:wait,ref:0}
   ]})
   h[n===1?'open':'chat']=reply
   s=i?await a.send(s,input):await a.begin(input)
   const compact=n===5||n===12
   same(kinds(h).slice(start),!i?['director','open']:compact?['compress','chat']:['chat'],'派发 '+n)
   if(compact){
     const end=n-2
     same(wire(h,-2),summarize(previous,prior.slice(previous?.cutoff??0,end)),'V25 整理协议 '+n)
     const row=read(path,d=>d.prepare('SELECT body FROM memories WHERE cutoff=?').get(end))
     previous={cutoff:end,...JSON.parse(row.body)}
   }
   const m=wire(h)
   instruction(m,i?'chat':'open',manual)
   same(m.slice(1),[...pairs(prior.slice(previous?.cutoff??0)),user(input)],'原话及完整对话 '+n)
   if(!previous)assert.ok(!m[0].content.includes(marker))
   else{
     const f=snapshot(m)
     same(f,n<12?{cutoff:3,summary:early,aliases:[],corrections:[],revisions:[{source:3,quote:prefer}],pending:[]}:
       {cutoff:10,summary:late,aliases:[],corrections,revisions:[{source:7,quote:final}],pending:[{source:9,quote:wait}]},'有效证据及待续 '+n)
     assert.ok(![hide,once,offer].some(v=>JSON.stringify(f).includes(v)))
   }
   assert.ok(s.rev===n&&s.turns.at(-1).reply===reply)
 }
 same(metrics(path).filter(m=>m.kind==='compress').map(m=>[m.round,m.start,m.cutoff]),[[5,1,3],[12,4,10]])
 const start=h.calls.length
 h.director='  丘顶是一座空塔。\r\n'
 h.open='四野寂静。'
 h.chat='“有人吗？”'
 const other=await a.begin('在山顶醒来。')
 await a.send(other,'听。')
 same(kinds(h).slice(start),['director','open','chat'])
 same(wire(h).slice(1),[...pairs(other.turns),user('听。')])
 const second=JSON.stringify(h.calls.slice(start))
 assert.ok(![marker,prefer,offer,wait,final,'书铺'].some(x=>second.includes(x)))
 same((await a.restore(s.id)).turns,s.turns)
 h.chat='还没有。'
 await a.send(s,'送出去了吗？')
 same(snapshot(wire(h)),snapshot(wire(h,start-1)))
 same(wire(h).slice(1),[...pairs(s.turns.slice(10)),user('送出去了吗？')])
})

test('E8 完整与精简指引中的私有片段可以检出，玩家自然用词照常保存',async t=>{
 const a=run(t,{extra:['--max-chat=22900']}),{h}=a
 h.open='你的个人面板记录了今天的值班情况。'
 h.chat='建议先等雨停。'
 const s=await a.begin('让我看个人面板。')
 const r=await a.send(s,'你有什么建议？')
 assert.ok(!unsafe(JSON.stringify(r))&&r.turns.at(-1).reply===h.chat)
 for(const [i,kind,source] of [[0,'director',s.turns[0].player],[1,'open',h.director],[2,'chat',h.director]]){
   const part=instruction(wire(h,i),kind,source,i===2)
   assert.ok(unsafe(part),'泄漏哨兵 '+kind)
 }
 same((await a.restore(r.id)).turns,r.turns)
})

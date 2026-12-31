// Private materials are compared in memory only. Never print a message diff.
import test from 'node:test'
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {fullMeta} from '../meta.mjs'
import {fingerprint} from '../talk-store.mjs'
import {estimate,profile} from '../cloud-config.mjs'
import {instruction} from './v25-2-check.mjs'
import {current} from './v24-fixture.mjs'
import {fixture,service,peer,privateC,summary,metrics,read,stream,first,next,unsafe} from './v25-0-fixture.mjs'

const same=(a,b,label)=>assert.ok(isDeepStrictEqual(a,b,true),label)
const stages=h=>h.calls.map(c=>c.kind)
const wire=(h,i=-1)=>h.calls.at(i).body.messages
const cost=messages=>estimate(messages.map(m=>m.content).join('\n'))+12*messages.length
const rowsOf=(path,sql)=>read(path,d=>d.prepare(sql).all())
const snapshot=messages=>JSON.parse(messages[0].content.split('之后的完整对话优先）\n')[1])
const history=rows=>rows.flatMap(({player,reply})=>[{role:'user',content:player},{role:'assistant',content:reply}])
const brief='  从港口接班。\r\n先了解状况。  ',action='  查看交接记录。\n'
const markdown='  晨雾散了。\r\n\r\n### 东岸\n风平浪静。\n\n### 西岸\n> 尚无消息。  '
// Full V24 request digests measured on 251163a with the fixed inputs above.
const original=[
 '9ae2dfeb482d0356560967167efe8fff70a8afde9327db289098ffa40371a8ad',
 'e506c9018a01f2e7620e1c56c95e3ed525f02fc406a7df2e8aeff3a1c85145b4',
 '955adcd32780256795bced75b9ed50221d8ce66c1a58d343229970b50d2d4133'
]
const guidance=(messages,full=true)=>instruction(messages,'chat',privateC,!full)
function audit(t,h,path){
 t.after(()=>{
   const sent=metrics(path).filter(m=>m.dispatched)
   assert.equal(sent.length,h.calls.length)
   for(const [i,m] of sent.entries()){
     assert.ok(m.source==='controlled'&&h.calls[i].secure&&m.kind===h.calls[i].kind)
     assert.equal(m.inputEstimate,cost(wire(h,i)))
   }
   const counts=['director','open','chat','compress'].map(k=>sent.filter(m=>m.kind===k).length)
   t.diagnostic('派发 设定/开场/续聊/整理 '+counts.join('/')+'，共 '+sent.length)
 })
}
function setup(t,options){
 const a=fixture(t,options)
 audit(t,a.h,a.path)
 return a
}
async function reference(t){
 const v=current()
 t.after(()=>v.close())
 v.director=privateC
 v.open=markdown
 await v.send(await v.begin(brief),action)
 const [director,open,chat]=v.calls.map(c=>c.request.messages)
 assert.ok(director[0].content===fullMeta())
 same([director,open,chat].map(m=>fingerprint(JSON.stringify(m))),original,'V24 三阶段基准')
 const short=chat[0].content.split('\n\n').at(-1)
 assert.ok(open[0].content.endsWith('\n'+short))
 return {director,open,chat,short}
}
test('E1 V24 对照仍使用原说明，整对原文未改',async t=>{
 const {chat,short}=await reference(t)
 assert.equal(estimate(short),118)
 same(chat.slice(1),history([{player:brief,reply:markdown}]).concat({role:'user',content:action}))
})
for(const group of ['deepseek','A','B','qwen37']){
 test('E1 '+group+' 最终报文使用核准引导，设定和整理不注入展示文案',async t=>{
   const old=await reference(t),seen=[]
   const a=setup(t,{group,inspect:(kind,messages)=>seen.push({kind,messages})})
   const {h,path}=a
   h.open=markdown
   h.chat='积'.repeat(19000)
   const s=await a.send(await a.begin(brief),action)
   const result=await a.send(s,'继续。')
   same(stages(h),['director','open','chat','compress','chat'])
   for(const [i,{kind,body}] of h.calls.entries()){
     same(seen[i],{kind,messages:body.messages})
     assert.ok(body.model===profile(group).models[kind]&&!!body.response_format===(kind==='compress'))
   }
   const prefix=instruction(wire(h,0),'director',brief)
   const opening=instruction(wire(h,1),'open',privateC)
   const d=guidance(wire(h,2))
   same(wire(h,1).slice(1),old.open.slice(1))
   same(wire(h,2).slice(1),old.chat.slice(1))
   assert.ok(guidance(wire(h))===d&&wire(h).at(-1).content==='继续。')
   const display=opening.split('\n').at(-1)
   assert.ok(d.endsWith('\n'+display))
   for(const part of [opening,d,display]){
     assert.ok(![wire(h,0),wire(h,3)].flat().some(m=>m.content.includes(part)))
   }
   assert.ok(!wire(h,3).some(m=>m.content.includes(prefix)))
   same(JSON.parse(wire(h,3)[1].content).turns,s.turns)
   assert.equal(snapshot(wire(h)).cutoff,2)
   assert.ok(!unsafe(JSON.stringify(result)))
   for(const table of ['sessions','requests','memories','profiles','calls','messages']){
     const saved=JSON.stringify(rowsOf(path,'SELECT * FROM '+table))
     for(const part of [prefix,opening,d,display])assert.ok(!saved.includes(part.slice(0,40)))
   }
 })
}

test('E2 长期偏好、一次例外、重启、撤销及另一局互不混淆',async t=>{
 const always='以后只用正文。',once='这次用表格。',normal='恢复正文。',cancel='撤销长期的纯正文要求。'
 const a=setup(t,{group:'deepseek',extra:['--keep=1','--threshold=.20']})
 const {path,h}=a
 h.open=markdown+'云'.repeat(4600)
 const r1=await a.begin(always)
 h.chat='| 天气 | 能见度 |\n| --- | --- |\n| 阴 | 良好 |'
 const r2=await a.send(r1,once)
 h.chat='风从东面吹来。'
 const r3=await a.send(r2,normal)
 same(wire(h).slice(1),[...history(r2.turns),{role:'user',content:normal}])
 h.compress=summary('码头有风。',{changes:[{ref:0,kind:'偏好',key:'表达',source:1,quote:always}]})
 const r4=await a.send(r3,'风向呢？')
 same(JSON.parse(wire(h,-2)[1].content).turns,r2.turns)
 const notes=snapshot(wire(h))
 same(notes.revisions,[{source:1,quote:always}])
 assert.equal(notes.cutoff,2)
 assert.ok(!JSON.stringify(notes).includes(once))
 same(wire(h).slice(1),[...history(r3.turns.slice(2)),{role:'user',content:'风向呢？'}])
 a.close()
 const b=fixture(t,{path,h,group:'deepseek'})
 same((await b.restore(r4.id)).turns,r4.turns)
 const r5=await b.send(r4,cancel)
 same(snapshot(wire(h)),notes)
 h.chat='潮'.repeat(4550)
 const r6=await b.send(r5,'那现在呢？')
 same(wire(h).slice(1),[...history(r5.turns.slice(2)),{role:'user',content:'那现在呢？'}])
 h.chat='日落了。'
 const r7=await b.send(r6,'看日落。')
 h.compress=body=>{
   const {previous}=JSON.parse(body.messages[1].content)
   return summary('日落前，已撤销此前的长期偏好。',{changes:[
     {ref:previous.requirements[0].id,kind:'撤销',key:'表达',source:5,quote:cancel}]})
 }
 await b.send(r7,'再看岸边。')
 const compact=JSON.parse(wire(h,-2)[1].content)
 same(compact.turns,r6.turns.slice(2))
 same(snapshot(wire(h)).revisions,[])
 same(wire(h).slice(1),[...history(r7.turns.slice(6)),{role:'user',content:'再看岸边。'}])
 const fresh=await b.begin('我在山顶。')
 await b.send(fresh,'往下看。')
 assert.ok(![always,once,cancel,'内部交接（'].some(x=>JSON.stringify(h.calls.slice(-3)).includes(x)))
 assert.equal(rowsOf(path,'SELECT cutoff FROM memories').length,2)
 assert.equal(h.calls.length,14)
})

// Vary only the output reserve of these synthetic worlds to put a boundary
// at a precise measured size. Never touch a running service's configuration.
const allowance=(kind,n)=>'--max-'+kind+'='+(24576-1024-n)
test('E5 常规预算的输入差值，设定开场续聊各一次',async t=>{
 const old=await reference(t)
 const {h,begin,send}=setup(t)
 h.open=markdown
 await send(await begin(brief),action)
 same(stages(h),['director','open','chat'])
 const sizes=[old.director,old.open,old.chat].map((m,i)=>[cost(m),cost(wire(h,i))])
 t.diagnostic('旧/新估计 '+JSON.stringify(sizes))
 same(sizes.map(([a,b])=>b-a),[772,764,247])
 const v251=[9118,562,727]
 same(sizes.map(([,b],i)=>b-v251[i]),[772,550,33])
 const v252=[9527,829,719]
 same(sizes.map(([,b],i)=>b-v252[i]),[363,283,41])
 assert.equal(estimate(guidance(wire(h))),365)
})
for(const cap of [9118,9890,9157])test('E5 港口旧容量与新紧边界，整包保留且不整理、不重试 '+cap,async t=>{
 const old=await reference(t)
 const extra=['director','open','chat'].map(k=>allowance(k,k==='director'?cap:k==='open'?393:cost(old[k])))
 const {h,begin,send}=setup(t,{extra})
 if(cap<9157){
   await assert.rejects(begin(brief),{status:413})
   return same(stages(h),[])
 }
 h.open=markdown
 await send(await begin(brief),action)
 same(stages(h),['director','open','chat'])
 instruction(wire(h,0),'director',brief,cap<9890)
 instruction(wire(h,1),'open',privateC,true)
 guidance(wire(h,2),false)
 same(h.calls.map(c=>cost(c.body.messages)),[cap<9890?9157:9890,393,467])
 same(wire(h,1).slice(1),old.open.slice(1))
 same(wire(h,2).slice(1),old.chat.slice(1))
})
test('E5 仅开场超界不影响下一轮，已存 C 也不夹带旧版式',async t=>{
 const old=await reference(t)
 const a=setup(t,{extra:[allowance('open',cost(old.open)+763)]})
 await a.send(await a.begin(brief),action)
 instruction(wire(a.h,1),'open',privateC,true)
 same(wire(a.h,1).slice(1),old.open.slice(1))
 guidance(wire(a.h))
})
test('E5 开场两种说明都超界只记设定，原输入及 C 保留',async t=>{
 const old=await reference(t)
 const a=setup(t,{extra:[allowance('open',cost(old.open)+45-1)]})
 await assert.rejects(a.begin(brief),e=>e.status===413)
 const r=await a.restore()
 assert.ok(r.rev===0&&r.pending.input===brief)
 assert.ok(rowsOf(a.path,'SELECT manual FROM sessions')[0].manual===privateC)
 same(stages(a.h),['director'])
})
test('E5 续聊连固定部分都装不下时不整理，不截短输入',async t=>{
 const a=setup(t)
 const s=await a.begin(brief),long='帆'.repeat(19000)
 await assert.rejects(a.send(s,long),e=>e.status===413)
 const saved=await a.restore(s.id)
 assert.ok(saved.rev===1&&saved.pending.input===long)
 same(stages(a.h),['director','open'])
})
test('E5 固定部分仅容短说明，整理后和携带已有快照时分别重算，恢复余量后重用完整指引',async t=>{
 const a=setup(t,{extra:['--threshold=1']})
 const {h}=a
 h.open='山'.repeat(19400)
 h.chat='好。'
 // Force a compulsory summary even with the shorter wording.
 const s=await a.send(await a.begin(brief),action)
 same(stages(h),['director','open','compress','chat'])
 const after=wire(h),d=guidance(after)
 const cap=profile('A').budget.context-1024-5120
 // Replacing the full chat block (365) with its short form (72) frees 293.
 const tail=history(s.turns.slice(1))
 const input='星'.repeat(cap-cost([after[0],...tail,{content:''}])+293)
 const fixed=after[0].content.split('\n\n内部交接（')[0]
 const fixedSize=cost([{content:fixed},{content:input}])
 assert.ok(fixedSize>cap&&fixedSize-293<=cap)
 const r=await a.send(s,input)
 guidance(wire(h),false)
 same(snapshot(wire(h)),snapshot(after))
 same(wire(h).slice(1),[...tail,{role:'user',content:input}])
 assert.equal(cost(wire(h)),cap)
 same(stages(h),['director','open','compress','chat','chat'])
 assert.equal(metrics(a.path)[2].after,cost(after))
 const kept=await a.send(r,action)
 guidance(wire(h),false)
 assert.equal(snapshot(wire(h)).cutoff,2)
 same(wire(h).slice(1),[...history(r.turns.slice(2)),{role:'user',content:action}])
 assert.equal(cost(wire(h)),cap)
 same(stages(h),['director','open','compress','chat','chat','compress','chat'])
 await a.send(kept,action)
 assert.ok(guidance(wire(h))===d)
 assert.equal(snapshot(wire(h)).cutoff,3)
 same(wire(h).slice(1),[...history(kept.turns.slice(3)),{role:'user',content:action}])
 same(stages(h).slice(7),['compress','chat'])
 t.diagnostic('连续四次续聊估计 '+metrics(a.path).filter(m=>m.kind==='chat').map(m=>m.inputEstimate).join('/'))
})
test('E5 必要整理后仅短说明容得下快照，后续整轮保留，不重复整理',async t=>{
 const h=peer()
 h.open='海'.repeat(3000)
 h.chat=markdown
 h.compress=summary('岸'.repeat(420))
 const a=setup(t,{h,extra:[allowance('chat',1100),'--threshold=1']})
 const s=await a.send(await a.begin(brief),action)
 const m=wire(h)
 guidance(m,false)
 assert.ok(cost(m)<=1100&&cost(m)+293>1100)
 assert.equal(metrics(a.path)[2].after,cost(m))
 same(stages(h),['director','open','compress','chat'])
 const b=await a.send(s,'再看一次。')
 same(wire(h).slice(1),[...history(s.turns.slice(1)),{role:'user',content:'再看一次。'}])
 assert.ok(guidance(wire(h),false)===guidance(m,false)&&b.rev===3)
 same(stages(h),['director','open','compress','chat','chat'])
})
test('E5 两种说明都超限时仍保留能完整容纳的最后一轮',async t=>{
 const a=setup(t,{extra:[allowance('chat',1800),'--threshold=1']})
 const {h}=a
 h.open='雨'.repeat(1000)
 h.chat='舟'.repeat(1000)
 const s=await a.send(await a.begin(brief),action)
 const query='灯'.repeat(215)
 await a.send(s,query)
 same(stages(h),['director','open','chat','compress','chat'])
 assert.equal(snapshot(wire(h)).cutoff,1)
 same(wire(h).slice(1),[...history(s.turns.slice(1)),{role:'user',content:query}])
 guidance(wire(h),false)
 assert.ok(cost(wire(h))<=1800&&cost(wire(h))+293>1800)
})

test('E5 相同五轮的软阈值对照，单列提前发生的记忆整理',async t=>{
 const budget=profile('A').budget
 const old=current(':memory:',{budget,count:estimate})
 t.after(()=>old.close())
 old.director=privateC
 const a=setup(t),{h,path}=a
 old.open=old.chat=h.open=h.chat='帆'.repeat(3045)
 let v=await old.begin('接班。'),s=await a.begin('接班。')
 for(let i=0;i<4;i++){
   v=await old.send(v,'查询。')
   s=await a.send(s,'查询。')
 }
 same(s.turns,v.turns)
 same(stages(old),['director','open','chat','chat','chat','chat'])
 same(stages(h),['director','open','chat','chat','chat','compress','chat'])
 const baseline=cost(old.calls.at(-1).request.messages)
 const {before,after,cutoff}=metrics(path).at(-2)
 const trigger=(budget.context-budget.margin-budget.outputs.chat)*budget.threshold
 assert.ok(baseline<trigger&&before>trigger&&before===baseline+247)
 assert.equal(cutoff,2)
 assert.equal(cost(wire(h)),after)
 guidance(wire(h))
 t.diagnostic('第五轮整理前旧/新估计 '+baseline+'/'+before+'，整理后 '+after)
})

test('E6 失败开场、关库重开、同票恢复、切换默认组和旧局续聊原文不变',async t=>{
 const a=setup(t,{group:'A',extra:['--window=26000','--max-chat=4100']})
 const {h,path}=a,job=first(brief)
 h.open=stream('REMOTE_DETAIL',{done:false})
 await assert.rejects(a.act(job),e=>e.status===503)
 const saved=rowsOf(path,'SELECT manual,checksum FROM sessions')[0]
 const config=rowsOf(path,'SELECT * FROM profiles')
 assert.ok(saved.manual===privateC&&saved.checksum===fingerprint(privateC))
 a.close()
 const b=fixture(t,{path,h,group:'B'})
 h.open=markdown
 const s=await b.act(job)
 same((await b.act(job)).turns,s.turns)
 same(wire(h,1),wire(h,2))
 const chat=next(s,action)
 h.chat='- **天气** 晴\n- **风向** 西北'
 const r=await b.act(chat)
 same((await b.act(chat)).turns,r.turns)
 same((await b.restore(s.id)).turns,r.turns)
 same(rowsOf(path,'SELECT turn,player,reply FROM messages ORDER BY turn'),r.turns)
 same(r.turns.map(x=>x.reply),[markdown,h.chat])
 same(wire(h).slice(1),[...history(s.turns),{role:'user',content:action}])
 assert.ok(wire(h)[0].content.startsWith(privateC+'\n\n'))
 assert.ok(h.calls.at(-1).body.model===profile('A').models.chat&&h.calls.at(-1).body.max_tokens===4100)
 same(rowsOf(path,'SELECT manual,checksum FROM sessions'),[saved])
 same(rowsOf(path,'SELECT * FROM profiles'),config)
 same(stages(h),['director','open','open','chat'])
})
test('E6 已用短说明的 V25 记录无需迁移，新轮按余量选择指引',async t=>{
 const old=await reference(t)
 const a=setup(t,{extra:[allowance('open',cost(old.open)+54)]})
 const {path,h}=a
 h.open=markdown
 const s=await a.begin(brief)
 instruction(wire(h),'open',privateC,true)
 same(wire(h).slice(1),old.open.slice(1))
 const before=rowsOf(path,'SELECT * FROM messages')
 a.close()
 const b=fixture(t,{path,h,group:'qwen37'})
 const loaded=await b.restore(s.id)
 same(loaded.turns,s.turns)
 await b.send(loaded,action)
 guidance(wire(h))
 same(wire(h).slice(1),old.chat.slice(1))
 same(rowsOf(path,'SELECT * FROM messages WHERE turn=1'),before)
 same(stages(h),['director','open','chat'])
})
test('E7 标题、表格、指引照抄及控制标记不外泄，合法同名词和残缺标记原样存储',async t=>{
 const server=await service({group:'deepseek'})
 t.after(server.close)
 const {h,path,post}=server
 audit(t,h,path)
 await post({type:'restore'})
 const start=await post(first(brief))
 const d=instruction(wire(h),'open',privateC).split('\n').at(-1)
 const clean=x=>!unsafe(x)&&!x.includes(d.slice(0,40))
 assert.ok(clean(start.raw))
 const job=next(start.data,action)
 for(const reply of ['### 霜灯\n云散了。','| 名称 |\n| --- |\n| 霜灯 |',d,'### 结果\n<|internal|>']){
   h.chat=reply
   const rejected=await post(job)
   assert.ok(rejected.status===503&&clean(rejected.raw)&&!rejected.raw.includes('internal'))
   const readback=await post({type:'restore',id:start.data.id})
   assert.ok(clean(readback.raw)&&readback.data.rev===1&&readback.data.pending.input===action)
 }
 same(metrics(path).slice(-4).map(m=>m.protection),['hidden','hidden','instructions','control'])
 h.chat='### 传闻\n清晨有风。\n### 预测\n**未知\n| 线索 |'
 const ok=await post(job)
 assert.ok(ok.status===200&&clean(ok.raw)&&ok.data.turns.at(-1).reply===h.chat)
 assert.equal(rowsOf(path,'SELECT * FROM messages').length,2)
 assert.ok(clean(JSON.stringify(metrics(path))))
 same(stages(h),['director','open','chat','chat','chat','chat','chat'])
})

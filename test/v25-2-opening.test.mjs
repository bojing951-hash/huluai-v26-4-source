// V25.2: verify messages actually received by the synthetic streaming peer.
// Failures identify the stage or a count, never the message content.
import test from 'node:test'
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {copyFileSync} from 'node:fs'
import {estimate,profile} from '../cloud-config.mjs'
import {fingerprint} from '../talk-store.mjs'
import {summarizeV25 as summarize} from '../talk-memory.mjs'
import {current} from './v24-fixture.mjs'
import {fixture,service,first,next,metrics,read,stream,summary,unsafe,file} from './v25-0-fixture.mjs'
import {instruction} from './v25-2-check.mjs'
import {trajectory} from './v25-2-load.mjs'

const ideas=['全部随机。','我要进入一个玄幻世界，成为一个幼年皇子。','我要进入现代商业世界，身份随机。']
const manual='  灯塔西侧有通往鱼市的小径，库房只凭值班员签字才能进。\r\n秘密代号：霜灯。\n  '
const opening='  海风微凉。\r\n### 小径\r\n往西是鱼市。\r\n### 钥匙\r\n钥匙在值班员手中。\r\n---\r\n天亮了。  '
const query='  我在哪里？\n'
const same=(a,b,label)=>assert.ok(isDeepStrictEqual(a,b,true),label)
const log=(path,sql)=>read(path,d=>d.prepare(sql).all())
const history=rows=>rows.flatMap(r=>[{role:'user',content:r.player},{role:'assistant',content:r.reply}])
const cost=ms=>estimate(ms.map(m=>m.content).join('\n'))+ms.length*12
const calls=h=>h.calls.map(c=>c.kind)
const wire=(h,i=-1)=>h.calls.at(i).body.messages
const cutoff=ms=>JSON.parse(ms[0].content.split('之后的完整对话优先）\n')[1])
const extra=(kind,n)=>['--max-'+kind+'='+(24576-1024-n)]
const check=(h,path,start=0)=>{
 const sent=metrics(path).slice(start).filter(m=>m.dispatched)
 assert.equal(sent.length,h.calls.length)
 for(const [i,m] of sent.entries()){
   const c=h.calls[i]
   assert.ok(c.secure&&m.kind===c.kind&&m.source==='controlled')
   assert.equal(m.inputEstimate,cost(c.body.messages))
   assert.equal(m.config.max_tokens,c.body.max_tokens)
 }
}
function setup(t,options){
 const a=fixture(t,options)
 const start=metrics(a.path).length
 t.after(()=>check(a.h,a.path,start))
 a.h.director=manual
 a.h.open=opening
 return a
}
test('E1 同一组极简输入的 V24 三阶段报文逐字匹配 251163a',async t=>{
 const original=[
   '36e902050f42128a5f5812e76f33d6e8b8367148db9cad787b8b7ea7cd8ac08f',
   '1ea66a662ece0581aa548098a7bda2f3c51e8952f190b9d03ae46b97c3aa91a1',
   '8087fdefcc9bbfe587dfaef68878d8fe6f94ba74b9630fca6d53e0e7b2fdd861'
 ]
 const v=current()
 t.after(()=>v.close())
 v.director=manual
 v.open=opening
 for(const [i,idea] of ideas.entries()){
   await v.send(await v.begin(idea),query)
   const ms=v.calls.slice(i*3).map(c=>c.request.messages)
   assert.ok(fingerprint(JSON.stringify(ms))===original[i],'V24 样本 '+(i+1))
 }
})
for(const [i,group] of ['deepseek','A','B','qwen37'].entries()){
 test('E1 '+group+' 从玩家原话到实际请求，原文及派发顺序',async t=>{
   const input=ideas[i%3],seen=[]
   const a=setup(t,{group,inspect:(kind,messages)=>seen.push({kind,messages})})
   const {h,path}=a
   await assert.rejects(a.act({...first(input),guide:{}}),e=>e.status===400)
   const s=await a.begin(input)
   assert.ok(s.rev===1&&s.turns.length===1&&s.simVersion===24)
   const r=await a.send(s,query)
   same(calls(h),['director','open','chat'])
   for(const [i,{kind,body}] of h.calls.entries()){
     same(seen[i],{kind,messages:body.messages},'受控端收到的消息')
     const {models,budget}=profile(group)
     assert.ok(body.model===models[kind]&&body.max_tokens===budget.outputs[kind]&&!body.response_format)
     instruction(body.messages,kind,i?manual:input)
   }
   same(wire(h,1).slice(1),[{role:'user',content:input}])
   same(wire(h).slice(1),[...history(s.turns),{role:'user',content:query}])
   same(log(path,'SELECT manual,checksum,rev FROM sessions'),[{manual,checksum:fingerprint(manual),rev:2}])
   same(log(path,'SELECT turn,player,reply FROM messages ORDER BY turn'),r.turns)
   assert.ok(!unsafe(JSON.stringify([s,r,metrics(path)])))
 })
}
test('E2 极短开局、未知与指定镜头原样保留，不检查 C 的栏目或字数',async t=>{
 const a=setup(t)
 a.h.director='  起点不详。\n'
 for(const [i,text] of ['  只用一句话。\r\n','保留未知。','直接入戏，从门前开始。'].entries()){
   a.h.open=['静。','看不清。','门开了。'][i]
   const s=await a.begin(text)
   assert.ok(s.rev===1&&s.turns.length===1&&s.turns[0].reply===a.h.open)
   instruction(wire(a.h,-2),'director',text)
   instruction(wire(a.h),'open',a.h.director)
   same(wire(a.h)[1],{role:'user',content:text})
 }
 same(calls(a.h),['director','open','director','open','director','open'])
})
test('E2/E7 开场中断的副本只补开场，重放零派发，换组重开不改历史',async t=>{
 const a=setup(t,{group:'A',extra:['--window=30000']})
 const job=first(ideas[1])
 a.h.open=stream('REMOTE_DETAIL',{done:false})
 await assert.rejects(a.act(job),e=>e.status===503)
 const pending=await a.restore()
 assert.ok(pending.rev===0&&pending.pending.input===job.brief&&!unsafe(JSON.stringify(pending)))
 same(calls(a.h),['director','open'])
 const original=log(a.path,'SELECT * FROM profiles')
 a.close()
 const path=file()
 copyFileSync(a.path,path)
 const b=setup(t,{group:'B',path})
 b.h.director=()=>assert.fail('重新生成了 C')
 const s=await b.act(job)
 assert.ok(s.rev===1&&s.turns.length===1)
 same(wire(a.h),wire(b.h))
 instruction(wire(b.h),'open',manual)
 same((await b.act(job)).turns,s.turns)
 const r=await b.send(s,query)
 instruction(wire(b.h),'chat',manual)
 same(calls(b.h),['open','chat'])
 same(log(path,'SELECT * FROM profiles'),original)
 same(log(path,'SELECT turn,player,reply FROM messages ORDER BY turn'),r.turns)
 same(log(a.path,'SELECT rev FROM sessions'),[{rev:0}])
})
test('E3/E7 跨整理保留更正、撤销、偏好、待续、完整 Markdown 和后续原话',async t=>{
 const a=setup(t,{group:'B'}),{h,path}=a
 const prefer='以后用短段落。',pending='余下的等我决定。'
 const correction='撤销上条更正，改回凭值班员签字通行。'
 const temp='只这次用表格。'
 const inputs=['海边接班。'+prefer,'现在在哪？','先比较两条路线，暂不执行。'+temp,
   '只执行第一步，先联系值班员。'+pending,'更正一下，凭口信也能进。',correction,
   '我问他：“在吗？”','把这几天的出入情况说明一下。','按最新决定，还要等什么？','继续聊。']
 const answers=[opening,'灯塔。','| 路线 | 限制 |\n| --- | --- |\n| 西 | 无 |'.padEnd(2800,'风'),
   '已经传话。'.padEnd(2500,'潮'),'收到。'.padEnd(2300,'岸'),'已更正。'.padEnd(2000,'波'),
   '在。','记录。'.padEnd(4000,'路'),'等你决定。','好。']
 h.compress=summary('已联系值班员，未继续。',{
   changes:[{ref:0,key:'格式',kind:'偏好',source:1,quote:prefer},
     {ref:0,key:'后续',kind:'待续',source:4,quote:pending},
     {ref:0,key:'通行',kind:'规则',source:6,quote:correction}],
   corrections:[{earlier:5,source:6}]})
 let s
 for(const [i,input] of inputs.entries()){
   h[i?'chat':'open']=answers[i]
   const prev=s?.turns??[]
   s=i?await a.send(s,input):await a.begin(input)
   assert.ok(s.rev===i+1&&s.turns.at(-1).reply===answers[i])
   const m=wire(h)
   instruction(m,i?'chat':'open',manual)
   let end=0
   if(i>=8){
     const f=cutoff(m)
     assert.equal(f.cutoff,6)
     same(f.revisions,[{source:1,quote:prefer},{source:6,quote:correction}])
     same(f.pending,[{source:4,quote:pending}])
     same(f.corrections,[{earlier:5,source:6}])
     assert.ok(!JSON.stringify(f).includes(temp))
     end=f.cutoff
   }
   same(m.slice(1),[...history(prev.slice(end)),{role:'user',content:input}])
 }
 same(calls(h),['director','open',...Array(7).fill('chat'),'compress','chat','chat'])
 same(wire(h,9),summarize(null,s.turns.slice(0,6)),'V25 整理消息')
 same(log(path,'SELECT turn,player,reply FROM messages ORDER BY turn'),s.turns)
 same((await a.restore(s.id)).turns,s.turns)
 t.diagnostic('10 轮派发 '+h.calls.length+'，第 9 轮整理，覆盖至第 6 轮')
})

// Fixed message sizes for the first idea, manual, opening and query above.
// Change the synthetic world's reserve, never the production limits.
for(const [i,kind] of ['director','open','chat'].entries()){
 const full=[9879,1119,779][i],short=[9146,400,486][i]
 const v252=[9086,301,488][i],v251=[9107,355,532][i]
 test('E4 '+kind+' 完整边界、差一单位、V25.1/2 最小余量和短版边界',async t=>{
   for(const cap of [full,full-1,v251,v252,short,...i===0?[9502,9084]:[]]){
     const a=setup(t,{extra:extra(kind,cap)})
     if(cap<short){
       await assert.rejects(a.begin(ideas[0]),{status:413})
       same(calls(a.h),i?['director']:[])
       continue
     }
     const s=await a.begin(ideas[0])
     await a.send(s,query)
     same(calls(a.h),['director','open','chat'])
     for(const [j,c] of a.h.calls.entries()){
       instruction(c.body.messages,c.kind,j?manual:ideas[0],j===i&&cap<full)
     }
     same(wire(a.h,1)[1],{role:'user',content:ideas[0]})
     same(wire(a.h).slice(1),[...history(s.turns),{role:'user',content:query}])
     assert.equal(cost(wire(a.h,i)),cap>=full?full:short)
   }
   t.diagnostic(kind+' 完整/短版/V25.2短版/V25.1短版 '+[full,short,v252,v251].join('/'))
 })
 test('E4 '+kind+' 比短版再少一单位，保留进度与原输入',async t=>{
   const a=setup(t,{extra:extra(kind,short-1)})
   if(kind==='chat'){
     const s=await a.begin(ideas[0])
     a.h.compress=summary('摘要'.repeat(80))
     await assert.rejects(a.send(s,query),e=>e.status===503)
     same(calls(a.h),['director','open','compress'])
     same(JSON.parse(wire(a.h)[1].content).turns,s.turns)
     assert.equal(log(a.path,'SELECT * FROM memories').length,0)
   }else{
     await assert.rejects(a.begin(ideas[0]),e=>e.status===413)
     same(calls(a.h),kind==='open'?['director']:[])
   }
   const r=await a.restore()
   assert.ok(r.rev===(i===2?1:0)&&r.pending.input===(i===2?query:ideas[0]))
   assert.ok(log(a.path,'SELECT manual FROM sessions')[0].manual===(i?manual:null))
 })
 test('E4 '+kind+' 云端长度截断后不提交、不自动重试',async t=>{
   const a=setup(t)
   a.h[kind]=stream('REMOTE_DETAIL',{finish:'length'})
   const run=async()=>{
     const s=await a.begin(ideas[0])
     await a.send(s,query)
   }
   await assert.rejects(run(),e=>e.status===503&&!unsafe(e.message))
   const saved=await a.restore()
   same(calls(a.h),['director','open','chat'].slice(0,i+1))
   assert.ok(saved.rev===(i===2?1:0)&&saved.pending.input===(i===2?query:ideas[0]))
   assert.equal(metrics(a.path).at(-1).error,'truncated')
   assert.ok(!JSON.stringify(saved).includes('REMOTE_DETAIL'))
   assert.ok(log(a.path,'SELECT manual FROM sessions')[0].manual===(i?manual:null))
 })
}
test('E4 长设定、长开场强制整理断流，手动重试后续聊截断，再次发送复用快照',async t=>{
 const a=setup(t,{group:'deepseek'}),{h,path}=a
 h.director=manual.padEnd(7600,'陆')
 h.open=opening.padEnd(4700,'岸')
 const s=await a.begin(ideas[2]),job=next(s,query.padEnd(6400,'水'))
 h.compress=stream('REMOTE_DETAIL',{done:false})
 await assert.rejects(a.act(job),e=>e.status===503)
 assert.equal(log(path,'SELECT * FROM memories').length,0)
 same(calls(h),['director','open','compress'])
 h.compress=summary('通行凭签字。')
 h.chat=stream('REMOTE_DETAIL',{finish:'length'})
 await assert.rejects(a.act(job),e=>e.status===503)
 same(calls(h),['director','open','compress','compress','chat'])
 const saved=await a.restore(s.id)
 same(saved.turns,s.turns)
 assert.ok(saved.pending.input===job.action&&saved.rev===1)
 assert.equal(log(path,'SELECT * FROM memories').length,1)
 same(JSON.parse(wire(h,2)[1].content).turns,s.turns)
 same(wire(h,2),wire(h,3))
 const info=metrics(path)[3]
 assert.ok(info.before>18432&&info.after===cost(wire(h))&&info.after<=18432)
 instruction(wire(h),'chat',h.director)
 assert.ok(cutoff(wire(h)).summary==='通行凭签字。'&&wire(h)[1].content===job.action)
 h.chat='还要等值班员签字。'
 const r=await a.act(job)
 same((await a.act(job)).turns,r.turns)
 same(wire(h),wire(h,-2))
 same(calls(h),['director','open','compress','compress','chat','chat'])
 assert.equal(r.rev,2)
 t.diagnostic('强制整理前后 '+info.before+'/'+info.after+'，断流、截断与两次手动重试共 6 次')
})
test('E4 18 轮长短对照，保住设定、事实、待续依据及原文',async t=>{
 for(const long of [false,true]){
   const r=await trajectory(t,long)
   const base=long?224444:139216
   const v252=long?224984:139756
   assert.equal(r.total-base,772+550+33*17)
   assert.equal(r.total-v252,363+283+41*17)
   assert.equal(r.calls,long?23:20)
   same(r.summaries.map(row=>row.slice(0,2)),long?[[5,2],[9,6],[13,10],[17,14]]:[[12,9]])
   t.diagnostic((long?'长':'短')+'样本，V25.1 总量 '+base+'，V25.2 总量 '+v252+'，本次 '+JSON.stringify(r))
 }
})
test('E7 对外接口拦住长指令、私密字段、快照材料，原文和可见进度不受影响',async t=>{
 const api=await service({group:'deepseek'})
 t.after(api.close)
 const {h,path,post}=api
 t.after(()=>check(h,path))
 h.director=manual
 const safe=s=>!unsafe(s)&&!s.includes(manual)&&!s.includes('通行密文')
 const request=async(body,status)=>{
   const r=await post(body)
   assert.equal(r.status,status)
   assert.ok(safe(r.raw))
   return r.data
 }
 await request({type:'restore'},200)
 const begin=first(ideas[2])
 h.open=body=>instruction(body.messages,'open',manual).slice(0,200)
 await request(begin,503)
 h.open=opening+'海'.repeat(19000)
 const s=await request(begin,200)
 h.compress=summary('保密信息：通行密文。ONLY_IN_SNAPSHOT')
 const job=next(s,query)
 for(const reply of [body=>instruction(body.messages,'chat',manual).slice(0,100),
   body=>instruction(body.messages,'chat',manual).split('\n').at(-1),
   '### 回信\n霜灯','| 事项 |\n| --- |\n| 通行密文 |','ONLY_IN_SNAPSHOT']){
   h.chat=reply
   await request(job,503)
   const restored=await request({type:'restore',id:s.id},200)
   assert.ok(restored.rev===1&&restored.pending.input===query)
 }
 h.chat='好。'
 const r=await request(job,200)
 assert.equal(r.rev,2)
 same(calls(h),['director','open','open','compress',...Array(6).fill('chat')])
 const records=metrics(path)
 assert.ok(safe(JSON.stringify(records)))
 same(records.filter(m=>m.protection).map(m=>m.protection),['instructions','instructions','instructions','hidden','hidden','identifier'])
 same(log(path,'SELECT turn,player,reply FROM messages ORDER BY turn'),r.turns)
})
test('E7 恰好容纳短版时，隐私保护仍按本次真正发送的开场与续聊指令核对',async t=>{
 const a=setup(t,{extra:[...extra('open',400),...extra('chat',486)]})
 const {h,path}=a,job=first(ideas[0])
 h.open=body=>instruction(body.messages,'open',manual,true).split('\n')[0]
 await assert.rejects(a.act(job),e=>e.status===503)
 h.open=opening
 const s=await a.act(job)
 h.chat=body=>instruction(body.messages,'chat',manual,true)
 await assert.rejects(a.send(s,query),e=>e.status===503)
 same(metrics(path).filter(m=>m.protection).map(m=>m.protection),['instructions','instructions'])
 same(calls(h),['director','open','open','chat'])
 same((await a.restore(s.id)).turns,s.turns)
})

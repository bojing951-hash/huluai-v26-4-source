import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {fullMeta,originalMeta} from '../meta.mjs'
import {fingerprint} from '../talk-store.mjs'
import {generate} from '../engine.mjs'
import {rich} from '../public/rich.js'
import {current,file,metrics,first,next,read,sample,summary} from './v24-fixture.mjs'

function setup(t,options={},path=file()){
 const h=current(path,options)
 t.after(h.close)
 return {path,h}
}
const kinds=h=>h.calls.map(c=>c.kind)
const one=(path,sql)=>read(path,db=>db.prepare(sql).get())
const write=(path,sql)=>{
 const db=new DatabaseSync(path)
 try{db.exec(sql)}finally{db.close()}
}
const latest=path=>JSON.parse(one(path,'SELECT body FROM memories ORDER BY cutoff DESC LIMIT 1').body)
const frame=h=>JSON.parse(h.calls.at(-1).request.messages[0].content.split('之后的完整对话优先）\n')[1])
const simple=' \t山谷常有雾，雾散后才看得见路。\r\n请根据当地的实际情况回应。\n  '
const scene='远处天光微亮河面漂着薄雾岸边的芦苇随风轻轻摇动。'
const huge='水'.repeat(19300)

test('A1 不限文档写法，跨三类世界逐字比对 B、A、C 和续聊实发消息',async t=>{
 const b=originalMeta()
 const {path,h}=setup(t)
 for(const [i,manual] of [simple,'## 山川\n风从西边来。','三、地势\n一、开端\n二、气候','凡人不得凭空腾挪。','村人提到参考前文即可。',sample].entries()){
   const owner='new'+i
   const input='  '+['我在唐代驿站。','我在山中修仙。','我在自己画的纸上生活。'][i%3]+'\r\n只看周围。\n'
   h.director=manual
   const start=await h.begin(input,owner)
   const turn=await h.send(start,'以后以我新说的身份为准。这轮只用一句话。',owner)
   const calls=h.calls.slice(-3)
   assert.deepEqual(calls.map(c=>c.kind),['director','open','chat'])
   const [d,o,q]=calls.map(c=>c.request.messages)
   assert.ok(d[0].content===b&&d[1].content.endsWith(input))
   assert.doesNotMatch(d[1].content,/编号|标题|单独一行|第五部分|第16节/)
   assert.equal(o[1].content,input)
   for(const msg of [o,q]){
     assert.ok(msg[0].content.startsWith(manual+'\n\n')&&!msg[0].content.includes(b))
   }
   const row=read(path,db=>db.prepare('SELECT manual,checksum,rev FROM sessions WHERE owner=?').get(owner))
   assert.ok(row.manual===manual&&row.checksum===fingerprint(manual)&&row.rev===2)
   assert.deepEqual(q.slice(1).map(m=>m.content),[input,h.open,turn.turns[1].player])
   assert.ok(!JSON.stringify(turn).includes(manual.trim().split('\n')[0]))
 }
 assert.equal(h.calls.length,18)
})

test('A2 空白、协议、截断、异常终止和缺结束信号都不存 C',async t=>{
 const {path,h}=setup(t)
 const job=first('清晨。')
 for(const value of [' \n',sample+'\0',sample+'<|im_end|>',sample+'<think>',sample+'</analysis>',{stop:'length'},{stop:'error'},{partial:true}]){
   h.director=value
   await assert.rejects(h.act(job),{status:503})
   const s=await h.restore()
   assert.ok(s.rev===0&&s.pending.input===job.brief&&s.turns.length===0)
   assert.equal(one(path,'SELECT manual FROM sessions').manual,null)
 }
 assert.ok(h.calls.length===8&&h.calls.every(c=>c.kind==='director'))
 assert.deepEqual(metrics(path).map(m=>m.protection||m.error),['empty','control','control','control','control','interrupted','interrupted','interrupted'])
})

test('A2 已存 C 损坏或丢失不可重建，开场重试和已开局均无派发',async t=>{
 for(const change of ["checksum='bad'",'manual=NULL',"manual=''","manual=NULL,checksum=NULL"]){
   const {path,h}=setup(t)
   const b=first('看看天空。')
   h.open={partial:true}
   await assert.rejects(h.act(b))
   write(path,'UPDATE sessions SET '+change)
   await assert.rejects(h.act(b),/世界设定.*(损坏|核对|不完整)/)
   assert.equal((await h.restore()).pending.input,b.brief)
   assert.deepEqual(kinds(h),['director','open'])
 }
 const {path,h}=setup(t)
 const s=await h.begin('开始')
 write(path,"UPDATE sessions SET checksum='bad'")
 await assert.rejects(h.send(s,'明天呢'),/世界设定/)
 assert.equal((await h.restore()).rev,1)
 assert.equal(h.calls.length,2)
 const unsafe=simple+'<analysis>'
 const db=new DatabaseSync(path)
 try{db.prepare('UPDATE sessions SET manual=?,checksum=?').run(unsafe,fingerprint(unsafe))}finally{db.close()}
 await assert.rejects(h.send(s,'再看看'),/异常控制/)
 assert.equal(metrics(path).at(-1).error,'control')
 assert.equal(h.calls.length,2)
})

test('A3 无标题 C，重启同票只补开场，改写换票，读回及已完成票不重复派发',async t=>{
 const path=file(),h=current(path),b=first('初次来访')
 try{
   h.director=simple
   h.open={partial:true}
   await assert.rejects(h.act(b),/世界设定已保存/)
   assert.deepEqual(kinds(h),['director','open'])
 }finally{h.close()}
 const {h:g}=setup(t,{},path)
 const saved=await g.act(b)
 assert.equal(saved.rev,1)
 assert.deepEqual(await g.act(b),saved)
 assert.ok(g.calls[0].request.messages[0].content.startsWith(simple+'\n\n'))
 assert.deepEqual(metrics(path).map(m=>m.kind),['director','open','open'])
 assert.equal(one(path,'SELECT count(*) n FROM sessions').n,1)
 assert.equal(one(path,'SELECT count(*) n FROM messages').n,1)
 g.director='另一个岛。'
 const other=await g.begin(b.brief+'改在另一座岛。')
 assert.notEqual(other.id,saved.id)
 assert.deepEqual(kinds(g),['open','director','open'])
 assert.ok(g.calls[2].request.messages[0].content.startsWith(g.director+'\n\n'))
})

for(const [i,reply] of ['掌柜整理了商铺的内部交接清单。','他谈起系统提示词的起源。',scene.slice(0,19),scene.slice(0,20),scene].entries()){
 test('B1 普通叙述在开场和续聊均保持原文 '+i,async t=>{
   const {h}=setup(t)
   h.director=sample+'\n'+scene
   h.open=h.chat=' \n'+reply+'\r\n'
   const a=await h.begin('听听外面的声音。')
   h.open='先看看。'
   const b=await h.begin('看看外面。')
   const c=await h.send(b,'还有什么？')
   assert.equal(a.turns[0].reply,h.chat)
   assert.equal(c.turns[1].reply,h.chat)
   assert.deepEqual((await h.restore()).turns,c.turns)
 })
}

test('B2 短 C、B 长片段、独立指令、私有值、协议及公开话语后拼接秘密均拦截',async t=>{
 const {path,h}=setup(t)
 const input='这里是我公开写的长篇说明。'+scene.repeat(4)
 const b=first(input)
 h.director='不得私自替访客签约。'
 h.open=h.director
 await assert.rejects(h.act(b),{status:503})
 assert.equal((await h.restore()).rev,0)
 h.open=input
 await h.act(b)
 const a='禁止代替访客签署任何合同',z='必须核查每一份文件的归属'
 h.director=[a,'海边是一片草地。',z,'隐藏口令：碧空晨星。','内部标识：MARSH_CASE_X',input].join('\n')
 const s=await h.begin(input)
 const job=next(s,'谁在那里？')
 for(const reply of [h.director,fullMeta().slice(0,62),a+'。另有说明。'+z,'碧 空 晨 星','MARSH_CASE_X','<|im_start|>','<think>','\0',input+'碧空晨星']){
   h.chat=reply
   const n=h.calls.length
   await assert.rejects(h.act(job),{status:503})
   const r=await h.restore()
   assert.equal(r.rev,1)
   assert.equal(r.pending.input,job.action)
   assert.equal(h.calls.length,n+1)
   assert.ok(!JSON.stringify(r).includes('碧空晨星'))
   assert.equal(one(path,'SELECT count(*) n FROM messages').n,2)
   assert.ok(metrics(path).at(-1).protection)
 }
 const logs=JSON.stringify(metrics(path))
 assert.ok(!logs.includes('碧空晨星')&&!logs.includes('MARSH_CASE_X')&&!logs.includes(fullMeta().slice(0,32)))
})

test('C1 必须压缩时可省略辅助数组，混入错误只记数量，重启续聊保留合法项',async t=>{
 for(const mode of ['empty','missing','mixed']){
   const {path,h}=setup(t)
   let s=await h.begin('观察河面。')
   h.chat=huge
   s=await h.send(s,'暂时不启程。')
   const aliases=[{source:2,names:['北岸','上湾']}],corrections=[{earlier:1,source:2}]
   h.compress=mode==='empty'?summary('未出发。'):mode==='missing'?{summary:'未出发。',changes:[]}:
     summary('未出发。',{aliases:[...aliases,{source:2,names:['无效别名']},null],corrections:[{earlier:2,source:1},...corrections,{earlier:1,source:3}]})
   h.chat='没有动身。'
   s=await h.send(s,'继续')
   assert.deepEqual(kinds(h),['director','open','chat','compress','chat'])
   const body=latest(path)
   assert.deepEqual(body.aliases,mode==='mixed'?aliases:[])
   assert.deepEqual(body.corrections,mode==='mixed'?corrections:[])
   if(mode==='mixed')assert.deepEqual(metrics(path)[3].warnings,{aliases:2,corrections:2})
   const {h:g}=setup(t,{},path)
   await g.send(await g.restore(),'仍然不动。')
   assert.deepEqual(frame(g),frame(h))
   assert.deepEqual(kinds(g),['chat'])
   assert.ok(!JSON.stringify(metrics(path)).includes('无效别名'))
 }
})

const evidence=(kind,n,source,ref=0)=>({kind,ref,key:'项'+n,source,quote:'期限'+n+'日。'})
const metered={count:s=>s.replaceAll('水','水水水水').length/4}
for(const kind of ['偏好','待续']){
 test('C2 预算足够时跨批累计 33 条、修改、改类、撤销或完成、重启 '+kind,async t=>{
   const {path,h}=setup(t,metered)
   const firstBatch=Array.from({length:32},(_,i)=>evidence(kind,i+1,1))
   h.open=h.chat=huge
   let s=await h.begin(firstBatch.map(e=>e.quote).join(''))
   h.compress=summary('记录期限。',{changes:firstBatch})
   s=await h.send(s,'期限33日。')
   h.compress=summary('另有一项。',{changes:[evidence(kind,33,2)]})
   s=await h.send(s,'期限40日。期限41日。第3项不再继续。')
   const group=kind==='待续'?'pending':'requirements'
   const before=latest(path)[group]
   assert.equal(before.length,33)
   assert.equal(new Set(before.map(x=>x.id)).size,33)
   assert.equal(frame(h)[kind==='待续'?'pending':'revisions'].length,33)
   h.compress=summary('三项调整。',{changes:[evidence(kind,40,3,1),evidence(kind==='待续'?'规则':'待续',41,3,2),
     {kind:'撤销',key:'项3',source:3,ref:3,quote:'第3项不再继续。'}]})
   h.chat='等候。'
   s=await h.send(s,'现状如何？')
   const body=latest(path),all=[...body.requirements,...body.pending]
   assert.equal(all.length,32)
   assert.equal(all.find(x=>x.id===1).key,'项40')
   assert.ok(!all.some(x=>x.id===3))
   assert.ok(all.find(x=>x.id===2).kind!==kind)
   for(const item of before.slice(3))assert.deepEqual(all.find(x=>x.id===item.id),item)
   assert.deepEqual(kinds(h),['director','open','compress','chat','compress','chat','compress','chat'])
   const {h:g}=setup(t,metered,path)
   await g.send(await g.restore(),'继续')
   assert.deepEqual(kinds(g),['chat'])
   const sent=frame(g)
   assert.deepEqual(sent,frame(h))
   assert.deepEqual([...sent.pending,...sent.revisions].map(x=>x.quote).sort(),all.map(x=>x.quote).sort())
 })
}

test('D1 各步安全提示、存储失败回滚、原输入和原进度保留',async t=>{
 const {path,h}=setup(t)
 const b=first('向南走')
 h.director=' '
 await assert.rejects(h.act(b),/世界准备未完成.*输入已保留/)
 h.director=sample
 h.open={partial:true}
 await assert.rejects(h.act(b),/世界设定已保存.*开场/)
 h.open='风停了。'
 const s=await h.act(b),job=next(s,'去山下')
 h.chat={partial:true}
 await assert.rejects(h.act(job),/本轮回复未完成.*原进度.*输入/)
 h.chat='到山下了。'
 write(path,"CREATE TRIGGER fail BEFORE UPDATE OF rev ON sessions BEGIN SELECT RAISE(ABORT,'INTERNAL_FAILURE'); END")
 await assert.rejects(h.act(job),/保存.*原进度/)
 const view=await h.restore()
 assert.equal(view.pending.input,job.action)
 assert.equal(view.rev,1)
 assert.ok(!JSON.stringify(metrics(path)).includes('INTERNAL_FAILURE'))
 assert.equal(metrics(path).at(-1).stage,'save')
 write(path,'DROP TRIGGER fail')
 assert.equal((await h.act(job)).rev,2)
 assert.deepEqual(kinds(h),['director','director','open','open','chat','chat','chat'])
})

test('E1 小数和点分日期保留，列表、表格、转义及原文一致',async t=>{
 const {h}=setup(t)
 const text='3.5 两银子\n2026.12.27 的船期表\n\n1. 第一项\n2) 第二项\n1、第一项\n\n## 费用\n|项目|标价|\n|--|--|\n|船|3.5|\n## 备注\n> <img src=x>'
 const html=rich(text)
 assert.ok(html.startsWith('<p>3.5 两银子<br>2026.12.27 的船期表</p>'))
 assert.equal(html.match(/<li>/g).length,3)
 assert.ok(html.includes('<table>')&&html.includes('<blockquote>')&&!html.includes('<img')&&html.includes('&lt;img'))
 h.open=text
 const s=await h.begin('去港口。')
 assert.equal((await h.restore()).turns[0].reply,text)
 await h.send(s,'再看一次')
 assert.equal(h.calls[2].request.messages[2].content,text)
})

test('B1/B2 F 里的短景物、已公开原句放行，整份交接、私有标识、隐藏值及主持指令拒绝',async t=>{
 const {path,h}=setup(t)
 const published='云雀啼鸣后，山脚的镇子刚刚苏醒。'.repeat(7)
 h.open=published+huge
 let s=await h.begin('天亮。')
 h.compress=summary([scene,published,'隐秘代号：EAST_GATE_X','保密码：白帆过峡。'].join('\n'))
 h.chat=scene
 s=await h.send(s,'远处呢？')
 const snapshot=JSON.stringify(frame(h))
 h.chat=published
 s=await h.send(s,'重复刚才的描述')
 const before=JSON.stringify(s.turns)
 const job=next(s,'现在呢？')
 const instructions=h.calls.at(-1).request.messages[0].content.slice(sample.length).split('内部交接（截至第')[0]
 for(const value of [snapshot,'east - gate_X',published+'白帆过峡',instructions,JSON.stringify(latest(path))]){
   const n=h.calls.length
   h.chat=value
   await assert.rejects(h.act(job),{status:503})
   assert.equal(h.calls.length,n+1)
   const readback=await h.restore()
   assert.ok(JSON.stringify(readback.turns)===before&&readback.pending.input===job.action)
   assert.ok(!JSON.stringify([readback,metrics(path)]).includes('EAST_GATE_X'))
 }
 assert.equal(one(path,'SELECT count(*) n FROM messages').n,3)
})

test('C1 超长轮第二段只收到已清理草稿，保留合法项，合并只提交一次',async t=>{
 for(const mixed of [false,true]){
   const {path,h}=setup(t)
   h.open='甲'.repeat(26300)
   const s=await h.begin('今后用简短的回答。')
   const alias={source:1,names:['旧城','北岸']}
   const change={kind:'偏好',key:'篇幅',ref:0,source:1,quote:s.turns[0].player}
   const results=[]
   h.compress=req=>{
     results.push(JSON.parse(req.messages[1].content))
     return {summary:'在原处。',changes:[change],aliases:mixed?[{source:1,names:['错名']},alias]:[alias],
       corrections:mixed?[{earlier:1,source:1}]:[]}
   }
   await h.send(s,'继续')
   assert.deepEqual(kinds(h),['director','open','compress','compress','chat'])
   const schema=h.calls[2].request.response_format.json_schema.schema
   assert.deepEqual(schema.required,['summary','changes'])
   assert.equal(schema.properties.changes.maxItems,32)
   assert.deepEqual(results.map(r=>r.part),[1,2])
   assert.deepEqual(results[1].draft,summary('在原处。',{changes:[change],aliases:[alias]}))
   const saved=latest(path)
   assert.deepEqual(saved.aliases,[alias])
   assert.deepEqual(saved.corrections,[])
   assert.equal(saved.requirements.length,1)
   assert.equal(one(path,'SELECT count(*) n FROM memories').n,1)
   for(const m of metrics(path).filter(x=>x.kind==='compress'))assert.deepEqual(m.warnings,mixed?{aliases:1,corrections:1}:undefined)
 }
})

test('C1 最后完整轮必须追加整理时，第一份候选先剔除无效辅助项',async t=>{
 const {path,h}=setup(t)
 h.open='甲'.repeat(1200)
 const a=await h.begin('出发。')
 h.chat='乙'.repeat(17700)
 const b=await h.send(a,'停下。')
 const drafts=[]
 h.compress=req=>{
   const {draft}=JSON.parse(req.messages[1].content)
   drafts.push(draft)
   return draft?summary('完成。'):summary('接'.repeat(1300),{aliases:[{source:1,names:['孤名']}],corrections:[{earlier:2,source:1}]})
 }
 h.chat='好。'
 await h.send(b,'继续')
 assert.deepEqual(kinds(h).slice(-3),['compress','compress','chat'])
 assert.deepEqual(drafts[1],summary('接'.repeat(1300)))
 assert.equal(one(path,'SELECT count(*) n FROM memories').n,1)
 assert.equal(frame(h).cutoff,2)
})

test('C2 累计占用超过预算时不删旧要求、不推进、不额外重试，单批仍限 32',async t=>{
 const {path,h}=setup(t,metered)
 const batch=Array.from({length:32},(_,i)=>({...evidence('规则',i+1,1),quote:'甲'.repeat(180)+i+'日。'}))
 h.open=h.chat=huge
 const a=await h.begin(batch.map(x=>x.quote).join(''))
 h.compress=summary('保留旧约。',{changes:batch})
 const quote='乙'.repeat(780)
 const b=await h.send(a,quote)
 const saved=latest(path)
 assert.equal(saved.requirements.length,32)
 const used=metered.count(JSON.stringify(saved))+12
 assert.ok(used<2048&&used+metered.count(quote)>2048)
 const job=next(b,'继续')
 for(const [changes,error] of [[[{...evidence('规则',33,2),quote}],'capacity'],[Array.from({length:33},(_,i)=>({...evidence('待续',i+1,2),quote})),'memory']]){
   const n=h.calls.length
   h.compress=summary('新约。',{changes})
   await assert.rejects(h.act(job),/整理好旧对话/)
   assert.deepEqual(kinds(h).slice(n),['compress'])
   assert.equal(metrics(path).at(-1).error,error)
   assert.deepEqual(latest(path),saved)
   const state=await h.restore()
   assert.ok(state.rev===b.rev&&state.pending.input===job.action)
   assert.deepEqual(state.turns,b.turns)
 }
})

for(const hard of [false,true]){
 test('C3 错引、错号、撤销、缺字段、空摘要及角色错误均不覆盖上份快照 '+(hard?'必须压缩':'自愿压缩'),async t=>{
   const {h,path}=setup(t,{budget:{threshold:.14,keep:1}})
   h.open=huge
   const a=await h.begin('期限1日。')
   h.compress=summary('一项。',{changes:[evidence('规则',1,1)]})
   const reply='甲'.repeat(hard?19300:5000)
   h.chat=reply
   let s=await h.send(a,'期限2日。')
   h.chat='原文可用。'
   if(!hard){
     s=await h.send(s,'先等。')
     s=await h.send(s,'再等等。')
   }
   const saved=latest(path)
   const changed=(ref,kind='偏好',quote='期限2日。')=>summary('修改。',{changes:[{...evidence(kind,2,2,ref),quote}],aliases:[{}]})
   for(const [candidate,why] of [[changed(1,'规则','未曾说过'),'source'],[changed(99),'reference'],[changed(0,'撤销'),'reference'],
     [changed(1,'撤销','甲甲'),'source'],[changed(1,'偏好','甲甲'),'source'],[summary(' '),'summary'],[{summary:'漏变更。'},'changes']]){
     const at=h.calls.length
     h.compress=candidate
     const job=next(s,'现在呢？')
     if(hard){
       await assert.rejects(h.act(job),/整理好旧对话/)
       const r=await h.restore()
       assert.ok(r.rev===s.rev&&r.pending.input===job.action)
       assert.deepEqual(r.turns,s.turns)
     }else{
       s=await h.act(job)
       assert.ok(h.calls.at(-1).request.messages.some(x=>x.content===reply))
       assert.equal(frame(h).revisions[0].quote,'期限1日。')
     }
     assert.deepEqual(kinds(h).slice(at),hard?['compress']:['compress','chat'])
     const m=metrics(path).filter(x=>x.kind==='compress').at(-1)
     assert.ok(m.error==='memory'&&m.reason===why)
     assert.deepEqual(latest(path),saved)
   }
 })
}

test('D1 派发前容量和存储检查不冒充已生成，断点写失败保留输入',async t=>{
 const {h,path}=setup(t)
 const b=first('甲'.repeat(25000))
 await assert.rejects(h.act(b),{status:413})
 assert.equal(h.calls.length,0)
 const m=metrics(path)[0]
 assert.ok(!m.dispatched&&m.kind==='director'&&m.error==='capacity')
 const job=first('看看。')
 write(path,"CREATE TRIGGER stop BEFORE UPDATE OF manual ON sessions BEGIN SELECT RAISE(ABORT,'INTERNAL_FAILURE'); END")
 await assert.rejects(h.act(job),/世界准备未完成/)
 assert.equal((await h.restore()).pending.input,job.brief)
 assert.equal(metrics(path).at(-1).error,'storage')
 write(path,'DROP TRIGGER stop')
 const s=await h.act(job)
 await assert.rejects(h.send(s,b.brief),{status:413})
 const before=metrics(path).at(-1)
 assert.ok(before.stage==='prepare'&&before.error==='capacity'&&!before.dispatched)
 assert.deepEqual(kinds(h),['director','director','open'])
 assert.equal((await h.restore()).pending.input,b.brief)
})

test('A2/D1 非文本分块不能被强制转成设定，空白和无效整理结果不误记为断网',async()=>{
 const response=(kind,content)=>generate([],{kind,version:24,started:Date.now()},async()=>{
   const part={choices:[{delta:{content},finish_reason:'stop'}]}
   return new Response('data: '+JSON.stringify(part)+'\n\ndata: [DONE]\n\n')
 })
 await assert.rejects(response('director',{body:'无效分块'}),/interrupted/)
 await assert.rejects(response('compress',' '),/empty/)
 await assert.rejects(response('compress','{'),/memory/)
})

test('C3 破损的最新快照回退到上一份，并从截止点起带齐后续原文',async t=>{
 const {h,path}=setup(t,{budget:{threshold:.15,keep:1}})
 h.open='前'.repeat(4200)
 const a=await h.begin('期限1日。')
 let s=await h.send(a,'先看看。')
 s=await h.send(s,'看看城门。')
 h.compress=summary('第一次。',{changes:[evidence('偏好',1,1)]})
 h.chat='后'.repeat(4200)
 s=await h.send(s,'看河面。')
 h.chat='平静。'
 s=await h.send(s,'看看岸边。')
 h.compress=summary('第二次。')
 s=await h.send(s,'再看看。')
 const records=read(path,db=>db.prepare('SELECT cutoff FROM memories ORDER BY cutoff').all())
 assert.deepEqual(records.map(x=>x.cutoff),[2,4])
 write(path,"UPDATE memories SET checksum='broken' WHERE cutoff=4")
 const {h:g}=setup(t,{},path)
 await g.send(await g.restore(),'继续')
 assert.deepEqual(kinds(g),['chat'])
 assert.equal(frame(g).cutoff,2)
 assert.equal(frame(g).summary,'第一次。')
 assert.deepEqual(frame(g).revisions,[{source:1,quote:'期限1日。'}])
 const actual=g.calls[0].request.messages.slice(1,-1).map(m=>m.content)
 assert.deepEqual(actual,s.turns.slice(2).flatMap(r=>[r.player,r.reply]))
})

test('D1 计量器在生成前中断时不派发，不暴露异常详情',async t=>{
 const {path,h}=setup(t,{count:()=>{throw Error('tokenizer')}})
 await assert.rejects(h.begin('初春。'),/世界准备未完成/)
 assert.equal(h.calls.length,0)
 const [m]=metrics(path)
 assert.ok(!m.dispatched&&m.kind==='director'&&m.error==='tokenizer')
 assert.equal((await h.restore()).pending.input,'初春。')
})

test('B2/D1 诊断与页面只能使用程序定义的原因，私有值可带引号',async t=>{
 const {path,h}=setup(t)
 h.director='在岛上。私密代号：“青螺”。\n隐藏口令："白浪"。'
 const s=await h.begin('从岸边开始。')
 const job=next(s,'继续。')
 for(const reply of ['青螺','白浪',()=>{throw Object.assign(Error('INTERNAL_FAILURE'),{safe:true,status:503})},
   ()=>{throw Object.assign(Error('memory'),{reason:'INTERNAL_FAILURE'})}]){
   h.chat=reply
   await assert.rejects(h.act(job),/本轮回复未完成/)
   assert.ok(!JSON.stringify(metrics(path)).includes('INTERNAL_FAILURE'))
   assert.equal((await h.restore()).rev,1)
 }
})

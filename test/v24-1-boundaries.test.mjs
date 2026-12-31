import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {isDeepStrictEqual as equal} from 'node:util'
import {budget} from '../talk-context.mjs'
import {fingerprint} from '../talk-store.mjs'
import {current as fake,withRecall,file,metrics,next,read,summary} from './v24-fixture.mjs'

const meter=budget(s=>s.length)
const sameRows=(a,b)=>equal(a,JSON.parse(JSON.stringify(b)))
const count=path=>read(path,db=>db.prepare('SELECT count(*) AS n FROM memories').get().n)
const payload=req=>JSON.parse(req.messages[1].content)
const marker='\n\n历史原文节选（仅供查证，有更正时以新证据为准）\n'
function inspect(h,at,question,kinds){
 const calls=h.calls.slice(at)
 assert.deepEqual(calls.map(c=>c.kind),kinds)
 const {messages}=calls.at(-1).request
 assert.ok(messages.at(-1).content===question)
 const [base,clips]=messages[0].content.split(marker)
 return {messages,base,memory:JSON.parse(base.split('之后的完整对话优先）\n')[1]),clips:JSON.parse(clips||'[]')}
}
test('A 分段在角色内部，完整还原换行和表情，非完整草稿不能写入',async t=>{
 const path=file(),h=fake(path)
 t.after(h.close)
 let s=await h.begin('勘测航道。')
 const text='🌊\n'.repeat(4770)+'终点。'
 h.chat='水'.repeat(4600)
 s=await h.send(s,text)
 const parts=[],at=h.calls.length
 h.compress=async req=>{
   await meter.check('compress',req.messages)
   const p=payload(req)
   parts.push(p)
   assert.equal(count(path),0)
   assert.ok(!req.messages[1].content.includes('接着看'))
   const fragments=parts.flatMap(p=>p.turns.filter(r=>r.turn===2))
   assert.ok(fragments.every(r=>(r.player??'').isWellFormed()))
   if(parts.length===1)return summary('第一段。')
   assert.ok(fragments.map(r=>r.player).join('')===text)
   assert.ok(fragments.map(r=>r.reply).join('')===s.turns[1].reply)
   assert.ok(JSON.stringify(p).includes('第一段。'))
   return summary('合并完毕。')
 }
 h.chat='正常继续。'
 await h.send(s,'接着看')
 const final=inspect(h,at,'接着看',['compress','compress','chat'])
 assert.equal(final.memory.cutoff,2)
 assert.equal(count(path),1)
 assert.ok(!final.base.includes('第一段。'))
 assert.equal(metrics(path).filter(c=>c.dispatched).length,2+2+2)
})

test('A 超限后仅当最终必要消息可以放下才提交，异常不循环',async t=>{
 const path=file(),h=fake(path)
 t.after(h.close)
 let s=await h.begin('继续观察。')
 h.chat='乙'.repeat(3650)
 s=await h.send(s,'甲'.repeat(16300))
 const job=next(s,'丙'.repeat(17700))
 const at=h.calls.length
 h.compress=req=>{
   assert.ok(sameRows(payload(req).turns,s.turns))
   return summary('文'.repeat(1600))
 }
 await assert.rejects(h.act(job),{status:503})
 assert.deepEqual(h.calls.slice(at).map(c=>c.kind),['compress'])
 assert.equal(count(path),0)
 assert.ok((await h.restore()).pending.input===job.action)
 h.compress=summary('短交接。')
 h.chat='确认。'
 assert.equal((await h.act(job)).rev,3)
 assert.equal(count(path),1)
})

test('A 保留最后一轮的首次摘要仍超限，第二次以原截止点合并，不落中间进度',async t=>{
 const path=file(),h=fake(path)
 t.after(h.close)
 h.open='星'.repeat(1250)
 let s=await h.begin('看看天色。')
 h.chat='水'.repeat(3700)
 s=await h.send(s,'风'.repeat(13300))
 const at=h.calls.length,parts=[]
 h.compress=req=>{
   const p=payload(req)
   assert.equal(count(path),0)
   assert.equal(p.previous,null)
   parts.push(p.turns)
   if(parts.length===1){
     assert.ok(sameRows(p.turns,s.turns.slice(0,1)))
     return summary('甲'.repeat(1000))
   }
   assert.ok(sameRows(parts.flat(),s.turns))
   return summary('均已归档。')
 }
 h.chat='仍在原地。'
 const input='雨'.repeat(680)
 await h.send(s,input)
 const q=inspect(h,at,input,['compress','compress','chat'])
 assert.equal(q.messages.length,2)
 assert.equal(q.memory.cutoff,2)
 assert.equal(count(path),1)
})

test('A 分段沿用旧编号，首段不能引用未见的回复，两段合并只变更一次',async t=>{
 const path=file(),h=fake(path)
 t.after(h.close)
 let s=await h.begin('偏好用短句。')
 h.chat='乙'.repeat(3650)
 s=await h.send(s,'甲'.repeat(16300))
 const original={kind:'偏好',source:1,key:'长短',quote:s.turns[0].player,ref:0}
 h.compress=req=>{
   assert.ok(sameRows(payload(req).turns,s.turns))
   return summary('已有要求。',{changes:[original]})
 }
 h.chat='起风了。'+'丁'.repeat(4800)
 s=await h.send(s,'调整为长句。'+'丙'.repeat(17500))
 const job=next(s,'看看。')
 const before=h.calls.length
 h.compress=req=>{
   const {part,turns}=payload(req)
   assert.equal(part,1)
   assert.equal(turns[0].reply,undefined)
   return summary('草稿。',{changes:[{ref:0,kind:'待续',source:3,key:'核对',quote:'起风了。'}]})
 }
 await assert.rejects(h.act(job),{status:503})
 assert.equal(count(path),1)
 assert.deepEqual(h.calls.slice(before).map(c=>c.kind),['compress'])
 assert.equal(metrics(path).at(-1).error,'memory')
 const at=h.calls.length,ids=[]
 h.chat='已了解。'
 h.compress=req=>{
   const {previous,part,draft,turns}=payload(req)
   assert.equal(previous.cutoff,2)
   assert.equal(previous.requirements[0].source,1)
   const ref=previous.requirements[0].id
   ids.push(ref)
   assert.equal(turns[0].part,part)
   const change={...original,ref,source:3,quote:'调整为长句。'}
   if(part===2)assert.deepEqual(draft.changes,[change])
   assert.equal(count(path),1)
   return summary('已核对。',{changes:[change]})
 }
 const done=await h.act(job)
 const {memory}=inspect(h,at,job.action,['compress','compress','chat'])
 assert.equal(done.rev,4)
 assert.deepEqual(memory.revisions,[{source:3,quote:'调整为长句。'}])
 const saved=read(path,db=>db.prepare('SELECT body FROM memories WHERE cutoff=3').get())
 assert.deepEqual(ids,[ids[0],ids[0]])
 assert.equal(JSON.parse(saved.body).requirements[0].id,ids[0])
 assert.equal(count(path),2)
})

test('A 多轮在完整轮次之间分段，压缩后保留未覆盖的双方原话',async t=>{
 const path=file(),h=fake(path)
 t.after(h.close)
 let s=await h.begin('查阅档案。')
 for(const letter of ['上','下'])s=await h.send(s,letter+'\n'.repeat(7000)+'完')
 s=await h.send(s,'先看看。')
 const question='甲'.repeat(5000),at=h.calls.length,parts=[]
 h.compress=async req=>{
   await meter.check('compress',req.messages)
   const p=payload(req)
   assert.equal(p.previous,null)
   assert.ok(!req.messages[1].content.includes(question))
   assert.equal(count(path),0)
   parts.push(p)
   assert.equal(p.part,parts.length)
   if(p.part===1)return summary('前半。')
   assert.equal(p.draft.summary,'前半。')
   assert.ok(sameRows(parts.flatMap(x=>x.turns),s.turns.slice(0,3)))
   return summary('已经翻阅。')
 }
 await h.send(s,question)
 const {messages,memory}=inspect(h,at,question,['compress','compress','chat'])
 assert.equal(memory.cutoff,3)
 assert.equal(count(path),1)
 assert.deepEqual(messages.slice(1,-1),[{role:'user',content:s.turns[3].player},{role:'assistant',content:s.turns[3].reply}])
 const calls=metrics(path).filter(c=>c.dispatched)
 assert.equal(calls.length,2+4+2)
 assert.ok(calls.every(c=>c.status==='ok'))
 assert.equal(calls.at(-1).inputEstimate,await meter.check('chat',messages))
 assert.ok(calls.at(-2).after<calls.at(-2).before)
})

test('旧版检索对照 · B 两条更正路径汇合或分叉时按可达终点选择，保留未改期限',async t=>{
 const path=file(),h=withRecall(path,{budget:{threshold:.18,keep:1}})
 t.after(h.close)
 h.open='原定月末前送到。'
 let s=await h.begin('云岚社的交接地址在旧桥。')
 h.chat='知道了。'
 for(const action of ['由对方指定在堂屋。','修理账尚未结清。','原址改到河湾。','修理账无需处理。'])s=await h.send(s,action)
 h.chat='收到。'+'雨'.repeat(3700)
 s=await h.send(s,'最终交给山门值守的人。')
 h.chat='四下安静。'
 s=await h.send(s,'看看院内。')
 const q='云岚社的交接地址最后在哪里？',at=h.calls.length
 h.compress=req=>{
   assert.ok(sameRows(payload(req).turns,s.turns.slice(0,-1)))
   return summary('安排有变。',{corrections:[[1,4],[3,5],[2,6],[1,2],[2,6]].map(([earlier,source])=>({earlier,source}))})
 }
 await h.send(s,q)
 const {base,messages,clips}=inspect(h,at,q,['compress','chat'])
 assert.ok(!base.includes('山门'))
 assert.ok(clips.some(c=>c.turn===6&&c.player.includes('山门')))
 assert.ok(clips.some(c=>c.turn===1&&c.reply.includes('月末')))
 assert.ok(!clips.some(c=>c.turn===3||c.turn===5))
 assert.equal(new Set(clips.map(c=>c.turn)).size,clips.length)
 const without=await meter.size([{role:'system',content:base},...messages.slice(1)])
 const withClips=await meter.check('chat',messages)
 assert.ok(withClips>without)
 assert.equal(metrics(path).at(-1).inputEstimate,withClips)
 t.diagnostic('更正回填前后字符计量 '+without+' / '+withClips)
})

test('旧版检索对照 · B/C 预算只够完整更正和少量回复时不缩短玩家原话，长文能完整查回',async t=>{
 const path=file()
 let h=withRecall(path,{budget:{threshold:.18,keep:1}})
 t.after(()=>h.close())
 h.open='旧城图纸的归还约定。'+'🌊\n'.repeat(405)+'月底交还。'
 let s=await h.begin('旧城图纸原定交给仓库。')
 const latest='前面的安排请换掉，这次改成交给北区临时图书馆。'
 h.chat='记录。'+'晨'.repeat(3700)
 s=await h.send(s,latest)
 h.chat='安静。'
 s=await h.send(s,'先坐下。')
 const at=h.calls.length,q='旧城图纸最后交给谁？'
 h.compress=req=>{
   assert.ok(sameRows(payload(req).turns,s.turns.slice(0,2)))
   return summary('交接安排变更。',{corrections:[{earlier:1,source:2}]})
 }
 s=await h.send(s,q)
 const {messages,base,clips}=inspect(h,at,q,['compress','chat'])
 assert.ok(sameRows(clips[0],s.turns[0]))
 assert.equal(clips[1].player,latest)
 assert.ok(clips[1].reply.includes('…')&&clips[1].reply.length<s.turns[1].reply.length)
 assert.ok(!base.includes('图书馆')&&!base.includes('月底'))
 const size=parts=>meter.size([{role:'system',content:base+(parts?marker+JSON.stringify(parts):'')},...messages.slice(1)])
 const before=await size(),after=await meter.check('chat',messages)
 assert.equal(after,metrics(path).at(-1).inputEstimate)
 assert.ok(after>before)
 t.diagnostic('长原文与更正回填前后字符计量 '+before+' / '+after)
 const required=[{turn:2,player:latest,reply:'…'}]
 const extra=[{role:'assistant',content:s.turns.at(-1).reply},{role:'user',content:q}]
 const tail=[...messages.slice(1),...extra]
 const full=await meter.size([{role:'system',content:base+marker+JSON.stringify(clips)},...tail])
 for(const space of [6,0,-1]){
   h.close()
   const min=await meter.size([{role:'system',content:base+marker+JSON.stringify(required)},...tail])
   const cap=min+space
   assert.ok(cap<full)
   const small={context:24576-meter.limit('chat')+cap,threshold:1}
   h=withRecall(path,{budget:small})
   const old=await h.restore()
   assert.equal(h.calls.length,0)
   await h.send(old,q)
   const result=inspect(h,0,q,['chat'])
   await budget(s=>s.length,small).check('chat',result.messages)
   assert.deepEqual(result.messages.slice(1),tail)
   if(space>=0){
     assert.deepEqual(result.clips.map(c=>c.turn),[2])
     assert.equal(result.clips[0].player,latest)
   }else assert.ok(!result.clips.some(c=>c.turn===1))
   s=await h.restore()
   tail.push({role:'assistant',content:s.turns.at(-1).reply},{role:'user',content:q})
 }
})

test('旧版检索对照 · B/C 原约定与更正同分，仍给初始期限和最终原话同时留位置',async t=>{
 const path=file()
 let h=withRecall(path,{budget:{threshold:.18,keep:1}})
 t.after(()=>h.close())
 h.open='原来在南岸。'+'雨'.repeat(1250)+'月底前归还。'
 let s=await h.begin('银鹭会的借用安排。')
 h.chat='已记录。'+'风'.repeat(3700)
 s=await h.send(s,'银鹭会改到桥北。')
 h.chat='停下。'
 s=await h.send(s,'先别动。')
 const q='银鹭会？',at=h.calls.length
 h.compress=req=>{
   assert.ok(sameRows(payload(req).turns,s.turns.slice(0,-1)))
   return summary('已讨论。',{corrections:[{earlier:1,source:2}]})
 }
 s=await h.send(s,q)
 const {base,messages,clips}=inspect(h,at,q,['compress','chat'])
 assert.ok(sameRows(clips,s.turns.slice(0,2)))
 const tail=[...messages.slice(1),{role:'assistant',content:s.turns.at(-1).reply},{role:'user',content:q}]
 const withClips=parts=>[{role:'system',content:base+marker+JSON.stringify(parts)},...tail]
 const short=[{...clips[0],reply:'原来在南岸。…月底前归还。'},{...clips[1],reply:'…'}]
 const cap=await meter.size(withClips(short))+95
 assert.ok(await meter.size(withClips(clips))>cap)
 const limits={context:24576-meter.limit('chat')+cap,threshold:1}
 h.close()
 h=withRecall(path,{budget:limits})
 await h.send(await h.restore(),q)
 const out=inspect(h,0,q,['chat'])
 await budget(s=>s.length,limits).check('chat',out.messages)
 assert.deepEqual(out.clips.map(c=>c.turn),[1,2])
 assert.equal(out.clips[1].player,short[1].player)
 assert.ok(out.clips[0].reply.includes('…')&&out.clips[0].reply.endsWith('月底前归还。'))
})

test('A 读第 1 版后自然压缩为第 2 版，保留未撤销要求和待续事项',async t=>{
 const path=file()
 let h=fake(path)
 t.after(()=>h.close())
 let s=await h.begin('今后用简短的段落。')
 s=await h.send(s,'以后不提供建议。')
 h.chat='船已停靠，尚有三日行程。'
 s=await h.send(s,'遇到风浪先停下。')
 const snapshot={summary:'暂时停靠。',requirements:s.turns.map(({turn,player})=>({source:turn,quote:player,key:'条目'+turn,kind:'偏好'})),aliases:[],corrections:[]}
 const body=JSON.stringify(snapshot)
 const db=new DatabaseSync(path)
 db.prepare('INSERT INTO memories VALUES(?,1,3,1,?,?)').run(s.id,body,fingerprint(JSON.stringify([s.id,1,3,1,body])))
 db.close()
 h.chat='周围安静。'.repeat(850)
 s=await h.send(s,'恢复提供建议。')
 h.chat='风已减弱。'
 s=await h.send(s,'看看天气。')
 s=await h.send(s,'先问问近况。')
 h.close()
 h=fake(path,{budget:{threshold:.18,keep:1}})
 const restored=await h.restore()
 assert.equal(h.calls.length,0)
 h.compress=req=>{
   const {previous,turns}=payload(req)
   assert.equal(previous.cutoff,3)
   assert.ok(sameRows(previous.legacy,s.turns.slice(0,3)))
   assert.ok(sameRows(turns,s.turns.slice(3,5)))
   return summary('停靠中。',{changes:[
     {ref:0,kind:'偏好',key:'篇幅',source:1,quote:s.turns[0].player},
     {ref:0,kind:'待续',key:'航行',source:3,quote:'尚有三日行程。'},
     {ref:0,kind:'偏好',key:'建议',source:4,quote:s.turns[3].player}
   ]})
 }
 await h.send(restored,'继续。')
 const {memory}=inspect(h,0,'继续。',['compress','chat'])
 assert.deepEqual(memory.revisions.map(r=>r.source),[1,4])
 assert.equal(memory.pending[0].source,3)
 assert.ok(!JSON.stringify(memory).includes('以后不提供建议'))
 const saved=read(path,db=>db.prepare('SELECT * FROM memories ORDER BY cutoff').all())
 assert.deepEqual(saved.map(r=>[r.edition,r.cutoff]),[[1,3],[2,5]])
 assert.equal(saved[0].body,body)
})

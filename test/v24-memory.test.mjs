import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {isDeepStrictEqual as same} from 'node:util'
import {current as fake,withRecall,summary,file,read,metrics,sample} from './v24-fixture.mjs'
import {dialogue,handoffs,updates} from './v24-scenarios.mjs'
import {fullMeta,originalMeta} from '../meta.mjs'

const plain=x=>JSON.parse(JSON.stringify(x))
const matches=(x,y)=>assert.ok(same(plain(x),plain(y)),'对话、来源或交接发生偏差')
const current=request=>request.messages[0].content
const latest=request=>JSON.parse(current(request).split('之后的完整对话优先）\n')[1].split('\n\n')[0])
const recall=request=>JSON.parse(current(request).split('有更正时以新证据为准）\n')[1]||'[]')
const bookOptions={budget:{threshold:.18,keep:1}}
test('6.1 一局连续三次压缩，原文和请求逐轮核对，重启、查表和更正，2 + N + K',async t=>{
 const path=file()
 let h=fake(path,bookOptions)
 t.after(()=>h.close())
 const other=await h.begin('别处档案不可进入','other')
 assert.ok(other.id)
 h.calls.length=0
 let k=0,cut=0,s
 const ranges=[]
 const original=dialogue.map(([player,reply],i)=>({turn:i+1,player,reply}))
 const inputs=[]
 const accept=request=>{
   const {previous,turns}=JSON.parse(request.messages.at(-1).content)
   const end=[2,5,9][k]
   const expected=k?{cutoff:cut,...handoffs[k-1]}:null
   const good=same(previous,expected)&&same(turns,original.slice(cut,end))&&
     request.messages.length===2&&!JSON.stringify(request.messages).includes('别处档案不可进入')
   inputs.push(good)
   if(!good)throw Error('incorrect prefix')
   ranges.push([cut+1,end])
   cut=end
   return updates[k++]
 }
 h.compress=accept
 for(const [index,[player,reply]] of dialogue.entries()){
   if(index===11){
     assert.equal(k,3)
     h.close()
     h=fake(path,bookOptions)
     h.compress=accept
     const recovered=await h.restore()
     matches(s,recovered)
     assert.equal(h.calls.length,0)
   }
   h.open=h.chat=reply
   const before=h.calls.length
   s=index?await h.send(s,player):await h.begin(player)
   const fresh=h.calls.slice(before)
   const {request}=fresh.at(-1)
   assert.equal(s.rev,index+1)
   matches(s.turns,original.slice(0,s.rev))
   assert.ok(!request.response_format&&current(request).startsWith(sample))
   assert.ok(!current(request).includes('历史原文节选')&&!current(request).includes('历史节选仅供查证'))
   assert.ok(!current(request).includes('别处档案不可进入'))
   assert.ok(!JSON.stringify(s).includes('SILVERMOTHSECRET'))
   const expected=original.slice(cut,index).flatMap(r=>[{role:'user',content:r.player},{role:'assistant',content:r.reply}])
   matches(request.messages.slice(1),[...expected,{role:'user',content:player}])
   assert.equal(request.messages.filter(m=>m.content===player).length,1)
   if(!index){
     matches(fresh.map(c=>c.kind),['director','open'])
     assert.ok(current(fresh[0].request)===fullMeta()&&fullMeta()===originalMeta())
     assert.ok(fresh[0].request.messages[1].content.endsWith(player))
   }
   for(const c of fresh)if(c.kind!=='director')assert.ok(!JSON.stringify(c.request.messages).includes(fullMeta()))
   if(k){
     const {requirements,pending,...state}=handoffs[k-1]
     matches(latest(request),{cutoff:cut,...state,
       revisions:requirements.map(({source,quote})=>({source,quote})),
       pending:pending.map(({source,quote})=>({source,quote}))})
   }
   if(index===3)assert.ok(current(request).includes('都未执行')&&current(request).includes('别给行动建议'))
   if(index===6)assert.ok(current(request).includes('仅办读书会')&&current(request).includes('1,120'))
   if(index===10||index===11){
     assert.ok(current(request).includes('剩 10 天')&&current(request).includes('下月初向西岸书院还书'))
     assert.ok(current(request).includes('可以提建议')&&!JSON.stringify(latest(request)).includes('别给行动建议'))
   }
   if(index===13){
     assert.ok(request.messages.at(-3).content.includes('东岸书院'))
     assert.ok(request.messages.at(-2).content.includes('下月初'))
     assert.ok(s.turns[4].reply.includes('西岸书院'))
   }
 }
 matches(inputs,[true,true,true])
 matches(ranges,[[1,2],[3,5],[6,9]])
 const calls=metrics(path).slice(2) // Exclude the second user's opening.
 assert.equal(calls.length,2+13+3)
 assert.equal(calls.slice(0,-1).length,2+12+3)
 assert.ok(calls.every(m=>m.status==='ok'&&m.dispatched&&m.input===42&&m.output===11&&m.cached===4&&m.computeMs===50))
 assert.ok(calls.filter(m=>m.kind==='compress').every(m=>m.after<m.before&&m.ms>=0))
 const old=read(path,db=>db.prepare('SELECT * FROM memories WHERE world=? ORDER BY cutoff').all(s.id))
 matches(old.map(f=>[f.start,f.cutoff]),ranges)
 matches(old.map(f=>JSON.parse(f.body)),handoffs)
 matches((await h.restore()).turns,original)
 // Corrupt only the newest summary. Opening the archive is inference-free.
 const db=new DatabaseSync(path)
 db.prepare("UPDATE memories SET body='{}' WHERE world=? AND cutoff=9").run(s.id)
 db.close()
 h.close()
 h=fake(path,{budget:{threshold:1}})
 matches((await h.restore()).turns,original)
 assert.equal(h.calls.length,0)
 await h.send(s,'只接前文。')
 const fallback=h.calls.at(-1).request
 assert.equal(latest(fallback).cutoff,5)
 assert.equal(fallback.messages.length,2+2*(s.rev-5))
 assert.ok(fallback.messages[1].content===original[5].player)
 const tail=original.slice(5).flatMap(r=>[{role:'user',content:r.player},{role:'assistant',content:r.reply}])
 matches(fallback.messages.slice(1),[...tail,{role:'user',content:'只接前文。'}])
 assert.ok(!current(fallback).includes('历史原文节选'))
})

test('旧版检索对照 · T3 直接命中先占位，50、100、500 轮后跨摘要追问，同名干扰不挤掉来源',async t=>{
 for(const total of [50,100,500]){
   const path=file()
   const h=withRecall(path,{budget:{context:Math.max(24576,total*165),threshold:.13,keep:2}})
   t.after(h.close)
   h.open='南街旧契约的暗记是青色纸封。'
   const s=await h.begin('档案室里查验南街旧契约。')
   const db=new DatabaseSync(path)
   const save=db.prepare('INSERT INTO messages VALUES(?,?,?,?,?)')
   db.exec('BEGIN')
   for(let i=2;i<=total;i++){
     save.run(s.id,i,'old'+i,i===2?'北街旧契约有什么暗记？':'继续讨论港口货栈管理和船运调度的细节',
       i===2?'北街旧契约的暗记是红色印泥。':'暂时不调整港口货栈管理和船运调度。'.repeat(3))
   }
   db.prepare('UPDATE sessions SET rev=? WHERE world=?').run(total,s.id)
   db.exec('COMMIT')
   db.close()
   let seen=false
   h.compress=req=>{
     const {turns}=JSON.parse(req.messages.at(-1).content)
     if(!turns[0].reply.includes('青色纸封'))throw Error()
     seen=true
     return summary('档案已查验，继续谈论港口管理。')
   }
   const a=await h.send(await h.restore(),'南街旧契约的暗记是什么？')
   assert.ok(seen)
   function check(){
     const req=h.calls.at(-1).request
     assert.ok(latest(req).cutoff>=2)
     assert.ok(recall(req)[0].turn===1&&recall(req)[0].reply.includes('青色纸封'))
     assert.ok(!JSON.stringify(req.messages).includes('红色印泥'))
   }
   check()
   const b=await h.send(a,'回到南街旧契约。')
   await h.send(b,'怎么辨真伪？')
   check()
   assert.equal(h.calls.filter(c=>c.kind==='compress').length,1)
 }
})

test('旧版检索对照 · T4 设想、设定修订、身份变化、别名与偏好。新要求在旧快照之后生效',async t=>{
 const h=withRecall(':memory:',bookOptions)
 t.after(h.close)
 h.open='从学徒做起。旧街又叫望津里。'
 let s=await h.begin('我是学徒，在旧街记事。')
 const actions=['假如这里有灵气，会如何？','从今天开始允许修仙。','我现在升任掌柜。','以后少用表格。','先看窗外。']
 const requests=[]
 h.compress=req=>{
   const {turns}=JSON.parse(req.messages[1].content)
   if(!actions.slice(0,4).every((a,i)=>turns[i+1]?.player===a))throw Error()
   requests.push(true)
   return summary('假设只是讨论。第 4 轮从学徒升为掌柜。',{
     changes:[{ref:0,kind:'规则',key:'世界法则',source:3,quote:actions[1]},{ref:0,kind:'偏好',key:'呈现',source:5,quote:actions[3]}],
     aliases:[{source:1,names:['旧街','望津里']}]})
 }
 for(const [i,a] of actions.entries()){
   h.chat=i===3?'好。'+'谈话继续。'.repeat(920):'听到了。'
   s=await h.send(s,a)
   if(i===2)assert.ok(h.calls.at(-1).request.messages.at(-3).content===actions[1])
 }
 s=await h.send(s,'望津里在哪里？以后不必限制表格。')
 const r=h.calls.at(-1).request
 assert.equal(requests.length,1)
 matches(latest(r).revisions.map(x=>x.source),[3,5])
 assert.ok(latest(r).summary.includes('掌柜'))
 assert.ok(recall(r).some(x=>x.turn===1))
 await h.send(s,'那现在呢？')
 assert.ok(h.calls.at(-1).request.messages.at(-3).content.includes('不必限制表格'))
 assert.equal(h.calls.filter(c=>c.kind==='director').length,1)
})

test('旧版检索对照 · 更正与旧证据同行。相同偏好按来源轮次生效，短引文带入完整限制',async t=>{
 const h=withRecall(':memory:',bookOptions)
 t.after(h.close)
 h.open='旧单写着归还给西岸书院，下月初不变。'
 let s=await h.begin('登记西岸旧单。')
 h.chat='收到。'
 s=await h.send(s,'以后不加建议。')
 s=await h.send(s,'刚核对过，还给东岸书院，时间不变。')
 h.chat='原话已经记录。'+'坐在窗旁。'.repeat(850)
 s=await h.send(s,'往后可以提建议，但不要代我决定。')
 h.chat='稍等。'
 s=await h.send(s,'只聊聊。')
 h.compress=req=>{
   const {turns}=JSON.parse(req.messages[1].content)
   if(!turns[2].player.includes('东岸书院')||!turns[3].player.includes('提建议'))throw Error()
   return summary('还书地点已更正为东岸书院，下月初。',{
     changes:[{ref:0,kind:'偏好',key:'建议',source:4,quote:'可以提建议'},
       {ref:0,kind:'偏好',key:'建议',source:2,quote:'不加建议'}],
     corrections:[{earlier:1,source:3}]})
 }
 await h.send(s,'西岸旧单上的归还地点还有效吗？')
 const request=h.calls.at(-1).request
 matches(latest(request).revisions.map(p=>p.source),[4])
 const clips=recall(request)
 assert.equal(clips[0].turn,1)
 assert.ok(clips.some(c=>c.turn===3&&c.player.includes('东岸书院')))
 assert.ok(clips.some(c=>c.turn===4&&c.player.includes('不要代我决定')))
 assert.ok(!current(request).includes('以后不加建议'))
})

test('第 4 次压缩照常触发。失败候选保留上一份交接，不会遗漏覆盖边界',async t=>{
 const path=file(),h=fake(path,bookOptions)
 t.after(h.close)
 let s=await h.begin('从这里开始。')
 for(let i=0;i<4;i++){
   h.chat='无关描述。'.repeat(880)
   s=await h.send(s,'一段讨论。')
   h.chat='仍无决定。'
   s=await h.send(s,'先不行动。')
   h.compress=summary('到目前都只在讨论。')
   s=await h.send(s,'问一个问题。')
 }
 const parts=metrics(path).filter(m=>m.kind==='compress')
 assert.equal(parts.length,4)
 assert.ok(parts.every((m,i)=>m.status==='ok'&&m.start===(i?parts[i-1].cutoff+1:1)))
})

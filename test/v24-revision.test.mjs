import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {originalMeta} from '../meta.mjs'
import {updateMemory,validateMemory} from '../talk-memory.mjs'
import {fingerprint} from '../talk-store.mjs'
import {rich} from '../public/rich.js'
import {current as fake,withRecall,file,read,summary,sample} from './v24-fixture.mjs'
import {dialogue} from './v24-scenarios.mjs'

const snapshot=q=>JSON.parse(q.messages[0].content.split('之后的完整对话优先）\n')[1].split('\n\n')[0])
const recall=q=>JSON.parse(q.messages[0].content.split('有更正时以新证据为准）\n')[1]||'[]')
const turns=dialogue.slice(0,11).map(([player,reply],i)=>({turn:i+1,player,reply:reply.split('\n\n')[0]}))
const lookup=i=>turns[i-1]
const change=(kind,key,source,quote,ref=0)=>({ref,kind,key,source,quote})
const batch=(previous,cutoff,...changes)=>({cutoff,...updateMemory(previous,summary('沿用前史。',{changes}),cutoff,lookup)})
const first=()=>batch(null,5,
 change('规则','结尾方式',2,'以后结尾别给行动建议。'),
 change('待续','还书',5,'约好下月初向西岸书院还书。'))

test('按已有编号跨类别改名，取消和完成只影响对应条目，旧快照不变',()=>{
 const old=first()
 const [a]=old.requirements,[b]=old.pending
 const updated=batch(old,9,change('偏好','交流',9,'以后可以提建议了。',a.id),
   change('待续','停在决定前',7,'已停下，还剩 10 天。'))
 assert.deepEqual(updated.requirements,[{kind:'偏好',key:'交流',source:9,quote:'以后可以提建议了。',id:a.id}])
 assert.equal(updated.pending.length,2)
 assert.deepEqual(updated.pending[0],b)
 assert.deepEqual(old,first())
 const unchanged=batch(updated,11)
 assert.deepEqual(unchanged.pending,updated.pending)
 assert.deepEqual(unchanged.requirements,updated.requirements)
 const history=[...turns,{turn:12,player:'撤回之前的表达偏好。',reply:'已按原约还书。'}]
 const closed=updateMemory(unchanged,summary('书已归还。',{changes:[
   change('撤销','措辞',12,'撤回之前的表达偏好。',a.id),
   change('撤销','履约',12,'已按原约还书。',b.id)
 ]}),12,i=>history[i-1])
 assert.deepEqual(closed.requirements,[])
 assert.deepEqual(closed.pending,[updated.pending[1]])
 assert.ok(!JSON.stringify(closed).includes('可以提建议'))
})

test('未知编号、旧原话复活、模型代玩家改偏好、伪造进度均不能覆盖有效记忆',()=>{
 const old=first()
 const id=old.requirements[0].id
 for(const entry of [
   change('偏好','语气',9,'以后可以提建议了。',999),
   change('偏好','语气',2,'以后结尾别给行动建议。'),
   change('撤销','语气',9,'已回全局',id),
   change('待续','旅程',7,'已经过完 15 天。'),
   change('规则','设定',8,lookup(8).reply),
   change('撤销','归还',9,'先回到全局')
 ])assert.throws(()=>batch(old,9,entry),/memory/)
 assert.deepEqual(old,first())
 const retired=batch(old,9,change('撤销','旧要求',9,'以后可以提建议了。',id))
 assert.throws(()=>batch(retired,11,change('规则','改名',10,lookup(10).player,id)),/memory/)
})

test('旧版检索对照 · 跨压缩重启后只说继续，待续原话和实际进度仍成对出现，原文优先于无关话题',async t=>{
 const path=file()
 let h=withRecall(path,{budget:{threshold:.18,keep:1}})
 t.after(()=>h.close())
 h.open='值班日志里，修复信号是两短一长。'
 let s=await h.begin('重看信号档案。')
 const intent='巡航一周，遇到失联就停下。'
 const fact='第三天通信中断，还有四天，等待你答复。'
 h.chat='窗外星光明灭。'.repeat(650)+fact
 s=await h.send(s,intent)
 h.chat='灯光平稳。'
 s=await h.send(s,'先看看周围。')
 h.compress=req=>{
   const {turns}=JSON.parse(req.messages[1].content)
   if(turns[1].player!==intent||!turns[1].reply.endsWith(fact))throw Error()
   return summary('航程中断。',{changes:[change('待续','巡航',2,'还有四天，等待你答复。')]})
 }
 s=await h.send(s,'暂时观望。')
 const memory=snapshot(h.calls.at(-1).request)
 assert.equal(memory.pending.length,1)
 assert.ok(!memory.summary.includes('四天'))
 h.chat='绕开这个话题，继续观察窗外。'.repeat(350)
 s=await h.send(s,'只讨论灯光。')
 h.chat='灯光未变。'
 s=await h.send(s,'再看窗外。')
 h.compress=req=>{
   const {previous,turns}=JSON.parse(req.messages[1].content)
   if(!previous?.pending[0].id||previous.pending[0].quote!==memory.pending[0].quote||turns[0].turn!==3)throw Error()
   return summary('刚才在看窗外。')
 }
 s=await h.send(s,'停一下。')
 assert.ok(snapshot(h.calls.at(-1).request).cutoff>memory.cutoff)
 h.close()
 h=withRecall(path)
 s=await h.restore()
 assert.equal(h.calls.length,0)
 for(const [i,ask] of ['继续。','接着办。','修复信号是什么？'].entries()){
   s=await h.send(s,ask)
   const req=h.calls.at(-1).request
   if(i===2)assert.equal(recall(req)[0].turn,1)
   const clip=recall(req).find(r=>r.turn===2)
   assert.equal(clip.player,intent)
   assert.ok(clip.reply.includes(fact))
   assert.deepEqual(snapshot(req).pending,memory.pending)
   assert.equal(req.messages.at(-1).content,ask)
 }
 assert.deepEqual(h.calls.map(c=>c.kind),['chat','chat','chat'])
})

test('旧版被截断的来源只作有轮次的历史证据，可恢复进度、复核撤销，读回不改原件',async t=>{
 const path=file(),h=fake(path,{budget:{threshold:1}})
 t.after(h.close)
 let s
 for(const row of turns){
   h.open=h.chat=row.reply
   s=s?await h.send(s,row.player):await h.begin(row.player)
 }
 // Simulate an existing edition 1 archive, never used to test generation.
 const v1={summary:'暂停。下月初还书。',aliases:[],corrections:[],requirements:[
   {kind:'规则',key:'结尾',source:2,quote:'以后结尾别给行动建议。'},
   {kind:'规则',key:'节奏',source:7,quote:'遇到要我拍板的事就停。'},
   {kind:'偏好',key:'视角',source:9,quote:'先回到全局，别继续推进。'}]}
 const body=JSON.stringify(v1)
 const checksum=fingerprint(JSON.stringify([s.id,1,9,1,body]))
 const db=new DatabaseSync(path)
 db.prepare('INSERT INTO memories VALUES(?,1,9,1,?,?)').run(s.id,body,checksum)
 db.close()
 const before=h.calls.length
 await h.restore()
 for(const ask of ['继续。','接着推进剩下的时间。','我还剩几天？',dialogue[11][0]]){
   s=await h.send(s,ask)
   const q=h.calls.at(-1).request,ctx=snapshot(q)
   assert.equal(q.messages.at(-1).content,ask)
   assert.deepEqual(ctx.revisions,[])
   assert.ok(!('requirements' in ctx))
   assert.deepEqual(ctx.legacy.map(r=>r.turn),[2,7,9])
   assert.equal(ctx.legacy[1].reply,lookup(7).reply)
   assert.equal(ctx.legacy[2].player,lookup(9).player)
 }
 assert.equal(h.calls.length,before+4)
 assert.equal(read(path,db=>db.prepare('SELECT body FROM memories').get().body),body)
 const prior={cutoff:9,...validateMemory(v1,9,lookup,1)}
 const next=batch(prior,11,change('偏好','建议',9,'以后可以提建议了。'),
   change('待续','安排',7,'还剩 10 天。'))
 assert.equal(next.requirements[0].source,9)
 assert.ok(!JSON.stringify(next).includes('别给行动建议'))
 assert.equal(next.pending[0].source,7)
})

test('专属文档原样保留，本轮格式指令优先，表格和自由文字均只生成一次',async t=>{
 const h=fake()
 t.after(h.close)
 h.director=sample+'\n默认每次固定用三段叙述。'
 let s=await h.begin('从晨间开始，平时用简短的日记。')
 const [design,opening]=h.calls.map(c=>c.request)
 assert.ok(design.messages[0].content===originalMeta())
 assert.ok(design.messages[1].content.includes('版式只作默认建议'))
 for(const [ask,reply] of [['只问现状，列张表。',dialogue[11][1]],['这次只用一句话。','可以，时间没有推进。']]){
   h.chat=reply
   s=await h.send(s,ask)
   const q=h.calls.at(-1).request
   assert.equal(q.messages.at(-1).content,ask)
   assert.equal(q.response_format,undefined)
   for(const r of [opening,q]){
     const host=r.messages[0].content
     assert.ok(host.startsWith(h.director)&&host.includes('以玩家本轮明确要求为先')&&host.includes('Markdown 表格'))
   }
   assert.equal(s.turns.at(-1).reply,reply)
 }
 assert.equal(h.calls.length,4)
 assert.ok(rich(s.turns[1].reply).includes('<table>'))
 assert.ok(!rich(s.turns[2].reply).includes('<table>'))
})

test('旧版检索对照 · 同批旧要求被误归为世界规则时，交给主持的是按来源排序的原话，复合语境与实际答复同行',async t=>{
 const h=withRecall(':memory:',{budget:{threshold:.18,keep:1}})
 t.after(h.close)
 let s=await h.begin('主持一次航行。')
 const old='以后不提示航线。',now='今后可以建议航线了。'
 h.chat='还没有启航。'
 s=await h.send(s,'只讨论，'+old)
 h.chat='已经停在入口，等待你的决定。'+'晚霞照着海面。'.repeat(615)
 s=await h.send(s,now+'回到全局，先暂停。')
 h.chat='尚未离港。'
 s=await h.send(s,'先看看天气。')
 h.compress=req=>{
   const {turns}=JSON.parse(req.messages[1].content)
   if(!turns[1].player.endsWith(old)||!turns[2].player.startsWith(now))throw Error()
   return summary('尚在入口。',{changes:[
     change('偏好','复测新标记',3,now),change('规则','复测旧标记',2,old)
   ]})
 }
 const index=h.calls.length
 await h.send(s,'继续。')
 assert.deepEqual(h.calls.slice(index).map(c=>c.kind),['compress','chat'])
 const q=h.calls.at(-1).request,ctx=snapshot(q)
 assert.deepEqual(ctx.revisions,[{source:2,quote:old},{source:3,quote:now}])
 assert.ok(!('requirements' in ctx)&&!q.messages[0].content.includes('复测旧标记'))
 const evidence=recall(q).find(r=>r.turn===3)
 assert.equal(evidence.player,now+'回到全局，先暂停。')
 assert.ok(evidence.reply.includes('等待你的决定'))
})

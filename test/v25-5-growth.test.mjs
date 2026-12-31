// Test the messages, evidence and I/O of controlled turns. The simulated
// outcomes here do not score the quality of any real model.
import test from 'node:test'
import assert from 'node:assert/strict'
import {estimate} from '../cloud-config.mjs'
import {fingerprint} from '../talk-store.mjs'
import {summarize,summarizeV25} from '../talk-memory.mjs'
import {fixture,read,unsafe,summary} from './v25-0-fixture.mjs'
import {instruction,comparable} from './v25-2-check.mjs'
import {same,kinds,wire,stored,history,meter,packet,plain} from './v25-5-check.mjs'
import {trajectory} from './v25-2-load.mjs'

// Frozen on de6d9e5. Cover the entire old pair, then independently verify
// the requested lead, common suffix, split instruction and material.
const oldPairs=[
 '040e30fc0d36bd87b62c7af0b00fd4921c4c286b0b9c952d62df16ca7f2f8fc0',
 'eb8515c626bb2d85c76608712a9422ffe89f38bceb42d56dcc35ccce1f5a26fa',
 'efdfa885e69fdcb5b49f24861403a254953b1a33080656da410f3e339f823020'
]
const tails=[
 '84907c679e75827b07be1ce3267937576948571d31478f8c5e436a50f05c47a1',
 'f0b15c3493cca9dc7ce65db99ce07ff8a659e5ccdadb47335b6aebe3bed31242',
 '626dca2ad3621494d28f993d08a0ceb44eb6b3ec5e6a74b619d7ebc5a1b13100'
]
test('E1/E8 V24 两条消息逐字不变，V25 只改整理首段，普通和两种分段长度不变',()=>{
 for(const [i,part] of [undefined,{part:1},{part:2,draft:{summary:'甲。',changes:[]}}].entries()){
   const prior={cutoff:1},turns=[{turn:2,player:'问。',reply:'答。'}]
   const old=summarize(prior,turns,part),messages=summarizeV25(prior,turns,part)
   assert.equal(fingerprint(JSON.stringify(old)),oldPairs[i])
   comparable({messages},'compress')
   const text=messages[0].content
   const index=text.indexOf('逐句核对复合要求和后续撤销。')
   assert.ok(index>0&&unsafe(text))
   assert.equal(fingerprint(text.slice(index)),tails[i])
   assert.ok(old[0].content.endsWith(text.slice(index)))
   same([estimate(text.slice(0,index)),estimate(text)],[134,[418,466,488][i]])
   same(messages[1],old[1])
   assert.ok(messages[1].content===JSON.stringify({previous:prior,turns,...part}))
 }
})

test('E2 同背景换身份、同身份换世界，面板内容和行动全部按原文传递',async t=>{
 const a=fixture(t,{group:'deepseek'}),{h,path}=a
 let common
 const samples=[
   ['雾港的信使。','  过桥按里收票。\r\n','### 能走多远\n还有 6 里通票，过桥要用 2 里。\n### 手里的信\n尚未开封。'],
   ['雾港的报时员。','  响度以潮音校准。\n','### 此刻潮音\n铜响三弦能传到东桥，四弦及西埠。'],
   ['浮空岛的报时员。','  没有钟表，靠听风。\r\n','### 你听见的\n能分出风向，分不清云层有多厚。'],
   ['同一个岛，纯故事。','天将晚。','风停了。']
 ]
 for(const [input,manual,open] of samples){
   const start=h.calls.length,brief='  '+input+'\r\n其他随机。 ',query='  一句话回答，不要数字。  '
   Object.assign(h,{director:manual,open,chat:'天还亮着。'})
   const s=await a.begin(brief),r=await a.send(s,query)
   same(kinds(h).slice(start),['director','open','chat'])
   const guides=[instruction(wire(h,start),'director',brief),instruction(wire(h,start+1),'open',manual),
     history(wire(h),manual,s.turns,query)]
   common??=guides
   same(guides,common)
   assert.ok(guides.every(unsafe))
   same(wire(h,start+1).slice(1),[{role:'user',content:brief}])
   const row=read(path,d=>d.prepare('SELECT manual,checksum FROM sessions WHERE world=?').get(s.id))
   assert.ok(row.manual===manual&&row.checksum===fingerprint(manual))
   same(stored(path,s.id),[{turn:1,player:brief,reply:open},{turn:2,player:query,reply:h.chat}])
   same((await a.restore(s.id)).turns,r.turns)
   assert.ok(!unsafe(JSON.stringify(r)))
 }
 meter(path,h.calls)
})

test('E3 同段经历合说、分说、咨询、假设和重复核对，行动与暂时条件原样进入下一轮',async t=>{
 const manual='  声纹以实际听辨作对照。听筒只借到钟响。秘密代号：霜灯。\r\n'
 const intro=['在河岸学听潮。','能凭水声辨出涨潮。可以去下游或向师傅求教。']
 const practice='我都不选，借听筒，自己在桥上听到钟响。'
 const detail='刚才那次只听了半个时辰。'
 const effect='凭听筒分清两支水流，钟响后已归还。'
 const extra='这半个时辰是同一次练习。'
 const check=['现在呢？','还不能独自分辨支流。']
 const variants=[
   [intro,[practice+detail,effect+extra],check],
   [intro,['如果在桥上听会怎样？不行动。','可以试，仍在岸上。'],[practice,effect],
     check,check,['假如再借一次呢？','目前没有再借。'],[detail,extra],check]
 ]
 for(const rows of variants){
   const a=fixture(t),{h,path}=a
   h.director=manual
   let s
   for(const [i,[input,reply]] of rows.entries()){
     const start=h.calls.length,prior=s?.turns??[]
     h[i?'chat':'open']=reply
     s=i?await a.send(s,input):await a.begin(input)
     same(kinds(h).slice(start),i?['chat']:['director','open'])
     if(i)assert.equal(estimate(history(wire(h),manual,prior,input)),365)
     else instruction(wire(h),'open',manual)
     same(stored(path,s.id),s.turns)
     assert.ok(s.turns[i].player===input&&s.turns[i].reply===reply)
   }
   assert.equal(wire(h).filter(m=>m.role==='assistant'&&m.content.includes(effect)).length,1)
   same((await a.restore(s.id)).turns,s.turns)
   assert.equal(meter(path,h.calls).length,rows.length+1)
 }
})


test('E9 固定 18 轮对照，只改变设定、开场面板或交接的长度',async t=>{
 // Same fixtures on de6d9e5, with only the synthetic padding varied.
 const quick=[5,7,9,11,13,15,17],ordinary=[5,9,13,17]
 for(const [name,options,total,when] of [
   ['短',{},139510,[12]],['长',{},224738,ordinary],
   ['仅 C',{manual:7800},243920,quick],
   ['仅面板',{panel:5100},230738,ordinary],
   ['仅 F',{handoff:900},235234,[5,8,11,14,17]],
   ['三者同时',{manual:7800,panel:5100,handoff:900},267660,quick]
 ]){
   const r=await trajectory(t,name!=='短',options)
   same(r.stages,[1,1,17,when.length])
   same(r.summaries.map(s=>s[0]),when)
   assert.equal(r.total,total+131+540+17*54)
   assert.equal(r.calls,19+when.length)
   t.diagnostic(name+' 18 轮 '+JSON.stringify(r))
 }
})

for(const group of ['deepseek','A'])test('E9 '+group+' 短版整理恢复完整，隔离额度用尽后不派发',async t=>{
 const a=fixture(t,{group,cap:4}),{h,path}=a
 h.open='本轮已完。'.padEnd(19200,'字')
 h.compress=summary('已结束。')
 const first=await a.begin('平静一天。'),s=await a.send(first,'简述。')
 same(kinds(h),['director','open','compress','chat'])
 packet(h.calls[2],null,first.turns)
 assert.equal(estimate(history(wire(h),h.director,first.turns,'简述。',plain(1,'已结束。'))),365)
 await assert.rejects(a.send(s,'再问。'),{status:429})
 const restored=await a.restore(s.id)
 same(restored.turns,s.turns)
 assert.ok(restored.pending.input==='再问。')
 const log=meter(path,h.calls)
 assert.ok(h.calls.length===4&&log.length===5&&!log.at(-1).dispatched&&log.at(-1).error==='limit')
 assert.ok(log[2].before>18432&&log[2].after===log[3].inputEstimate)
})

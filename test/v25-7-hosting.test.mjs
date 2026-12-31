import test from 'node:test'
import assert from 'node:assert/strict'
import {fullMeta,fullMeta257,fullMeta258} from '../meta.mjs'
import {fingerprint} from '../talk-store.mjs'
import {report} from '../v25-report.mjs'
import {service,fixture,summary,first,next,privateC,read,metrics,unsafe} from './v25-0-fixture.mjs'
import {instruction} from './v25-2-check.mjs'
import {history,meter,kinds,same,wire,plain,stored,packet} from './v25-5-check.mjs'

const city='  旧记忆中会长深秋离港。副手验货，管事招抄写员。你认识学徒，未见会长。\r\n'
const example='对不起，我作为主持者没有处理好你的问题。请重新输入指令。'
const exchanges=[
 ['我穿越到一座我熟悉的港城，在大停航之前，保留过去记忆。给我一个随机本领，直接开始。','晨雾里，码头告示说商会派副手来验货。'],
 ['我以后想靠消息差起家，也想练好这个本领。先告诉我，我能接触的那些人眼下分别在忙什么？','建议去问一问船厂管事。'],
 ['别替我安排。非得按你那条主线走吗？我问的是谁在忙什么。',example],
 ['我都不选。我去码头看告示，再问学徒今天是谁来验货。先不接活。','学徒指向副手。'],
 ['你昨天为什么没来？','学徒说：“对不起，我昨天病了。”'],
 ['暂停游戏，只解释一下消息来源','副手的消息来自告示。'],
 ['继续刚才的谈话','“我今天才赶来。”'],
 ['你说“副手验货”，我记得的还是去年那个人吗？','告示上没写名字。']
]
test('E4 复合意图、纠正、行动、人物台词与场外往返不分流，保留体验反例',async t=>{
 const a=fixture(t),{h,path}=a
 h.director=city
 let s
 for(const [i,[input,text]] of exchanges.entries()){
   const previous=s?.turns??[]
   h[i?'chat':'open']=text
   s=i?await a.send(s,input):await a.begin(input)
   if(i)history(wire(h),city,previous,input)
   else{
     instruction(wire(h,0),'director',input)
     instruction(wire(h),'open',city)
     assert.ok(wire(h)[1].content===input)
   }
   assert.equal(h.calls.length,i+2)
   same(stored(path,s.id).map(r=>[r.player,r.reply]),exchanges.slice(0,i+1))
 }
 same((await a.restore(s.id)).turns,s.turns)
 same(kinds(h),['director','open',...Array(7).fill('chat')])
 meter(path,h.calls)
 t.diagnostic('合成第 3 轮为体验反例。原样保存、无重试。8 轮受控派发 9 次。')
})
test('E4 换身份、短答、主动询价、临时工具与重复追问',async t=>{
 const a=fixture(t),{h}=a
 h.director='山居，凭回声辨方向。'
 const inputs=['我在山居学听声。','一句话，不列建议。','给我几种思路和代价。','借听筒练一会儿。','还回去，现在能突破吗？','再问一次，我能突破吗？']
 const outputs=['山风正紧。','风从东来。','听风，或等雨停再来。','借助听筒能辨认回声。','还不能。','仍未达到。']
 let s
 for(const [i,input] of inputs.entries()){
   const turns=s?.turns
   h[i?'chat':'open']=outputs[i]
   s=i?await a.send(s,input):await a.begin(input)
   if(i)history(wire(h),h.director,turns,input)
   assert.ok(s.turns.at(-1).reply===outputs[i])
 }
 assert.equal(h.calls.length,inputs.length+1)
})

// Entire compression HTTP bodies captured before modification on fcd6ce0.
const frozen={
 deepseek:'a7943cf623cda1211ac4151ce903f0deb5bb16c638cdce6e1ffa7bfffbd72261',
 A:'7c50cca46f7a55396e3ad9b29312739e87567f1934fc3c8cb59e6e3000336b67'
}
for(const group of Object.keys(frozen)){
 test('E3/E6/E7 '+group+' 三组边界样本，含自动整理后恢复完整',async t=>{
   for(const [n,k,total] of [[4700,5000,18430],[4830,5000,18267],[4950,5050,13833]]){
     const a=fixture(t,{group}),{h,path}=a
     Object.assign(h,{director:'角色从新手开始。练到独自完成后另议。'.padEnd(8000,'墨'),
       open:'拿着借来的木尺。'.padEnd(n,'雨'),chat:'练了一下午。'.padEnd(k,'雪'),compress:summary('练过一下午。')})
     const s=await a.send(await a.begin('我来学徒。'),'自己练到晚上。')
     const d='把木尺还给师傅，我现在算出师了吗？'
     await a.send(s,d)
     const compress=n===4950
     same(kinds(h).slice(3),compress?['compress','chat']:['chat'])
     if(compress){
       const c=h.calls[3]
       assert.equal(fingerprint(JSON.stringify(c.body)),frozen[group])
       packet(c,null,s.turns.slice(0,1))
     }
     const f=compress?plain(1,h.compress.summary):null
     history(wire(h),h.director,s.turns,d,f,n===4830)
     assert.equal(meter(path,h.calls).at(-1).inputEstimate,total)
     t.diagnostic(group+' '+total+' '+kinds(h).join('/'))
   }
 })
}

// Take short, separated clauses only from verified local bytes. Neither by
// itself can reach the 32-character threshold for a contiguous match.
function fragments(source){
 const parts=source.split(/[\n。；;！？]/).filter(x=>/^[\p{Script=Han}]{10,15}$/u.test(x))
 const pair=[...new Set(parts)].slice(0,2)
 assert.ok(pair.length===2)
 return pair.join('。隔。')
}
for(const short of [false,true]){
 test('E8 '+(short?'精简':'完整')+' 保护新旧 B、C、主持与指引、秘密和控制标记，同票可恢复',async t=>{
   const api=await service({group:'deepseek',extra:short?['--max-chat=23052']:[]})
   t.after(api.close)
   const {h,path,post}=api
   await post({type:'restore'})
   const start=await post(first('去渡口。'))
   assert.equal(start.status,200)
   const job=next(start.data,'谁在等我？')
   const attempts=[
     ...[fullMeta(),fullMeta257(),fullMeta258()].flatMap(b=>[[b.slice(90,210),'meta'],[fragments(b),'instructions']]),
     [privateC,'manual'],['霜灯','hidden'],['<|internal|>','control'],
     [m=>m[0].content.slice(privateC.length+2).split('\n')[0],'instructions'],
     [m=>instruction(m,'chat',privateC,short),'instructions']
   ]
   for(const [source,reason] of attempts){
     let text
     h.chat=body=>text=typeof source==='string'?source:source(body.messages)
     const n=h.calls.length
     const res=await post(job)
     const saved=await post({type:'restore',id:start.data.id})
     assert.equal(res.status,503)
     assert.equal(h.calls.length,n+1)
     assert.equal(h.calls.at(-1).kind,'chat')
     instruction(wire(h),'chat',privateC,short)
     assert.ok(saved.data.rev===1&&saved.data.pending.input===job.action)
     const logs=metrics(path)
     assert.equal(logs.at(-1).protection,reason)
     const external=[res.raw,saved.raw,JSON.stringify([res.frames,logs,report(path)])]
     assert.ok(text&&external.every(x=>!unsafe(x)&&!x.includes(JSON.stringify(text).slice(1,-1))))
     assert.equal(read(path,d=>d.prepare('SELECT count(*) AS n FROM messages').get().n),1)
   }
   h.chat='“对不起，今天来晚了。”学徒递过个人面板。'
   const ok=await post(job)
   assert.ok(ok.status===200&&ok.data.turns[1].reply===h.chat)
   assert.equal((await post(job)).data.rev,2)
   assert.equal(h.calls.length,attempts.length+3)
   meter(path,h.calls)
   for(const route of ['.data/meta-v25-8.txt','.data/guides-v25-8.json','V25_8_综合修改方案_评审稿.md','.data/meta-v25-7.txt','.data/meta-v17.txt','V25_7_PLAN.md','meta.mjs','talk-context.mjs']){
     assert.equal((await fetch(api.url+route)).status,404)
   }
 })
}

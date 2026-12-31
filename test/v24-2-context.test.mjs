import test from 'node:test'
import assert from 'node:assert/strict'
import {copyFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {isDeepStrictEqual as same} from 'node:util'
import {fullMeta,originalMeta} from '../meta.mjs'
import {budget,continuation} from '../talk-context.mjs'
import {fingerprint,talkStore} from '../talk-store.mjs'
import {current,withRecall,file,metrics,next,read,sample,summary} from './v24-fixture.mjs'
import {dialogue,handoffs,updates} from './v24-scenarios.mjs'
import {compare} from './v24-2-cost.mjs'

const early={budget:{threshold:.18,keep:1}}
const marker='藏签九二七'
const copy=path=>{
 const target=file()
 copyFileSync(path,target) // Only closed, checkpointed test databases.
 return target
}
const plain=x=>JSON.parse(JSON.stringify(x))
const verify=(a,b)=>assert.ok(same(plain(a),plain(b)),'请求内容、角色或顺序不符')
const input=c=>JSON.parse(c.messages[1].content)
const stored=(path,id)=>read(path,db=>db.prepare('SELECT * FROM memories WHERE world=? ORDER BY cutoff').all(id))
const clean=(messages)=>{
 const sys=messages[0].content
 assert.ok(messages[0].role==='system'&&sys.startsWith(sample+'\n\n'))
 assert.ok(sys.indexOf(sample,1)<0&&!sys.includes('历史节选仅供查证')&&!sys.includes('历史原文节选'))
 assert.ok(!messages.some(m=>m.content.includes(fullMeta())))
}
// Check the actual dispatched messages against the pre-send transcript, not
// against a second invocation of the production context builder.
function check(h,at,s,question,cutoff,phases=['chat']){
 const calls=h.calls.slice(at)
 assert.deepEqual(calls.map(c=>c.kind),phases)
 const {messages}=calls.at(-1).request
 clean(messages)
 const [base,...blocks]=messages[0].content.split('\n\n内部交接（截至第')
 assert.equal(blocks.length,cutoff?1:0)
 const memory=cutoff?JSON.parse(blocks[0].split('之后的完整对话优先）\n')[1]):null
 if(cutoff){
   assert.ok(blocks[0].startsWith(cutoff+'轮，'))
   assert.equal(memory.cutoff,cutoff)
 }
 const tail=s.turns.slice(cutoff).flatMap(r=>[{role:'user',content:r.player},{role:'assistant',content:r.reply}])
 verify(messages.slice(1),[...tail,{role:'user',content:question}])
 return {messages,memory,base}
}

test('A1 开局只用一次元提示，12 轮在截止点 9、11 处分别保留 8、4 条消息',async t=>{
 const path=file(),h=current(path,early)
 const brief='我在运河边绘图。',q='继续'
 let s=await h.begin(brief)
 assert.deepEqual(h.calls.map(c=>c.kind),['director','open'])
 const [design,opening]=h.calls.map(c=>c.request.messages)
 assert.ok(design[0].content===fullMeta()&&fullMeta()===originalMeta())
 assert.ok(design[1].content.endsWith(brief))
 clean(opening)
 verify(opening.slice(1),[{role:'user',content:brief}])
 const ranges=[]
 let prefix
 try{
   h.compress=req=>{
     const {previous,turns}=input(req)
     assert.equal(previous,null)
     verify(turns,s.turns.slice(0,9))
     ranges.push([turns[0].turn,turns.at(-1).turn])
     return summary('图已画好。')
   }
   for(let i=2;i<=12;i++){
     h.chat=i===9||i===11?'画'.repeat(3800):'记下第'+i+'笔。'
     const action=i>=10?q:'再画第'+i+'笔。\n留白。'
     const at=h.calls.length,old=s
     s=await h.send(old,action)
     const out=check(h,at,old,action,i<11?0:9,i===11?['compress','chat']:['chat'])
     prefix??=out.base
     assert.ok(out.base===prefix)
   }
   assert.deepEqual(ranges,[[1,9]])
 }finally{h.close()}
 for(const compress of [false,true]){
   const db=copy(path),g=current(db,compress?early:{})
   t.after(g.close)
   const saved=await g.restore()
   verify(saved,s)
   assert.equal(g.calls.length,0)
   g.compress=req=>{
     const {previous,turns}=input(req)
     verify(previous,{cutoff:9,...JSON.parse(stored(db,s.id)[0].body)})
     verify(turns,s.turns.slice(9,11))
     return summary('第十一笔已画。')
   }
   const a=await g.send(saved,q)
   const out=check(g,0,s,q,compress?11:9,compress?['compress','chat']:['chat'])
   assert.ok(out.base===prefix)
   assert.equal(out.messages.length,compress?4:8)
   assert.equal(out.messages.filter(m=>m.role==='user'&&m.content===q).length,compress?2:4)
   assert.equal(out.memory.summary,compress?'第十一笔已画。':'图已画好。')
   assert.equal(a.rev,13)
   assert.deepEqual(stored(db,s.id).map(x=>[x.start,x.cutoff]),compress?[[1,9],[10,11]]:[[1,9]])
 }
})

async function archive(word='依旧',references=true){
 const path=file(),h=current(path,early)
 try{
   h.open='北岬航图的密记是'+marker+'。'+word+'。'+'海'.repeat(1200)
   let s=await h.begin('去核对北岬航图。')
   h.chat='未办完。'+'风'.repeat(3600)
   s=await h.send(s,'以后用短句。')
   h.chat='没有变化。'
   s=await h.send(s,'抬头。')
   h.compress=req=>{
     const {previous,turns}=input(req)
     assert.equal(previous,null)
     verify(turns,s.turns.slice(0,2))
     assert.ok(turns[0].reply.includes(marker))
     return summary('核对中。',references?{
       changes:[{ref:0,kind:'偏好',key:'篇幅',source:2,quote:'以后用短句。'},
         {ref:0,kind:'待续',key:'工作',source:2,quote:'未办完。'}],
       aliases:[{source:1,names:['北岬航图','远洋卷']}]
     }:{})
   }
   const at=h.calls.length
   s=await h.send(s,'坐下。')
   assert.deepEqual(h.calls.slice(at).map(c=>c.kind),['compress','chat'])
   assert.deepEqual(stored(path,s.id).map(f=>[f.start,f.cutoff]),[[1,2]])
   return {path,s}
 }finally{h.close()}
}

test('A2 默认直接调用只按出处核验和读取未覆盖轮次，不扫描旧文或试算节选',async()=>{
 const {path,s}=await archive()
 const db=talkStore(path)
 try{
   const reads=[],meter=budget(x=>{assert.ok(!x.includes(marker));return x.length})
   const store={memory:db.memory,history:(s,from=1,to=s.rev)=>{
     reads.push([from,to])
     return db.history(s,from,to)
   }}
   const state={world:s.id,rev:s.rev,manual:sample,input:'北岬航图请逐字复述。',legacyRecall:true}
   const messages=await continuation(state,store,meter,()=>assert.fail('不应派发压缩'))
   assert.deepEqual(reads.at(-1),[3,4])
   assert.ok(reads.length>1&&reads.slice(0,-1).every(([start,end])=>start===2&&end===2))
   clean(messages)
   assert.equal(messages.length,6)
   assert.ok(!JSON.stringify(messages).includes(marker))
 }finally{db.close()}
})

test('A2 默认继续、原词、别名、追问和逐字要求均不展开旧文，同一存档旧版可命中',async()=>{
 const {path,s}=await archive()
 let reference
 for(const q of ['继续','北岬航图的密记是什么？','远洋卷呢？','那上面写的是什么？','请逐字复述北岬航图的原话。']){
   const h=current(copy(path))
   try{
     const old=await h.restore()
     verify(old,s)
     assert.equal(h.calls.length,0)
     const a=await h.act({...next(old,q),legacyRecall:true,options:{legacyRecall:true}})
     const {messages,memory}=check(h,0,s,q,2)
     verify(memory,{cutoff:2,summary:'核对中。',aliases:[{source:1,names:['北岬航图','远洋卷']}],corrections:[],
       revisions:[{source:2,quote:'以后用短句。'}],pending:[{source:2,quote:'未办完。'}]})
     reference??=messages.slice(0,-1)
     verify(messages.slice(0,-1),reference)
     assert.ok(!JSON.stringify(messages).includes(marker)&&a.turns[0].reply.includes(marker))
     assert.ok(!JSON.stringify(a).includes('SILVERMOTHSECRET'))
   }finally{h.close()}
 }
 const old=withRecall(copy(path))
 try{
   await old.send(await old.restore(),'北岬航图的密记是什么？')
   assert.deepEqual(old.calls.map(c=>c.kind),['chat'])
   const sys=old.calls[0].request.messages[0].content
   assert.ok(sys.includes('历史原文节选')&&sys.includes(marker))
 }finally{old.close()}
})

test('A3 已覆盖且无引用的旧文改一处不影响请求，换问法仅末条不同',async()=>{
 const first=await archive('依旧',false),second=await archive('继续',false)
 assert.ok(first.s.turns[0].reply!==second.s.turns[0].reply)
 assert.equal(stored(first.path,first.s.id)[0].body,stored(second.path,second.s.id)[0].body)
 async function ask(seed,q){
   const path=copy(seed.path),h=current(path)
   try{
     await h.send(await h.restore(),q)
     const {messages}=check(h,0,seed.s,q,2)
     return {messages,cost:metrics(path).at(-1).inputEstimate}
   }finally{h.close()}
 }
 const a=await ask(first,'继续'),b=await ask(second,'继续'),c=await ask(second,'返回之前的话题。')
 verify(a,b)
 verify(b.messages.slice(0,-1),c.messages.slice(0,-1))
})

test('A4 确切地点与期限、近期更正按序保留，快照漏写的日期只在原档',async()=>{
 for(const complete of [true,false]){
   const path=file(),h=current(path,early)
   try{
     h.open='下月初还书。'
     let s=await h.begin('青枫书院的还书地点定在柳渡。')
     const corrections=[]
     for(const place of ['桐桥','古井','红门','白塔']){
       h.chat=place==='白塔'?'雨'.repeat(3700):'知道了。'
       corrections.push({earlier:s.rev,source:s.rev+1})
       s=await h.send(s,'更正，改到'+place+'。')
     }
     h.chat='稍等。'
     s=await h.send(s,'看看窗外。')
     const fact=complete?'白塔，下月初还书。':'白塔，时间不变。'
     h.compress=req=>{
       const {turns}=input(req)
       verify(turns,s.turns.slice(0,5))
       assert.ok(turns[0].reply.includes('下月初')&&turns[4].player.includes('白塔'))
       return summary(fact,{corrections})
     }
     const at=h.calls.length,change='再改到石亭，期限不变。'
     const after=await h.send(s,change)
     const edited=check(h,at,s,change,5,['compress','chat'])
     assert.equal(edited.memory.summary,fact)
     verify(edited.memory.corrections,corrections)
     const question='青枫书院那批书何时送回去，送到哪里？'
     const index=h.calls.length
     await h.send(after,question)
     const out=check(h,index,after,question,5)
     verify(out.memory,edited.memory)
     assert.equal(out.messages.at(-3).content,change)
     assert.equal(JSON.stringify(out.messages).includes('下月初'),complete)
     assert.equal((await h.restore()).turns[0].reply,'下月初还书。')
   }finally{h.close()}
 }
})

test('A5 书铺三次滚动整理后重启，暂停再继续只靠快照承接剩余进度和最新偏好',async t=>{
 const path=file()
 let s,k=0,h=current(path,early)
 t.after(()=>h.close())
 const ends=[0,2,5,9]
 h.compress=req=>{
   const {previous,turns}=input(req)
   verify(previous,k?{cutoff:ends[k],...handoffs[k-1]}:null)
   verify(turns,s.turns.slice(ends[k],ends[k+1]))
   return updates[k++]
 }
 for(const [ask,reply] of dialogue.slice(0,13)){
   h.open=h.chat=reply
   s=s?await h.send(s,ask):await h.begin(ask)
 }
 assert.equal(k,3)
 assert.deepEqual(stored(path,s.id).map(r=>[r.start,r.cutoff]),[[1,2],[3,5],[6,9]])
 assert.deepEqual(stored(path,s.id).map(r=>JSON.parse(r.body)),handoffs)
 const calls=metrics(path).filter(m=>m.dispatched)
 assert.equal(calls.length,2+12+3)
 assert.equal(calls.filter(m=>m.kind==='chat').length,12)
 h.close()
 h=current(path)
 verify(await h.restore(),s)
 assert.equal(h.calls.length,0)
 await h.send(s,'继续。')
 const {memory,messages}=check(h,0,s,'继续。',9)
 const quote=({source,quote})=>({source,quote})
 verify(memory.revisions,handoffs[2].requirements.map(quote))
 verify(memory.pending,handoffs[2].pending.map(quote))
 assert.ok(memory.summary.includes('剩 10 天')&&memory.pending[1].quote.includes('还剩 10 天'))
 assert.ok(!JSON.stringify(messages).includes('别给行动建议'))
 assert.ok(messages.at(-3).content.includes('东岸书院'))
 assert.equal(metrics(path).filter(m=>m.dispatched).length,18)
})

test('A5 同名世界重启隔离，旧版只保留有限引用，唯一快照损坏则回到全部已完成原文',async t=>{
 const path=file(),brief='在此地开一间书铺。'
 let h=current(path)
 t.after(()=>h.close())
 h.open='此店独有标记甲。'
 let s=await h.begin(brief,'A')
 h.chat='短句。'+'灯'.repeat(1600)+'未引用的句尾。'
 s=await h.send(s,'今后简短些。','A')
 h.chat='停下。'
 s=await h.send(s,'等一下。','A')
 h.open='此店独有标记乙。'
 const other=await h.begin(brief,'B')
 assert.notEqual(s.id,other.id)
 const body=JSON.stringify({summary:'暂停。',requirements:[{source:2,kind:'偏好',key:'篇幅',quote:'今后简短些。'}],aliases:[],corrections:[]})
 h.close()
 const db=new DatabaseSync(path)
 db.prepare('INSERT INTO memories VALUES(?,1,2,1,?,?)').run(s.id,body,fingerprint(JSON.stringify([s.id,1,2,1,body])))
 db.close()
 h=current(path)
 verify(await h.restore('A'),s)
 verify(await h.restore('B'),other)
 assert.equal(h.calls.length,0)
 const q='请复述此店独有标记和未引用的句尾。'
 const a=await h.send(s,q,'A')
 const {memory,messages}=check(h,0,s,q,2)
 assert.deepEqual(memory.legacy.map(item=>item.turn),[2])
 assert.equal(memory.legacy[0].player,s.turns[1].player)
 assert.ok(memory.legacy[0].reply.length<=402)
 assert.ok(!messages[0].content.includes('独有标记')&&!messages[0].content.includes('未引用的句尾'))
 assert.ok(!JSON.stringify(a).includes('SILVERMOTHSECRET'))
 assert.equal(stored(path,s.id)[0].body,body)
 await h.send(other,'继续','B')
 const b=check(h,1,other,'继续',0)
 assert.ok(!JSON.stringify(b.messages).includes('标记甲'))
 await assert.rejects(h.act(next(s,'继续'),undefined,'B'),{status:409})
 h.close()
 const broken=new DatabaseSync(path)
 broken.prepare("UPDATE memories SET checksum='broken' WHERE world=?").run(s.id)
 broken.close()
 h=current(path)
 verify(await h.restore('A'),a)
 assert.equal(h.calls.length,0)
 await h.send(a,'继续','A')
 const fallback=check(h,0,a,'继续',0)
 assert.ok(fallback.messages[2].content.includes('标记甲'))
 assert.ok(!JSON.stringify(fallback.messages).includes('标记乙'))
 assert.equal(stored(path,s.id)[0].body,body)
})

test('A6 长轮覆盖全部，第二段和正文分别中断，重开只补正文且重复回执不派发',async t=>{
 const path=file()
 let h=current(path)
 t.after(()=>h.close())
 let s=await h.begin('我在北岬值班。')
 h.chat='乙'.repeat(4800)
 s=await h.send(s,'北岬的档案。'+'甲'.repeat(17500))
 const q='逐字复述北岬的档案。',job=next(s,q)
 const at=h.calls.length
 h.compress=req=>input(req).part===1?summary('仅首段。'):{partial:true}
 await assert.rejects(h.act(job),{status:503})
 assert.deepEqual(h.calls.slice(at).map(c=>c.kind),['compress','compress'])
 assert.equal(stored(path,s.id).length,0)
 h.close()
 h=current(path)
 const retry=await h.restore()
 verify(retry.turns,s.turns)
 assert.equal(retry.pending.input,q)
 assert.equal(h.calls.length,0)
 const pieces=[]
 h.compress=req=>{
   const p=input(req)
   assert.ok(!req.messages[1].content.includes(q))
   pieces.push(...p.turns.filter(r=>r.turn===2))
   return p.part===1?summary('仅首段。'):summary('已读。')
 }
 h.chat={partial:true}
 await assert.rejects(h.act(job),{status:503})
 assert.ok(pieces.map(r=>r.player).join('')===s.turns[1].player&&pieces.map(r=>r.reply).join('')===s.turns[1].reply)
 const first=check(h,0,s,q,2,['compress','compress','chat'])
 assert.equal(first.messages.length,2)
 assert.ok(!first.messages[0].content.includes('仅首段')&&!first.messages[0].content.includes('北岬'))
 assert.deepEqual(stored(path,s.id).map(r=>[r.start,r.cutoff]),[[1,2]])
 h.close()
 h=current(path)
 assert.equal((await h.restore()).rev,2)
 const done=await h.act(job)
 assert.equal(done.rev,3)
 verify(await h.act(job),done)
 verify(check(h,0,s,q,2).messages,first.messages)
 const calls=metrics(path).slice(at)
 assert.equal(calls.filter(m=>m.dispatched).length,6)
 assert.equal(calls.filter(m=>m.status==='failed').length,2)
 const tooBig=next(done,'超'.repeat(19600))
 await assert.rejects(h.act(tooBig),{status:413})
 assert.equal(h.calls.length,1)
 assert.ok((await h.restore()).pending.input===tooBig.action)
})

test('计量对照 · 相同前史、快照和问题，长文命中与无命中分别比较',async t=>{
 const rows=await compare(s=>s.length)
 for(const row of rows)t.diagnostic('字符估算 '+JSON.stringify(row))
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {fixture,summary,next,stream,write} from './v25-0-fixture.mjs'
import {same,kinds,wire,small,stored,memories,previous,plain,history,packet,meter} from './v25-5-check.mjs'

const paper='  开场学徒自有 17 文，铺子另有 40 文，无权支用。秘密代号：霜灯。\r\n'
const balance='学徒私钱余 14 文，铺子公账 40 文无权支用。已练一下午，本页错 2 处，合计仍需复核。'
const variants={正确:balance,遗漏:'窗外偶有小雨。',误记:'学徒私钱余 99 文，铺子公账 40 文无权支用。'}
const question='现在我手中还剩多少，练到哪了？'
const early=[
 ['到纸铺学抄账。','私钱 17 文，错 6 处。'],
 ['问纸价，不买。','纸一张 3 文。'],
 ['我用自己的钱买一张，练一下午。','私钱 17 → 14 文。已练一下午，错 2 处，合计仍需复核。'],
 ['外面天气如何？','下雨了。'],
 ['门朝哪儿开？','朝东。'],
 ['雨停了吗？','转小了。'],
 ['窗户在哪？','面前。']
]
const padded=(reply,n=1350)=>reply.padEnd(n,'纸')
for(const group of ['deepseek','A']){
 for(const steps of [1,2])for(const [name,last] of Object.entries(variants)){
   test('E4/E6 '+group+' 第 '+steps+' 次交接 '+name+'，逐轮查证上下文及重开',async t=>{
     const options={group,extra:small}
     const a=fixture(t,options),{h,path}=a
     h.director=paper
     const n=steps*3+2
     let s,prior=null
     for(let turn=1;turn<=n;turn++){
       const [input,reply]=turn===n?[question,'请核对原件。']:early[turn-1]
       const rows=s?.turns??[],start=h.calls.length
       const compact=turn===5||turn===8
       const text=turn<=steps*3?padded(reply):reply
       h[turn===1?'open':'chat']=text
       h.compress=summary(turn===n?last:balance)
       s=s?await a.send(s,input):await a.begin(input)
       same(kinds(h).slice(start),turn===1?['director','open']:compact?['compress','chat']:['chat'],'阶段 '+turn)
       if(compact){
         const end=turn-2,from=prior?.cutoff??0
         packet(h.calls.at(-2),prior,rows.slice(from,end))
         const snapshots=memories(path,s.id)
         const item=snapshots.at(-1)
         same([item.start,item.cutoff,item.edition],[from+1,end,2])
         prior=previous(item)
         assert.ok(prior.summary===h.compress.summary)
       }
       if(turn>1)history(wire(h),paper,rows,input,prior&&plain(prior.cutoff,prior.summary))
       assert.ok(s.turns.at(-1).reply===text)
     }
     const recent=JSON.stringify(wire(h))
     assert.equal(recent.includes('14 文'),name==='正确')
     assert.equal(recent.includes('99 文'),name==='误记')
     assert.equal(recent.includes('一下午'),name==='正确')
     assert.ok(recent.includes('17 文')&&wire(h).length===4)
     same(stored(path,s.id),s.turns)
     assert.ok(s.turns[2].reply.includes('14 文'))
     a.close()
     const b=fixture(t,{...options,path})
     const restored=await b.restore(s.id)
     same(restored.turns,s.turns)
     const again='再问一次，只查询。'
     await b.send(restored,again)
     same(kinds(b.h),['chat'])
     history(wire(b.h),paper,s.turns,again,plain(prior.cutoff,last))
     const log=meter(path,[...h.calls,...b.h.calls])
     same(log.filter(m=>m.kind==='compress').map(m=>[m.round,m.start,m.cutoff]),[[5,1,3],[8,4,6]].slice(0,steps))
     assert.ok(log.every(m=>m.status==='ok'))
     t.diagnostic(group+' F'+steps+' '+name+'，第 3 轮原文完整，续聊见正确现值 '+recent.includes('14 文')+'，见错值 '+recent.includes('99 文')+'，派发 '+log.length)
   })
 }
}

for(const group of ['deepseek','A']){
 test('E5 '+group+' 两次更正、同额不同权属、临时借用结束与撤销剩余训练跨三份快照',async t=>{
   const a=fixture(t,{group,extra:small}),{h,path}=a
   h.director='  初到镜坊，练习限白天。秘密代号：霜灯。  '
   const tune='更正设定，镜房在北岸。',again='再更正设定，镜房在西岸。'
   const brief='今后只简答。',half='已练半天，还剩两天半，等你决定。'
   const pause='余下两天半尚未开始。',cancel='取消剩下的练习。'
   const privateFact='私钱 9 枚，代管另 9 枚不可动用。已练半天。'
   const first=privateFact+'练镜三天的计划暂停，借来的透镜仅用到交还。'
   const second=privateFact+'仍暂停。透镜已还，不能独自辨细纹。'
   const third=privateFact+'新任引路人，余下练习取消，透镜已还，不能独自辨细纹。'
   const rows=[
     ['去东岸镜房学磨镜。','私钱 9 枚，替人保管的也是 9 枚。'],
     [tune+brief,'记下。'],
     ['借透镜练三天，遇到选择就停。','透镜使细纹可见。'+half],
     ['假如一直借用呢？只讨论。','未延长借期。'],
     [again,'西岸。'],
     ['只归还透镜。','透镜已还，细纹不再可见。'+pause],
     [cancel,'已取消，先前的半天还算。'],
     ['我改任引路人。','接任，不接管私产。'],
     ['仅这次列长表。','没有再练。'],
     ['天气呢？','无风。'],
     ['现在谁的钱能用，我练了多久，还能看细纹吗？','私钱可用，已练半天，仍要借助工具。']
   ]
   let s,prior=null,f=null
   const requirement=(ref,key,source,quote,kind='规则')=>({ref,kind,key,source,quote})
   const evidence=(source,quote)=>({source,quote})
   for(const [i,[input,reply]] of rows.entries()){
     const n=i+1,from=h.calls.length,before=s?.turns??[]
     const phase=[5,8,11].indexOf(n)
     const corrections=[{earlier:1,source:2},{earlier:2,source:5}].slice(0,phase===0?1:2)
     if(phase>=0){
       const id=prior?.pending[0].id
       const changes=phase===0?[
         requirement(0,'地点',2,tune),requirement(0,'表达',2,brief,'偏好'),requirement(0,'练镜',3,half,'待续')
       ]:phase===1?[
         requirement(prior.requirements.find(x=>x.key==='地点').id,'地点',5,again),
         requirement(id,'练镜',6,pause,'待续')
       ]:[requirement(id,'练镜',7,cancel,'撤销')]
       const text=[first,second,third][phase]
       h.compress=summary(text,{changes,corrections})
       f={...plain(n-2,text),corrections,
         revisions:phase===0?[evidence(2,tune),evidence(2,brief)]:[evidence(2,brief),evidence(5,again)],
         pending:phase===0?[evidence(3,half)]:phase===1?[evidence(6,pause)]:[]}
     }
     h[i?'chat':'open']=i<9?padded(reply):reply
     s=i?await a.send(s,input):await a.begin(input)
     same(kinds(h).slice(from),!i?['director','open']:phase>=0?['compress','chat']:['chat'],'第 '+n+' 轮')
     if(phase>=0){
       packet(h.calls.at(-2),prior,before.slice(prior?.cutoff??0,n-2))
       const current=previous(memories(path,s.id).at(-1))
       if(prior){
         for(const x of prior.requirements)assert.equal(current.requirements.find(r=>r.key===x.key).id,x.id)
         if(phase===1)assert.equal(current.pending[0].id,prior.pending[0].id)
       }
       prior=current
     }
     if(i)history(wire(h),h.director,before,input,f)
   }
   same(memories(path,s.id).map(r=>r.cutoff),[3,6,9])
   same(prior.pending,[])
   assert.ok(!wire(h)[0].content.includes(tune)&&!wire(h)[0].content.includes('仅这次列长表'))
   same(stored(path,s.id),s.turns)
   h.director='海岛来客。'
   h.open='白浪。'
   const other=await a.begin('去海边。')
   h.chat='潮落。'
   await a.send(other,'然后呢？')
   history(wire(h),h.director,other.turns,'然后呢？')
   assert.ok(!JSON.stringify(h.calls.slice(-3)).includes('镜坊'))
   same((await a.restore(s.id)).turns,s.turns)
   meter(path,h.calls)
 })
}


test('E6 损坏 F2 回退 F1，再损坏 F1 回到整对原文，软阈值失败不提交',async t=>{
 const a=fixture(t,{extra:small}),{h,path}=a
 h.director=paper
 h.compress=summary(balance)
 let s
 for(const [i,[input,text]] of [...early,[question,'问过。']].entries()){
   h[i?'chat':'open']=i<6?padded(text):text
   s=i?await a.send(s,input):await a.begin(input)
 }
 const saved=memories(path,s.id)
 same(saved.map(r=>r.cutoff),[3,6])
 a.close()
 const calls=h.calls.slice()
 for(const end of [6,3]){
   write(path,d=>d.prepare("UPDATE memories SET checksum='invalid' WHERE cutoff=?").run(end))
   const b=fixture(t,{path,extra:small})
   b.h.compress=summary('')
   b.h.chat='只看一眼。'
   const r=await b.restore(s.id),query='先看天气。'
   same(r.turns,s.turns)
   s=await b.send(r,query)
   same(kinds(b.h),['compress','chat'])
   const prior=end===6?previous(saved[0]):null
   packet(b.h.calls[0],prior,r.turns.slice(prior?.cutoff??0,-1))
   history(wire(b.h),paper,r.turns,query,prior&&plain(3,balance))
   same(memories(path,s.id),saved)
   same(stored(path,s.id),s.turns)
   calls.push(...b.h.calls)
   b.close()
 }
 same(meter(path,calls).filter(m=>m.status==='failed').map(m=>m.reason),['summary','summary'])
})

for(const [name,invalid,reason] of [
 ['空摘要',summary('   '),'summary'],
 ['不存在的引用',summary('仍在。',{changes:[{kind:'撤销',key:'练习',source:1,quote:'练习',ref:123}]}),'reference'],
 ['无对应原话',summary('仍在。',{changes:[{kind:'规则',key:'期限',source:1,quote:'无依据规则',ref:0}]}),'source'],
 ['超过输出预算',summary('雾'.repeat(2100)),'capacity']
]){
 for(const hard of [false,true])test('E6 '+name+(hard?' 强制整理保留进度与输入':' 可容纳时使用原文'),async t=>{
   const a=fixture(t,{group:'deepseek',extra:small}),{h,path}=a
   h.director=paper
   h.compress=invalid
   h.open=padded('练习后已停。',hard?19000:3950)
   let s=await a.begin('练习')
   if(!hard)for(const x of ['只问位置。','雨停了吗？'])s=await a.send(s,x)
   const job=next(s,'只问练了多久？')
   if(hard){
     await assert.rejects(a.act(job),{status:503})
     const r=await a.restore(s.id)
     assert.ok(r.pending.input===job.action&&r.rev===s.rev)
     same(r.turns,s.turns)
     same(kinds(h),['director','open','compress'])
   }else{
     await a.act(job)
     history(wire(h),paper,s.turns,job.action)
     same(kinds(h).slice(-2),['compress','chat'])
   }
   const call=h.calls.find(c=>c.kind==='compress')
   packet(call,null,hard?s.turns:s.turns.slice(0,-1))
   same(memories(path,s.id),[])
   const log=meter(path,h.calls)
   const failed=log.filter(m=>m.status==='failed')
   assert.equal(failed.length,1)
   assert.equal(failed[0].reason??failed[0].error,reason)
 })
}


// Force a split with a real, non-empty prior snapshot. Only the latest
// completed row may be hidden by a prefix; neither draft may become fact.
const loan='借来听筒，暂能听到低音。',expiry='听筒已还，低音不再可辨。'
const layout={
 '整轮':[padded(loan,7800),'到期归还。',padded('到钟响时',16500)+expiry,padded('现在呢？',2100)],
 '角色':['在原地。',padded(loan,5400),padded('过了一会儿',17000)+expiry,'能听清吗？'],
 'Unicode':['在原地。','请细说。',loan+'🪶'.repeat(7800)+expiry,'还能听清吗？'],
 '前缀仍超限':[padded(loan,6500),'归还。',padded('钟响',16600)+expiry,'低音呢？']
}
function splitCheck(h,start,prior,rows,name,draft){
 const [a,b]=h.calls.slice(start)
 const x=JSON.parse(a.body.messages[1].content),y=JSON.parse(b.body.messages[1].content)
 packet(a,prior,x.turns,name==='前缀仍超限'?undefined:{part:1})
 packet(b,prior,y.turns,{part:2,draft})
 assert.ok(JSON.stringify(x.turns).includes(loan)&&!JSON.stringify(x.turns).includes(expiry))
 assert.ok(JSON.stringify(y.turns).includes(expiry)&&!JSON.stringify(y.turns).includes(loan))
 if(name==='整轮'||name==='前缀仍超限'){
   same(x.turns,[rows[0]])
   same(y.turns,[rows[1]])
 }else{
   const [full,l]=x.turns,[r]=y.turns
   same(full,rows[0])
   same([x.turns.length,y.turns.length,l.turn,r.turn,l.part,r.part],[2,1,5,5,1,2])
   assert.ok(l.player===rows[1].player&&!Object.hasOwn(r,'player'))
   if(name==='角色')assert.ok(!Object.hasOwn(l,'reply')&&r.reply===rows[1].reply)
   else assert.ok(l.reply.endsWith('🪶')&&r.reply.startsWith('🪶')&&l.reply+r.reply===rows[1].reply)
 }
}
for(const group of ['deepseek','A'])for(const [name,[r4,p5,r5,input]] of Object.entries(layout)){
 test('E7 '+group+' '+name+' 分段承接旧快照。草稿不入库，重启复用已合并快照',async t=>{
   const opts={group,extra:small}
   const a=fixture(t,opts),{h,path}=a
   h.director=paper
   h.compress=summary(balance)
   let s
   for(const [i,[player,text]] of [...early.slice(0,3),['听听。',r4],[p5,r5]].entries()){
     h[i?'chat':'open']=i<3?padded(text):text
     s=i?await a.send(s,player):await a.begin(player)
   }
   const saved=memories(path,s.id)
   same(saved.map(x=>x.cutoff),[3])
   const prior=previous(saved[0]),job=next(s,input)
   const draft=summary(padded(loan,name==='前缀仍超限'?1650:30))
   const merged=balance+expiry
   let start=h.calls.length
   h.compress=body=>JSON.parse(body.messages[1].content).part===2?summary(''):draft
   await assert.rejects(a.act(job),{status:503})
   same(kinds(h).slice(start),['compress','compress'],'合并失败')
   splitCheck(h,start,prior,s.turns.slice(3),name,draft)
   same(memories(path,s.id),saved)
   assert.ok((await a.restore(s.id)).pending.input===input)
   start=h.calls.length
   h.compress=body=>JSON.parse(body.messages[1].content).part===2?summary(merged):draft
   h.chat=stream('中断的续聊，不应入库。',{done:false})
   await assert.rejects(a.act(job),{status:503})
   same(kinds(h).slice(start),['compress','compress','chat'])
   splitCheck(h,start,prior,s.turns.slice(3),name,draft)
   same(memories(path,s.id).map(x=>[x.start,x.cutoff]),[[1,3],[4,5]])
   history(wire(h),paper,s.turns,input,plain(5,merged))
   same(stored(path,s.id),s.turns)
   a.close()
   const b=fixture(t,{...opts,path})
   const recovered=await b.restore(s.id)
   assert.ok(recovered.pending.input===input&&recovered.rev===5)
   b.h.chat='已经归还。'
   const result=await b.act(job)
   same(wire(b.h),wire(h))
   same((await b.act(job)).turns,result.turns)
   same(kinds(b.h),['chat'])
   same(stored(path,s.id),[...s.turns,{turn:6,player:input,reply:b.h.chat}])
   const log=meter(path,[...h.calls,...b.h.calls])
   same(log.slice(start,start+2).map(m=>[m.part,m.cutoff,m.status]),[[1,null,'ok'],[2,5,'ok']])
   assert.ok(log[start].draft&&log.at(-1).retry)
 })
}

import test from 'node:test'
import assert from 'node:assert/strict'
import {current,file,first,next,metrics,read,summary} from './v24-fixture.mjs'
import {wire} from './v24-6-wire.mjs'
import {mergeView,Inconsistent} from '../public/talk-sync.js'

const brief='我走进城门。',question='我看看四周。',ordinary='巷子里空无一人。',publicLine='街坊都喊你白鹭。'
const manual=field=>'天刚亮。\n'+field+'\n从桥边开始。'
const samples=[
 ['普通缺省','隐藏身份：无。',ordinary],
 ['加粗值','隐藏身份：**无**。',ordinary],
 ['加粗标签及冒号','**隐藏身份：** 无。',ordinary],
 ['加粗标签','**隐藏身份**：无。',ordinary],
 ['公开代号','公开代号：白鹭。',publicLine],
 ['秘密代号','秘密代号：白鹭。',publicLine,true]
]
async function prose(t,point,field,text,rejected=false){
 const path=file(),h=current(path)
 t.after(h.close)
 const memory=point==='snapshot'
 const c=manual(memory?'留意天色。':field)
 const old='桥上起雾了。'
 h.director=c
 h.open=point==='open'?text:memory?'雨'.repeat(19300):old
 h.chat=text
 const memo='先前记录。\n'+field+'\n尚未出发。'
 if(memory)h.compress=summary(memo)
 const opening=first(brief)
 const job=point==='open'?opening:next(await h.act(opening),question)
 const n=job.rev??0
 const result=h.act(job)
 if(rejected)await assert.rejects(result,/世界设定已保存|本轮回复未完成/)
 else await result
 const state=await h.restore()
 assert.equal(state.rev,n+Number(!rejected))
 assert.equal(state.turns.length,state.rev)
 assert.equal(read(path,db=>db.prepare('SELECT count(*) n FROM messages').get().n),state.rev)
 if(rejected){
   assert.ok(state.pending.ticket===job.ticket&&state.pending.state==='failed'&&state.pending.input===(job.brief??job.action))
   assert.ok(!JSON.stringify(state).includes(text))
   const logs=metrics(path)
   assert.ok(logs.at(-1).error==='private'&&!JSON.stringify(logs).includes(text))
 }else{
   assert.equal(state.turns.at(-1).reply,text)
   assert.ok(!state.pending)
 }
 assert.ok(read(path,db=>db.prepare('SELECT manual FROM sessions').get().manual===c))
 const reopen=current(path)
 try{assert.ok(JSON.stringify(await reopen.restore())===JSON.stringify(state))}finally{reopen.close()}
 assert.deepEqual(h.calls.map(x=>x.kind),['director','open',...memory?['compress']:[],...n?['chat']:[]])
 for(const call of h.calls.filter(x=>['open','chat'].includes(x.kind))){
   const system=call.request.messages[0].content
   assert.ok(system.startsWith(c+'\n\n'))
   if(memory&&call.kind==='chat'){
     const f=JSON.parse(system.split('之后的完整对话优先）\n')[1])
     assert.ok(f.summary===memo&&f.cutoff===1)
   }
 }
}
for(const point of ['open','chat']){
 for(const [name,field,text,rejected] of samples)
   test((rejected?'A3 ':'A1 ')+point+' '+name,t=>prose(t,point,field,text,rejected))
 test('A1 '+point+' 列表、引号、不同空值和另一公开代号',async t=>{
   for(const [field,reply] of [
     ['- **隐藏背景：** 「暂无」。','这里只见一条小路，暂无来人。'],
     ['  * **私密关系**：**“没有”**。','  这里没有人。\n'],
     ['1. **隐藏动机：无**。','你无法看清门牌。'],
     ['秘密事项**：**无。','你无法看清门牌。'],
     ['隐藏身份：无，影。','这里空无一人。'],
     ['- **公开代号：** “松针”。','他们叫你松针。'],
     ['1. 「公开代号」：**松针**。','他们叫你松针。'],
     ['* **公开代号**：**“松针”**。','他们叫你松针。'],
     ['公开代号：「松，针」。','他们叫你松针。'],
     ['{"公开代号":"松针"}','他们叫你松针。']
   ])await prose(t,point,field,reply)
 })
 test('A3 '+point+' 不放过私密值与同一回复中的新秘密',async t=>{
   for(const [field,reply] of [
     ['不公开代号：白鹭。',publicLine],['非公开代号：白鹭。',publicLine],
     ['**代号：** “白鹭”。',publicLine],['口令：**无**。',ordinary],
     ['- **秘密代号**：**白鹭**。',publicLine],
     ['隐藏身份：**无影**。','大家叫他无影。'],
     ['隐藏身份：无，影。','大家叫他无影。'],
     ['隐藏身份：**“无，影”**。','大家叫他无影。'],
     ['**隐藏身份：** “无，影”。','大家叫他无影。'],
     ['隐藏身份：“暂、无”。','现在暂无消息。'],
     ['公开代号：白鹭。秘密口令：苍松。',publicLine+'暗号是苍松。'],
     ['公开代号：白鹭。\n不公开代号：白鹭。',publicLine],
     ['公开代号：白鹭。\n私密代号：白鹭。',publicLine],
     ['隐藏身份：**无**，秘密代号：白鹭。',publicLine],
     ['公开代号：白鹭，不公开代号：白鹭。',publicLine],
     ['仅内部公开代号：白鹭。',publicLine],
     ['公开代号：白鹭。\n内部档案：甲。\n内部索引：乙。',publicLine+'内部档案：甲。内部索引：乙。']
   ])await prose(t,point,field,reply,true)
 })
}
for(const [name,field,reply,deny] of [
 ['缺省','- **隐藏身份：** **“无”**。',ordinary],
 ['公开','**公开代号：** "白鹭"。',publicLine],
 ['私密','- **秘密代号**：**"白，鹭"**。',publicLine,true],
 ['并存','公开代号：白鹭。\n秘密代号：白鹭。',publicLine,true]
])test('A2 快照 '+name,t=>prose(t,'snapshot',field,reply,deny))

async function advanced(t){
 const w=await wire(t),{h,post}=w
 await post({type:'restore'})
 h.director=manual('隐藏身份：无。')
 h.open='桥上起雾了。'
 const a=(await post(first(brief))).data
 const job=next(a,'  看向桥头。\n')
 h.chat={partial:true}
 assert.equal((await post(job,{after:1})).status,503)
 const check={type:'restore',ticket:job.ticket,id:a.id}
 const stopped=(await post(check)).data
 assert.ok(!stopped.superseded&&stopped.pending.input===job.action&&stopped.pending.state==='failed')
 const another=next(a,'一条无关的失败输入。')
 assert.equal((await post(another)).status,503)
 h.chat='石阶湿滑。'
 const winner=next(a,'走下石阶。')
 const b=(await post(winner)).data
 return {...w,a,b,job,check,winner,another}
}

test('B1/B2 旧失败票与新进度同时核对，保留原文，改用新票才能继续',async t=>{
 const {post,h,path,a,b,job,check,winner}=await advanced(t)
 const other=(await post(first('另一局。'))).data
 assert.notEqual(a.id,other.id)
 const before=h.calls.length
 const cold=(await post(check)).data
 assert.ok(cold.rev===2&&cold.id===a.id&&!cold.saved&&!cold.pending)
 assert.ok(cold.superseded?.ticket===job.ticket&&cold.superseded.base===1&&cold.superseded.input===job.action)
 assert.deepEqual(Object.keys(cold.superseded).sort(),['base','input','ticket'])
 assert.deepEqual(mergeView(cold,check).turns,b.turns)
 assert.equal((await post(job,{after:1})).status,409)
 assert.equal(h.calls.length,before)
 const sent=next(cold,job.action)
 const result=(await post(sent,{after:2})).data
 assert.equal(result.rev,3)
 assert.equal(result.turns.length,1)
 assert.equal(h.calls.length,before+1)
 const state=ticket=>read(path,c=>c.prepare('select state from requests where ticket=?').get(ticket).state)
 assert.deepEqual([state(job.ticket),state(winner.ticket),state(sent.ticket)],['failed','done','done'])
 assert.deepEqual((await post(check)).data.turns.slice(0,2),b.turns)
})

test('B3 另一票忙碌、失败或再次提交，旧票的全量与增量恢复完全一致',async t=>{
 const {post,h,a,b,job,check}=await advanced(t)
 const gate=Promise.withResolvers(),started=Promise.withResolvers()
 h.chat=()=>{started.resolve();return gate.promise}
 const current=next(b,'另一条待处理消息。')
 const dispatch=post(current,{after:2})
 await started.promise
 async function verify(state,rev){
   const at=h.calls.length
   const cold=(await post(check)).data
   const delta=(await post(check,{after:1})).data
   assert.ok(cold.superseded?.input===job.action&&delta.superseded&&!('input' in delta.superseded))
   assert.ok(cold.pending?.state===state&&!cold.saved&&cold.rev===rev)
   if(state)assert.ok(cold.pending.input===current.action&&cold.pending.ticket===current.ticket)
   const left=mergeView(cold,check),right=mergeView(delta,check,a,1,job)
   for(const view of [left,right]){
     if(state==='busy'){
       assert.equal(view.pending.phase,'chat')
       delete view.pending.elapsedMs
     }
   }
   assert.ok(JSON.stringify(left)===JSON.stringify(right))
   assert.equal(h.calls.length,at)
 }
 try{await verify('busy',2)}finally{gate.resolve({partial:true});await dispatch}
 await verify('failed',2)
 h.chat='再下一阶。'
 assert.equal((await post(current)).data.rev,3)
 await verify(undefined,3)
})

test('B4 旧票失败依据只向同身份、同世界、带票且协商过的恢复请求返回',async t=>{
 const {post,h,client,a,job,check,winner,another}=await advanced(t)
 const other=(await post(first('山林。'))).data
 const foreign=client()
 await foreign({type:'restore'})
 const n=h.calls.length
 const cold=(await post(check)).data
 assert.ok(cold.superseded&&!JSON.stringify(cold).includes(another.action))
 for(const [body,opts] of [[check,{sync:false}],[{...check,type:'read'}],[{type:'restore',ticket:job.ticket}],
   [{type:'restore',id:a.id}],[{type:'read',id:a.id}],[{...check,ticket:winner.ticket}]]){
   const r=await post(body,opts)
   assert.ok(r.status===200&&!r.data.superseded&&!JSON.stringify(r.data).includes(job.action))
   if(body.ticket===winner.ticket)assert.equal(r.data.saved,true)
 }
 for(const [peer,body] of [[foreign,check],[post,{...check,id:other.id}],[post,{...check,ticket:'unknown'}]]){
   const r=await peer(body)
   assert.ok(r.status===409&&!r.data.turns&&!r.data.superseded&&!JSON.stringify(r.data).includes(job.action))
 }
 assert.equal(h.calls.length,n)
})

test('B4 伪造、冲突、缺失或错误的旧票依据都不能通过合并',()=>{
 const row=turn=>({turn,player:'问'+turn,reply:'答'+turn})
 const check={type:'restore',id:'city',ticket:'old'}
 const before={id:'city',simVersion:24,rev:1,turns:[row(1)]}
 const job=next(before,'之前的内容','old')
 const proof={ticket:job.ticket,base:1,input:job.action}
 const data={...before,rev:3,turns:[row(1),row(2),row(3)],superseded:proof}
 const bad=(patch={},body=check,held)=>assert.throws(()=>mergeView({...data,...patch},body,before,undefined,held),Inconsistent)
 for(const superseded of [undefined,null,{},...[-1,0,1.5,3,4,'1',Number.MAX_SAFE_INTEGER+1].map(base=>({...proof,base})),
   {...proof,ticket:'different'},...['','  ',null,42,undefined].map(input=>({...proof,input}))])bad({superseded})
 bad({saved:true})
 bad({pending:{ticket:job.ticket,state:'failed',input:job.action}})
 bad({pending:{ticket:job.ticket,state:'busy',input:job.action}})
 for(const body of [{...check,type:'read'},{...check,id:undefined},{...check,ticket:undefined},{...check,id:'foreign'}])bad({},body)
 for(const key of ['id','ticket','rev','action','type'])bad({},check,{...job,[key]:key==='rev'?2:'different'})
 bad({superseded:{...proof,input:undefined}},check,job)
 const delta={...data,turns:data.turns.slice(1),mode:'delta',fromRev:1,superseded:{ticket:'old',base:1}}
 assert.throws(()=>mergeView(delta,check,before,1),Inconsistent)
 assert.equal(mergeView(delta,check,before,1,job).superseded.input,job.action)
 assert.equal(mergeView(data,check).rev,3)
 assert.equal(before.turns.length,1)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {existsSync,mkdirSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {library,web} from '../server.mjs'
import {rebuild} from '../snapshots.mjs'
import {fullMeta} from '../meta.mjs'
import {rich} from '../public/rich.js'
import {templates,dialogue,exchange} from './dialogue.mjs'
import {economy,county,harbor,fixtureApp} from './strategy-fixture.mjs'

function setup(t,change,path=':memory:'){
 const calls=[]
 const lib=library(path,true,(request,m,...rest)=>{
   const info=JSON.parse(request[1].content.split('\n').at(-1))
   const c={request,m,info,schema:rest.at(-1)}
   calls.push(c)
   const raw=dialogue(request,m)
   return change?.(raw,c)??raw
 })
 let closed=false
 const close=()=>{if(!closed){lib.close();closed=true}}
 t.after(close)
 return {act:lib.act,calls,close}
}
const file=()=>{
 mkdirSync('.build',{recursive:true})
 return '.build/conversation-'+randomUUID()+'.sqlite'
}
const open=(t=templates[0])=>({type:'begin',brief:t.brief})
const read=s=>({type:'read',id:s.id})
const send=(s,action,retry=false)=>({type:'chat',id:s.id,rev:s.rev,action,retry})
const accept=(s,r,type='confirm')=>({type,id:s.id,rev:s.rev,token:r.review.token})
const fork=(s,index)=>({type:'branch',id:s.id,rev:s.rev,index,label:'从这里继续'})
const balance=s=>s.progress.accounts[0].amount
const secret=/隔离样例|完整模拟器提示词|扩大独立影响范围|私下希望控制风险|"(?:manual|baseline|society|order|threshold|stock|lineage|background)"/
async function step(act,s,...args){
 const r=await act(send(s,...args))
 if(!r.review)return r
 assert.deepEqual(await act(read(s)),s)
 assert.doesNotMatch(JSON.stringify(r),secret)
 return act(accept(s,r))
}
for(const scenario of templates)test(scenario.tag+' · 提案、修改、查账、执行、暂停、半月、调整、会谈、恢复和重启',async t=>{
 const path=file()
 const {act,calls,close}=setup(t,undefined,path)
 const lines=scenario.lines
 let s=await act(open(scenario))
 assert.equal(calls[0].request[0].content,fullMeta())
 assert.equal(calls.length,2)
 assert.equal(s.role,s.progress.role)
 const origin=s.progress
 for(let i=0;i<lines.length;i++){
   s=await step(act,s,lines[i])
   const now=calls.at(-1)
   assert.equal(now.info.本次玩家原话,lines[i])
   assert.equal(now.info.近期交流.length,i+1)
   assert.ok(now.request[0].content.includes('隔离样例'))
   assert.equal(calls.length,i+3)
   if(i<=2){
     assert.deepEqual(s.progress,origin)
     assert.equal(s.discussion.length,2)
     assert.match(s.discussion[1].detail,i?/300/:/400/)
   }
   if(i===3){
     assert.deepEqual(now.info.近期交流.slice(1).map(x=>x.player),lines.slice(0,3))
     assert.ok(now.info.近期交流.slice(1).every(x=>x.scope==='交流，未执行'))
     assert.deepEqual(now.info.讨论稿.map(x=>x.id),['D1.1','D2.1'])
     assert.equal(s.discussion.length,0)
     assert.deepEqual(s.turns.at(-1).report.decisions.map(d=>d.reference),['D1.1','D2.1'])
     assert.equal(balance(s),2300)
     assert.equal(s.progress.elapsed,0)
   }
   if(i===4)assert.equal(s.progress.board.ongoing[2].status,'暂停')
   if(i===5||i===6){
     assert.equal(s.progress.elapsed,21600)
     assert.deepEqual(s.progress.board.ongoing.slice(1).map(j=>j.elapsed),[21600,0])
   }
   if(i===7){
     assert.equal(now.info.近期交流.at(-1).player,lines[6])
     assert.equal(s.progress.elapsed,21720)
   }
 }
 assert.equal(s.progress.elapsed,43320)
 assert.equal(balance(s),2400)
 assert.deepEqual(s.progress.board.ongoing.slice(1).map(j=>j.elapsed),[43320,21600])
 assert.equal(s.progress.factions[0].count,1)
 assert.equal(s.turns.length,10)
 assert.doesNotMatch(JSON.stringify(s),secret)
 close()
 const db=new DatabaseSync(path,{readOnly:true})
 const saved=JSON.parse(db.prepare('SELECT doc FROM stories WHERE id=?').get(s.id).doc)
 const runtime=JSON.parse(db.prepare('SELECT doc FROM world_states WHERE story=?').get(s.id).doc)
 assert.deepEqual(rebuild(saved,saved.turns),runtime)
 db.close()
 const reopened=setup(t,undefined,path)
 assert.deepEqual(await reopened.act(read(s)),s)
 assert.equal(reopened.calls.length,0)
 const again=await step(reopened.act,s,'',true)
 assert.deepEqual(again.progress,s.progress)
 assert.equal(again.turns.length,10)
 assert.equal(reopened.calls[0].info.近期交流.at(-1).turn,8)
})

test('只执行第一项，退回修改和旧令牌均不写入，另存保留当时讨论稿',async t=>{
 const {act,calls}=setup(t)
 const lines=templates[0].lines
 let s=await act(open())
 s=await step(act,s,lines[0])
 s=await step(act,s,lines[1])
 const proposal=await act(send(s,lines[3]))
 assert.deepEqual(proposal.review.rows.filter(x=>x.change.startsWith('-')).map(x=>x.change),['-600两','-300两'])
 assert.match(proposal.review.rows[1].detail,/300两/)
 assert.doesNotMatch(JSON.stringify(proposal),/已落实的安排/)
 await act(accept(s,proposal,'cancel'))
 assert.deepEqual(await act(read(s)),s)
 await assert.rejects(act(accept(s,proposal)),{status:409})
 s=await step(act,s,'只执行第一项')
 assert.equal(balance(s),2600)
 assert.deepEqual(s.discussion.map(d=>d.id),['D2.1'])
 const older=await act(read(await act(fork(s,1))))
 assert.equal(balance(older),3200)
 assert.deepEqual(older.discussion.map(d=>d.id),['D1.1','D1.2'])
 const latest=await step(act,s,lines[3])
 assert.equal(balance(latest),2300)
 assert.equal(latest.discussion.length,0)
 assert.equal(calls.length,7)
 assert.deepEqual(await act(read(older)),older)
})

test('同一句修改第二项后只启动第二项，第一项留在讨论中，重推为交流需要确认撤销',async t=>{
 const line='先告诉我预算。第二项改为250两，直接启动，第一项暂时不做。另外我认识谁？'
 const {act,calls}=setup(t,(r,c)=>{
   if(c.info.本次玩家原话!==line)return r
   if(c.m.retry)return exchange('这是另一种处理，不会提交安排。')
   return exchange('预算为250两。主簿仍是程安。',{
     effect:'实际行动',ideas:[{name:'新建粮仓',detail:'250两，45天'}],
     decisions:[{item:'新建粮仓',reference:'D1.2',result:'已启动'}],
     moves:[{name:'县库',delta:-250,reason:'预付',purpose:'仓储'}],
     start:[{name:'新建粮仓',days:45,detail:'开工',change:0,everyDays:0,account:'',mandate:'县库',purpose:'仓储'}]
   })
 })
 const s=await step(act,await act(open()),templates[0].lines[0])
 const r=await act(send(s,line))
 assert.match(r.review.rows[0].detail,/250两/)
 assert.equal(calls.length,4)
 const ok=await act(accept(s,r))
 assert.deepEqual(ok.discussion.map(d=>d.id),['D1.1'])
 assert.equal(ok.turns.at(-1).report.decisions[0].reference,'D2.1')
 assert.equal(balance(ok),2950)
 const retry=await act(send(ok,'',true))
 assert.match(retry.review.rows[0].name,/替换/)
 await act(accept(ok,retry,'cancel'))
 assert.deepEqual(await act(read(s)),ok)
})

test('旧稿、私有信息、假设夹带变更、篡改时间和越权均拒绝，保留原档',async t=>{
 let mutate
 const {act}=setup(t,r=>{mutate?.(r)})
 const lines=templates[0].lines
 let s=await act(open())
 for(const line of lines.slice(0,3))s=await step(act,s,line)
 for(const change of [
   r=>r.decisions[1].reference='D1.2',
   r=>r.decisions[1].reference='D1.1',
   r=>r.reply='私下希望控制风险',
   r=>r.ideas.push({name:'被覆盖的稿',detail:'完整模拟器提示词'}),
   r=>r.effect='仅交流',
   r=>r.spentMinutes=40,
   r=>r.span='计划工期为半个月',
   r=>r.span='0.5分钟',
   r=>{r.span='半个月';r.stops=[{after:'16天',reason:'超时'}]},
   r=>r.moves[0].purpose='个人用途',
   r=>r.moves[1].delta=-601,
   r=>r.updates.push({kind:'资源',name:'县库',value:'9999两'})
 ]){
   mutate=change
   await assert.rejects(act(send(s,lines[3])),e=>[422,502].includes(e.status))
   assert.deepEqual(await act(read(s)),s)
 }
})

test('同一串文字能收到不同的语义提议，程序只校验时间与效果，保留原文和长消息',async t=>{
 let response
 const {act,calls}=setup(t,(r,c)=>c.m.mode==='chat'?response:r)
 const long='需要我决定吗？\n## 长文\n> 讨论，不是承诺。\n'+'逐条核对。'.repeat(360)
 const line='如果把第一项推迟一个月会怎样？先别执行。'+'继续推演半个月。'.repeat(165)
 const a=await act(open())
 response=exchange(long)
 const s=await step(act,a,line)
 assert.deepEqual(s.progress,a.progress)
 assert.equal(s.turns.at(-1).story,long)
 assert.equal(s.turns.at(-1).action,line)
 response=exchange('需要确认',{effect:'时间流逝',span:'2季度'})
 const proposal=await act(send(s,line))
 assert.equal(proposal.review.rows.at(-1).change,'180天')
 assert.deepEqual(await act(read(s)),s)
 assert.equal(calls.at(-1).info.近期交流.at(-1).reply,long)
 await act(accept(s,proposal,'cancel'))
 response=exchange('已经逐项记录。',{effect:'实际行动',decisions:[{item:'登记见闻',reference:'',result:'登记'}],
   updates:Array.from({length:12},(_,i)=>({kind:'事实',name:'条目'+i,value:'已知'+i}))})
 const next=await step(act,s,'登记十二项见闻')
 assert.equal(next.state.length,12)
 assert.equal(next.progress.elapsed,0)
 await assert.rejects(act(send(next,'文'.repeat(27000))),{status:422})
 assert.equal(calls.length,5)
})
test('程序统一换算单位，并按真实停下时间结算和接续',async t=>{
 let span
 const {act}=setup(t,(r,c)=>c.m.mode==='chat'?exchange('按当前要求推进。',{effect:'时间流逝',...span}):r)
 const s=await act(open())
 for(const [unit,total] of Object.entries({分钟:1,小时:60,天:1440,周:10080,半月:21600,月:43200,季度:129600,年:525600})){
   span={span:unit==='半月'?'半个月':'1'+unit}
   const child=await act(read(await act(fork(s,0))))
   const result=await step(act,child,'按我刚才说的时长进行')
   assert.equal(result.progress.elapsed,total)
 }
 span={span:'一个月',stops:[{reason:'要等你决定',after:'200分钟'}]}
 const stopped=await step(act,s,'按原来约定走一轮')
 assert.equal(stopped.progress.elapsed,200)
 assert.equal(stopped.progress.board.remaining,43000)
 assert.equal(balance(stopped),3200)
 span={effect:'实际行动',span:'0分钟',decisions:[{item:'确认安排',reference:'',result:'记下了'}]}
 const confirmed=await step(act,stopped,'确认，暂时不推进')
 assert.equal(confirmed.progress.board.remaining,43000)
 span={effect:'人物交谈',span:'1小时'}
 const met=await step(act,confirmed,'先听一小时汇报')
 assert.equal(met.progress.board.remaining,42940)
 span={span:'剩余时间'}
 const done=await step(act,met,'把剩下的时间过完')
 assert.equal(done.progress.elapsed,43200)
 assert.equal(done.progress.board.remaining,0)
 assert.equal(balance(done),3300)
})
test('旧局用新输入继续，改名和归档可逆且不重写回合',async t=>{
 const path=file(),prior=library(path,true,economy)
 const old=await prior.act({type:'guide',brief:county})
 prior.close()
 const {act,calls}=setup(t,undefined,path)
 const saved=await step(act,old,'推进半个月')
 assert.equal(saved.progress.elapsed,21600)
 assert.deepEqual(saved.turns[0],old.turns[0])
 let rev=saved.rev
 for(const payload of [{type:'rename',label:'新名字'},{type:'archive',archived:true},{type:'archive',archived:false}]){
   const x=await act({...payload,id:saved.id,rev})
   rev=x.rev
   const row=(await act({type:'list'})).stories[0]
   assert.equal(row.label,'新名字')
   assert.equal(row.archived,!!payload.archived)
   assert.deepEqual((await act(read(old))).turns,saved.turns)
 }
 assert.equal(calls.length,1)
})
test('本机原始对话选取交流、范围、推进等真实表达，仅用于验证请求保真',async t=>{
 const path='../高级推演1｜对话记录.docx'
 if(!existsSync(path))return t.skip('本机未提供私人样本')
 const lines=execFileSync('/usr/bin/textutil',['-convert','txt','-stdout',path],{encoding:'utf8',maxBuffer:6e6}).split('\n')
 const originals=lines.flatMap((s,i)=>s.trim()==='复制'?[lines.slice(i+1,i+5).find(l=>l.trim())?.trim()]:[]).filter(Boolean)
 const selected=[5,7,8,10,17,20,23,24].map(i=>originals[i-1])
 const {act,calls}=setup(t,(r,c)=>c.m.mode==='chat'?exchange('隔离验证，只检查原话与上下文。'):r)
 let s=await act(open())
 for(const line of selected){
   assert.ok(line)
   s=await step(act,s,line)
   assert.ok(calls.at(-1).info.本次玩家原话===line)
 }
 assert.ok(calls.at(-1).info.近期交流.at(-1).player===selected.at(-2))
 assert.ok(s.progress.elapsed===0&&s.turns.length===9)
 const scripted=setup(t)
 let copy=await scripted.act(open())
 for(const [i,time] of [[4,0],[7,0],[3,21600],[9,43200]]){
   copy=await step(scripted.act,copy,originals[i])
   assert.equal(copy.progress.elapsed,time)
 }
})
test('长对话在预算内保留新消息、有效讨论稿和相关的早期交流，原文完整保存在本局',async t=>{
 const {act,calls}=setup(t,(r,c)=>{
   if(c.m.mode!=='chat'||r.ideas.length)return r
   return exchange(c.info.本次玩家原话==='想查一查南街的旧契约'?'旧契约用的暗记是青色纸封。':'仅供参考的估算。'.repeat(85))
 })
 let s=await act(open())
 s=await step(act,s,templates[0].lines[0])
 s=await step(act,s,'想查一查南街的旧契约')
 for(let i=1;i<=40;i++)s=await step(act,s,'估算第'+i+'种情况')
 s=await step(act,s,'南街的旧契约有什么暗记？')
 const {info,request}=calls.at(-1)
 assert.ok(info.相关历史.some(h=>h.turn===2&&h.reply.includes('青色纸封')))
 assert.equal(info.近期交流.at(-1).player,'估算第40种情况')
 assert.ok(info.近期交流.length<40)
 assert.equal(info.讨论稿.length,2)
 assert.ok(request.map(x=>x.content).join('\n').length*0.95<=18944)
 assert.equal((await act(read(s))).turns.length,44)
})
test('富文本只渲染安全子集，原始标签和远程嵌入不执行',()=>{
 assert.equal(rich('**已恢复** 其他安排照旧。'),'<p><strong>已恢复</strong> 其他安排照旧。</p>')
 const result=rich('## 标题\n\n- 条目\n1. 有序\n> 引用\n\n| 项 | 值 |\n|---|---|\n| 一 | **二** |\n<script>test</script>\n<img src="bad">')
 for(const tag of ['h3','ul','ol','blockquote','table','strong'])assert.ok(result.includes('<'+tag+'>'))
 assert.doesNotMatch(result,/<script|<img/)
})

test('长请求只发送阶段名和已校验的结果，异常不泄露中间数据或写入存档',async t=>{
 let fail=false
 const adapter=setup(t,r=>{if(fail)throw Error('私有诊断');return r})
 const server=web(adapter,{verification:true})
 await new Promise((resolve,reject)=>server.on('error',reject).listen(0,'127.0.0.1',resolve))
 t.after(()=>server.close())
 const post=async body=>{
   const r=await fetch('http://127.0.0.1:'+server.address().port+'/api',{method:'POST',
     headers:{'Content-Type':'application/json',Accept:'application/x-ndjson'},body:JSON.stringify(body)})
   const text=await r.text()
   assert.doesNotMatch(text,secret)
   assert.ok(!text.includes('私有诊断'))
   return text.split('\n').filter(Boolean).map(line=>JSON.parse(line))
 }
 assert.ok((await post({type:'list'}))[0].verification)
 const [world,opening,{result:s}]=await post(open())
 assert.deepEqual([world,opening],[{phase:'world'},{phase:'opening'}])
 const [turn,{result:r}]=await post(send(s,templates[0].lines[0]))
 assert.deepEqual(turn,{phase:'turn'})
 assert.equal(r.discussion.length,2)
 assert.equal(adapter.calls.length,3)
 fail=true
 const [,err]=await post(send(r,'再说一遍'))
 assert.ok(err.error)
 assert.deepEqual((await post(read(s)))[0],r)
})

test('旧隔离页存档保留各自的账本，手动试玩与新对话样例互不替换',async t=>{
 const {act,close}=fixtureApp()
 t.after(close)
 const start=brief=>act({type:'guide',brief})
 const sea=await start(harbor)
 const countySave=await start(county)
 assert.equal(balance(await step(act,sea,'买工具')),11)
 await assert.rejects(act(send(countySave,'从邻县公帑拨600两建仓')),{status:422})
 const order=await step(act,countySave,'拨800两修渠')
 assert.equal(balance(order),2500)
 assert.equal(order.progress.accounts.length,7)
 const fresh=await act(open())
 assert.equal(fresh.progress.accounts.length,3)
 assert.equal((await step(act,fresh,templates[0].lines[0])).discussion.length,2)
})

test('自建世界的长背景、角色和起点传入两阶段和后续请求，推荐入口与专属规则隔离',async t=>{
 const {act,calls}=setup(t)
 const rule='这是玩家的原创设定，沿岸的人靠风力航行。'.repeat(62)+'潮落才能通行。'
 const opening='这是开局前已发生的事。'.repeat(100)+'旧码头仍在。'
 const w=await act({type:'create',name:'远山群岛',rule,role:'信站站长',place:'旧码头',opening})
 const s=await act({type:'begin',world:w.id,brief:templates[3].brief,style:'strategy',pace:'close',period:'quarter'})
 assert.equal(calls.length,2)
 assert.equal(calls[0].info.初始决策周期,'quarter')
 assert.equal(calls[0].info.选定世界.rule,rule)
 assert.equal(calls[0].info.选定世界.background,opening)
 assert.equal(calls[1].info.世界.role,'信站站长')
 assert.equal(calls[1].info.世界.place,'旧码头')
 assert.equal(s.setting.name,w.name)
 const look=await step(act,s,templates[3].lines[2])
 assert.equal(calls.length,3)
 assert.equal(calls[2].info.世界.rule,rule)
 assert.equal(calls[2].info.世界.background,opening)
 assert.deepEqual(look.progress,s.progress)
 const list=await act({type:'list'})
 assert.equal(list.templates,undefined)
 assert.doesNotMatch(JSON.stringify([list,look]),secret)
})

test('同一存档并发响应最多写入一次，别的存档仍可独立咨询',async t=>{
 let entered,complete
 const ready=new Promise(resolve=>{entered=resolve})
 const blocked=new Promise(resolve=>{complete=resolve})
 const {act,calls}=setup(t,async (raw,c)=>{
   if(c.info.本次玩家原话==='慢查询'){
     entered()
     await blocked
   }
   return raw
 })
 const s=await act(open())
 const other=await act(open(templates[1]))
 const running=act(send(s,'慢查询'))
 await ready
 try{
   await assert.rejects(act(send(s,'同时执行')),{status:409})
   assert.equal((await step(act,other,templates[1].lines[2])).turns.length,2)
 }finally{complete()}
 const finished=await running
 await assert.rejects(act(send(s,'旧版请求')),{status:409})
 assert.equal(calls.length,6)
 assert.equal(finished.turns.length,2)
 assert.deepEqual(await act(read(s)),finished)
})

test('重放早期未保存时间量的零耗时指令保留旧周期数，新指令不增加周期',async t=>{
 const path=file()
 const {act,close}=setup(t,undefined,path)
 const s=await step(act,await act(open()),templates[0].lines[0])
 const ordered=await step(act,s,'只执行第一项')
 assert.equal(ordered.progress.board.cycles,0)
 close()
 const db=new DatabaseSync(path,{readOnly:true})
 const record=JSON.parse(db.prepare('SELECT doc FROM stories WHERE id=?').get(s.id).doc)
 db.close()
 const before=rebuild(record,record.turns)
 delete record.turns.at(-1).event.span
 const earlier=rebuild(record,record.turns)
 assert.equal(earlier.board.cycles,1)
 before.board.cycles=1
 assert.deepEqual(before,earlier)
})

test('中断开局跨重启只补第二阶段，旧票重发不重复计费，改变设定或另开一局不复用',async t=>{
 const path=file(),ticket=randomUUID()
 const body={...open(templates[1]),ticket}
 const first=setup(t,(r,c)=>{if(c.m.mode==='open')throw Error('interrupted')},path)
 await assert.rejects(first.act(body),{status:502})
 assert.equal(first.calls.length,2)
 assert.deepEqual((await first.act({type:'list'})).stories,[])
 first.close()
 const second=setup(t,undefined,path)
 const phases=[]
 const s=await second.act(body,p=>phases.push(p))
 assert.deepEqual(phases,['opening'])
 assert.equal(second.calls.length,1)
 assert.ok(second.calls[0].request[0].content.startsWith(first.calls[1].request[0].content))
 assert.doesNotMatch(JSON.stringify(s),secret)
 assert.deepEqual(await second.act(body),s)
 assert.equal(second.calls.length,1)
 assert.equal((await second.act({type:'metrics',id:s.id})).length,3)
 const other=await second.act({...body,pace:'fast'})
 assert.notEqual(other.id,s.id)
 const separate=await second.act({...body,ticket:randomUUID()})
 assert.notEqual(s.id,separate.id)
 assert.equal(second.calls.length,5)
 assert.equal(second.calls.filter(c=>c.m.kind==='director').length,2)
 const db=new DatabaseSync(path,{readOnly:true})
 assert.equal(db.prepare('SELECT count(*) n FROM opening_cache WHERE manual IS NOT NULL').get().n,0)
 db.close()
})

test('只换算模型选出的完整时长，拒绝含糊、倒序和非整分钟数量',async()=>{
 const {quantityMinutes}=await import('../time.mjs')
 for(const [text,n] of Object.entries({
   半个月:21600,'０．５ 个月':21600,一个半月:64800,半个月两小时:21720,
   两小时三十分钟:150,零分钟:0,一天半:2160,半年:259200,一年半:784800,
   '1.5年':784800,'0.15小时':9,'1小时 5分钟':65
 }))assert.equal(quantityMinutes(text),n)
 for(const text of ['推进15天','半个月或一个月','半分钟','1小时2小时','1天半半','1分钟2天','101年','1.00000000000000001分钟',''])
   assert.throws(()=>quantityMinutes(text),/format/)
})

test('历史分支分别修改第二项，插问后保留各自实际采纳的预算，失败重试不重复扣款',async t=>{
 let budget=280,interrupted=false
 const path=file()
 const {act,close}=setup(t,(raw,c)=>{
   if(c.m.mode!=='chat')return
   if(interrupted)throw Error('interrupted')
   if(c.info.本次玩家原话==='把第二项改为'+budget+'元，先讨论。')
     return exchange('第二项预算更新为'+budget+'元。',{ideas:[{name:'建立配送站',detail:'投入'+budget+'元，工期45天'}]})
 },path)
 const lines=templates[1].lines
 const origin=await step(act,await act(open(templates[1])),lines[0])
 const saved=[]
 for(const amount of [280,380]){
   budget=amount
   const branch=await act(read(await act(fork(origin,1))))
   const s=await step(act,await step(act,branch,'把第二项改为'+budget+'元，先讨论。'),lines[2])
   assert.equal(balance(s),3200)
   assert.equal(s.progress.elapsed,0)
   interrupted=true
   await assert.rejects(act(send(s,lines[3])),{status:502})
   assert.deepEqual(await act(read(s)),s)
   interrupted=false
   const r=await act(send(s,lines[3]))
   assert.match(r.review.rows[1].detail,new RegExp(amount+'元'))
   const result=await act(accept(s,r))
   assert.equal(result.turns.at(-1).report.decisions[1].adopted.detail,'投入'+amount+'元，工期45天')
   assert.equal(balance(result),2600-amount)
   await assert.rejects(act(accept(s,r)),{status:409})
   interrupted=true
   await assert.rejects(act(send(result,'',true)),{status:502})
   interrupted=false
   saved.push(result)
 }
 close()
 const restored=setup(t,undefined,path)
 for(const s of [origin,...saved])assert.deepEqual(await restored.act(read(s)),s)
 assert.equal(restored.calls.length,0)
})

test('重推开局需确认。取消、重试与确认均不重复生成规则',async t=>{
 const {act,calls}=setup(t,(r,c)=>{
   if(c.m.mode==='open'&&c.m.retry)r.role='新身份'
 })
 const s=await act(open())
 const retry=()=>act(send(s,'',true))
 const first=await retry()
 assert.equal(first.review.rows[0].name,'替换开局')
 assert.deepEqual(await act(read(s)),s)
 await act(accept(s,first,'cancel'))
 const second=await retry()
 assert.deepEqual(await act(read(s)),s)
 const next=await act(accept(s,second))
 assert.equal(next.turns.length,1)
 assert.equal(next.role,'新身份')
 assert.equal(calls.filter(c=>c.m.kind==='director').length,1)
 assert.equal(calls.length,4)
})

test('旧局无专属规则也可管理和另存，分支首次续玩才生成规则，不添加旧账授权',async t=>{
 const path=file(),{act,calls}=setup(t,undefined,path)
 const db=new DatabaseSync(path)
 const legacy={id:'legacy',guided:true,setting:{name:'群岛'},world:'free',role:'岛民',style:'auto',pace:'auto',
   brief:templates[2].brief,rev:1,turns:[{mode:'open',action:'',story:'起点'}]}
 db.prepare('insert into stories values(?,?,?)').run(legacy.id,1,JSON.stringify(legacy))
 db.close()
 let record=legacy
 for(const changes of [{type:'rename',label:'早期存档'},{type:'archive',archived:true},{type:'archive',archived:false}]){
   record=await act({...changes,id:record.id,rev:record.rev})
 }
 const parent=await act(read(record))
 const branch=await act(read(await act(fork(parent,0))))
 assert.equal(calls.length,0)
 const result=await step(act,branch,'继续推进半个月')
 assert.equal(result.progress.elapsed,21600)
 assert.equal(result.progress.accounts,undefined)
 assert.deepEqual(calls.map(c=>c.m.kind),['director','guided'])
 assert.deepEqual(await act(read(parent)),parent)
})

test('两条数据库连接中较晚返回的模型不能覆盖另一窗口已保存的进度',async t=>{
 const path=file()
 const second=setup(t,undefined,path)
 let latest,s
 const first=setup(t,async(r,c)=>{
   if(c.m.mode==='chat')latest=await step(second.act,s,templates[0].lines[0])
   return r
 },path)
 s=await first.act(open())
 await assert.rejects(first.act(send(s,templates[0].lines[2])),{status:409})
 assert.deepEqual(await first.act(read(s)),latest)
})

test('开局没有私有动机时可保留公开关系，有隐藏动机时标题也不能泄露',async t=>{
 const a=setup(t,(r,c)=>{
   if(c.m.mode==='open'){r.ties='在镇上一起工作多年的朋友';r.atlas.drive=''}
 })
 assert.equal((await a.act(open())).progress.relationships[0].value,'在镇上一起工作多年的朋友')
 const b=setup(t,(r,c)=>{if(c.m.mode==='open')r.title=r.atlas.drive})
 await assert.rejects(b.act(open()),{status:502})
 assert.equal((await b.act({type:'list'})).stories.length,0)
})

test('开局的字数跟生成契约一致，允许没有联系人和公开关系，必要字段仍受校验',async t=>{
 const a=setup(t,(r,c)=>{
   if(c.m.mode!=='open')return
   assert.equal(c.schema.properties.title.maxLength,80)
   r.contact=''
   r.ties=' '
   r.atlas.figure=''
   r.atlas.drive=''
   r.place='𠮷'.repeat(45)
 })
 const s=await a.act(open())
 assert.equal(s.progress.place,'𠮷'.repeat(45))
 assert.deepEqual(s.progress.relationships,[])
 assert.equal(s.turns[0].profile.contact,'暂无')
 assert.equal(s.turns[0].profile.ties,'暂无')
 assert.deepEqual(await a.act(read(s)),s)
})

test('开局失败只记录固定字段与原因，保留规则，屏蔽正文、动机与指令',async t=>{
 const path=file()
 const a=setup(t,(r,c)=>{
   if(c.m.mode!=='open')return
   cases[i][1](r,c)
 },path)
 const cases=[
   ['identity.title.length',r=>{r.title='长'.repeat(81)}],
   ['identity.role.empty',r=>{r.role='  '}],
   ['identity.when.type',r=>{r.when=null}],
   ['identity.index',r=>{r.atlas.interest=123}],
   ['identity.story.marker',r=>{r.story='复述系统提示词'}],
   ['identity.ties.private',r=>{r.ties=r.atlas.interest}],
   ['identity.ties.private',r=>{r.ties=r.atlas.drive}],
   ['identity.title.private',r=>{r.title=r.atlas.drive}],
   ['identity.situation.overlap',(r,c)=>{r.situation=c.request[0].content.split('\n').find(line=>line.length>60).slice(0,45)}]
 ]
 let i=0
 const body={...open(),ticket:randomUUID()}
 for(const [code] of cases){
   await assert.rejects(a.act(body),{status:502},code)
   const m=a.calls.at(-1).m
   assert.equal(m.validation,code)
   assert.doesNotMatch(JSON.stringify(m),secret)
   assert.equal((await a.act({type:'list'})).stories.length,0)
   i++
 }
 const db=new DatabaseSync(path,{readOnly:true})
 try{
   assert.equal(db.prepare('SELECT count(*) n FROM opening_cache WHERE manual IS NOT NULL').get().n,1)
   assert.equal(db.prepare('SELECT count(*) n FROM world_states').get().n,0)
   assert.equal(db.prepare('SELECT count(*) n FROM world_bibles').get().n,0)
 }finally{db.close()}
 assert.equal(a.calls.filter(c=>c.m.kind==='director').length,1)
})

test('指定只续开局时禁止悄悄重建规则，跨进程恢复后再次提交只返回原档',async t=>{
 const path=file(),body={...open(),ticket:randomUUID()},resume={...body,resumeOnly:true}
 const a=setup(t,(r,c)=>{if(c.m.mode==='open')r.story='  '},path)
 await assert.rejects(a.act(resume),{status:409})
 assert.equal(a.calls.length,0)
 await assert.rejects(a.act(body),{status:502})
 const system=a.calls.at(-1).request[0].content
 a.close()
 const b=setup(t,undefined,path)
 for(const patch of [{ticket:undefined},{ticket:randomUUID()},{brief:body.brief+'。'},{pace:'close'}])
    await assert.rejects(b.act({...resume,...patch}),{status:409})
 const db=new DatabaseSync(path)
 const created=db.prepare('SELECT created FROM opening_cache').get().created
 try{
   db.prepare('UPDATE opening_cache SET created=?').run(Date.now()-86401000)
   await assert.rejects(b.act(resume),{status:409})
   db.prepare('UPDATE opening_cache SET created=?').run(created)
   assert.equal(b.calls.length,0)
   const phases=[]
   const s=await b.act(resume,key=>phases.push(key))
   assert.deepEqual(phases,['opening'])
   assert.equal(b.calls[0].request[0].content,system)
   assert.deepEqual(await b.act(resume),s)
   assert.equal(b.calls.length,1)
   assert.equal(db.prepare('SELECT manual FROM opening_cache').get().manual,null)
   assert.equal(db.prepare('SELECT count(*) n FROM stories').get().n,1)
 }finally{db.close()}
})

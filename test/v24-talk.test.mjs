import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {library} from '../server.mjs'
import {fullMeta} from '../meta.mjs'
import {fake,file,sample,metrics,first,next,read,summary} from './v24-fixture.mjs'
import {fixture as old,book,ask} from './v23-fixture.mjs'
import {worldMessages} from '../model-world.mjs'
import {foundWorld} from '../world-state.mjs'
import {relevant} from '../chat.mjs'

test('基线 V23 数字误拦、文字和余额不一致，500 轮原文留存但未发出',async t=>{
 const f=old(book())
 t.after(f.close)
 let s=await f.open()
 await assert.rejects(f.send(s,ask('建议从3个角度看')),{status:422})
 s=await f.send(s,ask('建议从三个角度看'))
 s=await f.send(s,ask('你的现金已经全部花光了'))
 assert.equal(s.progress.accounts[0].amount,85000)
 const init=book()
 const doc={runtime:foundWorld(init,init.board),bible:{manual:sample,people:[],factions:[],map:{origin:'城',routes:[]}},
  brief:'我负责档案',turns:[{mode:'open',story:'开始。'},{mode:'ask',action:'核实南街旧契约',story:'南街旧契约的暗记是青色纸封。'},{mode:'ask',action:'再查北街',story:'北街旧契约的暗记是红色印泥。'}]}
 while(doc.turns.length<=500)doc.turns.push({mode:'ask',action:'继续讨论港口货栈管理和船运调度的细节',story:'暂时不调整港口货栈管理和船运调度。'})
 const q='南街旧契约的暗记是什么？'
 const [,u]=await worldMessages(doc,q,false)
 assert.ok(doc.turns[1].story.includes('青色纸封'))
 assert.equal(relevant(q,doc.turns.map((r,turn)=>({player:r.action,reply:r.story,turn})))[0].item.turn,1)
 assert.ok(!u.content.includes('青色纸封'))
})

test('T1 跨进程边界恢复开局只复用对应 C。不同玩家、题材和请求分开',async t=>{
 const path=file()
 const h=fake(path)
 const input='  原创世界没有货币，禁止替我决定。\n保留空行。\n'
 const b=first(input)
 h.open={partial:true}
 await assert.rejects(h.act(b),{status:503})
 assert.equal((await h.restore()).rev,0)
 assert.deepEqual(h.calls.map(c=>c.kind),['director','open'])
 h.close()
 const g=fake(path)
 t.after(g.close)
 const saved=await g.restore()
 assert.equal(saved.pending.input,input)
 assert.equal(g.calls.length,0)
 await assert.rejects(g.act({...b,brief:'改掉原始身份'}),{status:409})
 const s=await g.act(b)
 assert.equal(g.calls.length,1)
 assert.equal(s.turns[0].player,input)
 assert.ok(g.calls[0].request.messages[0].content.startsWith(sample))
 assert.ok(g.calls[0].request.messages[1].content===input)
 await g.act(b)
 assert.equal(g.calls.length,1)
 assert.ok(metrics(path)[2].retry)
 for(const [i,q] of ['我想修仙，先明确门派与天赋。','历史背景下当一名普通驿卒。','自创无货币世界，记忆能染色。'].entries()){
   const owner='reader'+i
   const secret='MYWORLDDOCUMENT'+i
   g.director=sample.replace('SILVERMOTHSECRET',secret)
   const active=await g.begin(q,owner)
   const [design,open]=g.calls.slice(-2).map(c=>c.request)
   assert.ok(design.messages[0].content===fullMeta()&&design.messages[1].content.endsWith(q))
   assert.doesNotMatch(design.messages[1].content,/资产调度|初始决策周期|独立主体|世界目录/)
   assert.ok(open.messages[0].content.startsWith(g.director)&&!open.messages[0].content.includes('SILVERMOTHSECRET'))
   assert.ok(!JSON.stringify(active).includes(secret))
   await assert.rejects(g.act({type:'read',id:s.id},undefined,owner),{status:409})
   await assert.rejects(g.send(active,'继续'),{status:409})
 }
 assert.equal((await g.restore()).id,s.id)
})

test('T2 正文不填表。原始字节、分块、长文、表格、词义数字、玩家原话与可见答复一致',async t=>{
 const h=fake()
 t.after(h.close)
 const echo='这是一句本来就是玩家自己写的原话，即使主持文档里也有这句话也应该能照常回答。'
 h.director=sample+'\n'+echo
 let s=await h.begin(echo)
 const messages=['建议从3个角度看。第2项在南街12号，A17。','半个月后再看。\n\n| 债务 | 金额 |\n| --- | --- |\n| 西岸 | 1,200 元 |',
   '## 明细\n\n'+('长段落也可以自由呈现。\n'.repeat(600)),echo,'{"name":"直接讨论数据","amount":100}']
 for(const [i,reply] of messages.entries()){
   h.chat=reply
   const input='  第 '+i+' 次\r\n继续？  '
   s=await h.send(s,input)
   const last=(await h.restore()).turns.at(-1)
   assert.equal(last.reply,reply)
   assert.equal(last.player,input)
   assert.equal(h.calls.at(-1).request.messages.at(-1).content,input)
 }
 assert.equal(h.calls.length,2+messages.length)
 assert.ok(h.calls.every(c=>!c.request.response_format&&c.request.stream))
 assert.ok(!('progress' in s||'review' in s||'panels' in s))
})

test('T5 失败不落半轮。空回复、截断、私有原文、故障消息与保存中断均可重发',async t=>{
 const path=file(),h=fake(path)
 t.after(h.close)
 const s=await h.begin('随意聊聊。')
 const job=next(s,'继续。')
 for(const value of ['  ',{stop:'length'},{partial:true},'SILVERMOTHSECRET',sample,fullMeta().slice(0,62),()=>{throw Object.assign(Error('PRIVATE_ERROR'),{status:502})}]){
   h.chat=value
   await assert.rejects(h.act(job),e=>e.status===503&&!e.message.includes('PRIVATE'))
   const a=await h.restore()
   assert.equal(a.rev,1)
   assert.equal(a.turns.length,1)
   assert.equal(a.pending.input,job.action)
 }
 const db=new DatabaseSync(path)
 db.exec("CREATE TRIGGER failSave BEFORE UPDATE OF rev ON sessions BEGIN SELECT RAISE(ABORT,'PRIVATE_ERROR'); END")
 h.chat='平静的一天。'
 await assert.rejects(h.act(job),{status:503})
 assert.equal(db.prepare('SELECT count(*) AS n FROM messages').get().n,1)
 assert.equal(metrics(path).at(-1).stage,'save')
 db.exec('DROP TRIGGER failSave')
 db.close()
 const a=await h.act(job)
 assert.equal(a.rev,2)
 const n=h.calls.length
 assert.equal((await h.act(job)).rev,2)
 assert.equal(h.calls.length,n)
 assert.ok(!JSON.stringify(metrics(path)).includes('PRIVATE'))
 assert.equal((await h.send(a,job.action)).rev,3)
})

test('T5 同时到达只派发一次，跨连接核对版本与回执，不能跨库或跨流程',async t=>{
 const path=file(),a=fake(path),b=fake(path)
 t.after(a.close);t.after(b.close)
 const s=await a.begin('开局。')
 const job=next(s,'继续')
 const wait=Promise.withResolvers()
 a.chat=()=>wait.promise
 const active=a.act(job)
 await assert.rejects(b.act(job),{status:409})
 await assert.rejects(b.send(s,'另一件事'),{status:409})
 assert.equal((await b.restore()).pending.state,'busy')
 wait.resolve('待命。')
 await active
 assert.equal((await b.act(job)).rev,2)
 await assert.rejects(b.act({...job,action:'替换'}),{status:409})
 await assert.rejects(b.send(s,'过期'),{status:409})
 assert.equal(b.calls.length,0)
 assert.throws(()=>library(path))
 assert.throws(()=>fake('.data/game.sqlite'))
 const v=file()
 const legacy=library(v);legacy.close()
 assert.throws(()=>fake(v))
 for(const body of [{type:'confirm'},{type:'metrics'},{type:'branch'},{type:'read',simVersion:23,id:s.id}]){
   await assert.rejects(a.act(body),{status:400})
 }
})

test('T5 失败后的快照和原文完整，重发仍可更新。摘要失败有空间就回答，空间不足保持输入',async t=>{
 const path=file(),h=fake(path,{budget:{threshold:.12,keep:1}})
 t.after(h.close)
 let s=await h.begin('开始。')
 h.chat='第一段。'.repeat(1080)
 s=await h.send(s,'建立旧事实。')
 h.chat='短回复。'
 s=await h.send(s,'闲谈。')
 s=await h.send(s,'第一次整理。')
 const check=()=>read(path,db=>db.prepare('SELECT cutoff FROM memories ORDER BY cutoff').all().map(m=>m.cutoff))
 assert.deepEqual(check(),[2])
 h.chat='第二段。'.repeat(1080)
 s=await h.send(s,'继续。')
 h.chat='原文还在。'
 s=await h.send(s,'插问。')
 for(const value of [()=>{throw new DOMException('test','TimeoutError')},'','{}',summary(''),summary('错误出处',{changes:[{ref:0,kind:'偏好',key:'样式',source:999,quote:'短'}]}),
   summary('捏造要求',{changes:[{ref:0,kind:'规则',key:'虚构',source:3,quote:'这句话未曾出现'}]}),summary('长'.repeat(3000))]){
   h.compress=value
   const old=s
   s=await h.send(s,'继续问。')
   assert.equal(s.rev,old.rev+1)
   assert.ok(h.calls.at(-2).kind==='compress'&&h.calls.at(-1).kind==='chat')
   assert.ok(h.calls.at(-1).request.messages.some(m=>m.content.startsWith('第二段。')))
   assert.deepEqual(check(),[2])
 }
 const input='很重要。'.repeat(3700)
 const b=next(s,input)
 const n=h.calls.length
 await assert.rejects(h.act(b),{status:503})
 assert.equal(h.calls.length,n+1)
 assert.equal((await h.restore()).pending.input,input)
 assert.equal((await h.restore()).rev,s.rev)
 assert.deepEqual(check(),[2])
 h.compress=summary('完成新的记录。')
 const done=await h.act(b)
 assert.equal(done.rev,s.rev+1)
 assert.equal(check().length,2)
 assert.equal(h.calls.at(-1).request.messages.at(-1).content,input)
 assert.ok(metrics(path).some(m=>m.error==='timeout'&&m.kind==='compress'))
})

test('T5 过长输入及固定规则不触发无用压缩，长规则配短对话也不反复总结',async t=>{
 const h=fake()
 t.after(h.close)
 h.director=sample+'\n'+'长规则'.repeat(4400)
 let s=await h.begin('起点。')
 for(let i=0;i<14;i++)s=await h.send(s,'继续。')
 assert.equal(h.calls.length,16)
 const large='长'.repeat(19600)
 await assert.rejects(h.send(s,large),{status:413})
 assert.equal((await h.restore()).pending.input,large)
 assert.equal(h.calls.length,16)
 const b=first('很长。'.repeat(8500),randomUUID())
 await assert.rejects(h.act(b,undefined,'new'),{status:413})
 assert.equal(h.calls.length,16)
})

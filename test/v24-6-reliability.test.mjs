import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {isDeepStrictEqual} from 'node:util'
import {fullMeta} from '../meta.mjs'
import {cursor,mergeView,responseData} from '../public/talk-sync.js'
import {current,file,first,next,read,metrics,summary} from './v24-fixture.mjs'
import {wire,sampleWire} from './v24-6-wire.mjs'

const scenery='早晨的风沿着长长的青石巷吹过屋檐下有几只刚刚醒来的燕子在水面上盘旋小船静静停在杨柳树旁弯弯的拱桥倒映在清澈见底的溪水里邻家的院门半开着远处的小山笼罩在薄雾中'
const create=(t,options)=>{
 const path=file(),h=current(path,options)
 t.after(h.close)
 return {path,h}
}
async function visible(t,point,manual,reply,remember=false){
 const {path,h}=create(t)
 const text=' \n'+reply+'\r\n'
 h.director=manual
 if(point==='open')h.open=text
 if(remember)h.open='水'.repeat(19300)
 let s=await h.begin('我走进城门。')
 if(point==='chat'){
   h.chat=text
   if(remember)h.compress=summary('今晨所见。'+scenery+'位置已核对。')
   s=await h.send(s,'里面怎样？')
 }
 assert.equal(s.rev,point==='chat'?2:1)
 assert.equal(s.turns.at(-1).reply,text)
 const g=current(path)
 try{assert.deepEqual(await g.restore(),s)}finally{g.close()}
 assert.deepEqual(h.calls.map(c=>c.kind),['director','open',...remember?['compress']:[],...point==='chat'?['chat']:[]])
}
for(const point of ['open','chat']){
 test('A1 缺省字段不阻拦普通正文 '+point,async t=>{
   for(const value of ['无','暂无','没有']){
     for(const reply of ['巷子里空无一人。','你现在无法开门。','暂时没有船，暂无消息。']){
       await visible(t,point,'隐藏身份：'+value+'。',reply)
     }
   }
 })
 for(const size of [47,48,52,scenery.length])test('A2 C 中普通景物 '+size+' 字 '+point,t=>
   visible(t,point,'在山城。\n'+scenery+'\n从江边出发。',scenery.slice(0,size)))
}
test('A2 F 中普通长段原文可独立出现',async t=>{
 for(const size of [47,48,52,scenery.length])await visible(t,'chat','清晨出发。',scenery.slice(0,size),true)
})
test('B2 短局、百轮样本及长输入，三次同票核对和一次提交',async t=>{
 for(const [n,action] of [[0,'再看。'],[100,'再看。'],[0,'问'.repeat(12000)]]){
   const old=await sampleWire(t,n,false,action)
   const now=await sampleWire(t,n,true,action)
   assert.equal(now.measured.calls,old.measured.calls)
   assert.equal(now.measured.calls,2+n+1+now.measured.compress)
   assert.ok(old.checks.every(x=>x.data.turns.length===n+1))
   assert.equal(old.result.data.turns.length,n+2)
   assert.deepEqual(now.result.data.turns,old.result.data.turns.slice(-1))
   assert.equal(now.result.data.mode,'delta')
   assert.equal(now.result.data.fromRev,n+1)
   for(const {data,bytes} of now.checks){
     assert.deepEqual(data.turns,[])
     assert.equal(data.pending.state,'busy')
     assert.ok(!('input' in data.pending)&&bytes<=1024)
     assert.ok(!JSON.stringify(data).includes('水'))
   }
   if(action.length<100){
     assert.ok(now.result.bytes<=1024)
     assert.equal(now.measured.row,n===100?56:54)
   }
 }
})
test('C1 新客户端在开局终态之前收到两个真实阶段，旧客户端保持一条终态',async t=>{
 const {post,h}=await wire(t)
 await post({type:'restore'})
 const old=await post(first('旧页面'),{sync:false})
 assert.equal(old.frames.length,1)
 const fresh=await post(first('新页面'))
 assert.deepEqual(fresh.frames.map(x=>x.phase||'end'),['director','open','end'])
 assert.equal(fresh.data.rev,1)
 assert.deepEqual(h.calls.map(c=>c.kind),['director','open','director','open'])
})

test('A3 空描述按整字段判断，短口令、真实短值、内部结构和新拼接秘密仍受保护',async t=>{
 const cases=[
   ['隐藏口令：无。','无'],['秘密代号：暂无。','暂无'],['保密口令：月。','月'],
   ['口令：无。','无'],['代号：无影。','无影'],['隐藏身份：“无，影”。','无影'],
   ['隐藏身份：无影。','无影'],['私密代号：雪兔。','雪 兔'],
   ['隐藏身份：无。\n秘密口令：橙月。',scenery+'橙月'],
   ['{"internal":"护林","policy":"只登记古木","access":"限制"}','"internal":"护林","policy":"只登记古木"'],
   ['内部设定：停泊。\n内部权限：待确认。\n第三段。','内部设定：停泊。\n内部权限：待确认。']
 ]
 for(const [secret,leak] of cases){
   const {path,h}=create(t)
   h.director='在长河旁。'+scenery+'\n'+secret+'\n初春。'
   h.open=leak
   const b=first('我走进城门。')
   await assert.rejects(h.act(b),/世界设定已保存/)
   const a=await h.restore()
   assert.ok(a.pending.input===b.brief&&a.rev===0)
   h.open='闸门开启。'
   const s=await h.act(b)
   h.chat=leak
   const job=next(s,'天色如何？')
   await assert.rejects(h.act(job),/本轮回复未完成/)
   const r=await h.restore()
   assert.ok(r.pending.input===job.action&&r.rev===1)
   assert.deepEqual(r.turns,s.turns)
   assert.deepEqual(h.calls.map(c=>c.kind),['director','open','open','chat'])
   assert.equal(metrics(path).filter(m=>m.error==='private').length,2)
   assert.equal(read(path,db=>db.prepare('select count(*) n from messages').get().n),1)
   assert.ok(!JSON.stringify(metrics(path)).includes('橙月'))
 }
})
test('A3 快照正文与私有字段分开，结构片段或玩家原句后新增秘密拒绝',async t=>{
 const {path,h}=create(t)
 h.open='水'.repeat(19300)
 const firstTurn=await h.begin(scenery)
 h.compress=summary('隐藏身份：无。\n秘密代号：寒江。')
 h.chat='巷子里空无一人。'
 const s=await h.send(firstTurn,'天色如何？')
 const f=h.calls.at(-1).request.messages[0].content.split('之后的完整对话优先）\n')[1]
 for(const value of [scenery+'寒江',f.slice(f.indexOf('"aliases"'),-1)]){
   assert.ok(value.length>8)
   h.chat=value
   await assert.rejects(h.send(s,'看看。'),/本轮回复未完成/)
 }
 assert.equal((await h.restore()).rev,2)
 assert.ok(!JSON.stringify(metrics(path)).includes('寒江'))
})

test('B1 旧版、JSON 与新版共存，冷读完整，重放和跨标签只补实际差额',async t=>{
 const {h,post}=await wire(t)
 for(const opts of [{sync:false},{stream:false},{sync:true}]){
   await post({type:'restore'},opts)
   const a=(await post(first('山谷。'),opts)).data
   const job=next(a,'再看。')
   const result=await post(job,{...opts,after:opts.sync===false?undefined:1})
   assert.equal(result.data.turns.length,opts.sync===false?2:1)
   assert.equal(result.frames.length,opts.sync&&opts.stream!==false?2:1)
   const cold=(await post({type:'restore',id:a.id},opts)).data
   assert.equal(cold.turns.length,2)
   const old=(await post(job,{sync:false})).data
   assert.deepEqual(old,cold)
   const third=(await post(next(cold,'北边呢？'),opts)).data
   const fourth=(await post(next(third,'窗外呢？'),opts)).data
   const other=(await post(first('山谷。'),opts)).data
   assert.notEqual(other.id,a.id)
   const at=h.calls.length
   const readback=(await post({type:'read',id:a.id},opts)).data
   assert.deepEqual(readback,fourth)
   const zero=(await post({type:'restore',id:a.id,ticket:job.ticket},{after:4})).data
   assert.ok(zero.saved&&zero.mode==='delta'&&zero.turns.length===0)
   for(const after of [0,1,2,3]){
     const delta=(await post({type:'restore',id:a.id,ticket:job.ticket},{after})).data
     assert.equal(delta.fromRev,after)
     assert.deepEqual(delta.turns,readback.turns.slice(after))
   }
   const replay=(await post(job,{after:1})).data
   assert.deepEqual(replay.turns,readback.turns.slice(1))
   assert.equal(h.calls.length,at)
 }
})

test('B1 相同进度跳过消息查询，有缺口时 SQL 仅选择缺失范围',async t=>{
 const {h}=create(t)
 const a=await h.begin('开始')
 const b=await h.send(a,'继续。')
 const c=await h.send(b,'记录。')
 const ranges=[]
 const proto=DatabaseSync.prototype,prepare=proto.prepare
 t.mock.method(proto,'prepare',function(sql){
   const q=prepare.call(this,sql)
   if(/FROM messages/i.test(sql)){
     const all=q.all
     q.all=function(...args){ranges.push(args.slice(1));return all.apply(this,args)}
   }
   return q
 })
 const load=after=>h.act({type:'restore',id:c.id},undefined,'local',{sync:true,after})
 assert.equal((await load(3)).turns.length,0)
 assert.deepEqual(ranges,[])
 assert.deepEqual((await load(2)).turns,c.turns.slice(2))
 assert.deepEqual(ranges,[[3,3]])
})

test('B3 非法游标、错票、跨世界或跨身份拒绝在派发之前',async t=>{
 const {post,h,client}=await wire(t)
 await post({type:'restore'})
 const start=first('风。'),other=first('雨。')
 const a=(await post(start)).data
 const b=(await post(other)).data
 const outsider=client()
 await outsider({type:'restore'})
 const at=h.calls.length
 for(const after of [-1,'-0','1.1','1e0',2,'9007199254740992','','NaN']){
   const r=await post(next(a,'继续'),{after})
   assert.equal(r.status,400)
   assert.equal(r.data.turns,undefined)
 }
 for(const [who,body,after] of [
   [post,first('另开。'),0],[post,{type:'read',id:a.id},0],[post,{type:'restore',ticket:start.ticket},0],
   [post,{type:'restore',id:a.id,ticket:other.ticket},0],[post,{type:'restore',id:a.id,ticket:'missing'},0],
   [post,{type:'restore',id:a.id},3],[post,next({...a,rev:5},'太早'),5],[post,next(b,'错局',start.ticket),1],
   [outsider,{type:'restore',id:a.id},1],[outsider,next(a,'跨身份'),1]
 ]){
   const r=await who(body,{after})
   assert.ok([400,409].includes(r.status)&&r.data.turns===undefined&&r.frames.length===1)
 }
 assert.equal((await post(next(a,'无协商'),{sync:false,after:1})).status,400)
 assert.equal((await post({type:'restore',id:a.id})).data.rev,1)
 assert.equal(h.calls.length,at)
})

test('B3 合并前检查整段，乱序、重复、缺轮、错误目标、基准落后不拼接',()=>{
 const row=turn=>({turn,player:'提问'+turn,reply:'回复'+turn})
 const base={simVersion:24,id:'world',rev:2,turns:[row(1),row(2)]}
 const job=next(base,'提问3')
 assert.equal(cursor(job,base,job),2)
 assert.equal(cursor({...job,rev:1},base,job),undefined)
 assert.equal(cursor(job,{...base,turns:[row(1),row(3)]},job),undefined)
 assert.equal(cursor({type:'restore',ticket:job.ticket,id:base.id},base),undefined)
 const delta={mode:'delta',simVersion:24,id:base.id,fromRev:2,rev:4,turns:[row(3),row(4)]}
 for(const bad of [{turns:[row(3)]},{turns:[row(3),row(3)]},{turns:[row(4),row(3)]},
   {id:'wrong'},{fromRev:1},{rev:1},{simVersion:23},{mode:undefined},{turns:[{turn:3},row(4)]}]){
   assert.throws(()=>mergeView({...delta,...bad},job,base,2,job))
   assert.equal(base.turns.length,2)
 }
 assert.throws(()=>mergeView({...base,rev:1,turns:[row(1)]},{type:'restore',id:base.id},base))
 const check={type:'restore',ticket:job.ticket,id:base.id}
 const pending={state:'busy',ticket:job.ticket,input:'错的草稿'}
 assert.throws(()=>mergeView({...base,pending},check,base,undefined,job))
 const newer=mergeView({...delta,turns:[{...row(3),player:'另一个标签提交'},row(4)]},check,base,2,job)
 assert.ok(newer.rev===4&&!newer.saved)
 const view=mergeView(delta,job,{...base,pending:{state:'busy'}},2,job)
 assert.ok(!view.pending&&view.turns.length===4)
})

test('B4 同票已存与另一票忙分开。仅同票已知输入的增量可省略原文',async t=>{
 const {post,h}=await wire(t)
 await post({type:'restore'})
 const b=first('渡口。')
 const a=(await post(b)).data
 const job=next(a,'还在等待。')
 const wait=Promise.withResolvers(),started=Promise.withResolvers()
 h.chat=()=>{started.resolve();return wait.promise}
 const done=post(job,{after:1})
 await started.promise
 try{
   const check=(ticket,after)=>post({type:'restore',ticket,id:a.id},{after}).then(x=>x.data)
   const old=await check(b.ticket,1)
   assert.ok(old.saved&&old.pending.input===job.action&&old.pending.ticket===job.ticket)
   const same=await check(job.ticket,1)
   assert.ok(!same.saved&&same.pending.phase==='chat'&&!('input' in same.pending))
   for(const r of [await check(job.ticket),await check(undefined,1),(await post({type:'read',id:a.id})).data])
     assert.ok(r.pending.input===job.action&&r.pending.phase==='chat'&&!('lease' in r.pending))
   assert.equal((await post(job,{after:1})).status,409)
   assert.equal((await post(next(a,'抢发。'),{after:1})).status,409)
 }finally{wait.resolve({partial:true})}
 assert.equal((await done).status,503)
 const f=(await post({type:'restore',id:a.id,ticket:job.ticket},{after:1})).data
 assert.ok(f.pending.state==='failed'&&!f.pending.phase&&f.pending.input===job.action)
 h.chat='已靠岸。'
 const saved=await post(job,{after:1})
 assert.equal(saved.data.rev,2)
 assert.equal((await post(job,{after:1})).frames.length,1)
 assert.deepEqual(h.calls.map(x=>x.kind),['director','open','chat','chat'])
})

test('C1 阶段与派发一致，准备失败零阶段，重用已保存设定，断连不影响提交',async t=>{
 const {post,h}=await wire(t)
 await post({type:'restore'})
 const b=first('晨雾。')
 const fail=await post(first('甲'.repeat(25000)))
 assert.ok(fail.status===413&&fail.frames.length===1)
 h.open={partial:true}
 const bad=await post(b)
 assert.deepEqual(bad.frames.map(x=>x.phase??x.status),['director','open',503])
 h.open='可以看见对岸。'
 const ok=await post(b)
 assert.deepEqual(ok.frames.map(x=>x.phase??'end'),['open','end'])
 assert.equal((await post(b)).frames.length,1)
 assert.equal((await h.act(first('另一局。'),()=>{throw Error('断连')})).rev,1)
 const left=await h.begin('独立会话。')
 let activity
 h.chat=async(_,m)=>{
   const state=async()=>h.act({type:'restore',id:left.id},undefined,'local',{sync:true})
   const active=(await state()).pending
   m.onActivity()
   activity=[active,(await state()).pending]
   return '结束。'
 }
 await h.send(left,'继续。')
 assert.equal(activity[0].quietMs,null)
 assert.ok(activity[1].quietMs>=0&&activity[1].elapsedMs>=activity[0].elapsedMs)
 assert.equal((await h.restore()).pending,undefined)
})

test('C2 中文跨块、粘包、心跳、无末尾换行，拒绝损坏、重复、缺失或迟到终态',async()=>{
 const make=chunks=>new Response(new ReadableStream({start(c){
   for(const part of chunks)c.enqueue(Buffer.from(part))
   c.close()
 }}),{headers:{'Content-Type':'application/x-ndjson; charset=utf-8'}})
 const one='{"phase":"open"}\n',last='{"result":{"text":"清晨"}}'
 const bytes=Buffer.from('\n'+one+'\n'+last)
 const stages=[]
 const result=await responseData(make([bytes.subarray(0,-7),bytes.subarray(-7)]),x=>stages.push(x.phase))
 assert.deepEqual(stages,['open'])
 assert.equal(result.text,'清晨')
 for(const chunk of [one,'\n','{bad}\n',last+'\n'+last,last+'\n'+one,'{"phase":"fake"}\n'+last,
   '{"phase":"open","text":"不可展示"}\n'+last,'{"result":',Buffer.from([255])])
   await assert.rejects(responseData(make([chunk]),()=>{}))
 await assert.rejects(responseData(make([one+'{"error":"开场失败","status":503}\n']),()=>{}),{status:503})
 assert.equal((await responseData(new Response('{"text":"晴天"}'))).text,'晴天')
})

test('D1 101 轮两条返回路径逐次核对模型上下文、四次更正、重开、交叉读档和重放',async t=>{
 const decisions=new Map([[2,'以后每周三交班。'],[22,'交班改在周四。'],[53,'改为周五交班。'],[78,'最终决定周二交班。']])
 const last=turn=>[...decisions.entries()].filter(([i])=>i+1<=turn).at(-1)
 const evidence=edit=>edit?{source:edit[0]+1,quote:edit[1]}:null
 // SQLite rows use a null prototype. Compare their actual wire values.
 const exact=(x,y)=>assert.ok(isDeepStrictEqual(x,y,true),'上下文、轮次或原话不一致')
 async function run(sync){
   const path=file()
   const manual='  北岸的观测站按实际轮值交接。\n没有固定行动。\r\n'
   const stored=[],tickets=[],requests=[]
   const active='station',options={sync:true}
   let h,compressions=0,world,cutoff=0
   const all=()=>h.act({type:'read',id:world},undefined,active)
   const open=()=>{
     h=current(path)
     h.director=manual
     h.open='今日第一班。'
     h.compress=req=>{
       const {previous,turns}=JSON.parse(req.messages[1].content)
       exact(previous?.cutoff??0,cutoff)
       const end=turns.at(-1).turn
       exact(turns,stored.slice(cutoff,end))
       const before=last(cutoff),after=last(end)
       const prior=previous?.requirements[0]
       if(before)exact({source:prior.source,quote:prior.quote},evidence(before))
       const changes=after&&after[0]!==before?.[0]?[{...evidence(after),ref:prior?.id??0,kind:'规则',key:'交班日期'}]:[]
       compressions++
       cutoff=end
       return summary('观测站仍在值班。',{changes})
     }
   }
   open()
   try{
     const b=first('我在北岸值班。')
     const initial=await h.act(b,undefined,active)
     world=initial.id
     stored.push({turn:1,player:b.brief,reply:h.open})
     const other=await h.act(first('另一座山的营地。'),undefined,active)
     assert.notEqual(world,other.id)
     for(let i=1;i<=100;i++){
       const input=decisions.get(i)||'查看第 '+i+' 次交班记录。'
       const reply='记录 '+i+'。'+'杉'.repeat(950)
       h.chat=reply
       const job=next({id:world,rev:i},input)
       const view=await h.act(job,undefined,active,sync?{...options,after:i}:{})
       const q=h.calls.at(-1).request.messages
       requests.push(q)
       assert.ok(q[0].content.startsWith(manual+'\n\n')&&!q[0].content.includes('历史原文节选')&&!q[0].content.includes(fullMeta()))
       const later=stored.slice(cutoff).flatMap(r=>[{role:'user',content:r.player},{role:'assistant',content:r.reply}])
       exact(q.slice(1),[...later,{role:'user',content:input}])
       if(cutoff){
         const f=JSON.parse(q[0].content.split('之后的完整对话优先）\n')[1])
         exact(f.cutoff,cutoff)
         const edit=evidence(last(cutoff))
         exact(f.revisions,edit?[edit]:[])
       }
       const effective=last(i+1)
       if(effective)assert.ok(q.some(m=>m.content.includes(effective[1])))
       stored.push({turn:i+1,player:input,reply})
       exact(view.turns,sync?stored.slice(-1):stored)
       tickets.push(job)
       const count=h.calls.length
       if(i%10===0){
         const old=tickets[i/2-1]
         const replay=await h.act(old,undefined,active,sync?{...options,after:old.rev}:{})
         exact(replay.turns,sync?stored.slice(old.rev):stored)
         exact((await h.act({type:'read',id:other.id},undefined,active)).turns,other.turns)
       }
       assert.equal(h.calls.length,count)
       if(i%25===0){
         h.close()
         open()
         exact((await all()).turns,stored)
         const saved=read(path,db=>db.prepare('select body from memories where world=? and cutoff=?').get(world,cutoff))
         const item=JSON.parse(saved.body).requirements[0]
         exact({source:item.source,quote:item.quote},evidence(last(cutoff)))
         assert.equal(h.calls.length,0)
       }
     }
     const calls=read(path,db=>db.prepare('select doc from calls where world=?').all(world).map(r=>JSON.parse(r.doc)))
     assert.ok(calls.every(m=>m.dispatched&&m.status==='ok'))
     assert.equal(calls.length,102+compressions)
     assert.equal(calls.filter(m=>m.kind==='director').length,1)
     assert.equal(calls.filter(m=>m.kind==='open').length,1)
     assert.ok(compressions>=4&&cutoff>=79)
     assert.equal(metrics(path).length,calls.length+2)
     t.diagnostic('D1 实测 '+JSON.stringify({sync,rounds:stored.length,compressions,calls:calls.length,cutoff,replay:10,reopen:4,other:2}))
     return requests
   }finally{h.close()}
 }
 const full=await run(false),delta=await run(true)
 exact(full,delta)
})

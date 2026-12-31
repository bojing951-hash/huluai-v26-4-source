// Only loopback servers from startV26, synthetic accounts and injected peers.
// Keep raw packets in memory. Assertions expose neither credentials nor prompts.
import test from 'node:test'
import {request} from 'node:http'
import {createHash} from 'node:crypto'
import {basename,isAbsolute,join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {readFileSync,readdirSync,realpathSync} from 'node:fs'
import {sandbox,check,same,peer,read,write,first,next,stream,deferred} from './v26-fixture.mjs'

const kinds=s=>s.h.calls.map(c=>c.kind)
const head=(c,id)=>c.act({type:'syncHead',id})
const restore=(c,job)=>c.act({type:'restore',ticket:job.ticket,...job.id&&{id:job.id}})
const rows=(s,id)=>read(s.path,d=>d.prepare(
 'SELECT turn,player,reply FROM messages WHERE world=? ORDER BY turn').all(id))
const openUser=async(s,user)=>{
 const c=s.client()
 check((await c.auth('login',user)).status===200)
 return c
}
async function conflict(c,job){
 const r=await c.request(job,{stream:true})
 check(r.status===409&&r.data.error&&!r.lines.some(f=>f.phase||f.result),'冲突必须在派发前拒绝')
}

test('S04 同 rev 双端竞争、在途重放、跨世界互斥、另一账号独立、成功重放零派发',async t=>{
 const s=await sandbox(t),a=s.client(),b=s.client()
 const other=await openUser(s,await a.register())
 await b.register()
 const start={...first('潮水刚退。'),worldMode:'create'}
 const world=await a.act(start),second=await a.begin('另一处码头。'),independent=await b.begin('乙的山城。')
 const job=next(world,'甲先去问路。'),late=next(world,'甲先看水位。'),parallel=next(second,'第二处先看天色。')
 const initial=await head(a,world.id),before=s.count()
 const entered=deferred(),release=deferred()
 s.h.chat=async body=>{
   if(body.messages.at(-1).content===job.action){
     entered.resolve()
     await release.promise
     return '甲得到了答复。'
   }
   return '乙也可以继续。'
 }
 const active=a.act(job,{stream:true})
 try{
   await Promise.race([entered.promise,active.then(()=>check(false,'未在生成前暂停'))])
   const current=await head(other,world.id)
   check(current.seq>initial.seq&&current.busy&&current.world.busy&&current.world.rev===1)
   const reading=await restore(other,job)
   same(reading.turns,world.turns)
   check(reading.pending.state==='busy'&&reading.pending.ticket===job.ticket&&!reading.saved)
   for(const contender of [late,job,{...job,action:'同票修改。'},parallel,first('另建世界。')])
     await conflict(other,contender)
   check(s.count()===before+1)
   const free=await b.act(next(independent,'乙独立行动。'))
   check(free.rev===2&&s.count()===before+2)
   same(await head(other,world.id),current,'冲突和另一账号都不更新甲的序号')
   same(rows(s,world.id),world.turns)
 }finally{release.resolve()}
 const done=await active
 check(done.rev===2&&done.turns[1].player===job.action)
 const settled=await head(other,world.id)
 check(settled.seq>initial.seq&&!settled.busy&&settled.world.rev===2)
 for(const edit of [late,{...job,rev:2},{...job,action:late.action},{...job,id:second.id},
   {...start,brief:'改过的开局。'},{...start,worldMode:'explore'}])await conflict(other,edit)
 same((await other.act(job)).turns,done.turns)
 same((await a.act(start)).turns,done.turns)
 check((await restore(other,job)).saved)
 same(rows(s,world.id),done.turns)
 same(rows(s,second.id),second.turns)
 check(read(s.path,d=>!d.prepare('SELECT 1 FROM requests WHERE ticket IN (?,?)').get(late.ticket,parallel.ticket)))
 same(await head(a,world.id),settled)
 check(s.count()===before+2)
 // An explicit fresh request on the second world now succeeds. Nothing queued it.
 check((await other.act(parallel)).rev===2&&s.count()===before+3)
})

function receipt(s,job){
 return read(s.path,db=>db.prepare(
   'SELECT s.world,s.rev,s.manual,s.checksum,r.state,r.input FROM requests r JOIN sessions s ON s.world=r.world WHERE ticket=?'
 ).get(job.ticket))
}
async function reopen(t,s,user){
 const n=s.count()
 await s.close()
 const service=await sandbox(t,{path:s.path,reopen:true})
 const c=await openUser(service,user)
 check(service.count()===n&&service.h.calls.length===0)
 return [service,c]
}

// Stop at a known phase. The first two cases break the peer's stream too.
// For the last case, hold only the HTTP return, after the real act committed.
async function sever(s,c,job,point,rev,manual){
 const ready=deferred(),release=deferred(),settled=deferred()
 const act=s.lib.act
 const committed=point==='committed'
 if(!committed)s.h[point]=stream('中途断开的片段。',{after:async()=>{
   ready.resolve()
   await release.promise
   throw Error('controlled interruption')
 }})
 s.lib.act=async(...args)=>{
   if(args[0].ticket!==job.ticket||args[0].type!==job.type)return act(...args)
   try{
     const result=await act(...args)
     if(committed){ready.resolve();await release.promise}
     return result
   }finally{settled.resolve()}
 }
 const firstFrame=deferred(),closed=deferred(),chunks=[]
 const req=request(new URL('v26/api',s.url),{method:'POST',agent:false,
   headers:{...c.headers(),Accept:'application/x-ndjson','X-Qianjing-Sync':'1'}},res=>{
   res.on('data',chunk=>{chunks.push(chunk);firstFrame.resolve(res)})
   res.on('error',()=>{})
   res.once('close',()=>{closed.resolve(res.complete);firstFrame.reject(Error('无进度帧'))})
 })
 req.once('error',()=>firstFrame.reject(Error('未能建立测试连接')))
 req.end(JSON.stringify(job))
 try{
   const [res]=await Promise.all([firstFrame.promise,Promise.race([ready.promise,
     settled.promise.then(()=>check(false,'测试未命中计划断点'))])])
   const checkpoint=receipt(s,job)
   check(checkpoint.manual===manual&&checkpoint.rev===rev&&checkpoint.state===(committed?'done':'busy'))
   check(rows(s,checkpoint.world).length===rev)
   res.destroy()
   check(!await closed.promise,'必须在 HTTP 完成前强制断流')
   const raw=Buffer.concat(chunks).toString()
   check(raw.includes('"phase"')&&!raw.includes('"result"')&&!raw.includes('"error"'))
 }finally{
   req.destroy()
   release.resolve()
   await settled.promise
   s.lib.act=act
 }
}

test('S05 保存 C 后、续聊提交前、提交后未回包三次断流，各自冷重开、原票核对',async t=>{
 let s=await sandbox(t),c=s.client()
 const user=await c.register(),manual=s.h.director
 const job={...first('  在北岸。\r\n只看海面。  '),worldMode:'create'}
 await sever(s,c,job,'open',0,manual)
 same(kinds(s),['director','open'])
 const saved=receipt(s,job),openPacket=s.h.calls[1].body
 check(saved.rev===0&&saved.state==='failed'&&saved.input===job.brief&&saved.manual===manual)
 check(saved.checksum===createHash('sha256').update(manual).digest('hex'))
 same(rows(s,saved.world),[])
 ;[s,c]=await reopen(t,s,user)
 const pending=await restore(c,job)
 check(pending.rev===0&&pending.id===saved.world&&!pending.saved)
 same(pending.pending,{state:'failed',worldMode:'create',ticket:job.ticket,input:job.brief})
 await conflict(c,{...job,worldMode:'explore'})
 check(s.count()===2)
 const world=await c.act(job,{stream:true})
 check(world.rev===1&&world.id===saved.world&&s.count()===3)
 same(kinds(s),['open'])
 same(s.h.calls[0].body,openPacket,'原样复用 C 和开局')
 const chat=next(world,'  我想再看一下。\n')
 await sever(s,c,chat,'chat',1,manual)
 const attempt=receipt(s,chat),packet=s.h.calls[1].body
 check(attempt.rev===1&&attempt.state==='failed'&&attempt.input===chat.action)
 same(rows(s,world.id),world.turns)
 ;[s,c]=await reopen(t,s,user)
 const failed=await restore(c,chat)
 check(failed.rev===1&&!failed.saved&&failed.pending.ticket===chat.ticket&&failed.pending.state==='failed')
 check(failed.pending.input===chat.action&&s.count()===4)
 await conflict(c,{...chat,action:'改动原话。'})
 const done=await c.act(chat)
 same(s.h.calls[0].body,packet,'原票续聊请求未变')
 check(done.rev===2&&done.turns[1].player===chat.action&&s.count()===5)
 const final=next(done,'接着说。')
 await sever(s,c,final,'committed',3,manual)
 check(receipt(s,final).state==='done'&&s.count()===6)
 ;[s,c]=await reopen(t,s,user)
 const recovered=await restore(c,final)
 check(recovered.rev===3&&recovered.saved&&!recovered.pending)
 same(recovered.turns.slice(0,2),done.turns)
 same(recovered.turns[2],{turn:3,player:final.action,reply:s.h.chat})
 same((await c.act(final,{stream:true})).turns,recovered.turns)
 same(rows(s,world.id),recovered.turns)
 check(receipt(s,final).checksum===saved.checksum&&s.count()===6)
 same(kinds(s),[])
 const log=read(s.path,d=>d.prepare('SELECT doc FROM calls ORDER BY rowid').all().map(r=>JSON.parse(r.doc)))
 same(log.map(m=>[m.kind,m.status]),[['director','ok'],['open','failed'],['open','ok'],
   ['chat','failed'],['chat','ok'],['chat','ok']])
 check(log.every(m=>m.source==='controlled'&&m.dispatched))
})

test('S05 提交途中写事务失败，消息、票据、轮数和游玩时间整笔回滚',async t=>{
 const s=await sandbox(t),c=s.client()
 await c.register()
 const original=await c.begin('庭院。'),job=next(original,'我去门口。')
 write(s.path,d=>d.exec("CREATE TRIGGER stop_commit BEFORE UPDATE OF rev ON sessions BEGIN SELECT RAISE(ABORT,'stop');END"))
 const r=await c.request(job,{stream:true})
 check(r.status===503&&s.count()===3)
 const old=await restore(c,job)
 check(old.rev===1&&old.updated===original.updated&&old.pending.state==='failed'&&!old.saved)
 same(rows(s,original.id),original.turns)
 write(s.path,d=>d.exec('DROP TRIGGER stop_commit'))
 const saved=await c.act(job)
 check(saved.rev===2&&s.count()===4)
 same(rows(s,original.id),saved.turns)
})

// The review script supplies a sibling f2401d2 archive. Direct runs use
// the separate local archive. Authenticate the source set before importing it.
async function original(){
 const root=fileURLToPath(new URL('../',import.meta.url))
 const dir=process.env.QJ26_BASELINE??resolve(root,'.build/base-f2401d2')
 check(isAbsolute(dir)&&dir.includes('/.build/')&&['base-f2401d2','f2401d2'].includes(basename(dir))&&
   realpathSync(dir)===dir&&dir!==resolve(root),'需独立的 f2401d2 基线')
 const files=readdirSync(dir).filter(f=>f.endsWith('.mjs')).sort()
 files.push('test/v25-0-fixture.mjs','test/v24-fixture.mjs','test/fixtures.mjs')
 const hash=createHash('sha256')
 for(const name of files){
   const path=join(dir,name)
   check(realpathSync(path)===path)
   hash.update(name+'\0').update(readFileSync(path))
 }
 check(hash.digest('hex')==='4d11892436c021ec138f41c86153a431f6d9dea40bb2dffa1d8d210a0ef201db','f2401d2 源码不匹配')
 return import(pathToFileURL(join(dir,'test/v25-0-fixture.mjs')))
}
function capture(h,record){
 const inspect=h.inspectBody
 h.inspectBody=(kind,raw)=>{record.push([kind,raw]);inspect(kind,raw)}
 return h
}
function evidence(path,id){
 return read(path,d=>{
   const get=sql=>d.prepare(sql+' WHERE world=?').get(id)
   const list=sql=>d.prepare(sql+' WHERE world=? ORDER BY rowid').all(id)
   return {
     saved:get('SELECT rev,manual,checksum FROM sessions'),
     mode:get('SELECT world_mode FROM world_modes'),
     version:get('SELECT guide_version FROM world_guide_versions'),
     profile:get('SELECT doc FROM profiles'),
     memories:list('SELECT start,cutoff,edition,body FROM memories'),
     counts:list('SELECT doc FROM calls').map(row=>{
       const {kind,status,dispatched,source,inputEstimate,input,output,cached,model,config,round}=JSON.parse(row.doc)
       return {kind,status,dispatched,source,inputEstimate,input,output,cached,model,config,round}
     })
   }
 })
}
for(const mode of ['explore','create'])test('S08 '+mode+' 与 f2401d2 逐字比较设计、开场、跨设备续聊及长局整理',async t=>{
 const base=await original(),before=[],after=[]
 const h=capture(peer(),after),prior=capture(base.peer(),before)
 const old=base.fixture(t,{group:'deepseek',h:prior,cap:1000,batch:'v26-synthetic'})
 const s=await sandbox(t,{request:h.request,inspectBody:h.inspectBody})
 const a=s.client(),b=await openUser(s,await a.register())
 check(after.length===0&&s.count()===0)
 const job={...first('  灯塔边听潮。\r\n只写现场。🐚  '),worldMode:mode}
 h.director=prior.director='  潮水沿石阶慢慢退去。\r\n秘密代号：霜灯。\n  '
 h.open=prior.open='  南边的海雾散了。\r\n有人向岸边走来。  '
 let left=await old.act(job),right=await a.act(job,{stream:true})
 same(after,before,'建局两次最终 JSON')
 check(s.count()===2&&right.worldMode===mode)
 const {id,rev,meta_rev}=right
 const title='仅在目录可见的标题'
 const renamed=await b.act({type:'rename',id,meta_rev,title})
 const removed=await a.act({type:'trash',id,rev,meta_rev:renamed.item.meta_rev})
 check((await b.act({type:'trashList'})).items[0].id===id)
 await b.act({type:'untrash',id,meta_rev:removed.item.meta_rev})
 check((await a.act({type:'worlds'})).items[0].label===title)
 check((await head(a,id)).world.rev===1)
 await b.act({type:'visible',id,ticket:job.ticket,ms:18})
 right=await b.act({type:'restore',id})
 same(left.turns,right.turns)
 check(after.length===2&&s.count()===2)
 for(let turn=2;turn<=8;turn++){
   const input='  第'+turn+'次听潮。\n保留原话。  '
   h.chat=prior.chat=turn===2?'潮声未变。':('第'+turn+'段。').padEnd(3400,'水')
   left=await old.send(left,input)
   const current=turn%2?a:b
   const local=await current.act({type:'restore',id})
   check(local.rev===turn-1&&local.worldMode===mode&&local.title===title)
   right=await current.act(next(local,input),{stream:true})
   same(right.turns,left.turns,'两局历史原文')
   same(after,before,'第 '+turn+' 轮最终 JSON')
   if(turn===2)check(after.length===3&&s.count()===3)
 }
 same(after.map(([kind])=>kind),['director','open',...Array(5).fill('chat'),'compress','chat','chat'])
 check(s.count()===after.length&&h.calls.every(x=>x.secure)&&prior.calls.every(x=>x.secure))
 const current=evidence(s.path,id)
 same(current,evidence(old.path,left.id),'版本、C、模式、配置、记忆与计量')
 check(current.memories.length===1&&current.memories[0].cutoff===4)
 check(current.counts.every(m=>m.source==='controlled'&&m.dispatched&&m.status==='ok'))
 check((await a.auth('logout')).status===200&&s.count()===10)
 t.diagnostic('8 轮，10 对原始报文逐字相同，第 7 轮整理一次，登录、同步、管理零额外派发')
})

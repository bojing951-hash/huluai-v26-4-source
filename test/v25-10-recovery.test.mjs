// E4/E5. Synthetic databases only. Compare private packets in memory, never in diagnostics.
import test from 'node:test'
import assert from 'node:assert/strict'
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {cloudChat} from '../cloud-chat.mjs'
import {talkLibrary} from '../talk.mjs'
import {fullMeta,guides258,guides259,guides2510} from '../meta.mjs'
import {fingerprint} from '../talk-store.mjs'
import {digests} from './v25-8-fingerprints.mjs'
import {args,fakeEnv,file,first,fixture,metrics,next,peer,privateC,read,stream,unsafe,write} from './v25-0-fixture.mjs'
import {same,kinds,stored} from './v25-5-check.mjs'

const idea='  在河口看潮。\r\n  ',action='  看看水面。\n'
const modes=['explore','create'],stages=['director','open','chat']
const begin=worldMode=>({...first(idea),...worldMode&&{worldMode}})
const versions=path=>read(path,d=>d.prepare('SELECT world,guide_version FROM world_guide_versions ORDER BY rowid').all())
const marked=world=>({world,guide_version:'25.10'})
const manual=(path,id)=>read(path,d=>d.prepare('SELECT manual FROM sessions WHERE world=?').get(id).manual)
function clean(value){
 const text=JSON.stringify(value)
 assert.ok(!unsafe(text)&&!/guideRevision|guide_version|25\.10/.test(text))
}
// The switch is changed only in a fresh module tree. Each restart also
// reloads the store and private loaders. No production switch or path is edited.
async function restart(t,path,revision='25.10'){
 const root=new URL('../',import.meta.url),dir=resolve(mkdtempSync('.build/restart2510-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 mkdirSync(dir+'/.data',{mode:0o700})
 for(const name of ['meta-v17.txt','meta-v25-7.txt','meta-v25-8.txt','guides-v25-8.json','guides-v25-9.json','guides-v25-10.json'])
   symlinkSync(new URL('.data/'+name,root),dir+'/.data/'+name)
 for(const name of ['engine','cloud-config','cloud-chat','cloud-cost','talk-memory','account-store','world-store','beta-control','beta-recovery'])
   symlinkSync(new URL(name+'.mjs',root),dir+'/'+name+'.mjs')
 for(const name of ['meta','talk','talk-store'])copyFileSync(new URL(name+'.mjs',root),dir+'/'+name+'.mjs')
 let source=readFileSync(new URL('talk-context.mjs',root),'utf8')
 const flag="export const newGuideRevision=worldModes?'25.10':undefined"
 assert.equal(source.split(flag).length,2)
 if(revision==='25.9')source=source.replace(flag,'export const newGuideRevision=undefined')
 if(revision==='25.8')source=source.replace('export const worldModes=edition===258','export const worldModes=false')
 writeFileSync(dir+'/talk-context.mjs',source)
 const {talkLibrary}=await import(pathToFileURL(dir+'/talk.mjs'))
 const h=peer(),cloud=cloudChat(args('deepseek'),fakeEnv(),h)
 const lib=talkLibrary(path,true,cloud.send,{cloud})
 assert.equal(lib.worldModes,revision!=='25.8')
 let closed=false
 const close=()=>{if(!closed){closed=true;lib.close()}}
 t.after(close)
 return {h,close,act:(body,owner,options)=>lib.act(body,undefined,owner,{sync:true,...options})}
}

// Independent full-size expectations, including the unchanged continuation block.
function route(call,revision,mode){
 const h=guides258(),g=revision==='25.10'?guides2510():revision==='25.9'?guides259():h
 const {kind,body:{messages}}=call
 const [system,...tail]=messages
 assert.ok(!/guideRevision|guide_version|25\.10/.test(JSON.stringify(messages)))
 if(kind==='director'){
   const director=mode?g[mode+'Director']:h.director
   assert.ok(system.content===fullMeta())
   same(tail,[{role:'user',content:director+'\n'+idea}])
 }else if(kind==='open'){
   const lead=mode?g[mode+'Start']+'\n':''
   assert.ok(system.content===privateC+'\n\n'+h.host+'\n'+lead+g.open+'\n'+h.display)
   same(tail,[{role:'user',content:idea}])
 }else{
   assert.equal(kind,'chat')
   const prefix=privateC+'\n\n'+h.host+'\n\n'
   const suffix='\n\n'+(revision==='25.10'?g.chat:h.chat)+'\n'+h.display
   assert.ok(system.content.startsWith(prefix)&&system.content.endsWith(suffix))
   assert.equal(fingerprint(system.content.slice(prefix.length,-suffix.length)),digests.continued)
   same(tail.at(-1),{role:'user',content:action})
 }
}

for(const mode of modes)for(const [i,stage] of stages.entries()){
 test('E5 '+mode+' '+stage+' 断流和保护拒绝，关闭新入口后冷启、原票重试和重放',async t=>{
   const {act,h,path,close}=fixture(t,{group:'deepseek'})
   const opening=begin(mode),start=i===2?await act(opening):null
   const job=start?next(start,action):opening
   h[stage]=stream('中途断开。',{done:false})
   await assert.rejects(act(job),{status:503})
   const restore={type:'restore',ticket:job.ticket}
   const before=await act(restore),id=before.id
   same(before.pending,{input:start?action:idea,state:'failed',ticket:job.ticket,...!start&&{worldMode:mode}})
   same(kinds(h),stages.slice(0,i+1))
   assert.equal(metrics(path).at(-1).error,'interrupted')
   const unchanged=()=>{
     same(versions(path),[marked(id)])
     same(stored(path,id),start?.turns??[])
     assert.ok(manual(path,id)===(i?privateC:null))
   }
   unchanged()
   close()

   const off=await restart(t,path,'25.9')
   same(await off.act(restore),before)
   await assert.rejects(off.act({...opening,worldMode:modes.find(m=>m!==mode)}),{status:409})
   await assert.rejects(off.act({...job,[start?'action':'brief']:'已更改'}),{status:409})
   assert.equal(off.h.calls.length,0)
   // The design output is private by definition. Its validator rejects
   // control tags. Public generations must also reject copied instructions.
   off.h[stage]=i?guides2510()[stage]:'<think>无效内容</think>'
   await assert.rejects(off.act(job),e=>e.status===503&&!unsafe(e.message))
   same(kinds(off.h),[stage])
   same(off.h.calls[0].body,h.calls[i].body)
   const failed=metrics(path).at(-1)
   assert.ok(failed.retry&&failed.error==='private'&&failed.protection===(i?'instructions':'control'))
   unchanged()
   off.close()

   const retry=await restart(t,path,'25.9')
   same(await retry.act(restore),before)
   const done=await retry.act(job)
   assert.equal(done.rev,start?2:1)
   same(kinds(retry.h),i?[stage]:['director','open'])
   same(retry.h.calls[0].body,h.calls[i].body)
   const end=start?done:await retry.act(next(done,action))
   for(const call of [...h.calls,...retry.h.calls])route(call,'25.10',mode)
   for(const receipt of [opening,job])same((await retry.act(receipt)).turns,end.turns)
   const delta=await retry.act({...restore,id},undefined,{after:1})
   assert.ok(delta.saved&&delta.mode==='delta')
   same(delta.turns,end.turns.slice(1))
   same(stored(path,id),end.turns)
   assert.ok(manual(path,id)===privateC)
   same(versions(path),[marked(id)])
   same(kinds(retry.h),stages.slice(i))
   const log=metrics(path)
   same(log.filter(m=>m.dispatched).map(m=>m.kind),[...stages.slice(0,i+1),stage,...stages.slice(i)])
   clean([before,end,delta,log,await retry.act({type:'worlds'})])
 })
}

for(const [i,stage] of stages.entries())test('E5 '+stage+' 原局预算不足，回退后保留输入和检查点，不重复派发',async t=>{
 const f=fixture(t,{group:'deepseek',extra:['--max-'+stage+'=23551']})
 const job=i===2?next(await f.act(begin('create')),action):begin('create')
 await assert.rejects(f.act(job),{status:413})
 const state=await f.restore()
 same(kinds(f.h),stages.slice(0,i))
 f.close()
 const off=await restart(t,f.path,'25.9')
 await assert.rejects(off.act(job),{status:413})
 same(await off.act({type:'restore',ticket:job.ticket}),state)
 assert.ok(state.pending.input===(i===2?action:idea)&&state.pending.state==='failed')
 assert.ok(manual(f.path,state.id)===(i?privateC:null))
 same(versions(f.path),[marked(state.id)])
 same(stored(f.path,state.id),state.turns)
 assert.equal(off.h.calls.length,0)
 same(metrics(f.path).slice(-2).map(m=>[m.kind,m.error,m.dispatched,m.retry]),
   [[stage,'capacity',false,false],[stage,'capacity',false,true]])
})

test('E4 混合旧局、新局、回退新开和重新启用，重试、跨世界续聊都不补写版本',async t=>{
 const path=file(),worlds=[]
 for(const [revision,options] of [['25.8',[undefined]],['25.9',modes],['25.10',modes]]){
   const seed=await restart(t,path,revision)
   for(const mode of options)for(const point of ['director','open','done']){
     const job=begin(mode)
     if(point==='done')await seed.act(job)
     else{
       seed.h[point]=stream('未完成。',{done:false})
       await assert.rejects(seed.act(job),{status:503})
       seed.h[point]=peer()[point]
     }
     const {id}=await seed.act({type:'restore',ticket:job.ticket})
     worlds.push({id,job,revision,mode,point})
   }
   seed.close()
 }
 const marks=worlds.filter(w=>w.revision==='25.10').map(w=>marked(w.id))
 same(versions(path),marks)
 const off=await restart(t,path,'25.9')
 for(const mode of modes){
   const job=begin(mode),s=await off.act(job)
   await off.act(next(s,action))
   for(const call of off.h.calls.slice(-3))route(call,'25.9',mode)
   worlds.push({id:s.id,job,revision:'25.9',mode,point:'done'})
 }
 same(versions(path),marks)
 off.close()
 const on=await restart(t,path)
 for(const {id,job,revision,mode,point} of worlds.reverse()){
   const n=on.h.calls.length
   if(!mode)await assert.rejects(on.act({...job,worldMode:'explore'}),{status:409})
   const s=await on.act(job)
   assert.equal(s.id,id)
   const r=await on.act(next(s,action))
   same((await on.act(job)).turns,r.turns)
   same(kinds(on.h).slice(n),stages.slice(point==='done'?2:stages.indexOf(point)))
   for(const call of on.h.calls.slice(n))route(call,revision,mode)
 }
 same(versions(path),marks)
})

test('E4 首次接单写入版本和票据时分别中止，整个新局回滚',async t=>{
 const {act,h,path}=fixture(t,{group:'deepseek'}),job=begin('create')
 for(const table of ['world_guide_versions','requests']){
   write(path,d=>d.exec("CREATE TRIGGER stop_claim AFTER INSERT ON "+table+" BEGIN SELECT RAISE(ABORT,'stop'); END"))
   await assert.rejects(act(job),{status:503})
   for(const name of ['sessions','profiles','world_modes','world_guide_versions','requests','calls','dispatch'])
     assert.equal(read(path,d=>d.prepare('SELECT count(*) AS n FROM '+name).get().n),0,name)
   assert.equal(h.calls.length,0)
   write(path,d=>d.exec('DROP TRIGGER stop_claim'))
 }
 const s=await act(job)
 same(versions(path),[marked(s.id)])
 same(kinds(h),['director','open'])
 assert.equal(read(path,d=>d.prepare('PRAGMA user_version').get().user_version),24)
 assert.throws(()=>write(path,d=>d.exec("UPDATE world_guide_versions SET guide_version='25.9'")),/CHECK/)
})

test('E4 版本非法、读取失败和模式矛盾，原票和新续聊均禁止派发，修复后手动接续',async t=>{
 const {act,h,path}=fixture(t,{group:'deepseek'})
 const chat=next(await act(begin('create')),action),opening=first(idea),design=first(idea)
 h.open=stream('断。',{done:false})
 await assert.rejects(act(opening),{status:503})
 h.director=stream('断。',{done:false})
 await assert.rejects(act(design),{status:503})
 const snapshot=()=>read(path,d=>['sessions','requests','messages','dispatch','calls'].map(
   name=>d.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()))
 const before=snapshot()
 const sql=statement=>write(path,d=>d.exec(statement))
 sql('CREATE TABLE saved_modes AS SELECT * FROM world_modes')
 for(const [damage,repair] of [
   ["PRAGMA ignore_check_constraints=ON;UPDATE world_guide_versions SET guide_version='25.9'",
    "UPDATE world_guide_versions SET guide_version='25.10'"],
   ['ALTER TABLE world_guide_versions RENAME TO unavailable','ALTER TABLE unavailable RENAME TO world_guide_versions'],
   ['DELETE FROM world_modes','INSERT INTO world_modes SELECT * FROM saved_modes'],
   ["PRAGMA ignore_check_constraints=ON;UPDATE world_modes SET world_mode='invalid'",
    'DELETE FROM world_modes;INSERT INTO world_modes SELECT * FROM saved_modes']
 ]){
   sql(damage)
   await assert.rejects(act(chat,'other'),{status:409})
   for(const request of [chat,opening,design])await assert.rejects(act(request),{status:503})
   assert.equal(h.calls.length,5)
   same(snapshot(),before)
   sql(repair)
 }
 const responses=peer()
 h.open=responses.open
 h.director=responses.director
 for(const request of [chat,opening,design])await act(request)
 same(kinds(h).slice(5),['chat','open','director','open'])
 for(const call of h.calls.slice(5))route(call,'25.10',call.kind==='chat'?'create':'explore')
})

test('E4 两个连接并发接单、所有者隔离、跨标签重放和客户端伪造版本',async t=>{
 const f=fixture(t,{group:'deepseek'}),other=fixture(t,{path:f.path,group:'deepseek'})
 const owner='one',job=begin('create'),restore={type:'restore',ticket:job.ticket}
 const gate=Promise.withResolvers(),entered=Promise.withResolvers()
 f.h.director=async()=>{entered.resolve();await gate.promise;return privateC}
 const pending=f.act(job,owner)
 try{
   await Promise.race([entered.promise,pending])
   const view=await other.act(restore,owner)
   clean(view)
   same(versions(f.path),[marked(view.id)])
   assert.equal(view.pending.state,'busy')
   await assert.rejects(other.act(job,owner),{status:409})
   await assert.rejects(other.act({...job,worldMode:'explore'},owner),{status:409})
   await assert.rejects(other.act(restore,'two'),{status:409})
   assert.equal(other.h.calls.length,0)
 }finally{gate.resolve()}
 const s=await pending,chat=next(s,action)
 same((await other.act(job,owner)).turns,s.turns)
 await assert.rejects(other.act(chat,'two'),{status:409})
 for(const b of [begin('explore'),job,restore,chat,{type:'read',id:s.id},{type:'worlds'}]){
   for(const field of ['guideRevision','guide_version']){
     for(const value of ['25.9','25.10',null])await assert.rejects(other.act({...b,[field]:value},owner),{status:400})
   }
 }
 same(versions(f.path),[marked(s.id)])
 assert.equal(other.h.calls.length,0)
 const done=await other.act(chat,owner)
 same((await f.act(chat,owner)).turns,done.turns)
 same(kinds(f.h),['director','open'])
 same(kinds(other.h),['chat'])
 route(other.h.calls[0],'25.10','create')
 clean([s,done,await f.act(restore,owner)])
})

test('E5 新入口关闭后，默认探索走 V25.9，V25.10 的私有材料继续受保护',async t=>{
 const path=file(),{act,h}=await restart(t,path,'25.9')
 const job=first(idea),s=await act(job),chat=next(s,action)
 for(const fragment of [guides2510().open,guides2510().chat]){
   h.chat=fragment
   await assert.rejects(act(chat),{status:503})
   same(stored(path,s.id),s.turns)
   assert.equal(metrics(path).at(-1).protection,'instructions')
 }
 h.chat=peer().chat
 assert.equal((await act(chat)).rev,2)
 same(versions(path),[])
 same(kinds(h),['director','open','chat','chat','chat'])
 for(const call of h.calls)route(call,'25.9','explore')
})

test('E4 V24 独立库不建立模式表或引导版本表',async t=>{
 const path=file(),replies=peer()
 const lib=talkLibrary(path,true,async(_,m)=>replies[m.kind])
 t.after(lib.close)
 const s=await lib.act(first(idea))
 assert.equal((await lib.act(next(s,action))).rev,2)
 const tables=read(path,d=>d.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('world_guide_versions','world_modes')").all())
 same(tables,[])
})

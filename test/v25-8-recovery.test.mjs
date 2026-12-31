import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdirSync,mkdtempSync,copyFileSync,writeFileSync,readFileSync,symlinkSync,rmSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {cloudChat} from '../cloud-chat.mjs'
import {fingerprint} from '../talk-store.mjs'
import {fullMeta,fullMeta257,fullMeta258,guides258} from '../meta.mjs'
import {fixture,file,peer,first,next,stream,summary,metrics,read,fakeEnv,args,unsafe} from './v25-0-fixture.mjs'
import {same,kinds,wire,stored,memories,history,plain} from './v25-5-check.mjs'
import {instruction} from './v25-2-check.mjs'

const root=new URL('../',import.meta.url)
const files=['meta-v17.txt','meta-v25-7.txt','meta-v25-8.txt','guides-v25-8.json','guides-v25-9.json','guides-v25-10.json']
const body=name=>readFileSync(new URL('.data/'+name,root),'utf8')
// Fresh module graphs, separate caches, no source transcript in the parent.
async function isolated(t,{bad,invalid,rollback=false,local=false}={}){
 const dir=resolve(mkdtempSync('.build/v258-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 mkdirSync(dir+'/.data',{mode:0o700})
 const write=(name,content)=>writeFileSync(dir+'/.data/'+name,content,{mode:0o600})
 for(const name of local?files.slice(0,1):files){
   if(name!==bad)write(name,body(name))
   else if(invalid!=null)write(name,invalid)
 }
 for(const name of ['meta','talk','talk-context'])copyFileSync(new URL(name+'.mjs',root),dir+'/'+name+'.mjs')
 for(const name of ['engine','cloud-config','cloud-chat','cloud-cost','talk-store','talk-memory'])
   symlinkSync(new URL(name+'.mjs',root),dir+'/'+name+'.mjs')
 if(rollback){
   const path=dir+'/talk-context.mjs'
   const text=readFileSync(path,'utf8')
   assert.equal(text.split('const edition=258').length,2)
   if(rollback==='modes'){
     assert.equal(text.split('export const worldModes=edition===258').length,2)
     writeFileSync(path,text.replace('export const worldModes=edition===258','export const worldModes=false'))
   }else writeFileSync(path,text.replace('const edition=258','const edition=257'))
 }
 const {talkLibrary}=await import(pathToFileURL(dir+'/talk.mjs'))
 return {repair:()=>write(bad,body(bad)),talkLibrary}
}
function connect(t,talkLibrary,path,extra=[]){
 const h=peer(),cloud=cloudChat(args('deepseek',extra),fakeEnv(),h)
 const lib=talkLibrary(path,true,cloud.send,{cloud})
 t.after(lib.close)
 return {h,act:lib.act,worldModes:lib.worldModes}
}
test('V25.9 只关闭新入口，恢复两种在途票，保留三版保护及原版新局',async t=>{
 const seed=fixture(null,{group:'deepseek'})
 const pending={...first('雾港。'),worldMode:'create'},initial={...first('看潮。'),worldMode:'explore'}
 const done=await seed.begin('海岸。')
 seed.h.open=stream('中断。',{done:false})
 await assert.rejects(seed.act(pending),{status:503})
 seed.h.director=stream('中断。',{done:false})
 await assert.rejects(seed.act(initial),{status:503})
 seed.close()
 const path=file()
 copyFileSync(seed.path,path)
 const {talkLibrary}=await isolated(t,{rollback:'modes'})
 const {act,h,worldModes}=connect(t,talkLibrary,path)
 assert.equal(worldModes,false)
 assert.equal((await act({type:'restore',ticket:pending.ticket})).pending.worldMode,'create')
 await act(pending)
 instruction(wire(h),'open',h.director,false,'create')
 await act(initial)
 instruction(wire(h,1),'director',initial.brief)
 instruction(wire(h,2),'open',h.director)
 const fresh=first('山口。')
 await assert.rejects(act({...fresh,worldMode:'explore'}),{status:409})
 await act(fresh)
 instruction(wire(h,3),'director',fresh.brief,false,'legacy')
 instruction(wire(h,4),'open',h.director,false,'legacy')
 same(kinds(h),['open','director','open','director','open'])
 const job=next(done,'回头。')
 for(const leak of [fullMeta(),fullMeta257(),fullMeta258(),guides258().briefOpen,wire(h,1)[1].content]){
   h.chat=leak
   await assert.rejects(act(job),{status:503})
 }
 h.chat='海上起雾了。'
 assert.equal((await act(job)).rev,2)
 for(const b of [pending,initial,fresh,job])await act(b)
 assert.equal(h.calls.length,11)
})
test('E1 V24 无两个云端版本和引导文件仍独立工作',async t=>{
 const {talkLibrary}=await isolated(t,{local:true})
 const calls=[]
 const lib=talkLibrary(':memory:',true,async(messages,m)=>{
   calls.push(m.kind)
   if(m.kind==='director')assert.ok(messages[0].content===fullMeta())
   return {director:'小路。',open:'天刚亮。',chat:'有鸟声。'}[m.kind]
 })
 t.after(lib.close)
 await lib.act(next(await lib.act(first('清晨。')),'听听。'))
 same(calls,['director','open','chat'])
})
for(const bad of files)test('E1 '+bad+' 零派发、保持检查点和旧票、同进程修复后接续',async t=>{
 const original=body(bad)
 const variants=[undefined,original.slice(1),'\uFEFF'+original,original+'\n',original.replaceAll('\n','\r\n')]
 if(bad.endsWith('.json'))variants.pop()
 for(const invalid of variants){
   const path=file(),seed=fixture(null,{path,group:'deepseek'})
   const start=first('河湾。'),open=first('林间。'),fresh=first('出海。')
   seed.h.open='天晴。'.padEnd(19000,'风')
   const s=await seed.act(start),chat=next(s,'请看。')
   seed.h.open=stream('断流。',{done:false})
   await assert.rejects(seed.act(open),{status:503})
   seed.close()
   const {repair,talkLibrary}=await isolated(t,{bad,invalid})
   const {h,act}=connect(t,talkLibrary,path)
   const count=()=>read(path,d=>d.prepare('SELECT COUNT(*) AS n FROM dispatch').get().n)
   for(const b of [fresh,open,chat])await assert.rejects(act(b),e=>e.status===503&&!unsafe(e.message))
   same((await act(start)).turns,s.turns)
   same((await act({type:'restore',id:s.id})).turns,s.turns)
   same(memories(path,s.id),[])
   assert.equal(h.calls.length,0)
   assert.equal(count(),4)
   assert.ok(metrics(path).slice(-3).every(m=>!m.dispatched&&m.stage==='prepare'))
   repair()
   h.compress=summary('尚未出发。')
   for(const b of [fresh,open,chat])await act(b)
   same(kinds(h),['director','open','open','compress','chat'])
   instruction(wire(h,0),'director',fresh.brief)
   instruction(wire(h,2),'open',seed.h.director)
   history(wire(h),seed.h.director,s.turns,chat.action,plain(1,h.compress.summary))
   assert.equal(count(),9)
 }
 t.diagnostic(variants.length+' 个独立模块冷启动，每次故障零派发，修复后原三票共 5 次')
})

// Compare with the frozen V25.7 HTTP fingerprints, including both compact paths.
const old={
 director:'b6f485f3e8670325ba7dfa61ad3c48dca3e3e00827864f5b9652cae672219c6f',
 briefDirector:'8dbd504b2580d94a38d2b10292183f316c72fa02b8606c61f85676e149115090',
 host:'7a19787cad742657405a9c682d54ba7570914aa04e8f6ef817a96d6f16847914',
 open:'aa786d73dce28142c2e02d3236a977676915a50ed674e6a317f6c586ef305c0f',
 chat:'a0cfdd82bf308bd38f350e99cb5c1c0dfc31c43a03b771939c2a3c945d9dc04f',
 display:'79f8caec430cd7b5c00a83cfc3e4dfe53ea43951f568508b46361f9a47bb9ccc',
 briefOpen:'2aef8d419f4fa87f4a7326688061d08c4b89a233de12077b4bc434db02d7add3',
 briefDisplay:'e9bd51a4fe14cf93b3fc50eb58dba301709b5303a1f0c7efd89c447843430bc9',
 briefChat:'0ab4974b6d2bc6212a59b512683563c3f89e17bb4ff4aa747ff007c1cfbd4a0e',
 continued:'1068f5924b5fa86ccf456a97e0a591cd58413ab6c163a26b02fb8ae8b2ae6de2'
}
function restored(messages,stage,manual,short){
 const head=messages[0].content
 assert.ok(head.startsWith(manual+'\n\n'))
 const lines=head.slice(manual.length+2).split('\n')
 assert.equal(fingerprint(lines.shift()),old.host)
 if(stage==='chat'){
   assert.ok(lines.shift()===''&&fingerprint(lines.shift())===old.continued&&lines.shift()==='')
   if(short)return assert.equal(fingerprint(lines.join('\n')),old.briefChat)
 }
 assert.equal(fingerprint(lines.splice(short?-1:-2).join('\n')),short?old.briefDisplay:old.display)
 assert.equal(fingerprint(lines.join('\n')),short?old.briefOpen:old[stage])
}
for(const short of [false,true])test('E10 保护保留的回退，已有进度、待开场和新局 '+(short?'精简':'完整'),async t=>{
 const extra=short?['--max-director=20840','--max-open=23152','--max-chat=22932']:[]
 const seedExtra=short?['--max-director=14384','--max-open=23040',extra[2]]:[]
 const seed=fixture(null,{group:'deepseek',extra:seedExtra}),manual='  河岸。\r\n'
 seed.h.director=manual
 const start=first('渡口。'),job=first('等船。'),fresh=first('新岸。')
 const s=await seed.act(start),retry=next(s,'看船。')
 seed.h.open=stream('断流。',{done:false})
 await assert.rejects(seed.act(job),{status:503})
 seed.close()
 const path=file()
 copyFileSync(seed.path,path)
 const {talkLibrary}=await isolated(t,{rollback:true})
 const {h,act}=connect(t,talkLibrary,path,extra)
 same((await act(start)).turns,s.turns)
 assert.equal(h.calls.length,0)
 for(const leak of [fullMeta(),fullMeta257(),fullMeta258(),guides258().briefDirector,guides258().briefChat]){
   h.chat=leak
   await assert.rejects(act(retry),{status:503})
   same(stored(path,s.id),s.turns)
 }
 h.chat='看见船帆。'
 const result=await act(retry)
 restored(wire(h),'chat',manual,short)
 same(result.turns.slice(0,1),s.turns)
 await act(job)
 restored(wire(h),'open',manual,short)
 assert.ok(wire(h)[1].content===job.brief)
 same(kinds(h),[...Array(6).fill('chat'),'open'])
 await act(fresh)
 const [system,user]=wire(h,-2)
 assert.ok(system.content===fullMeta257()&&user.content.endsWith('\n'+fresh.brief))
 assert.equal(fingerprint(user.content.slice(0,-1-fresh.brief.length)),short?old.briefDirector:old.director)
 restored(wire(h),'open',h.director,short)
 for(const b of [start,retry,job,fresh])await act(b)
 assert.equal(h.calls.length,9)
 same(stored(seed.path,s.id),s.turns)
 assert.ok(!unsafe(JSON.stringify(metrics(path))))
})

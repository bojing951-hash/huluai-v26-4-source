// Only synthetic worlds and injected transport. Never include messages in failures.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {profile,estimate} from '../cloud-config.mjs'
import {budget,cloudGuide,design,opening,continuation} from '../talk-context.mjs'
import {fingerprint} from '../talk-store.mjs'
import {digests} from './v25-8-fingerprints.mjs'
import {fixture,peer,first,next,read,summary} from './v25-0-fixture.mjs'
import {same,wire,kinds,stored,memories,meter} from './v25-5-check.mjs'

// Independent inputs for the reference assembly. K comes from the unmarked
// route, authenticated against the historical fingerprint before any comparison.
function approved(name,sha){
 const raw=readFileSync(new URL('../.data/'+name,import.meta.url))
 assert.equal(fingerprint(raw),sha,name)
 return raw.toString()
}
const b=approved('meta-v17.txt','ef37b0eb036248f6e9a54e190c02aa3201c4cc6016d78b9390b280192a2b5625')
const h=JSON.parse(approved('guides-v25-8.json','b5cdd5163cca34c0db267a758f874935c1ed430af4390d922056fbb9a48eb2ae'))
const old=JSON.parse(approved('guides-v25-9.json','43fe97fde24db552625c5254133febeb0cbc6214c14ed48a49801839c78a385c'))
const g=JSON.parse(approved('guides-v25-10.json','70ebf330523c126520d8c6caef93f8c80032b51166c96760b3b2a225d12f5820'))
const stages=['director','open','chat']
const standard=profile('deepseek').budget,window=budget(estimate,standard)
const empty={history:()=>[],memory:()=>null}
const legacy=await continuation({guide:cloudGuide,manual:'C',input:'D'},empty,window)
const k=legacy[0].content.split('\n\n')[2]
assert.equal(fingerprint(k),digests.continued)

const user=content=>({role:'user',content}),system=content=>({role:'system',content})
function expected(mode,{input,manual,reply,action},mask,prior=false){
 const start=prior?old:g,chat=prior?h:g
 const key=mask&1?(mode==='create'?'briefCreateDirector':'briefExploreDirector'):mode+'Director'
 const intro=mask&2?start.briefOpen:start.open+'\n'+h.display
 const tail=mask&4?chat.briefChat:chat.chat+'\n'+h.display
 const host=manual+'\n\n'+h.host
 return [
   [system(b),user(start[key]+'\n'+input)],
   [system(host+'\n'+start[mode+'Start']+'\n'+intro),user(input)],
   [system(host+'\n\n'+k+'\n\n'+tail),user(input),{role:'assistant',content:reply},user(action)]
 ]
}
const matrix={
 input:'  {{A}} 🐚\r\n起点："海岸"。\n  ',
 manual:' \n{{C}}\r\n潮水已退。  ',
 reply:'  近岸。\r\n听见水声。  ',
 action:'  {{D}} 🌊\r\n谁在岸上？\\先看看。\n  '
}
const lighthouse={
 input:'全部随机。',
 manual:'  灯塔西侧有通往鱼市的小径，库房只凭值班员签字才能进。\r\n秘密代号：霜灯。\n  ',
 reply:'  海风微凉。\r\n### 小径\r\n往西是鱼市。\r\n### 钥匙\r\n钥匙在值班员手中。\r\n---\r\n天亮了。  ',
 action:'  我在哪里？\n'
}
const ds='deepseek-flash',q37='qwen3.7-flash',q38='qwen3.8-flash'
const models={deepseek:[ds,ds,ds],A:[q38,q37,q37],B:[q38,q38,q38],qwen37:[q37,q37,q37]}
const modes=['explore','create']
const overrides=caps=>Object.entries(caps).map(([kind,n])=>'--max-'+kind+'='+(23552-n))
function setup(t,sample,group='deepseek',caps={}){
 const h=peer(),inspect=h.inspectBody,hashes=[]
 h.inspectBody=(kind,raw)=>{hashes.push(fingerprint(raw));inspect(kind,raw)}
 h.director=sample.manual
 h.open=sample.reply
 const f=fixture(t,{group,h,extra:overrides(caps)})
 return {...f,hashes,begin:worldMode=>f.act({...first(sample.input),worldMode})}
}
function saved(path,manual){
 const row=read(path,db=>db.prepare('SELECT manual,checksum FROM sessions').get())
 assert.ok(row.manual===manual&&row.checksum===(manual===null?null:fingerprint(manual)))
}
for(const group of Object.keys(models))for(const mode of modes)test('E2 '+group+' '+mode+' 三阶段独立选档八组',async t=>{
 const compact=await Promise.all(expected(mode,matrix,7).map(window.size))
 for(let mask=0;mask<8;mask++){
   const caps={}
   for(const [i,stage] of stages.entries())if(mask&(1<<i))caps[stage]=compact[i]
   const f=setup(t,matrix,group,caps)
   const start=await f.begin(mode)
   saved(f.path,matrix.manual)
   const done=await f.send(start,matrix.action)
   same(kinds(f.h),stages)
   const messages=expected(mode,matrix,mask)
   for(const [i,kind] of stages.entries()){
     const params=group==='deepseek'?{thinking:{type:'disabled'}}:{enable_thinking:false}
     const body={...params,model:models[group][i],messages:messages[i],stream:true,stream_options:{include_usage:true},
       max_tokens:caps[kind]?23552-caps[kind]:[8192,5120,5120][i]}
     const label=[group,mode,mask,kind].join(' ')
     same(f.h.calls[i].body,body,label)
     assert.equal(f.hashes[i],fingerprint(JSON.stringify(body)),label)
   }
   same(stored(f.path,start.id),done.turns)
   same(done.turns,[{turn:1,player:matrix.input,reply:matrix.reply},{turn:2,player:matrix.action,reply:f.h.chat}])
   same(meter(f.path,f.h.calls).map(m=>[m.status,m.apiFeeCny]),stages.map(()=>['ok',null]))
   f.close()
 }
})

// Section 4.3. Exercise the optional, unmarked signatures for V25.9, and
// require actual dispatched V25.10 messages at the same history and tier.
const cases={
 explore:{before:[[9453,9151],[1005,409],[725,486]],after:[[9879,9146],[1119,400],[779,486]],
   oldMax:[[5912,6214],[17466,18062]],max:[[5486,6219],[17352,18071]],increase:540},
 create:{before:[[9441,9142],[1013,417],[725,486]],after:[[9795,9136],[1117,398],[779,486]],
   oldMax:[[5924,6223],[17458,18054]],max:[[5570,6229],[17354,18073]],increase:458}
}
for(const mode of modes){
 const {before,after,oldMax,max,increase}=cases[mode]
 test('E3 '+mode+' 灯塔两档、三阶段与同档位估算差值',async t=>{
   same(stages.map(window.limit),[15360,18432,18432])
   assert.equal(estimate(b),9009)
   const {input,manual,reply,action}=lighthouse
   for(const tier of [0,1]){
     const limits=before.map(row=>row[tier])
     const opts=profile('deepseek',{outputs:Object.fromEntries(stages.map((v,i)=>[v,23552-limits[i]]))})
     const m=budget(estimate,opts.budget),guide=cloudGuide
     const baseline=[
       await design(input,guide,m,mode),
       await opening({input,manual,guide,worldMode:mode},m),
       await continuation({input:action,manual,guide},{...empty,history:()=>[{turn:1,player:input,reply}]},m)
     ]
     same(baseline,expected(mode,lighthouse,tier*7,true))
     const previous=await Promise.all(baseline.map(m.size))
     same(previous,limits)
     const caps=Object.fromEntries(stages.map((v,i)=>[v,after[i][tier]]))
     const f=setup(t,lighthouse,'deepseek',caps)
     await f.send(await f.begin(mode),action)
     same(kinds(f.h),stages)
     same(f.h.calls.map(c=>c.body.messages),expected(mode,lighthouse,tier*7))
     const actual=meter(f.path,f.h.calls).map(m=>m.inputEstimate)
     same(actual,after.map(row=>row[tier]))
     if(!tier)assert.equal(actual[0]+actual[1]-previous[0]-previous[1],increase)
     assert.equal(actual[2]-previous[2],tier?0:54)
     for(const [i,value] of [input,manual].entries()){
       const available=window.limit(stages[i])+estimate(value)
       assert.equal(available-previous[i],oldMax[i][tier])
       assert.equal(available-actual[i],max[i][tier])
     }
     t.diagnostic(JSON.stringify({mode,tier,previous,actual,max:max.map(row=>row[tier])}))
   }
 })
 for(const [i,[full,short]] of max.entries())test('E3 '+mode+' '+stages[i]+' 默认预算下两档极限和超限',async t=>{
   for(const prefix of ['','A world of islands.\n🌊 漂流\r\n']){
     for(const n of [full,full+1,short,short+1]){
       const value=prefix+'海'.repeat(n-estimate(prefix))
       const sample={...lighthouse,[i?'manual':'input']:value}
       const f=setup(t,sample)
       if(n>short){
         await assert.rejects(f.begin(mode),{status:413})
         same(kinds(f.h),stages.slice(0,i))
         const r=await f.restore()
         assert.ok(!r.rev&&r.pending.input===sample.input&&r.pending.worldMode===mode&&r.pending.state==='failed')
         saved(f.path,i?sample.manual:null)
         same(meter(f.path,f.h.calls).map(m=>[m.kind,m.dispatched,m.status,m.error]),
           [...(i?[['director',true,'ok',undefined]]:[]),[stages[i],false,'failed','capacity']])
       }else{
         await f.begin(mode)
         same(kinds(f.h),['director','open'])
         same(f.h.calls.map(c=>c.body.messages),expected(mode,sample,n>full?1<<i:0).slice(0,2))
         saved(f.path,sample.manual)
         const log=meter(f.path,f.h.calls)
         assert.equal(log[i].inputEstimate,window.limit(stages[i])+n-(n>full?short:full))
       }
       f.close()
     }
   }
 })
 for(const [i,kind] of stages.entries())test('E3 '+mode+' '+kind+' 独立输入窗口恰好与少一单位',async t=>{
   const [full,short]=after[i]
   for(const cap of [full,full-1,short,short-1]){
     const f=setup(t,lighthouse,'deepseek',{[kind]:cap})
     if(cap>=short){
       await f.send(await f.begin(mode),lighthouse.action)
       same(kinds(f.h),stages)
       same(f.h.calls.map(c=>c.body.messages),expected(mode,lighthouse,cap===full?0:1<<i))
       const log=meter(f.path,f.h.calls)
       assert.equal(log[i].inputEstimate,cap===full?full:short)
     }else if(kind!=='chat'){
       await assert.rejects(f.begin(mode),{status:413})
       same(kinds(f.h),stages.slice(0,i))
       const log=meter(f.path,f.h.calls)
       assert.ok(log[i].kind===kind&&!log[i].dispatched&&log[i].error==='capacity')
       saved(f.path,i?lighthouse.manual:null)
     }else{
       // The latest pair puts the compact history one unit over. The
       // unchanged summarizer tries once, but this draft cannot free space.
       const start=await f.begin(mode)
       f.h.compress=summary('摘要'.repeat(80))
       await assert.rejects(f.send(start,lighthouse.action),{status:503})
       same(kinds(f.h),['director','open','compress'])
       same(JSON.parse(wire(f.h)[1].content).turns,start.turns)
       const m=meter(f.path,f.h.calls)[2]
       assert.ok(m.before===short&&m.dispatched&&m.status==='failed'&&m.error==='capacity')
       same(memories(f.path,start.id),[])
       const r=await f.restore(start.id)
       same(r.turns,start.turns)
       assert.ok(r.pending.input===lighthouse.action&&r.pending.state==='failed')
     }
     f.close()
   }
 })
}

test('E3 续聊固定内容两档极限，连本轮原话也放不下时 413、整理和续聊均零派发',async t=>{
 const mode='create',guide=cloudGuide,guideRevision='25.10'
 const {manual,action:input}=lighthouse
 const fixed=[0,4].map(mask=>expected(mode,lighthouse,mask)[2].filter((_,i)=>i===0||i===3))
 const [full,short]=await Promise.all(fixed.map(window.size))
 for(const cap of [full,full-1,short,short-1]){
   const m=budget(estimate,profile('deepseek',{outputs:{chat:23552-cap}}).budget)
   const send=()=>continuation({guide,guideRevision,manual,input},empty,m)
   if(cap>=short)same(await send(),fixed[cap===full?0:1])
   else{
     await assert.rejects(send(),{status:413})
     const f=setup(t,lighthouse,'deepseek',{chat:cap})
     const start=await f.begin(mode),job=next(start,input)
     await assert.rejects(f.act(job),{status:413})
     same(kinds(f.h),['director','open'])
     same(meter(f.path,f.h.calls).map(m=>[m.kind,m.dispatched,m.status]),
       [['director',true,'ok'],['open',true,'ok'],['chat',false,'failed']])
     const r=await f.restore(start.id)
     same(r.pending,{ticket:job.ticket,state:'failed',input})
     same(r.turns,start.turns)
     saved(f.path,manual)
   }
 }
 t.diagnostic(JSON.stringify({full,short}))
})

test('E3 仅因历史超一单位，整理成功后重选完整版并保留原话',async t=>{
 const mode='explore',sample={...lighthouse,reply:lighthouse.reply.padEnd(900,'风')}
 const cap=await window.size(expected(mode,sample,4)[2])-1
 const f=setup(t,sample,'deepseek',{chat:cap})
 f.h.compress=summary('天亮了。')
 const start=await f.begin(mode),done=await f.send(start,sample.action)
 same(kinds(f.h),['director','open','compress','chat'])
 same(JSON.parse(wire(f.h,2)[1].content).turns,start.turns)
 const [,,compress,chat]=meter(f.path,f.h.calls)
 assert.ok(compress.before===cap+1&&compress.after===chat.inputEstimate&&compress.after<=cap)
 same(memories(f.path,start.id).map(r=>r.cutoff),[1])
 assert.ok(wire(f.h)[0].content.startsWith(expected(mode,sample,0)[2][0].content+'\n\n'))
 same(wire(f.h).slice(1),[user(sample.action)])
 same(stored(f.path,start.id),done.turns)
})

// Verify the final JSON received by controlled transport. Do not print requests.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {profile,estimate} from '../cloud-config.mjs'
import {fullMeta,guides259,guides258,guides2510} from '../meta.mjs'
import {fingerprint} from '../talk-store.mjs'
import {fixture,first,read,metrics,summary,service,unsafe} from './v25-0-fixture.mjs'
import {same,wire,meter,kinds,history,stored} from './v25-5-check.mjs'
import {instruction} from './v25-2-check.mjs'

const bytes=name=>readFileSync(new URL('../.data/'+name,import.meta.url))
const raw=bytes('guides-v25-9.json'),legacy=JSON.parse(raw),g=guides2510(),h=guides258()
const b=bytes('meta-v17.txt')
test('E1 根文件字节、八段顺序、读取器及第一版 B',()=>{
 assert.equal(raw.length,6291)
 assert.equal(fingerprint(raw),'43fe97fde24db552625c5254133febeb0cbc6214c14ed48a49801839c78a385c')
 same(Object.keys(legacy),['exploreDirector','briefExploreDirector','createDirector','briefCreateDirector','exploreStart','createStart','open','briefOpen'])
 assert.ok(Object.isFrozen(guides259())&&Buffer.from(JSON.stringify(guides259())).equals(raw))
 assert.ok(b.equals(Buffer.from(fullMeta()))&&b.length===23529)
 assert.equal(fingerprint(b),'ef37b0eb036248f6e9a54e190c02aa3201c4cc6016d78b9390b280192a2b5625')
})
const modes=['explore','create'],groups=['deepseek','A','B','qwen37']
const a='  {{A}}\r\n起点：海岸。 🐚  ',c=' \n{{C}}\r\n潮水已退。  ',d='  {{D}}\n谁在岸上？  '
for(const group of groups)for(const worldMode of modes)test('E3 '+group+' '+worldMode+' 各阶段独立选档 8 组',async t=>{
 const p=profile(group),stages=['director','open','chat']
 for(let mask=0;mask<8;mask++){
   const limits=[9220,540,660]
   const outputs=stages.map((k,i)=>mask&(1<<i)?23552-limits[i]:p.budget.outputs[k])
   const f=fixture(t,{group,extra:stages.map((k,i)=>'--max-'+k+'='+outputs[i])})
   f.h.director=c
   f.h.open='听见水声。'
   const start=await f.act({...first(a),worldMode})
   const done=await f.send(start,d)
   same(kinds(f.h),stages)
   const prefix=worldMode==='create'?(mask&1?g.briefCreateDirector:g.createDirector):(mask&1?g.briefExploreDirector:g.exploreDirector)
   const stage=g[worldMode+'Start']+'\n'+(mask&2?g.briefOpen:g.open+'\n'+h.display)
   same(wire(f.h,0),[{role:'system',content:b.toString()},{role:'user',content:prefix+'\n'+a}])
   same(wire(f.h,1),[{role:'system',content:c+'\n\n'+h.host+'\n'+stage},{role:'user',content:a}])
   history(wire(f.h),c,start.turns,d,null,!!(mask&4))
   assert.ok(!Object.values(legacy).some(x=>wire(f.h).some(m=>m.content.includes(x))))
   same(stored(f.path,start.id),done.turns)
   for(const [i,{body,kind}] of f.h.calls.entries()){
     const options=group==='deepseek'?{thinking:{type:'disabled'}}:{enable_thinking:false}
     same(body,{...options,model:p.models[kind],messages:body.messages,stream:true,stream_options:{include_usage:true},max_tokens:outputs[i]})
   }
   meter(f.path,f.h.calls)
 }
})
const idea='全部随机。',manual='  灯塔西侧有通往鱼市的小径，库房只凭值班员签字才能进。\r\n秘密代号：霜灯。\n  '
for(const [worldMode,sizes,maxA,maxC] of [
 ['explore',[[9879,9146],[1119,400]],[5486,6219],[17352,18071]],
 ['create',[[9795,9136],[1117,398]],[5570,6229],[17354,18073]]
]){
 test('E4 '+worldMode+' 灯塔样本与长输入两档临界',async t=>{
   for(const short of [0,1]){
     const extra=['director','open'].map((k,i)=>'--max-'+k+'='+(23552-sizes[i][short]))
     const f=fixture(t,{extra})
     f.h.director=manual
     await f.act({...first(idea),worldMode})
     same(meter(f.path,f.h.calls).map(m=>m.inputEstimate),sizes.map(row=>row[short]))
     instruction(wire(f.h,0),'director',idea,!!short,worldMode)
     instruction(wire(f.h,1),'open',manual,!!short,worldMode)
   }
   const royal=fixture(t)
   await royal.act({...first('我想进入一个玄幻背景的皇朝世界，然后作为一个皇子，幼年的皇子。'),worldMode})
   assert.equal(meter(royal.path,royal.h.calls)[0].inputEstimate,worldMode==='create'?9821:9905)
   for(const [i,[full,short]] of [maxA,maxC].entries()){
     for(const prefix of ['','A world of islands.\n🌊 漂流\r\n']){
       for(const n of [full,full+1,short,short+1]){
         const value=prefix+'海'.repeat(n-estimate(prefix))
         const input=i?idea:value,rule=i?value:manual
         const f=fixture(t,{group:'deepseek'})
         f.h.director=rule
         const job={...first(input),worldMode}
         if(n>short){
           await assert.rejects(f.act(job),{status:413})
           same(kinds(f.h),i?['director']:[])
           const state=await f.restore()
           same(state.pending,{ticket:job.ticket,state:'failed',input,worldMode})
           const row=read(f.path,db=>db.prepare('SELECT manual FROM sessions').get())
           assert.ok(row.manual===(i?rule:null))
           assert.equal(metrics(f.path).filter(x=>x.dispatched).length,i)
         }else{
           await f.act(job)
           same(kinds(f.h),['director','open'])
           instruction(wire(f.h,0),'director',input,!i&&n>full,worldMode)
           instruction(wire(f.h,1),'open',rule,!!i&&n>full,worldMode)
           assert.ok(wire(f.h,1)[1].content===input)
           const log=meter(f.path,f.h.calls)
           assert.equal(log[i].inputEstimate,(i?18432:15360)+n-(n>full?short:full))
         }
       }
     }
   }
   t.diagnostic('完整/精简 '+JSON.stringify({sizes,maxA,maxC}))
 })
 test('E9 '+worldMode+' 允许纯叙事、无概览、生活对话、差样本和自创解法',async t=>{
   const f=fixture(t)
   for(const text of ['门开着。','“坐吧。”','### 院落\n你听见鸟叫。','你好，我来帮你。','没有路。我把木桶倒扣在泥里，踩上去看了看。']){
     f.h.director='静'
     f.h.open=text
     const s=await f.act({...first('不必安排任务。'),worldMode})
     assert.ok(s.turns[0].reply===text)
     same((await f.restore(s.id)).turns,s.turns)
   }
   same(kinds(f.h),Array(5).fill(['director','open']).flat())
 })
}
for(const stream of [false,true])test('E8 新旧开场边界和私有片段，公开概览仍能保存 '+(stream?'流式':'JSON'),async t=>{
 const {h:peer,path,post,close,url}=await service({group:'deepseek'})
 t.after(close)
 const headers=stream?{}:{Accept:'application/json'}
 await post({type:'restore'})
 for(const file of ['.data/guides-v25-9.json','V25_9_PLAN.md','.data/guides-v25-10.json','V25_10_PLAN.md'])assert.equal((await fetch(url+file)).status,404)
 for(const mode of modes){
   const job={...first('想在港口生活。'),worldMode:mode}
   peer.director='秘密代号：孤帆。'
   for(const g of [legacy,guides2510()])for(const text of [g[mode+'Director'].slice(16,90),g[mode+'Start'],g.open.slice(20,100),
     g.briefOpen.slice(15,90),g[mode+'Start'].slice(-20)+'\n'+g.open.slice(0,23),h.open.slice(5,85),'孤帆']){
     peer.open=text
     const r=await post(job,headers)
     assert.equal(r.http,stream?200:503)
     assert.equal(r.status,503)
     const s=await post({type:'restore',ticket:job.ticket})
     assert.equal(s.data.rev,0)
     assert.ok(!unsafe(r.raw+s.raw)&&!(r.raw+s.raw).includes(text.slice(0,12)))
   }
   peer.open='这里的渡船只在退潮时开。你是值班员，可以决定何时放下跳板。'.padEnd(19000,'风')
   const s=(await post(job,headers)).data
   assert.ok(s.turns[0].reply===peer.open)
   peer.compress=summary('私有目标：青崖。')
   peer.chat='青崖'
   const next={type:'chat',id:s.id,rev:1,ticket:'chat-'+mode,action:d}
   const failed=await post(next,headers)
   assert.ok(failed.status===503&&!failed.raw.includes('青崖'))
   peer.chat='天黑以前还会退一次潮。'
   assert.equal((await post(next,headers)).data.rev,2)
 }
 assert.ok(!unsafe(JSON.stringify(metrics(path))))
})

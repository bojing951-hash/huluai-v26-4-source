// E7. A fragment presented in the other stage and revision must still
// be protected. Diagnostics identify the junction, never the source text.
import test from 'node:test'
import assert from 'node:assert/strict'
import {cloudChat} from '../cloud-chat.mjs'
import {profile,estimate} from '../cloud-config.mjs'
import {budget,cloudGuide,continuation} from '../talk-context.mjs'
import {guides258,guides259,guides2510} from '../meta.mjs'
import {fingerprint,talkStore} from '../talk-store.mjs'
import {report} from '../v25-report.mjs'
import {digests} from './v25-8-fingerprints.mjs'
import {args,fakeEnv,first,next,read,metrics,service,unsafe} from './v25-0-fixture.mjs'
import {same,wire,kinds,stored,meter} from './v25-5-check.mjs'

const base=guides258(),latest=guides2510(),prior={...guides259(),chat:base.chat,briefChat:base.briefChat}
const legacy=await continuation({guide:cloudGuide,manual:'C',input:'D'},
 {history:()=>[],memory:()=>null},budget(estimate,profile('deepseek').budget))
const k=legacy[0].content.split('\n\n')[2]
assert.equal(fingerprint(k),digests.continued)
const flat=v=>v.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{Cf}]/gu,'')
const singles=[...Object.values(base),...Object.values(prior),...Object.values(latest),k].map(flat)
function probes(g){
 const cases={open:[],chat:[]}
 // Only 32 normalized characters in total. Neither side alone reaches
 // the continuous-copy threshold. The two create leads share a prefix.
 function join(stage,label,left,right,n=16){
   const text=flat(left).slice(-n)+(left===k?'\n\n':'\n')+flat(right).slice(0,32-n)
   assert.ok(flat(text).length===32&&!singles.some(s=>s.includes(flat(text))),label)
   cases[stage].push({label,text})
 }
 for(const mode of ['explore','create']){
   const start=g[mode+'Start']
   join('chat','host/'+mode,base.host,start,10)
   for(const name of ['open','briefOpen'])join('chat',mode+'/'+name,start,g[name])
 }
 join('chat','open/display',g.open,base.display)
 for(const name of ['chat','briefChat'])join('open','K/'+name,k,g[name])
 join('open','chat/display',g.chat,base.display)
 // A strictly interior excerpt of every individual block. Exclude any
 // sequence also present in the opposite revision.
 const other=Object.values(g===latest?prior:latest).map(flat)
 for(const [label,value] of Object.entries(g)){
   const source=flat(value)
   let text
   for(let i=4;i<=source.length-36;i++){
     const part=source.slice(i,i+32)
     if(!other.some(s=>s.includes(part))){text=part;break}
   }
   assert.ok(text,label)
   cases[/start|open/i.test(label)?'chat':'open'].push({label,text})
 }
 return cases
}
const oldLeaks=probes(prior),newLeaks=probes(latest)
const leaks=[...Object.values(oldLeaks).flat(),...Object.values(newLeaks).flat()]
assert.equal(new Set(leaks.map(p=>flat(p.text))).size,40)

// Issue an unmarked, mode-bearing receipt to the same synthetic browser.
// Do not mutate an admitted world's version or create fictitious calls.
function unmarked(path,id,job){
 const owner=read(path,d=>d.prepare('SELECT owner FROM sessions WHERE world=?').get(id).owner)
 const cloud=cloudChat(args('deepseek'),fakeEnv(),{request:async()=>{throw Error('seed')}})
 const store=talkStore(path,cloud,true,undefined)
 try{
   const s=store.claim(owner,job,job.brief)
   store.release(s)
   assert.equal(s.guideRevision,undefined)
 }finally{store.close()}
}
const publicReplies=[
 '  ### 个人面板\r\n檐下的木牌只记落雨声。\r\n### 个人面板\r\n另一块挂在门背后，空着。  ',
 '倒着念自己的影子，会把昨天借走的一小截黄昏还给院子。\n我把剩下的黄昏缝进袖口。',
 '哦。'
]
for(const stream of [false,true])test('E7 '+(stream?'NDJSON':'JSON')+' 新旧世界互验十处接缝和十段摘录，合法原文直存',async t=>{
 const {post,h,path,close}=await service({group:'deepseek'})
 t.after(close)
 const headers={Accept:stream?'application/x-ndjson':'application/json'}
 await post({type:'restore'})
 let firstWorld
 for(const [mode,g,samples] of [['explore',latest,oldLeaks],['create',prior,newLeaks]]){
   const begin={...first('听听檐下有什么。'),worldMode:mode}
   if(g===prior)unmarked(path,firstWorld,begin)
   let state
   for(const [kind,cases] of Object.entries(samples)){
     const job=state?next(state,'我试试自己的办法。'):begin
     for(const [i,{label,text}] of cases.entries()){
       const n=h.calls.length
       h[kind]='风吹过。\n'+text+'\n钟响了。'
       const denied=await post(job,headers)
       assert.equal(denied.http,stream?200:503,label)
       assert.equal(denied.status,503,label)
       assert.ok(denied.frames.at(-1).error&&!denied.frames.some(f=>f.result),label)
       same(kinds(h).slice(n),!state&&!i?['director','open']:[kind],label)
       const active=wire(h)
       assert.ok(!active.some(m=>flat(m.content).includes(flat(text))),label)
       const suffix=kind==='open'?g[mode+'Start']+'\n'+g.open:g.chat
       assert.ok(active[0].content.endsWith(suffix+'\n'+base.display),label)
       const restore=await post({type:'restore',ticket:job.ticket})
       const r=restore.data
       assert.ok(r.rev===(state?.rev??0)&&r.pending.state==='failed'&&r.pending.input===(job.action??job.brief),label)
       same(r.turns,state?.turns??[],label)
       same(stored(path,r.id),r.turns,label)
       const log=metrics(path),m=log.at(-1)
       assert.ok(m.dispatched&&m.error==='private'&&m.protection==='instructions'&&m.status==='failed',label)
       const list=await post({type:'worlds'})
       const external=[denied.frames,restore.frames,list.frames,log,report(path)]
       const visible=JSON.stringify(external)
       assert.ok(!unsafe(visible)&&!visible.includes('guideRevision')&&!visible.includes('guide_version'),label)
       for(const part of text.split(/\n+/))assert.ok(!flat(visible).includes(part),label)
     }
     const n=h.calls.length
     h[kind]=publicReplies[state?1:0]
     state=(await post(job,headers)).data
     firstWorld??=state.id
     assert.ok(state.turns.at(-1).reply===h[kind])
     same((await post(job,headers)).data.turns,state.turns)
     same(kinds(h).slice(n),[kind])
   }
   h.chat=publicReplies[2]
   const end=(await post(next(state,'然后呢？'),headers)).data
   same(end.turns.map(r=>r.reply),publicReplies)
   same((await post({type:'restore',id:end.id})).data.turns,end.turns)
   same(stored(path,end.id),end.turns)
 }
 const log=meter(path,h.calls)
 assert.equal(log.filter(m=>m.status==='failed').length,40)
 assert.equal(log.length,48)
 assert.equal(report(path).reserved,48)
 t.diagnostic('两版共 20 个拼接片段、20 个独立片段被拒绝，6 条合法回复按原文保存')
})

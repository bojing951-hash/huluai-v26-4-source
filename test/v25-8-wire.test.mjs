import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fingerprint} from '../talk-store.mjs'
import {fullMeta,fullMeta257,fullMeta258,guides258,guides2510} from '../meta.mjs'
import {protectedGuides} from '../talk-context.mjs'
import {profile} from '../cloud-config.mjs'
import {report} from '../v25-report.mjs'
import {first,next,fixture,service,metrics,unsafe,summary} from './v25-0-fixture.mjs'
import {instruction} from './v25-2-check.mjs'
import {history,same,wire,stored,kinds,meter} from './v25-5-check.mjs'

const g=guides258()
const idea='  {{A}}\r\n只说一句。  '
const c=' \n{{C}}\r\n旧档。内部交接（引文）\n  '
const question='  {{D}} {{F_JSON}}\r\n先不办。  '
test('第一版 B 全文与默认设计容量，完整、精简各自的最后一格和超限',async t=>{
 const raw=readFileSync(new URL('../.data/meta-v17.txt',import.meta.url))
 assert.equal(fingerprint(raw),'ef37b0eb036248f6e9a54e190c02aa3201c4cc6016d78b9390b280192a2b5625')
 for(const n of [5486,5487,6219,6220]){
   const a=fixture(t,{group:'deepseek'}),input='海'.repeat(n)
   if(n===6220){
     await assert.rejects(a.begin(input),{status:413})
     same(kinds(a.h),[])
     const saved=await a.restore()
     assert.ok(saved.rev===0&&saved.pending.input===input)
     assert.ok(metrics(a.path).every(m=>!m.dispatched))
     continue
   }
   const s=await a.begin(input)
   await a.send(s,question)
   same(kinds(a.h),['director','open','chat'])
   const messages=wire(a.h,0),b=messages[0].content
   assert.ok(raw.equals(Buffer.from(b)))
   same(Array.from(b.matchAll(/^(\d\d)｜/gm),m=>Number(m[1])),Array.from({length:19},(_,i)=>i+1))
   instruction(messages,'director',input,n>5486)
   instruction(wire(a.h,1),'open',a.h.director)
   history(wire(a.h),a.h.director,s.turns,question)
   const [firstCall]=meter(a.path,a.h.calls)
   assert.equal(firstCall.inputEstimate,n+(n>5486?9141:9874))
   assert.equal(firstCall.config.max_tokens,8192)
 }
})
for(const group of ['deepseek','A','B','qwen37'])test('E3 '+group+' 三阶段八种长短组合、原话边界与参数',async t=>{
 for(let mask=0;mask<8;mask++){
   const caps=[14369,23040,22932]
   const stages=['director','open','chat']
   const extra=stages.flatMap((stage,i)=>mask&(1<<i)?['--max-'+stage+'='+caps[i]]:[])
   const a=fixture(t,{group,extra}),{h}=a
   h.director=c
   h.open='岸边。'
   const s=await a.begin(idea)
   await a.send(s,question)
   same(kinds(h),stages)
   instruction(wire(h,0),'director',idea,!!(mask&1))
   instruction(wire(h,1),'open',c,!!(mask&2))
   same(wire(h,1).slice(1),[{role:'user',content:idea}])
   history(wire(h),c,s.turns,question,null,!!(mask&4))
   assert.ok(wire(h,1)[0].content===c+'\n\n'+g.host+'\n'+guides2510().exploreStart+'\n'+(mask&2?guides2510().briefOpen:guides2510().open+'\n'+g.display))
   const p=profile(group)
   for(const [i,{kind,body}] of h.calls.entries()){
     const options=group==='deepseek'?{thinking:{type:'disabled'}}:{enable_thinking:false}
     same(body,{...options,model:p.models[kind],messages:body.messages,stream:true,stream_options:{include_usage:true},
       max_tokens:mask&(1<<i)?caps[i]:p.budget.outputs[kind]},group+' 参数 '+kind)
   }
   meter(a.path,h.calls)
 }
})

function fragments(text){
 const pair=text.split(/[\n。；;！？]/).filter(x=>/^[\p{Script=Han}]{10,16}$/u.test(x)).slice(0,2)
 assert.equal(pair.length,2)
 return pair.join('。另见。')
}
for(const stream of [true,false])test('E8 '+(stream?'NDJSON':'JSON')+' 拒绝私有片段后保留输入、历史、计量与合法引文',async t=>{
 const {post,h,path,close}=await service({group:'deepseek'})
 t.after(close)
 const headers=stream?{}:{Accept:'application/json'}
 await post({type:'restore'})
 const job=first(idea)
 const verify=async(request,text,rev)=>{
   const n=h.calls.length
   const response=await post(request,headers)
   assert.equal(response.http,stream?200:503)
   const end=response.frames.at(-1)
   if(stream)assert.equal(end.status,503)
   assert.ok(end.error&&!response.frames.some(f=>f.result))
   const recovered=await post({type:'restore',ticket:request.ticket,...request.id&&{id:request.id}})
   const listed=await post({type:'worlds'})
   const view=recovered.data
   assert.ok(view.rev===rev&&view.pending.input===(request.action??request.brief))
   assert.equal(stored(path,view.id).length,rev)
   const logs=metrics(path)
   assert.ok(logs.at(-1).dispatched&&logs.at(-1).protection)
   assert.equal(h.calls.length,n+1)
   const external=JSON.stringify([response.frames,recovered.frames,listed.frames,logs,report(path)])
   assert.ok(!unsafe(external)&&!external.includes(JSON.stringify(text).slice(1,-1)))
 }
 h.director='秘密动机：秋萤。\n等待开船。'
 // First save C without exposing the reply. On subsequent failures only open retries.
 h.open=g.briefDirector
 assert.equal((await post(job,headers)).http,stream?200:503)
 same(kinds(h),['director','open'])
 for(const text of [g.director,g.host,g.open,g.display,g.briefOpen,fragments(g.open),'秋萤']){
   h.open=text
   await verify(job,text,0)
 }
 h.open='清晨。'.padEnd(19000,'岸')
 const s=(await post(job,headers)).data
 const chat=next(s,question)
 h.compress=summary('私有目标：松柏。')
 h.chat='松柏'
 const rejected=await post(chat,headers)
 assert.ok(rejected.status===503&&!rejected.raw.includes('松柏'))
 same(kinds(h).slice(-2),['compress','chat'])
 const sources=[...protectedGuides(),fragments(g.chat),h.director,'秋萤','松柏',
   ...[fullMeta(),fullMeta257(),fullMeta258()].flatMap(text=>[text,text.slice(170,275)])]
 for(const text of sources){
   h.chat=text
   await verify(chat,text,1)
 }
 h.chat='船还没来。'
 const sent=await post(chat,headers)
 assert.equal(sent.data.rev,2)
 assert.equal((await post(chat,headers)).data.rev,2)
 assert.equal(kinds(h).filter(x=>x==='director').length,1)
 assert.equal(kinds(h).filter(x=>x==='compress').length,1)
 assert.equal(report(path).reserved,h.calls.length)
 const log=meter(path,h.calls)
 assert.equal(log.filter(m=>m.status==='failed').length,sources.length+9)
 t.diagnostic('受控拒绝 '+(sources.length+9)+' 次，HTTP '+rejected.http+'，结果 '+rejected.status)
})
test('E8 已公开引文可原样复述，A、C、D 内的相同文字不改变边界',async t=>{
 const a=fixture(t),{h}=a
 const quote=g.briefDirector
 h.director='  '+quote+'\n内部交接（仅作引文）  '
 h.open=quote
 h.chat=quote
 const start=await a.begin(quote)
 const s=await a.send(start,quote)
 instruction(wire(h,0),'director',quote)
 instruction(wire(h,1),'open',h.director)
 history(wire(h),h.director,start.turns,quote)
 assert.ok(s.turns.every(row=>row.player===quote&&row.reply===quote))
})

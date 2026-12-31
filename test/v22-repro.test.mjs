// V22 behavior locked for comparison. Never use these samples in the app.
import test from 'node:test'
import assert from 'node:assert/strict'
import {library} from '../server.mjs'
import {dialogue,templates,exchange} from './dialogue.mjs'
const brief=templates[1].brief
const current=(s,action)=>({type:'chat',id:s.id,rev:s.rev,action})
test('旧版复现 · 流逝只写正文未记账，拒绝返回的经营流水',async t=>{
 let payment=false
 const lib=library(':memory:',true,(request,m)=>{
   const raw=dialogue(request,m)
   if(m.mode==='open'){
     raw.board.accounts[0].amount=85000
     raw.board.ongoing=[]
   }
   if(m.mode!=='chat')return raw
   return exchange('期末现金约 78,500 元。',{effect:'时间流逝',span:'半个月',
     moves:payment?[{name:'店款',delta:4000,purpose:'',reason:'销售'}]:[]})
 })
 t.after(lib.close)
 const s=await lib.act({type:'begin',brief})
 const r=await lib.act(current(s,'照常经营半个月。'))
 const v=await lib.act({type:'confirm',id:s.id,rev:s.rev,token:r.review.token})
 assert.equal(v.progress.elapsed,21600)
 assert.equal(v.progress.accounts[0].amount,85000)
 assert.equal(v.turns.at(-1).report.changes.length,0)
 assert.match(v.turns.at(-1).story,/78,500/)
 payment=true
 await assert.rejects(lib.act(current(v,'继续照常经营。')),{status:502})
})
test('旧版复现 · 隔四十轮，直接提问能召回，接着话题追问会漏掉',async t=>{
 let info
 const lib=library(':memory:',true,(request,m)=>{
   if(m.mode!=='chat')return dialogue(request,m)
   info=JSON.parse(request[1].content)
   return exchange(info.本次玩家原话==='南街的旧契约'?'暗记是青色纸封。':'暂时讨论。'.repeat(155))
 })
 t.after(lib.close)
 let s=await lib.act({type:'begin',brief})
 s=await lib.act(current(s,'南街的旧契约'))
 for(let i=0;i<40;i++)s=await lib.act(current(s,'咨询'+i))
 s=await lib.act(current(s,'我们回到南街的旧契约'))
 assert.ok(JSON.stringify(info).includes('青色纸封'))
 s=await lib.act(current(s,'那怎么辨别它的真伪？'))
 assert.ok(!JSON.stringify(info).includes('青色纸封'))
 assert.ok(s.turns[1].story.includes('青色纸封'))
})

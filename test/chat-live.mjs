// Smoke-test the local adapter on disposable branches of a verification save.
// It never opens the player's database or prints the private conversation.
import assert from 'node:assert/strict'
import {library} from '../server.mjs'
import {generate} from '../engine.mjs'
import {DatabaseSync} from 'node:sqlite'
import {digest} from '../meta.mjs'
import {quantityMinutes} from '../time.mjs'
const path='.data/verification.sqlite'
const db=new DatabaseSync(path,{readOnly:true})
const source=process.argv[2]
const bible=JSON.parse(db.prepare('SELECT doc FROM world_bibles WHERE story=?').get(source).doc)
db.close()
assert.equal(bible.sourceHash,digest)
const lib=library(path,true,generate,([sys],m,r)=>{
 assert.ok(sys.content.startsWith(bible.manual+'\n'))
 if(m.mode!=='open'){
   let minutes
   try{minutes=r.span?quantityMinutes(r.span):0}catch{minutes='无效数量'}
   console.log('接口字段',r.effect,minutes,r.stops?.length,r.decisions?.length,r.updates?.length)
 }
})
const act=lib.act
const read=id=>act({type:'read',id})
const check=async(id,command)=>{
 const original=await read(id)
 const payload={type:'chat',id,rev:original.rev,...command}
 let s
 try{
   s=await act(payload)
   if(s.review){
     const reopen=command.retry&&original.turns.length===1&&s.review.rows[0].name==='替换开局'
     const halfMonth=!command.retry&&original.progress.elapsed===0&&command.action===advance&&s.review.rows[0].change==='15天'
     if(s.review.rows.length!==1||!(reopen||halfMonth)){
       await act({type:'cancel',id,rev:original.rev,token:s.review.token})
       throw Error('unexpected proposal')
     }
     s=await act({type:'confirm',id,rev:original.rev,token:s.review.token})
     assert.equal(s.progress.elapsed,reopen?0:21600)
     if(reopen)assert.ok(s.progress.accounts)
   }else if(!command.retry){
     assert.notEqual(command.action,advance)
     assert.deepEqual(s.progress,original.progress)
   }else assert.ok(s.progress.accounts)
   assert.deepEqual(await read(id),s)
   assert.ok(!JSON.stringify(s).includes(bible.manual))
   if(s.turns.at(-1).mode==='open')console.log('可见分组、账目、主体、提示',s.panels.length,s.progress.accounts.length,s.progress.factions.length,s.progress.board.notices?.length||0)
   console.log('读回一致',s.turns.at(-1).mode,s.progress.elapsed,s.turns.at(-1).story.length)
 }catch(e){
   console.log('未通过',e.status||e.name)
   process.exitCode=1
 }finally{
   const [m]=await act({type:'metrics',id})
   if(m)console.log(m.status,m.mode,m.validation,m.input,m.output,m.ms)
 }
}
const advance='继续推演半个月，要求覆盖国内外，要求全面'
try{
 const s=await read(source)
 const branch=async label=>(await act({type:'branch',id:s.id,rev:s.rev,index:0,label})).id
 if(process.argv.includes('--advance')){
   const {id}=await act({type:'branch',id:s.id,rev:s.rev,index:s.turns.length-1,label:'V20 时长核对'})
   await check(id,{action:advance})
 }else if(!process.argv.includes('--only-open')){
   const id=await branch('V20 对话验证')
   await check(id,{action:'我现在有什么可用的资源，认识谁？只讨论，不推进时间。'})
   await check(id,{action:advance})
 }
 if(process.argv.includes('--opening'))await check(await branch('V22 重开验证'),{retry:true})
 assert.deepEqual(await read(source),s)
}finally{lib.close()}

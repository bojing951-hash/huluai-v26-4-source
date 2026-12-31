// Use a disposable branch of a verification save only. Do not print replies.
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {library} from '../server.mjs'
import {generate} from '../engine.mjs'
import {DatabaseSync} from 'node:sqlite'
import {digest} from '../meta.mjs'
const path='.data/verification.sqlite'
const db=new DatabaseSync(path,{readOnly:true})
const source=process.argv[2]
const bible=JSON.parse(db.prepare('SELECT doc FROM world_bibles WHERE story=?').get(source).doc)
db.close()
assert.ok(bible.sourceHash===digest)
const lib=library(path,true,generate,([sys,user],m)=>{
 assert.ok(sys.content.startsWith(bible.manual+'\n'))
 const input=JSON.parse(user.content)
 if(m.round===3)assert.ok(input.本局偏好.length&&input.引用原轮?.turn===1)
})
const act=lib.act
const read=id=>act({type:'read',id})
try{
 const first=await read(source)
 const {id}=await act({type:'branch',id:source,rev:first.rev,index:0,label:'偏好及引用核对'})
 let s=await read(id)
 const actions=['请记住我的长期偏好，以后答复只用简短的分点，不给行动建议。只记录这个偏好，不推进时间。','按刚才的偏好概括我的处境，只讨论，不执行。']
 for(const [i,action] of actions.entries()){
   const r=await act({type:'chat',id,rev:s.rev,action,...(i?{quote:1}:{})})
   if(r.review){
     await act({type:'cancel',id,rev:s.rev,token:r.review.token})
     throw Error('unexpected')
   }
   assert.ok(isDeepStrictEqual(r.progress,s.progress)&&r.turns.at(-1).mode==='ask')
   assert.ok(isDeepStrictEqual(r,await read(id))&&!JSON.stringify(r).includes(bible.manual))
   assert.ok(r.view.preferences.length>0)
   console.log('仅交流，偏好读回一致',i+1)
   s=r
 }
 assert.ok(isDeepStrictEqual(first,await read(source)))
 assert.ok((await act({type:'metrics',id})).length===2)
}catch(e){
 console.log('未通过',e.status||e.name)
 process.exitCode=1
}finally{lib.close()}

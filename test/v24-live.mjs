// Opt-in single local run. Never print the messages or the private rules.
import {DatabaseSync} from 'node:sqlite'
import {library} from '../server.mjs'
import {generate,model} from '../engine.mjs'
import {validateDesign} from '../director.mjs'
const path='.data/v24-live.sqlite'
const start={type:'begin',ticket:'start',brief:'我在一座靠船来往的城里开书铺，手头有 1,200 元。别替我做决定。用中文简短回复。'}
const stage=process.argv[2]
const lib=stage==='report'?null:library(path,true,generate,undefined,{newVersion:24})
const db=new DatabaseSync(path,{readOnly:true})
try{
 if(stage==='start'){
   const s=await lib.act(start)
   const row=db.prepare('SELECT manual FROM sessions WHERE world=?').get(s.id)
   if(s.rev<1||s.turns[0].player!==start.brief||!s.turns[0].reply.trim()||validateDesign(row.manual).document!==row.manual)throw Error()
   console.log('真实开局及私有文档可读')
 }else if(stage==='compare'){
   const {compare}=await import('./v24-compare.mjs')
   await compare(path,db,lib)
 }else if(stage!=='report')throw Error()
}catch(e){
 console.log('本机验证未通过',e.status||'未完成')
 process.exitCode=1
}finally{
 for(const {doc} of db.prepare('SELECT doc FROM calls ORDER BY rowid').all()){
   const m=JSON.parse(doc)
   if(m.model===model)console.log(m.kind,m.dispatched,m.status,m.error||'',m.protection||'',m.input,m.output,m.cached,m.ms,m.computeMs)
 }
 db.close();lib?.close()
}

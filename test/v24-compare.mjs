// Same synthetic interlude between a real opening and the final question.
// A direct control keeps the whole dialogue. The product uses its standard
// planner with a reduced context limit. No generated content is printed.
import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {library} from '../server.mjs'
import {model,generate,textConfig} from '../engine.mjs'
import {continuation,budget} from '../talk-context.mjs'
import {fake,next} from './v24-fixture.mjs'
import {dialogue} from './v24-scenarios.mjs'

const signals=text=>({amount:/1,?120|一千一百二十/.test(text),recipient:text.includes('西岸书院'),
 date:text.includes('下月初'),table:/\|.+\|/.test(text)})
export async function compare(path,db,lib){
 let s=await lib.act({type:'restore'})
 if(s.rev!==1||db.prepare("SELECT 1 FROM calls WHERE json_extract(doc,'$.kind')='direct'").get())throw Error()
 const h=fake(path,{budget:{threshold:1}})
 try{
   for(const [input,reply] of dialogue.slice(1,11)){
     h.chat=reply.split('\n\n')[0]
     s=await h.send(s,input)
   }
 }finally{h.close()}
 const input=dialogue[11][0]
 const {manual}=db.prepare('SELECT manual FROM sessions WHERE world=?').get(s.id)
 const direct=await continuation({manual,input,rev:s.rev},{memory:()=>null,history:()=>s.turns},
   budget(x=>x.length,{threshold:1}),()=>{throw Error()})
 const m={version:24,id:randomUUID(),round:s.rev+1,model,kind:'direct',started:Date.now(),config:textConfig('chat'),apiFeeCny:0}
 try{
   const raw=await generate(direct,m)
   m.status=raw.trim()?'ok':'failed'
   console.log('直聊包含要点',signals(raw))
 }catch{m.status='failed';process.exitCode=1}finally{
   m.ms=Date.now()-m.started
   const record=new DatabaseSync(path)
   record.prepare('INSERT INTO calls VALUES(?,?,?)').run(m.id,s.id,JSON.stringify(m))
   record.close()
 }
 const product=library(path,true,generate,undefined,{newVersion:24,budget:{context:9000,threshold:.55}})
 try{
   const result=await product.act(next(s,input))
   const row=db.prepare('SELECT cutoff,body FROM memories WHERE world=? ORDER BY cutoff DESC LIMIT 1').get(s.id)
   console.log('产品回复包含要点',signals(result.turns.at(-1).reply),'有效交接截止轮',row?.cutoff??0)
   if(row){
     const {summary,requirements}=JSON.parse(row.body)
     console.log('交接包含要点',signals(summary),'建议偏好生效轮',requirements.map(q=>q.source),
      '余量',/10\s*天|十天/.test(summary))
   }
 }finally{product.close()}
}

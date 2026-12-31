// Isolated, local model only. A phase boundary allows restarting this test
// between a genuine design and the first execution, using the original ticket.
import {DatabaseSync} from 'node:sqlite'
import {randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {library} from '../server.mjs'
import {generate,model} from '../engine.mjs'
import {fullMeta} from '../meta.mjs'
import {validateDesign} from '../director.mjs'
import {quantityMinutes} from '../time.mjs'
export const path='.data/v23-check.sqlite'
export const brief='我在当代的小城独立经营一家小书店，店主就是我。自有现金85000元，已在售书，正常营业有零售收入。不借贷、不雇人、没有固定到期付款，其他资料暂不详。请用中文，简明回答。'
const check=(ok,why)=>{if(!ok)throw Error('check:'+why)}
export async function run(task){
 let manual
 const lib=library(path,true,generate,([sys],m,raw)=>{
   check(m.version===23,'version')
   if(m.kind==='director'){
     check(sys.content===fullMeta(),'original')
     manual=raw
   }else{
     check(!!manual&&sys.content.startsWith(manual+'\n'),'document')
     if(raw.board)console.log('结构检查',raw.board.accounts?.map(n=>[n.kind,n.access,n.owner==='本人',n.uses?.length,n.bases.map(b=>b.kind),n.permits?.length]),raw.board.terms?.length)
     if(raw.effect)console.log('返回类型',raw.effect,raw.events?.map(e=>e.op),raw.decisions?.length)
     if(raw.flows)console.log('依据引用次数',raw.flows.length)
     if(raw.reply)console.log('正文检查',{digits:/\d/.test(raw.reply),money:/[一二三四五六七八九十百千万亿两]元/.test(raw.reply),time:/[一二三四五六七八九十半两]个?[天月日年]/.test(raw.reply),refs:raw.reply.match(/\{\{/g)?.length||0})
     if(raw.board)console.log('数字检查',raw.board.items.map(n=>[n.kind,/\d/.test(n.value)]),['story','situation','ties'].map(k=>/\d/.test(raw[k])))
     if(raw.events?.length)console.log('事件结构',raw.events.map(e=>[e.actor==='本人',e.actor==='环境',!!e.ref,e.scope]))
     const time=v=>{try{return quantityMinutes(String(v.amount)+v.unit)}catch{return null}}
     if(raw.span)console.log('时长与偏移',time(raw.span),raw.events?.map(e=>time(e.after)))
   }
 },{newVersion:23})
 const db=new DatabaseSync(path,{readOnly:true})
 const act=lib.act
 try{
   const row=db.prepare("SELECT * FROM opening_cache WHERE json_extract(settings,'$[0]')=? AND json_extract(settings,'$[1].brief')=? AND json_extract(settings,'$[1].simVersion')=23 ORDER BY created DESC LIMIT 1").get(model,brief)
   if(['design','new','open'].includes(task)){
     if(task==='open'){
       check(row?.manual&&validateDesign(row.manual).document===row.manual,'no-cache')
       manual=row.manual
     }
     const split=Error('checkpoint'),phases=[]
     try{
       const r=await act({type:'begin',brief,ticket:task==='open'?row.ticket:randomUUID(),resumeOnly:task==='open'},phase=>{
         phases.push(phase)
         if(phase==='opening'&&task==='design')throw split
       })
       check(isDeepStrictEqual(phases,task==='open'?['opening']:['world','opening']),'phases')
       check(r.simVersion===23&&r.turns.length===1&&r.progress.elapsed===0,'open')
       check(isDeepStrictEqual(r,await act({type:'read',id:r.id})),'read')
       console.log('opened',r.progress.accounts.length,'accounts')
     }catch(e){
       if(e!==split)throw e
       check(validateDesign(manual).document===manual,'validate')
       check(db.prepare('SELECT count(*) n FROM opening_cache WHERE manual=?').get(manual).n===1,'cache')
       console.log('完整元提示核对通过，真实规则已缓存，待执行第二阶段')
     }
     return
   }
   check(!!row&&!row.manual,'no-world')
   manual=JSON.parse(db.prepare('SELECT doc FROM world_bibles WHERE story=?').get(row.story).doc).manual
   await (await import('./v23-probes.mjs')).probe(task,{lib,db,source:row.story,manual,check})
 }finally{db.close();lib.close()}
}
if(process.argv[1]?.endsWith('/v23-live.mjs')){
 try{await run(process.argv[2])}catch(e){
   console.log('未通过',e.status??(e.message?.startsWith('check:')?e.message:e.name))
   process.exitCode=1
 }
}

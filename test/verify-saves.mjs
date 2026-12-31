// Read-only audit of local 9B test saves. No inference or prompt dump.
import {DatabaseSync} from 'node:sqlite'
import {isDeepStrictEqual} from 'node:util'
import {rebuild,restoreContacts} from '../snapshots.mjs'
import {digest} from '../meta.mjs'
import {validateDesign} from '../director.mjs'
import {model} from '../engine.mjs'
const modern=process.argv[2]==='23'
for(const path of modern?['.data/v23-check.sqlite','.data/v23-probes.sqlite']:['.data/verification.sqlite']){
const db=new DatabaseSync(path,{readOnly:true})
try{
 const base=`SELECT s.doc AS log,b.doc AS bible,r.rev,r.doc AS state
  FROM stories s LEFT JOIN world_bibles b ON b.story=s.id LEFT JOIN world_states r ON s.id=r.story`
 const saves=modern?db.prepare(base+" WHERE json_extract(s.doc,'$.simVersion')=23").all():
  db.prepare(base+` WHERE r.doc IS NOT NULL AND b.doc IS NOT NULL AND EXISTS(SELECT 1 FROM attempts a WHERE a.story=s.id AND json_extract(a.doc,'$.version') IN (16,17,18,19,20,21,22)
  AND json_extract(a.doc,'$.model')=?)`).all(model)
 if(!saves.length)throw Error('未找到 9B 实测存档')
 for(const row of saves){
   const story=JSON.parse(row.log),b=JSON.parse(row.bible),stored=JSON.parse(row.state)
   const state=rebuild(story,story.turns)
   const rawMatch=isDeepStrictEqual(stored,state)
   if(!modern)restoreContacts(stored,story.turns[0]?.profile)
   const same=Object.keys(stored).every(k=>isDeepStrictEqual(stored[k],state[k]))
   const timeline=story.turns.filter(t=>t.event)
   const minutes=timeline.reduce((sum,t)=>sum+t.event.minutes,0)
   const isolated=!('host' in story||'bible' in story||'runtime' in story)&&
     story.turns.every(t=>!t.story.includes(b.manual)&&(t.mode!=='ask'||(!t.event&&!t.updates.length&&t.at==null)))
   const intact=b.edition===2?b.sourceHash===digest&&validateDesign(b.manual).document===b.manual:b.manual.includes(story.brief)
   let consistent=true
   if(modern){
     let prev=story.turns[0].baseline
     for(const [i,t] of story.turns.entries()){
       if(!i)continue
       const current=rebuild(story,story.turns.slice(0,i+1))
       if(!t.event&&!isDeepStrictEqual(prev,current))consistent=false
       for(const c of t.report?.changes||[]){
         const n=current.nodes.find(n=>n.id===c.id),old=prev.nodes.find(n=>n.id===c.id)
         if((old?.amount??0)!==c.before||n?.amount!==c.after||c.items.reduce((v,r)=>v+r.delta,c.before)!==c.after)consistent=false
       }
       if(t.event&&t.at!==current.elapsed)consistent=false
       prev=current
     }
   }
   const valid=(!modern||rawMatch&&consistent&&story.format===20&&state.version===23&&story.turns.every(t=>t.protocol===20))&&same&&isolated&&row.rev===story.rev&&minutes===state.elapsed&&intact
   console.log(modern?(path.includes('probes')?'构造起点':'新档') :story.id.slice(0,6),{edition:b.edition,characters:b.manual.length,events:timeline.length,
     minutes,questions:story.turns.filter(t=>t.mode==='ask').length,isolated,rawMatch,same,valid})
   if(!valid)process.exitCode=1
 }
}finally{db.close()}
}

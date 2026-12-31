// One private edition per save. Never reuse a generated world for another player.
import {digest} from './meta.mjs'
import {contactName} from './snapshots.mjs'
import {compileHost} from './director.mjs'

export function buildBible(s){
 const h=s.host, prior=s.turns[0]?.profile
 if(h.document){
   const bible={edition:2,title:s.setting.name,sourceHash:digest,manual:h.document,
     setting:{},people:[],factions:[],map:{places:[],routes:[]}}
   if(prior)indexOpening(bible,prior)
   return bible
 }
 const start=h.region||prior?.place||s.setting.place||h.canon
 const person=h.figure||prior?.contact||s.setting.npc
 return {
   edition:1, title:s.setting.name, canon:h.canon, provenance:h.version||'旧存档，未知资料待确认',
   setting:{period:h.timeline,institutions:h.world,physics:h.cost,mechanics:h.system||h.freedom,feedback:h.causal},
   map:{origin:start,places:[start,h.neighbor].filter(Boolean),
        routes:h.neighbor?[{from:start,to:h.neighbor,conditions:h.route}]:[]},
   people:person?[{name:person,motive:h.drive||prior?.ties||h.actors}]:[],
   factions:[{name:h.rival||'当地群体',motive:h.interest||h.actors}],
   // The same compiled edition is used on every turn, including after a restart.
   manual:compileHost(s), modules:h
 }
}

export function worldContext(bible,state,mode){
 if(!bible)return
 const {map,people,factions}=bible
 const motives=bible.edition===2&&mode!=='ask'
 const here=state?.place||map.origin
 const routes=map.routes.filter(r=>[r.from,r.to].some(name=>here.includes(name)||name.includes(here)))
 return {所在:here,相邻通道:routes.map(r=>[r.from,r.to,r.conditions]),
   设定人物:motives?people:people.map(p=>p.name),势力:motives?factions:factions.map(f=>f.name),
   实际接触:state?.known?.contacts,已到地点:state?.known?.places}
}

// An index into the resolved opening, never a substitute for the original manual.
export function indexOpening(b,p,a={}){
 if(b?.edition!==2)return
 const value=k=>typeof a?.[k]==='string'?a[k].trim():''
 b.setting={period:p.when,institutions:value('institutions'),physics:value('physics')}
 b.map={origin:p.place,places:[p.place],routes:[]}
 if(value('neighbor')&&value('route')){
   b.map.places.push(value('neighbor'))
   b.map.routes.push({from:p.place,to:value('neighbor'),conditions:value('route')})
 }
 const name=value('figure')||contactName(p.contact)
 // Public ties already live in the profile. Missing private information
 // must not turn that relationship into a secret on the next validation.
 b.people=name?[{name,motive:value('drive')}]:[]
 b.factions=value('faction')?[{name:value('faction'),motive:value('interest')}]:[]
}

// A snapshot is separate from the transcript. It contains current values, not
// generated dialogue. History and the rulings remain on individual story turns.
import {inventoryFrom} from './memory.mjs'
import {restore,worldProgress} from './world-state.mjs'
import {initialise,settle} from './cycle.mjs'
import {publicSociety,protectUpdates,revoke} from './society.mjs'

export function initialState(s,profile,initial){
 const p=profile||{}
 const state={version:1,tick:0,elapsed:0,origin:p.when||'原存档时间未知',place:p.place||s.setting.place||'未知',
   role:p.role||s.role,assets:inventoryFrom(s,p),abilities:[],relationships:contactName(p.contact)?[{name:contactName(p.contact),value:p.ties}]:[],
   known:discover(p),
   world:p.situation?[{name:'开局近况',value:p.situation}]:[],obligations:[],facts:[],
   background:{},entries:[]}
 initialise(state,initial)
 return state
}
const buckets={'资源':'assets','能力':'abilities','关系':'relationships','承诺':'obligations','势力':'world','事实':'facts'}
export function contactName(value){
 if(!value||/^(?:暂无|没有|未知|不详|无(?:人|已知|联系|熟人|$))/.test(value.trim()))return ''
 return value?.split(/[，,、（(·：:\s]/)[0]||value
}
// Before the no-contact fix the profile's placeholder could be treated as
// a person. Migrate only that exact placeholder, never an acquired contact.
export function restoreContacts(state,profile){
 const missing=profile?.contact
 if(!state||!missing||contactName(missing))return state
 const label=missing.split(/[，,、（(·：:\s]/)[0]||missing
 state.relationships=state.relationships.filter(x=>x.name!==label||x.value!==profile.ties)
 if(!state.relationships.some(x=>x.name===label))
   state.known.contacts=state.known.contacts.filter(x=>x!==label)
 return state
}
function discover(p){
 return {places:[p.place].filter(Boolean),contacts:[contactName(p.contact)].filter(Boolean)}
}
function replace(list,entry){
 const i=list.findIndex(x=>x.name===entry.name)
 if(i>=0)list.splice(i,1)
 list.push(entry)
}
export function evolve(state,t,round,record){
 if(t.mode==='ask')return state
 const next=structuredClone(state)
 next.tick++
 const event=t.event
 if(event){
   next.elapsed+=event.minutes
   if(event.actor)next.background[event.actor]=event.development
   next.last={outcome:event.outcome,cause:event.cause,at:next.elapsed}
 }
 // A change of office takes effect after this action. The grant at the start
 // is authoritative, even if the response also claims a new role.
 if(next.society)protectUpdates(next,t.updates||[])
 const approved=next.society&&settle(next,t)
 for(const u of t.updates||[]){
   const key=buckets[u.kind]
   const kind=u.balance&&next.assets.find(a=>a.name===u.name)?.kind
   if(key)replace(next[key],{name:u.name,value:u.value,...(u.balance?{amount:u.balance.amount,unit:u.balance.unit}:{}),...(kind?{kind}:{})})
   if(u.kind==='位置'){
     next.place=u.value
     if(!next.known.places.includes(u.value))next.known.places.push(u.value)
   }
   if(u.kind==='关系'&&!next.known.contacts.includes(u.name))next.known.contacts.push(u.name)
   if(u.kind==='身份'){
     if(next.society&&next.role!==u.value)revoke(next)
     next.role=u.value
   }
   if(u.kind==='时间')next.reportedTime=u.value
   next.entries=next.entries.filter(x=>x.kind!==u.kind||x.name!==u.name)
   next.entries.push({...u,round})
 }
 const report=next.society?approved:settle(next,t)
 if(report)record?.(report)
 return next
}
export function rebuild(s,turns){
 if(!turns.length)return
 if(s.simVersion===23)return turns.slice(1).reduce((state,t)=>t.patch?restore(state,t.patch):state,structuredClone(turns[0].baseline))
 let state=initialState(s,turns[0].profile,turns[0].baseline)
 for(let i=1;i<turns.length;i++)state=evolve(state,turns[i],i+1)
 return state
}
export function snapshotContext(state){
 if(!state)return
 return {起点:state.origin,经过分钟:state.elapsed,进度:state.tick,身份:state.role,地点:state.place,
   资产:state.assets,人物:state.relationships,能力:state.abilities,未结事项:state.obligations,
   世界:state.world,事实:state.facts,最近裁定:state.last,内部动向:state.background,时间标注:state.reportedTime,
   决策局势:state.board,权属与各方:state.society?publicSociety(state):undefined}
}
export function publicProgress(s){
 const state=s.runtime
 if(!state)return {}
 if(s.simVersion===23)return worldProgress(state)
 return {tick:state.tick,elapsed:state.elapsed,origin:state.origin,place:state.place,role:state.role,
   ...publicSociety(state),
   ...(state.board?{board:state.board}:{}),
   assets:state.assets.map(({name,value})=>({name,value})),relationships:state.relationships.map(({name,value})=>({name,value}))}
}

export function persistence(db){
 db.exec(`CREATE TABLE IF NOT EXISTS world_bibles(story TEXT PRIMARY KEY,doc TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS world_states(story TEXT PRIMARY KEY,rev INTEGER NOT NULL,doc TEXT NOT NULL);`)
 const load=db.prepare('SELECT doc FROM world_states WHERE story=? AND rev=?')
 const readBible=db.prepare('SELECT doc FROM world_bibles WHERE story=?')
 // Reopening may resolve different places and contacts. Refresh that index
 // atomically with the turn, but never replace the original generated rules.
 const writeBible=db.prepare(`INSERT INTO world_bibles VALUES(?,?)
   ON CONFLICT(story) DO UPDATE SET doc=excluded.doc
   WHERE json_extract(excluded.doc,'$.edition')=2
     AND json_extract(world_bibles.doc,'$.manual')=json_extract(excluded.doc,'$.manual')
     AND world_bibles.doc<>excluded.doc`)
 const write=db.prepare('INSERT OR REPLACE INTO world_states VALUES(?,?,?)')
 return {
   hydrate(s){
     if(!s.guided)return s
     const b=readBible.get(s.id),r=load.get(s.id,s.rev)
     if(b){s.bible=JSON.parse(b.doc);s.host=s.bible.edition===2?{document:s.bible.manual}:s.bible.modules}
     s.runtime=r?JSON.parse(r.doc):rebuild(s,s.turns)
     if(s.simVersion===23)return s
     if(s.runtime&&!s.runtime.known)s.runtime=rebuild(s,s.turns)
     restoreContacts(s.runtime,s.turns[0]?.profile)
     return s
   },
   persist(s){
     if(!s.guided)return s
     const {runtime,bible,host,...transcript}=s
     if(runtime?.role)transcript.activeRole=runtime.role
     // Renaming or branching a pre-manual save must not require inference.
     if(bible)writeBible.run(s.id,JSON.stringify(bible))
     write.run(s.id,s.rev,JSON.stringify(runtime))
     return transcript
   }
 }
}

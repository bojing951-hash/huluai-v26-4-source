// Lab only. Check each serialized request before the production dispatch reservation.
import {createHash} from 'node:crypto'
import {lstatSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {isDeepStrictEqual as same} from 'node:util'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

export const hash=x=>createHash('sha256').update(x).digest('hex')
export const fingerprint=x=>hash(JSON.stringify(x))
export function check(ok,reason='实验材料校验未通过'){if(!ok)throw Error(reason)}
export async function versions(dirs){
 async function load(n){
   const get=name=>import(pathToFileURL(join(dirs[n],name+'.mjs')))
   const meta=await get('meta'),config=await get('cloud-config')
   const {cloudChat}=await get('cloud-chat'),{talkStore}=await get('talk-store')
   const {talkLibrary}=await get('talk'),{newGuideRevision}=await get('talk-context')
   check(newGuideRevision===(n===10?'25.10':undefined))
   meta.fullMeta257()
   meta.fullMeta258()
   return {n,cloudChat,talkStore,talkLibrary,profile:config.profile('deepseek'),estimate:config.estimate,
     B:meta.fullMeta(),common:meta.guides258(),guide:n===9?meta.guides259():meta.guides2510()}
 }
 const a=await load(9),b=await load(10)
 check(a.talkLibrary!==b.talkLibrary&&a.talkStore!==b.talkStore&&a.B===b.B&&same(a.common,b.common)&&
   same(a.profile,b.profile)&&hash(a.B)==='ef37b0eb036248f6e9a54e190c02aa3201c4cc6016d78b9390b280192a2b5625')
 return {9:a,10:b}
}

export function regular(path,required=true){
 const stat=lstatSync(path,{throwIfNoEntry:false})
 if(!stat&&!required)return false
 check(stat?.isFile()&&stat.nlink===1&&stat.uid===process.getuid()&&!(stat.mode&0o077),'私有文件缺失或权限异常')
 return true
}
export function database(path,required=true){
 const exists=regular(path,required)
 for(const suffix of ['-wal','-shm','-journal']){
   if(regular(path+suffix,false))check(exists,'存在未配对的 SQLite 文件')
 }
 return exists
}
export function read(path,fn){
 database(path)
 const db=new DatabaseSync(path,{readOnly:true})
 try{
   db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; BEGIN')
   check(db.prepare('PRAGMA application_id').get().application_id===0x514a0025&&
     db.prepare('PRAGMA user_version').get().user_version===24)
   return fn(db)
 }finally{db.close()}
}

// The only lookup against an authorized source world. Do not fetch replies,
// other players, snapshots, arbitrary paths, user-supplied C or stored prompts.
export function original(path,expected,profile,source){
 const {world,mode,player}=expected
 check(same(Object.keys(expected).sort(),['mode','player','world'])&&
   typeof world==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(world)&&
   ['create','explore'].includes(mode)&&typeof player==='string'&&player.trim(),'请核对原局标识、模式及原话')
 return read(path,db=>{
   const s=db.prepare('SELECT s.manual,s.checksum,p.doc,p.checksum AS config,m.player,w.world_mode AS mode '+
     'FROM sessions s JOIN profiles p USING(world) JOIN world_modes w USING(world) JOIN messages m USING(world) '+
     'JOIN requests r ON r.ticket=m.ticket AND r.world=s.world AND r.owner=s.owner '+
     "WHERE s.world=? AND w.world_mode=? AND m.player=? AND s.version=24 AND s.rev>=1 "+
     "AND m.turn=1 AND r.base=0 AND r.state='done'").get(world,mode,player)
   check(s&&s.player===player&&s.mode===mode&&s.manual?.trim()&&s.checksum===hash(s.manual)&&
     s.config===hash(world+s.doc)&&same(JSON.parse(s.doc),profile),'原局身份、原话、模型组或校验不符')
   // A single first successful design backed by a matching provider reservation.
   const rows=db.prepare("SELECT c.doc,d.batch,b.source FROM calls c LEFT JOIN dispatch d USING(id) "+
     "LEFT JOIN batches b USING(batch) WHERE c.world=? AND c.doc->>'kind'='director' AND c.doc->>'status'='ok'").all(world)
   check(rows.length===1&&rows[0].source===source)
   const m=JSON.parse(rows[0].doc)
   check(m.dispatched&&m.source===source&&m.batch===rows[0].batch&&m.round===1&&
     m.model===profile.models.director&&m.group===profile.group&&m.context===profile.budget.context&&
     m.config.max_tokens===profile.budget.outputs.director)
   return {A:player,mode,C:s.manual,origin:fingerprint([world,m.id,s.checksum])}
 })
}

const user=content=>({role:'user',content})
const historyOf=rows=>rows.flatMap(({player,reply})=>[user(player),{role:'assistant',content:reply}])
function memory(messages,state,m){
 if(!state.continuing||messages.length!==2||messages[1].role!=='user')return false
 const {previous,turns,part,draft}=JSON.parse(messages[1].content)
 if(!turns.length||m.start!==(previous?.cutoff??0)+1||m.part!==part)return false
 const expected=state.summarize(previous,turns,part?{part,...part===2&&{draft}}:undefined)
 return same(messages,expected)&&turns.every(({turn,player,reply,part},i)=>{
   const saved=state.history[turn-1]
   if(!saved||turn!==(turns[0].turn+i)||turn<m.start)return false
   if(!part)return saved.player===player&&saved.reply===reply
   const match=part===1?'startsWith':'endsWith'
   return part===m.part&&(player!==undefined||reply!==undefined)&&
     (player===undefined||saved.player[match](player))&&(reply===undefined||saved.reply[match](reply))
 })
}
function matches(v,kind,messages,state,brief){
 const {A,C,mode,history,D}=state,{guide:g,common:h}=v
 const [{role,content},...rest]=messages
 if(role!=='system')return false
 if(kind==='director'){
   const key=brief?(mode==='explore'?'briefExploreDirector':'briefCreateDirector'):mode+'Director'
   return content===v.B&&same(rest,[user(g[key]+'\n'+A)])
 }
 if(kind==='open'){
   const guide=brief?g.briefOpen:g.open+'\n'+h.display
   return content===C+'\n\n'+h.host+'\n'+g[mode+'Start']+'\n'+guide&&same(rest,[user(A)])
 }
 if(kind!=='chat')return false
 const head=C+'\n\n'+h.host+'\n\n'
 const K=content.slice(head.length).split('\n\n',1)[0]
 if(hash(K)!=='1068f5924b5fa86ccf456a97e0a591cd58413ab6c163a26b02fb8ae8b2ae6de2')return false
 const chat=v.n===9?h:g
 const expected=head+K+'\n\n'+(brief?chat.briefChat:chat.chat+'\n'+h.display)
 if(!content.startsWith(expected))return false
 if(content===expected)return same(rest,[...historyOf(history),user(D)])
 // Only experiment 5 can include normal production memory. Require the exact
 // remaining history. The frozen pair in experiment 4 must never use a summary.
 if(!state.continuing)return false
 const n=history.length-(rest.length-1)/2
 return Number.isInteger(n)&&n>0&&content.startsWith(expected+'\n\n内部交接（截至第'+n+'轮，')&&
   same(rest,[...historyOf(history.slice(n)),user(D)])
}
export function verifyWire(v,state,kind,raw,m){
 const {messages,...params}=JSON.parse(raw),{models,budget}=v.profile
 check(m.kind===kind&&m.group===v.profile.group&&m.model===models[kind]&&m.context===budget.context)
 const expected={thinking:{type:'disabled'},model:models[kind],stream:true,stream_options:{include_usage:true},
   max_tokens:budget.outputs[kind],...kind==='compress'&&{response_format:{type:'json_object'}}}
 const size=v.estimate(messages.map(x=>x.content).join('\n'))+messages.length*12
 check(same(params,expected)&&m.config.max_tokens===params.max_tokens&&m.inputEstimate===size&&
   size+budget.margin+params.max_tokens<=budget.context,'模型、参数或窗口不符')
 const tier=kind==='compress'?(memory(messages,state,m)?'memory':null):
   matches(v,kind,messages,state,false)?'full':matches(v,kind,messages,state,true)?'brief':null
 check(tier,'发现非预期的请求内容或历史')
 return {id:m.id,kind,tier,params,budget,sha256:hash(raw),mode:state.mode,A:fingerprint(state.A),
   C:kind==='director'?null:hash(state.C),history:fingerprint(state.history),D:state.D?fingerprint(state.D):null}
}

// Compare invariant fields rather than ranking text. Random designs from a
// shared premise cannot establish a causal effect on their own.
export function compare(a,b,variable){
 if(!a||!b||a.status!=='ok'||b.status!=='ok')return '缺样'
 if(!a.returnedModel||!b.returnedModel)return '返回模型未知'
 if(a.returnedModel!==b.returnedModel)return '返回模型不同'
 if(a.tier!==b.tier)return '档位混杂'
 const fixed=({kind,mode,params,budget,A,C,D,history})=>({
   kind,mode,params,budget,A:variable==='role'?null:A,C:['role','design'].includes(variable)?null:C,D,history})
 if(!same(fixed(a),fixed(b)))return '固定条件不符'
 if(variable==='design'&&a.C===b.C)return '两份设计相同'
 if(variable==='role'&&a.A===b.A)return '身份未变'
 return '固定条件相同'
}

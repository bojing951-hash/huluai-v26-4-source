// Account metadata. Private material is checked locally, never returned by head or catalog.
import {createHash} from 'node:crypto'
import {validateProfile} from './cloud-config.mjs'
const checksum=value=>createHash('sha256').update(value).digest('hex')
const week=7*86400000
const validRev=n=>Number.isSafeInteger(n)&&n>=0
const recoveryColumn='restore_rev INTEGER NOT NULL DEFAULT 0 CHECK(restore_rev>=0)'
function createMetadata(db,fresh){
 db.exec("CREATE TABLE world_meta(world TEXT PRIMARY KEY NOT NULL REFERENCES sessions(world),"+
   " title TEXT NOT NULL DEFAULT '', meta_rev INTEGER NOT NULL DEFAULT 0 CHECK(meta_rev>=0),"+
   " deleted_at INTEGER, purge_at INTEGER, "+(fresh?recoveryColumn+", ":"")+"CHECK((deleted_at IS NULL AND purge_at IS NULL) OR "+
   " (deleted_at IS NOT NULL AND purge_at IS NOT NULL AND purge_at>deleted_at)));"+
   "INSERT INTO world_meta(world) SELECT world FROM sessions;"+
   "CREATE INDEX world_expiry ON world_meta(purge_at) WHERE purge_at IS NOT NULL;"+
   "CREATE TABLE account_sync(owner TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,"+
   " seq INTEGER NOT NULL DEFAULT 0 CHECK(seq>=0));"+
   "INSERT INTO account_sync(owner) SELECT id FROM users;"+
   "CREATE TRIGGER user_sync AFTER INSERT ON users BEGIN INSERT INTO account_sync(owner) VALUES(NEW.id); END;"+
   "CREATE TABLE closed_begins(owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,"+
   " digest TEXT NOT NULL,PRIMARY KEY(owner,digest));"+
   "CREATE INDEX receipt_ticket ON requests(ticket);")
}
export function upgradeWorlds(db,from){
 if(!db.isTransaction||![0,260,261].includes(from))throw Error('升级需要已知版本和写事务')
 if(from!==261)createMetadata(db,from===0)
 if(from){
   if(from===260)db.exec('PRAGMA user_version=261')
   verifyWorlds(db,261)
   db.exec('ALTER TABLE world_meta ADD COLUMN '+recoveryColumn)
 }
 db.exec('PRAGMA user_version=263')
 verifyWorlds(db)
}
export function verifyWorlds(db,version=263){
 const has=sql=>!!db.prepare(sql).get()
 const columns=db.prepare("SELECT name FROM pragma_table_info('world_meta') ORDER BY cid").all().map(c=>c.name)
 const expected='world,title,meta_rev,deleted_at,purge_at'+(version===263?',restore_rev':'')
 if(db.prepare('PRAGMA user_version').get().user_version!==version||
   columns.join(',')!==expected||
   !has("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='user_sync'")||
   has('PRAGMA foreign_key_check')||
   has("SELECT 1 FROM world_meta WHERE typeof(meta_rev)!='integer' OR meta_rev<0 OR meta_rev>9007199254740991")||
   version===263&&(!has("SELECT 1 FROM pragma_table_info('world_meta') WHERE name='restore_rev' AND type='INTEGER' AND [notnull]=1 AND dflt_value='0'")||
     has("SELECT 1 FROM world_meta WHERE typeof(restore_rev)!='integer' OR restore_rev<0 OR restore_rev>meta_rev/2"))||
   has("SELECT 1 FROM users u LEFT JOIN account_sync a ON a.owner=u.id WHERE typeof(a.seq)!='integer' OR a.seq<0 OR a.seq>9007199254740991")||
   has('SELECT 1 FROM sessions s LEFT JOIN world_meta m USING(world) LEFT JOIN users u ON u.id=s.owner '+
     'LEFT JOIN world_modes w USING(world) LEFT JOIN world_guide_versions g USING(world) LEFT JOIN profiles p USING(world) '+
     "WHERE m.meta_rev IS NULL OR u.id IS NULL OR s.version!=24 OR w.world_mode IS NULL OR w.world_mode NOT IN ('explore','create') "+
     "OR g.guide_version IS NOT '25.10' OR p.doc IS NULL")||
   has('SELECT 1 FROM requests r LEFT JOIN sessions s USING(world) WHERE s.owner IS NOT r.owner')||
   has('SELECT 1 FROM calls c JOIN sessions s USING(world) WHERE s.rev=0 AND s.manual IS NULL '+
     "AND (c.doc->>'kind'='open' OR (c.doc->>'kind'='director' AND c.doc->>'status'='ok'))")||
   has('SELECT 1 FROM sessions s LEFT JOIN messages x USING(world) GROUP BY s.world HAVING '+
     'count(x.turn)!=s.rev OR min(x.turn)<1 OR max(x.turn)>s.rev')||
   !has('SELECT count(*) FROM closed_begins'))throw Error('世界元数据不完整')
 // Missing mode or guide rows must never turn a V26 world into a legacy one.
 // Check one session at a time, without copying the transcript into memory.
 for(const row of db.prepare('SELECT s.world,s.rev,s.manual,s.checksum,p.doc,p.checksum AS config FROM sessions s JOIN profiles p USING(world)').iterate()){
   const pending=row.rev===0&&row.manual===null&&row.checksum===null
   if(row.config!==checksum(row.world+row.doc)||validateProfile(JSON.parse(row.doc)).group!=='deepseek'||
     !pending&&(!row.manual?.trim()||checksum(row.manual)!==row.checksum))throw Error('世界材料或配置校验失败')
 }
}

export function worldStore({db,now,transaction,erase,expire,fault,unavailable,fingerprint,control}){
 const get=(sql,...args)=>db.prepare(sql).get(...args)
 const run=(sql,...args)=>db.prepare(sql).run(...args)
 const seq=owner=>get('SELECT seq FROM account_sync WHERE owner=?',owner).seq
 function tick(owner){
   if(!db.isTransaction||run('UPDATE account_sync SET seq=seq+1 WHERE owner=?',owner).changes!==1)
     throw Error('同步进度未保存')
 }
 function create(owner,world){
   run('INSERT INTO world_meta(world) VALUES(?)',world)
   tick(owner)
 }
 const stamp=(owner,ticket)=>fingerprint(JSON.stringify([owner,ticket]))
 function checkTicket(owner,ticket){
   if(get('SELECT 1 FROM closed_begins WHERE owner=? AND digest=?',owner,stamp(owner,ticket)))unavailable()
 }
 function active(owner,world){
   return get('SELECT s.world AS id,s.rev,m.meta_rev,m.restore_rev,'+
     " EXISTS(SELECT 1 FROM requests r WHERE r.owner=s.owner AND r.world=s.world AND r.base=s.rev AND r.state='failed') AS failed "+
     'FROM sessions s JOIN world_meta m USING(world) '+
     'WHERE s.owner=? AND s.world=? AND m.deleted_at IS NULL',owner,world)
 }
 function head(owner,id){
   const current=expire(owner)
   let world=null
   if(id){
     const row=active(owner,id)
     world=row?{...row,failed:!!row.failed,busy:current?.world===id}:{id,unavailable:true}
   }
   return {seq:seq(owner),busy:!!current,world}
 }
 const catalog='SELECT s.world AS id,s.rev,s.updated,w.world_mode AS worldMode,'+
   'm.title,m.meta_rev,m.restore_rev,m.deleted_at,m.purge_at,substr(first.player,1,64) AS prefix,'+
   " EXISTS(SELECT 1 FROM requests r WHERE r.owner=s.owner AND r.world=s.world AND r.base=s.rev AND r.state='failed') AS failed,"+
   " EXISTS(SELECT 1 FROM requests r WHERE r.owner=s.owner AND r.world=s.world AND r.state='busy') AS busy "+
   'FROM sessions s JOIN world_meta m USING(world) JOIN world_modes w USING(world) '+
   'LEFT JOIN messages first ON first.world=s.world AND first.turn=1 WHERE s.owner=? '
 function item({prefix,deleted_at,purge_at,...row},clock){
   const fallback=row.rev?Array.from((prefix||'').trim().replace(/\s+/g,' ')).slice(0,14).join('')||'未命名世界':'开局未完成'
   return {...row,label:row.title||fallback,failed:!!row.failed,busy:!!row.busy,updated:row.rev?row.updated:null,
     ...deleted_at!=null&&{deleted_at,purge_at,remainingMs:Math.max(0,purge_at-clock)}}
 }
 function detail(owner,id){
   const row=get(catalog+'AND s.world=? AND m.deleted_at IS NULL',owner,id)
   if(!row)unavailable()
   return {...item(row,now()),seq:seq(owner)}
 }
 function list(owner,deleted=false){
   expire(owner)
   const t=now()
   const where=deleted?'AND m.purge_at>? ORDER BY m.deleted_at DESC,s.rowid DESC':
     'AND m.deleted_at IS NULL ORDER BY (s.rev>0) DESC,s.updated DESC,s.rowid DESC'
   const rows=db.prepare(catalog+where).all(owner,...deleted?[t]:[])
   return {seq:seq(owner),items:rows.map(r=>item(r,t))}
 }
 function edit(owner,{type,id,rev,meta_rev,title}){
   if(!validRev(meta_rev)||type==='trash'&&!validRev(rev))throw fault(400,'请核对世界版本。')
   if(type==='rename'){
     if(typeof title!=='string'||!title.isWellFormed())throw fault(400,'请检查世界名。')
     title=title.normalize('NFC').replace(/[\p{Cc}\s]+/gu,' ').trim()
     if(Array.from(title).length>36)throw fault(400,'世界名最多 36 个字符。')
   }
   return transaction(()=>{
     control?.writable()
     const t=now(),busy=expire(owner)
     const row=get(catalog+'AND s.world=?',owner,id)
     if(!row||(type==='untrash'?row.purge_at==null||row.purge_at<=t:row.deleted_at!=null))unavailable()
     if(row.meta_rev!==meta_rev||meta_rev===Number.MAX_SAFE_INTEGER||type==='trash'&&row.rev!==rev)throw fault(409,'世界已有更新，请先核对。')
     if(type==='trash'&&busy?.world===id)throw fault(409,'本局正在推演，请稍后再移入回收站。')
     if(type==='rename')run('UPDATE world_meta SET title=?,meta_rev=meta_rev+1 WHERE world=?',title,id)
     else if(type==='trash')run('UPDATE world_meta SET deleted_at=?,purge_at=?,meta_rev=meta_rev+1 WHERE world=?',t,t+week,id)
     else run('UPDATE world_meta SET deleted_at=NULL,purge_at=NULL,meta_rev=meta_rev+1,restore_rev=restore_rev+1 WHERE world=?',id)
     tick(owner)
     return {seq:seq(owner),item:item(get(catalog+'AND s.world=?',owner,id),t)}
   })
 }
 function purge(){
   const t=now()
   if(!get('SELECT 1 FROM world_meta WHERE purge_at<=? LIMIT 1',t))return 0
   return transaction(()=>{
     const due=db.prepare('SELECT s.owner,s.world FROM sessions s JOIN world_meta m USING(world) '+
       'WHERE m.purge_at<=? ORDER BY m.purge_at LIMIT 32').all(t)
     for(const {owner,world} of due){
       for(const {ticket} of db.prepare('SELECT ticket FROM requests WHERE owner=? AND world=? AND base=0').all(owner,world))
         run('INSERT OR IGNORE INTO closed_begins VALUES(?,?)',owner,stamp(owner,ticket))
       erase(world)
       tick(owner)
     }
     return due.length
   })
 }
 return {tick,seq,create,active,head,list,detail,edit,purge,checkTicket}
}

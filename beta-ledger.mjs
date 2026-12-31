// Independent storage. Each encrypted entry authenticates the exact policy,
// sequence and parent. The separate generation file is the published head.
// Neither the business DB nor a backup may choose or reset that head.
import fs from 'node:fs'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto'

export class RecoveryGap extends Error {}
export const guard=value=>{if(!value)throw new RecoveryGap('无法核对独立变更记录，保持隔离')}
export const digest=value=>createHash('sha256').update(value).digest('hex')
const zero='0'.repeat(64)
const proof=c=>join(c.proofDir,'beta.generation')
const log=c=>join(c.proofDir,'beta.changes')
const secret=c=>join(c.proofDir,'beta.ledger-key')
const schema='CREATE TABLE changes(seq INTEGER PRIMARY KEY,parent TEXT NOT NULL,body BLOB NOT NULL,token TEXT UNIQUE NOT NULL)'
export function privatePath(path,directory=false){
 const s=fs.lstatSync(path)
 if(s.uid!==process.getuid()||(s.mode&0o777)!==(directory?0o700:0o600)||
    !(directory?s.isDirectory():s.isFile()&&s.nlink===1)||fs.realpathSync(path)!==path)
   throw Error('备份路径、权限或归属错误')
 return s
}
export function syncDirectory(path){
 const fd=fs.openSync(path,'r')
 try{fs.fsyncSync(fd)}finally{fs.closeSync(fd)}
}
export function publish(path,value,initial=false){
 const tmp=initial?path:path+'.'+randomBytes(16).toString('hex')
 const fd=fs.openSync(tmp,'wx',0o600)
 try{
   fs.writeFileSync(fd,value)
   fs.fsyncSync(fd)
 }finally{fs.closeSync(fd)}
 if(!initial)fs.renameSync(tmp,path)
 syncDirectory(join(path,'..'))
}
export function generation(c){
 privatePath(c.proofDir,true)
 guard(privatePath(proof(c)).size===64)
 const value=fs.readFileSync(proof(c),'utf8')
 guard(/^[a-f0-9]{64}$/.test(value))
 return value
}
export function confirm(c,token,initial=false){
 publish(proof(c),token,initial)
}
// One short synchronous lock spans both durable commits and the head rename.
// Readers see the old pair or the new pair, never the publication interval.
// Process death releases the lock but leaves an incomplete pair detectable.
const held=new WeakSet()
export function published(c,fn){
 if(held.has(c))return fn()
 privatePath(c.proofDir,true)
 const path=join(c.proofDir,'beta.publish-lock')
 if(!fs.existsSync(path)){
   try{fs.closeSync(fs.openSync(path,'wx',0o600))}catch(e){if(e.code!=='EEXIST')throw e}
 }
 privatePath(path)
 const lock=new DatabaseSync(path)
 try{
   lock.exec('PRAGMA busy_timeout=3000; BEGIN IMMEDIATE')
   held.add(c)
   return fn()
 }finally{held.delete(c);lock.close()}
}
function aad(c,seq,parent){
 return Buffer.from(JSON.stringify(['QJ/changes/1',JSON.stringify(c.policy,Object.keys(c.policy).sort()),seq,parent]))
}
function open(c,write,initial,fn){
 let db,key
 try{
   privatePath(c.proofDir,true)
   if(initial){
     guard(![proof(c),secret(c),log(c),log(c)+'-journal'].some(p=>fs.existsSync(p)))
     publish(secret(c),randomBytes(32),true)
     publish(log(c),'',true)
   }
   privatePath(log(c))
   guard(privatePath(secret(c)).size===32)
   for(const suffix of ['-journal','-shm','-wal'])if(fs.existsSync(log(c)+suffix))privatePath(log(c)+suffix)
   key=fs.readFileSync(secret(c))
   db=new DatabaseSync(log(c),{readOnly:!write})
   db.exec('PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=3000; PRAGMA synchronous=FULL')
   guard(db.prepare('PRAGMA journal_mode').get().journal_mode==='delete')
   db.exec(write?'BEGIN IMMEDIATE':'BEGIN')
   if(initial)db.exec('PRAGMA application_id=0x514a4c31; PRAGMA user_version=1; '+schema)
   guard(db.prepare('PRAGMA application_id').get().application_id===0x514a4c31&&
     db.prepare('PRAGMA user_version').get().user_version===1&&
     db.prepare("SELECT sql FROM sqlite_master WHERE name='changes'").get()?.sql===schema&&
     !db.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger'").get())
   const result=fn(db,key)
   db.exec('COMMIT')
   if(write)syncDirectory(c.proofDir)
   return result
 }catch{throw new RecoveryGap('独立记录不可用或不连续，保持隔离')}
 finally{key?.fill(0);db?.close()}
}
function chain(db,c,key,head){
 guard(db.prepare('PRAGMA integrity_check').get().integrity_check==='ok')
 let previous=zero
 const entries=[]
 for(const {seq,parent,body,token} of db.prepare('SELECT * FROM changes ORDER BY seq').iterate()){
   guard(seq===entries.length+1&&parent===previous&&body.length>28)
   const context=aad(c,seq,parent)
   guard(token===digest(Buffer.concat([context,body])))
   const cipher=createDecipheriv('aes-256-gcm',key,body.subarray(0,12))
   cipher.setAAD(context)
   cipher.setAuthTag(body.subarray(-16))
   const event=JSON.parse(Buffer.concat([cipher.update(body.subarray(12,-16)),cipher.final()]))
   guard(event.version===1&&Array.isArray(event.changes)&&event.balance)
   entries.push({token,event})
   previous=token
 }
 guard(previous===head&&entries.length>0)
 return entries
}
export function history(c){
 return published(c,()=>open(c,false,false,(db,key)=>chain(db,c,key,generation(c))))
}
// Validate on every new process or changed file. Cache only a filesystem
// stamp + authenticated head, never decrypted identity or usage records.
const validated=new WeakMap()
function stamp(c,head){
 return [head,...[secret(c),log(c)].map(path=>{
   privatePath(path)
   const {dev,ino,ctimeNs,mtimeNs,size}=fs.statSync(path,{bigint:true})
   return [dev,ino,ctimeNs,mtimeNs,size].join('/')
 })].join(':')
}
export function current(c,head){
 return published(c,()=>checkHead(c,head))
}
function checkHead(c,head){
 try{
   guard(head===generation(c))
   const value=stamp(c,head)
   if(validated.get(c)!==value){
     history(c)
     guard(value===stamp(c,head))
     validated.set(c,value)
   }
 }catch{throw new RecoveryGap('无法核对最新变更，保持隔离')}
}
export function append(c,head,event){
 const initial=head===null
 if(!initial)current(c,head)
 const {bavail,bsize}=fs.statfsSync(c.proofDir,{bigint:true})
 guard(bavail*bsize>BigInt(Buffer.byteLength(JSON.stringify(event)))+1048576n)
 const token=open(c,true,initial,(db,key)=>{
   const last=db.prepare('SELECT seq,token FROM changes ORDER BY seq DESC LIMIT 1').get()
   guard(initial?!last:last?.token===head&&generation(c)===head)
   const seq=(last?.seq??0)+1,parent=head??zero,context=aad(c,seq,parent)
   const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv)
   cipher.setAAD(context)
   const body=Buffer.concat([iv,cipher.update(JSON.stringify(event)),cipher.final(),cipher.getAuthTag()])
   const next=digest(Buffer.concat([context,body]))
   db.prepare('INSERT INTO changes VALUES(?,?,?,?)').run(seq,parent,body,next)
   return next
 })
 validated.delete(c)
 return token
}

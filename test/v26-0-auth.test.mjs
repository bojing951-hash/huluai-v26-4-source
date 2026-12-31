// Synthetic in-memory databases. Assertions report only status and counts.
import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {accounts,createAccounts} from '../account-store.mjs'

const minute=60000,day=1440*minute
const secret=()=>randomBytes(24).toString('base64url')
const name='云舟ＡＢ_１２',normalized='云舟ab_12'
const context=result=>({token:result.token,page:result.data.page})
const registration=(invite,password,username=name)=>({type:'register',invite,password,username})
const login=(password,username=normalized)=>({type:'login',username,password})
const denied=(promise,status=401)=>assert.rejects(promise,e=>e.status===status&&typeof e.message==='string')
const expired=(lib,ctx)=>assert.throws(()=>lib.verify(ctx.token,ctx.page),{status:401})
const identity=(lib,ctx)=>lib.verify(ctx.token,ctx.page).id
function setup(t,options={}){
 const db=new DatabaseSync(':memory:')
 t.after(()=>db.close())
 let time=1000
 function transaction(fn){
   db.exec('BEGIN IMMEDIATE')
   try{
     const value=fn()
     assert.ok(!(value instanceof Promise))
     db.exec('COMMIT')
     return value
   }catch(e){db.exec('ROLLBACK');throw e}
 }
 transaction(()=>createAccounts(db))
 const reconnect=()=>accounts({db,transaction,now:()=>time,...options})
 const get=(sql,...args)=>db.prepare(sql).get(...args)
 const count=table=>get('SELECT count(*) n FROM '+table).n
 const untouched=()=>{
   assert.equal(count('users'),0)
   assert.equal(count('auth_sessions'),0)
   assert.equal(get('SELECT count(*) n FROM invites WHERE used_at IS NOT NULL').n,0)
 }
 return {...reconnect(),db,get,count,untouched,reconnect,advance:ms=>{time+=ms}}
}
function fields(db){
 const tables=['users','invites','auth_sessions','auth_limits']
 return JSON.stringify(tables.map(name=>db.prepare('SELECT * FROM '+name).all()))
}
function singleWinner(outcomes){
 assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1)
 return outcomes.findIndex(r=>r.status==='fulfilled')
}
test('A02 同码并发只签发一个账号，密码计算并发有界，表和返回数据无多余凭据',async t=>{
 const a=setup(t),b=a.reconnect(),password=secret(),invite=a.invite()
 const pending=[a.auth(registration(invite,password)),b.auth(registration(invite,password,'石阶'))]
 assert.ok(!a.db.isTransaction)
 await denied(a.auth(login(password,'潮汐')),429)
 const results=await Promise.allSettled(pending)
 const index=singleWinner(results)
 assert.equal(results[1-index].reason.status,409)
 const issued=results[index].value
 assert.equal(a.count('users'),1)
 assert.equal(a.count('auth_sessions'),1)
 assert.equal(a.get('SELECT used_at FROM invites').used_at,1000)
 const user=a.get('SELECT * FROM users')
 assert.equal(user.credential_version,1)
 const [algo,n,r,p,salt,hash]=user.password_hash.split('$')
 assert.ok(algo==='scrypt'&&n==='131072'&&r==='8'&&p==='1')
 assert.ok(Buffer.from(salt,'base64url').length>=16&&Buffer.from(hash,'base64url').length>=32)
 for(const code of [invite,issued.data.recovery])assert.ok(Buffer.from(code,'base64url').length>=16)
 assert.ok(Buffer.from(issued.token,'base64url').length>=32)
 const bytes=fields(a.db)
 for(const value of [password,invite,issued.data.recovery,issued.token,issued.data.page])
   assert.ok(!bytes.includes(value))
 assert.deepEqual(Object.keys(issued.data).sort(),['page','recovery','sessionId','username'])
 assert.ok(!JSON.stringify(issued.data).includes(issued.token))
})
test('A02 规范化重名不吞码，同密独立盐，按 Unicode 字符计长度且密码保留首尾空格',async t=>{
 const a=setup(t),password=' '+secret().slice(0,12)+'🍐 '
 const one=await a.auth(registration(a.invite(),password))
 const invite=a.invite()
 await denied(a.auth(registration(invite,password,normalized)),409)
 const other=await a.auth(registration(invite,password,'新'.repeat(24)))
 assert.ok(identity(a,context(one))!==identity(a,context(other)))
 assert.equal(a.get('SELECT count(DISTINCT password_hash) n FROM users').n,2)
 await denied(a.auth(login(password.trim())))
 assert.ok(identity(a,context(await a.auth(login(password))))===identity(a,context(one)))
 const fresh=a.invite()
 for(const username of ['短','甲'.repeat(25),'甲 乙','甲-乙','👋👋'])
   await denied(a.auth(registration(fresh,password,username)),400)
 for(const length of [14,129])await denied(a.auth(registration(fresh,'🌿'.repeat(length),'春分')),400)
 const long=Array.from({length:4},secret).join('')
 assert.ok((await a.auth(registration(fresh,long,'春分'))).data.recovery)
})
test('A02 邀请按提交时点过期，登录表失败连同用户与邀请码一并回滚',async t=>{
 const a=setup(t),password=secret(),expiredJob=registration(a.invite(),password)
 assert.throws(()=>createAccounts(a.db),e=>e.status===503&&!e.message.includes('users'))
 a.advance(7*day-1)
 const pending=a.auth(expiredJob)
 a.advance(1)
 await denied(pending,409)
 a.untouched()
 const job=registration(a.invite(),password)
 a.db.exec("CREATE TRIGGER reject_session BEFORE INSERT ON auth_sessions BEGIN SELECT RAISE(ABORT,'synthetic failure');END")
 await assert.rejects(a.auth(job),e=>e.status===503&&!e.message.includes('synthetic'))
 a.untouched()
 a.db.exec('DROP TRIGGER reject_session')
 await a.auth(job)
 assert.equal(a.count('users'),1)
 assert.equal(a.count('auth_sessions'),1)
})
test('A04 错密、未知用户及错恢复码统一拒绝，连续五次后跨来源与实例冷却五分钟',async t=>{
 const a=setup(t),password=secret()
 await a.auth(registration(a.invite(),password))
 const wrong=secret()
 const message=async job=>{
   try{await a.auth(job)}catch(e){assert.equal(e.status,401);return e.message}
   assert.fail('应当拒绝')
 }
 const unknown=await message(login(wrong,'不知道'))
 assert.ok(unknown===await message(login(wrong)))
 assert.ok(unknown===await message({type:'resetPassword',username:name,recovery:a.invite(),newPassword:wrong}))
 for(let i=0;i<3;i++)await denied(a.auth(login(wrong,i%2?name:normalized),{source:'local-'+i}))
 const b=a.reconnect()
 a.advance(5*minute-1)
 await denied(b.auth(login(password)),429)
 a.advance(1)
 await b.auth(login(password))
 await denied(a.auth(login(wrong)))
})
test('A04 不同用户名共享来源限制，限时结束后恢复，拒绝越权字段',async t=>{
 const a=setup(t,{sourceLimit:2})
 const source=secret()
 for(const n of [0,1])await denied(a.auth(login('',name+n),{source}))
 await denied(a.auth(login('',name+2),{source}),429)
 await denied(a.auth(login('',name+2),{source:'other'}))
 a.advance(minute)
 await denied(a.auth(login('',name+2),{source}))
 for(const extra of ['owner','userId','sessionId','model','version','page','extra'])
   await denied(a.auth({...login(secret()),[extra]:'x'}),400)
 for(const type of ['invite','constructor','toString','__proto__'])await denied(a.auth({type}),400)
 assert.ok(!fields(a.db).includes(source))
})
test('A04 会话独立且不滚动续期，换人撤销旧设备，页面值不可混用',async t=>{
 const a=setup(t),password=secret()
 const initial=await a.auth(registration(a.invite(),password))
 const one=context(initial)
 const other=await a.auth(login(password)),two=context(other)
 const id=identity(a,one)
 assert.ok(identity(a,two)===id&&one.page!==two.page&&initial.data.sessionId!==other.data.sessionId)
 assert.equal(initial.maxAge,30*day/1000)
 expired(a,{...one,page:two.page})
 expired(a,{token:one.token})
 await denied(a.auth({type:'me'},{...two,page:one.page}))
 const who=await a.auth({type:'me'},{token:one.token})
 assert.deepEqual(Object.keys(who.data).sort(),['page','sessionId','username'])
 assert.ok(who.data.page===one.page&&who.data.sessionId===initial.data.sessionId)
 const different=context(await a.auth(registration(a.invite(),secret(),'风声'),one))
 expired(a,one)
 assert.ok(identity(a,different)!==id&&identity(a,two)===id)
 const replacement=context(await a.auth(login(password),different))
 expired(a,different)
 const out=await a.auth({type:'logout'},replacement)
 assert.ok(out.token===null&&out.maxAge===0)
 expired(a,replacement)
 a.advance(30*day-1)
 assert.ok((await a.auth({type:'me'},two)).data.page===two.page)
 a.advance(1)
 expired(a,two)
 await denied(a.auth({type:'me'},{token:two.token}))
 assert.ok(a.requireUser(id)===id)
})
test('A04 退出全部阻止异步旧密码登录和改密在撤销后提交',async t=>{
 const a=setup(t),password=secret()
 const one=context(await a.auth(registration(a.invite(),password)))
 const two=context(await a.auth(login(password)))
 const pending=Promise.allSettled([
   a.auth(login(password)),
   a.auth({type:'changePassword',password,newPassword:secret()},two)
 ])
 await a.auth({type:'logoutAll'},one)
 const results=await pending
 assert.ok(results.every(x=>x.status==='rejected'&&x.reason.status===401))
 expired(a,one)
 expired(a,two)
 assert.ok((await a.auth(login(password))).data.sessionId)
})
test('A04 改密撤销全端，换码核验当前密码，并发找回仅一个成功且身份不变',async t=>{
 const a=setup(t),password=secret(),changed=secret()
 const reg=await a.auth(registration(a.invite(),password)),one=context(reg)
 const id=identity(a,one),two=context(await a.auth(login(password)))
 const result=await a.auth({type:'changePassword',password,newPassword:changed},one)
 assert.ok(result.token===null&&result.data.ok)
 expired(a,one)
 expired(a,two)
 await denied(a.auth(login(password)))
 const active=context(await a.auth(login(changed)))
 await denied(a.auth({type:'rotateRecovery',password},active))
 const rotation=await a.auth({type:'rotateRecovery',password:changed},active)
 assert.ok(rotation.data.ok&&rotation.data.recovery!==reg.data.recovery)
 assert.ok(identity(a,active)===id)
 const reset=(recovery,newPassword)=>({type:'resetPassword',username:name,recovery,newPassword})
 await denied(a.auth(reset(reg.data.recovery,secret())))
 const passwords=[secret(),secret()]
 const attempts=await Promise.allSettled(passwords.map(p=>a.auth(reset(rotation.data.recovery,p))))
 const index=singleWinner(attempts)
 assert.equal(attempts[1-index].reason.status,401)
 const updated=attempts[index].value
 assert.ok(updated.token===null&&updated.data.recovery!==rotation.data.recovery)
 expired(a,active)
 await denied(a.auth(reset(rotation.data.recovery,secret())))
 await denied(a.auth(login(changed)))
 await denied(a.auth(login(passwords[1-index])))
 const current=context(await a.auth(login(passwords[index])))
 assert.ok(identity(a,current)===id)
 await a.auth(reset(updated.data.recovery,secret()))
 expired(a,current)
})
test('A04 注销重新验密，忙碌拒绝时恢复事务，注销后同名得到新身份',async t=>{
 let block=true
 const a=setup(t,{removeOwner(id){
   assert.ok(a.db.isTransaction)
   a.db.prepare('DELETE FROM owned WHERE owner=?').run(id)
   if(block)throw Object.assign(Error('details'),{status:409})
 }})
 a.db.exec('CREATE TABLE owned(owner TEXT)')
 const password=secret(),ctx=context(await a.auth(registration(a.invite(),password)))
 const id=identity(a,ctx),job={type:'deleteAccount',password,confirm:true}
 a.db.prepare('INSERT INTO owned VALUES(?)').run(id)
 await denied(a.auth({...job,confirm:false},ctx),400)
 await denied(a.auth({...job,password:secret()},ctx))
 await denied(a.auth(job,ctx),409)
 assert.ok(identity(a,ctx)===id&&a.count('owned')===1)
 block=false
 await a.auth(job,ctx)
 expired(a,ctx)
 assert.throws(()=>a.requireUser(id),{status:401})
 for(const table of ['users','auth_sessions','owned'])assert.equal(a.count(table),0)
 const fresh=context(await a.auth(registration(a.invite(),password)))
 assert.ok(identity(a,fresh)!==id)
})

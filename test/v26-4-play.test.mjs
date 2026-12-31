import test from 'node:test'
import {readdirSync,readFileSync,realpathSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join,basename} from 'node:path'
import {pathToFileURL} from 'node:url'
import {sandbox264} from './v26-4-fixture.mjs'
import {first,next,peer,check,same,read} from './v26-fixture.mjs'

// Pin the reference implementation, not a running instance or a mutable branch.
async function baseline(){
 const dir=process.env.QJ263_BASELINE
 check(dir?.includes('/.build/')&&basename(dir)==='6bc095b'&&realpathSync(dir)===dir,'使用 test/v26-4-review.zsh 准备独立基线')
 const hash=createHash('sha256')
 for(const name of [...readdirSync(dir).filter(f=>f.endsWith('.mjs')).sort(),
   'tools/v26-local.mjs','test/v26-fixture.mjs','test/v25-0-fixture.mjs','test/v24-fixture.mjs','test/fixtures.mjs']){
   const path=join(dir,name)
   check(path===realpathSync(path))
   hash.update(name+'\0').update(readFileSync(path))
 }
 check(hash.digest('hex')==='471337c8ccc82e37618b35fde670d745d1501e38e645077c9871e78fd01af10a')
 return import(pathToFileURL(join(dir,'test/v26-fixture.mjs')))
}
function capture(h,packets){
 const inspect=h.inspectBody
 h.inspectBody=(kind,body)=>{packets.push([kind,body]);inspect(kind,body)}
 h.director='  潮水沿石阶慢慢退去。\r\n秘密代号：霜灯。\n  '
 h.open='  南边的海雾散了。\r\n有人向岸边走来。  '
 return h
}
function records(file){
 return read(file,db=>['SELECT rev,manual,checksum FROM sessions','SELECT doc FROM profiles',
   'SELECT start,cutoff,edition,body FROM memories','SELECT turn,player,reply FROM messages ORDER BY turn']
   .map(sql=>db.prepare(sql).all()))
}
for(const mode of ['explore','create'])test('A10 '+mode+' 8 轮与 6bc095b 对照 10 对实际请求、专属规则和记忆',async t=>{
 const base=await baseline(),before=[],after=[]
 const h=capture(peer(),after),prior=capture(base.peer(),before)
 const left=await base.sandbox(t,{request:prior.request,inspectBody:prior.inspectBody})
 const right=await sandbox264(t,{h})
 const a=left.client(),b=right.client(),c=right.client()
 await a.register()
 const who=await b.register()
 check((await c.auth('login',who)).status===200)
 const begin={...first('  灯塔边听潮。\r\n只写现场。🐚  '),worldMode:mode}
 let x=await a.act(begin),y=await b.act(begin,{stream:true})
 const {id,rev,meta_rev}=y
 const title='仅在目录可见的标题'
 const edit=await c.act({type:'rename',id,meta_rev,title})
 const trash=await b.act({type:'trash',id,rev,meta_rev:edit.item.meta_rev})
 await c.act({type:'untrash',id,meta_rev:trash.item.meta_rev})
 same(after,before,'开局最终请求逐字比较')
 for(let i=2;i<=8;i++){
   h.chat=prior.chat=i===2?'潮声未变。':('第'+i+'段。').padEnd(3400,'水')
   const input='  第'+i+'次听潮。\n保留原话。  '
   const current=i%2?b:c
   y=await current.act({type:'restore',id})
   check(y.restore_rev===1&&y.title===title&&y.rev===i-1)
   x=await a.act(next(x,input))
   y=await current.act(next(y,input),{stream:true})
   same(x.turns,y.turns,'完整历史')
   same(after,before,'逐阶段原始 JSON 相同')
 }
 same(after.map(([k])=>k),['director','open',...Array(5).fill('chat'),'compress','chat','chat'])
 check(after.every(([,body])=>![title,who.username,right.config.policy.batch,'restore_rev'].some(v=>body.includes(v))))
 same(records(left.path),records(right.path),'专属规则、配置、记忆和历史')
 check(left.count()===10&&right.count()===10&&h.calls.every(v=>v.secure)&&prior.calls.every(v=>v.secure))
 await right.close()
 const restarted=await sandbox264(t,{configFile:right.configFile})
 check(restarted.count()===10&&restarted.h.calls.length===0)
 t.diagnostic('10/10 正文逐字相同，整理 1 次，计量 10，重启 0')
})

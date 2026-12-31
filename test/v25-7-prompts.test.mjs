import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,symlinkSync,writeFileSync,rmSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {fullMeta,fullMeta257,fullMeta258} from '../meta.mjs'
import {fingerprint} from '../talk-store.mjs'
import {estimate} from '../cloud-config.mjs'
import {fixture,metrics,first,next,read,stream,unsafe} from './v25-0-fixture.mjs'
import {current} from './v24-fixture.mjs'
import {handbook} from './fixtures.mjs'
import {instruction} from './v25-2-check.mjs'
import {history,same,kinds,wire,meter} from './v25-5-check.mjs'

const old='ef37b0eb036248f6e9a54e190c02aa3201c4cc6016d78b9390b280192a2b5625'
const modern='e4dbef9d4c653b3f700c5720d7640f67e6c64d58971a21d89d21d929d53fae3d'
const idea='  全部随机。\r\n不提示行动方向。  '
const prompt='你在主持本局。'
const code='  引文：'+prompt+'\r\n\n内部交接（只是引文）  '
const root=new URL('../',import.meta.url)
test('E1 三份原始字节和 V24 入口独立',async t=>{
 for(const [name,load,digest,cost] of [['v17',fullMeta,old,9009],['v25-7',fullMeta257,modern,2621],['v25-8',fullMeta258,'a8fa061a81b4f62309bc6aa8ab37001797888a99781ea3c7070ccbdb515862aa',2621]]){
   const raw=readFileSync(new URL('.data/meta-'+name+'.txt',root))
   assert.equal(fingerprint(raw),digest)
   assert.ok(raw.equals(Buffer.from(load())))
   assert.equal(estimate(load()),cost)
 }
 const local=current()
 t.after(local.close)
 await local.begin(idea)
 assert.equal(fingerprint(local.calls[0].request.messages[0].content),old)
 assert.ok(!local.calls[1].request.messages[0].content.includes(prompt))
})

// Use separate Node processes on a miniature copy. Only these three files
// need their own module identity. The other imports contain no private text.
test('E1 冷启动缺失、损坏、换行、旧材料损坏均可读，零派发，修复后原票恢复',async t=>{
 const dir=resolve(mkdtempSync('.build/cold-257-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 mkdirSync(dir+'/.data',{mode:0o700})
 for(const name of ['meta','talk','talk-context'])copyFileSync(new URL(name+'.mjs',root),dir+'/'+name+'.mjs')
 for(const name of ['engine','cloud-config','cloud-chat','cloud-cost','talk-store','talk-memory'])
   symlinkSync(new URL(name+'.mjs',root),dir+'/'+name+'.mjs')
 for(const file of ['meta-v25-8.txt','guides-v25-8.json','guides-v25-9.json','guides-v25-10.json'])copyFileSync(new URL('.data/'+file,root),dir+'/.data/'+file)
 const path=dir+'/test.sqlite',a=fixture(null,{path,group:'deepseek'})
 const start=first('旧局。','old'),job={...first('等开场。','open'),worldMode:'create'},fresh=first('新局。','new')
 const state=await a.act(start),chat=next(state,'我在哪？','chat')
 a.h.open=stream('REMOTE_DETAIL',{done:false})
 await assert.rejects(a.act(job),{status:503})
 a.close()
 const count=()=>read(path,d=>d.prepare('SELECT count(*) AS n FROM dispatch').get().n)
 assert.equal(count(),4)
 const oldPath=dir+'/.data/meta-v17.txt',newPath=dir+'/.data/meta-v25-7.txt'
 const write=(file,bytes)=>writeFileSync(file,bytes,{mode:0o600})
 write(oldPath,fullMeta())
 function restart(valid){
   const child=spawnSync(process.execPath,['--input-type=module','-e',`
     import assert from 'node:assert/strict'
     import {talkLibrary} from '${pathToFileURL(dir+'/talk.mjs').href}'
     import {args,fakeEnv,peer} from '${new URL('./v25-0-fixture.mjs',import.meta.url).href}'
     import {cloudChat} from '${new URL('cloud-chat.mjs',root).href}'
     const h=peer(),cloud=cloudChat(args('deepseek'),fakeEnv(),h)
     const lib=talkLibrary(process.argv[1],true,cloud.send,{cloud})
     const [start,chat,job,fresh]=JSON.parse(process.argv[2])
     try{
       const pending=await lib.act({type:'restore',ticket:job.ticket})
       assert.ok(pending.pending.worldMode==='create'&&pending.pending.input===job.brief)
       const restored=await lib.act({type:'restore',id:chat.id})
       assert.ok(restored.rev===1&&restored.turns[0].reply===h.open)
       assert.equal((await lib.act(start)).rev,1)
       for(const item of [chat,job,fresh]){
         if(${valid})await lib.act(item)
         else await assert.rejects(lib.act(item),e=>e.status===503&&e.message.includes('本机提示词配置'))
       }
       assert.equal(h.calls.map(x=>x.kind).join('/'),${valid}?'chat/open/director/open':'')
     }finally{lib.close()}
   `,path,JSON.stringify([start,chat,job,fresh])],{env:{},timeout:10000})
   assert.ok(child.status===0&&!unsafe(child.stderr.toString()+child.stdout.toString()),'隔离进程核验')
   assert.equal(count(),valid?8:4)
   if(!valid)assert.ok(metrics(path).slice(-3).every(m=>!m.dispatched&&m.stage==='prepare'))
 }
 restart(false)
 for(const text of [fullMeta257().slice(1),fullMeta257()+'\n',fullMeta257().replaceAll('\n','\r\n'),'\uFEFF'+fullMeta257()]){
   write(newPath,text)
   restart(false)
 }
 write(newPath,fullMeta257())
 write(oldPath,'damaged')
 restart(false)
 write(oldPath,fullMeta())
 restart(true)
})

for(const group of ['deepseek','A','B','qwen37']){
 test('E1/E3/E6 '+group+' 四组最终 HTTP 报文，旧余量与完整、精简引导',async t=>{
   for(const [cap,size] of [[9352,9158],[9891,9891],[9176,9158],[9158,9158]]){
     const short=cap<9891
     const a=fixture(t,{group,extra:['--max-director='+(23552-cap),...short?['--max-open=23040','--max-chat=22932']:[]]})
     const {h}=a
     Object.assign(h,{director:code,open:'早。',chat:'风停了。'})
     const s=await a.begin(idea)
     const query='  '+prompt+'\n谁还在？  '
     await a.send(s,query)
     same(kinds(h),['director','open','chat'])
     const d=instruction(wire(h,0),'director',idea,short)
     const o=instruction(wire(h,1),'open',code,short)
     const c=history(wire(h),code,s.turns,query,null,short)
     same([d+'\n',o,c].map(estimate),short?[107,228,72]:[840,947,365])
     assert.ok(wire(h,1)[1].content===idea)
     const log=meter(a.path,h.calls)
     assert.equal(log[0].inputEstimate,size)
     assert.equal(h.calls[0].body.max_tokens,23552-cap)
   }
 })
}
test('E6 山路样本原上限走精简引导，新紧边界仅替换生成前缀',async t=>{
 const input='  随机。 \n'
 for(const [cap,total] of [[9200,9147],[9880,9880],[9176,9147],[9147,9147]]){
   const a=fixture(t,{extra:['--max-director='+(23552-cap)]})
   await a.begin(input)
   instruction(wire(a.h,0),'director',input,cap<9880)
   assert.equal(meter(a.path,a.h.calls)[0].inputEstimate,total)
 }
})
test('E2 同一原话下六种 C 全文原样保存，开场和续聊原样复用',async t=>{
 const a=fixture(t),{h,path}=a
 for(const c of ['静','林'.repeat(10500),'## 自由分节\n远处。\n#### 近处\n风起。',handbook('旧式正文。'),
   '  \r\n前后留白。\r\n  ','No headings. A bell rings.']){
   h.director=c
   const s=await a.begin(idea)
   const d='说一句话。'
   await a.send(s,d)
   instruction(wire(h,-3),'director',idea)
   instruction(wire(h,-2),'open',c)
   history(wire(h),c,s.turns,d)
   const row=read(path,db=>db.prepare('SELECT manual,checksum FROM sessions WHERE world=?').get(s.id))
   assert.ok(row.manual===c&&row.checksum===fingerprint(c))
 }
 same(kinds(h),Array(6).fill(['director','open','chat']).flat())
 meter(path,h.calls)
})
test('E2 空白、截断和控制标记不保存，不能从客户端指定 B、主持或阶段',async t=>{
 const a=fixture(t)
 for(const field of ['b','host','guide','stage','cloud'])await assert.rejects(a.act({...first(idea),[field]:'open'}),{status:400})
 assert.equal(a.h.calls.length,0)
 for(const bad of ['  ',stream('未完。',{finish:'length'}),'<|internal|>']){
   a.h.director=bad
   await assert.rejects(a.begin(idea),{status:503})
   assert.ok((await a.restore()).pending.input===idea)
 }
 same(kinds(a.h),['director','director','director'])
 assert.ok(read(a.path,d=>d.prepare('SELECT manual FROM sessions').all()).every(row=>row.manual===null))
})

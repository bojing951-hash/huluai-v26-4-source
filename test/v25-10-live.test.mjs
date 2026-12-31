// Never run a live command. All simulations use a required controlled
// transport and synthetic databases, outside both frozen production copies.
import test from 'node:test'
import assert from 'node:assert/strict'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {existsSync,mkdtempSync,mkdirSync,readFileSync,writeFileSync,lstatSync,symlinkSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {approval,controlledLab} from '../tools/v25-10-live.mjs'
import {compare,hash,versions,verifyWire} from '../tools/v25-10-audit.mjs'
import {environments} from '../tools/v25-10-env.mjs'
import {args,fakeEnv,first,next,peer,stream,read,write,unsafe} from './v25-0-fixture.mjs'

const root=resolve(fileURLToPath(new URL('../',import.meta.url)))
const dirs=existsSync(join(root,'.git'))?await environments():{9:resolve(root,'../752e9c6'),10:root}
const originalA='  我在学舍门口。\r\n只看街景。  '
const manual='  晨间邻院有人。秘密代号：SEALED_ARTIFACT。\r\n只说门前的日常。  '
const answer='门前的青石还湿着。'
const load=p=>JSON.parse(readFileSync(p,'utf8'))
const save=(p,value)=>writeFileSync(p,JSON.stringify(value),{mode:0o600})
const result=(h,stage)=>load(join(h.path(stage),'result.json'))
const batch=stage=>['original','cross'].includes(stage)?1:2
function setup(){
 const workspace=mkdtempSync(join(root,'.build','study2510-'))
 const calls=[]
 const h={workspace,calls,path:stage=>join(workspace,'batch-'+batch(stage),stage),
   input:stage=>join(workspace,'inputs',stage+'.json'),origin:join(workspace,'synthetic.sqlite')}
 h.request=async(url,{body,headers,redirect})=>{
   assert.ok(url==='https://api.deepseek.com/chat/completions'&&redirect==='error'&&
     headers.Authorization==='Bearer LAB_CONTROLLED_PLACEHOLDER')
   const message=JSON.parse(body),{model,max_tokens,messages}=message
   assert.ok(model==='deepseek-flash'&&message.thinking.type==='disabled')
   const kind=max_tokens===8192?'director':max_tokens===2048?'compress':messages.length>2?'chat':'open'
   calls.push({kind,body,message})
   const output=h.reply?.(kind,calls.length)??(kind==='director'?'   清晨。\r\n序号 '+calls.length+'。秘密代号：SEALED_ARTIFACT。  ':
     kind==='compress'?JSON.stringify({summary:'清晨。',changes:[],aliases:[],corrections:[]}):
     '门前有一位抄书人。第'+calls.length+'次受控结果。')
   return typeof output==='string'?stream(output,{model:'deepseek-v4.1-flash-1230',combined:true}):output
 }
 h.start=()=>controlledLab({...h,dirs})
 h.fill=(stage,player='我只问抄书人何时落锁。')=>{
   const path=h.input(stage)
   save(path,{...load(path),basis:'抄书人在门前。',player})
 }
 return h
}
async function prepareSource(h){
 // Create an independent synthetic source using the normal provider path.
 const v=(await versions(dirs))[9],p=peer()
 p.director=manual
 p.open=answer
 const cloud=v.cloudChat(args('deepseek'),fakeEnv(3,'original-control'),p)
 const f=v.talkLibrary(h.origin,true,cloud.send,{cloud})
 try{
   const s=await f.act({...first(originalA),worldMode:'create'})
   await f.act(next(s,'这句历史不能进入原局开场。'))
   read(h.origin,db=>assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='world_guide_versions'").get(),undefined))
   const spec={world:s.id,mode:'create',player:originalA}
   save(h.input('original'),spec)
   return spec
 }finally{f.close()}
}

test('真实授权要求批次、次数、费用和原局专项许可，拒绝隐式选项',()=>{
 const argv=['--run=original','--batch=1','--calls=8','--max-cny=0.78','--approve-deepseek','--approve-original']
 assert.deepEqual(approval(argv),{stage:'original',batch:1,maxCny:.78})
 for(const wrong of [[],argv.slice(0,-1),[...argv,'--retry'],['--run=unknown',...argv.slice(1)],
   ...['--batch=2','--calls=7','--max-cny=0.76','--max-cny=0.8abc','--max-cny=Infinity','--allow'].map(flag=>{
     const copy=argv.slice()
     copy[flag.startsWith('--batch')?1:flag.startsWith('--calls')?2:flag.startsWith('--max')?3:4]=flag
     return copy
   })])assert.equal(approval(wrong),undefined)
 const two=['--run=action','--batch=2','--calls=12','--max-cny=1.16','--approve-deepseek']
 assert.equal(approval(two).stage,'action')
 assert.equal(approval([...two,'--approve-original']),undefined)
})

test('8+12 次受控传输，原局零设计、四格交叉、三身份、同历史行动、逐轮恢复和盲看',async()=>{
 const h=setup(),lab=await h.start(),stages=['original','cross','roles','action','turn-1','turn-2','turn-3','turn-4']
 await prepareSource(h)
 const originHash=hash(readFileSync(h.origin))
 await lab.run('original')
 assert.equal(hash(readFileSync(h.origin)),originHash)
 assert.equal(result(h,'original').billing.dispatched,2)
 for(const {kind,message:{messages}} of h.calls){
   assert.equal(kind,'open')
   assert.ok(messages[0].content.startsWith(manual+'\n\n')&&messages.length===2&&messages[1].content===originalA)
   assert.ok(!JSON.stringify(messages).includes(answer)&&!JSON.stringify(messages).includes('不能进入原局开场'))
 }
 await lab.run('cross')
 assert.deepEqual(h.calls.map(c=>c.kind),['open','open','director','open','director','open','open','open'])
 await assert.rejects(lab.run('cross'))
 const a=result(h,'cross')
 assert.equal(a.comparisons.length,5)
 for(const [i,j] of [[1,3],[2,4]]){
   const open=a.samples[i-1].wire[1],other=a.samples[j-1].wire[0]
   assert.ok(open.C===other.C&&open.sha256!==other.sha256)
 }
 assert.equal(lab.report(1).dispatched,8)
 await lab.run('roles')
 for(const [i,stage] of stages.slice(3).entries()){
   const cold=await h.start()
   cold.next(stage)
   assert.equal(load(h.input(stage)).history.length,i+1)
   await assert.rejects(cold.run(stage))
   h.fill(stage,['  我只问抄书人何时落锁。\r\n不委托。  ','先比较，不做。','只尝试一下，最多一刻。','改变计划，先等到中午。','查询现在的完整处境。'][i])
   await cold.run(stage)
 }
 const logs=h.calls.map(c=>c.message.messages)
 assert.ok(logs[14].length===4&&logs[14][2].content.includes('第6次')&&logs[14][0].content!==logs[15][0].content)
 assert.ok(JSON.stringify(logs[14].slice(1))===JSON.stringify(logs[15].slice(1)))
 assert.ok(logs[19].length===12&&logs[19][4].content.includes('第16次')&&logs[19][10].content.includes('第19次'))
 assert.deepEqual(h.calls.slice(8).map(c=>c.kind),[...Array(3).fill(['director','open']).flat(),...Array(6).fill('chat')])
 assert.ok(h.calls.every(c=>c.message.max_tokens===(c.kind==='director'?8192:5120)))
 let count=0
 for(const stage of stages){
   const r=result(h,stage),path=join(h.path(stage),'reading')
   assert.equal(r.failed+r.withheld,0)
   for(const pair of r.comparisons)assert.equal(pair.result,'固定条件相同')
   for(const s of r.samples){
     assert.ok(s.calls.every(m=>m.source==='controlled'&&m.returnedModel==='deepseek-v4.1-flash-1230'&&m.input>0&&m.ms>=0))
     assert.ok(s.wire.every(w=>w.tier==='full'&&w.sha256===hash(h.calls[count++].body)))
   }
   const shown=readFileSync(join(path,'blind.txt'),'utf8')
   assert.ok(!unsafe(shown)&&!shown.includes('SEALED_ARTIFACT')&&!r.samples.some(s=>shown.includes(s.id)))
   assert.equal(load(join(path,'key.json')).length,r.successes)
   assert.equal(lstatSync(join(path,'blind.txt')).mode&0o777,0o600)
   await assert.rejects(lab.run(stage))
 }
 assert.equal(count,20)
 assert.equal(lab.report(2).dispatched,12)
 assert.equal(lab.report(2).estimateCny,null)
 assert.equal(h.calls.length,20)
 for(const [b,n,cap] of [[1,9,4],[1,10,4],[2,9,1],[2,10,11]]){
   read(join(h.workspace,'batch-'+b,n+'.sqlite'),db=>{
     assert.equal(db.prepare('SELECT cap FROM batches').get().cap,cap)
     assert.equal(db.prepare('SELECT count(*) n FROM dispatch').get().n,cap)
     assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok')
   })
 }
})

test('拒绝不匹配原局、授权材料注入、校验损坏和来源不符，零派发',async()=>{
 const h=setup(),lab=await h.start(),spec=await prepareSource(h)
 for(const p of [{mode:'explore'},{world:randomUUID()},{player:originalA.trim()},{C:manual}]){
   save(h.input('original'),{...spec,...p})
   await assert.rejects(lab.run('original'))
 }
 save(h.input('original'),spec)
 write(h.origin,db=>db.exec("UPDATE batches SET source='deepseek'"))
 await assert.rejects(lab.run('original'))
 write(h.origin,db=>db.exec("UPDATE batches SET source='controlled'; UPDATE sessions SET manual=manual||' '"))
 await assert.rejects(lab.run('original'))
 assert.equal(h.calls.length,0)
})

test('拒绝、截断、空回复、中断只记录首次错误，失败开场的设计仍可交叉，缺丁不补建',async()=>{
 const h=setup(),lab=await h.start()
 await prepareSource(h)
 const cases={1:{finish:'content_filter'},2:{finish:'length'},4:{},6:{done:false,usage:null}}
 h.reply=(_,i)=>cases[i]?stream(i===4?'':'不应公开的残片',{model:'deepseek-flash',...cases[i]}):undefined
 await lab.run('original')
 await lab.run('cross')
 const failed=['original','cross'].flatMap(stage=>result(h,stage).samples.filter(s=>s.status!=='ok').map(s=>s.status))
 assert.deepEqual(failed,['refusal','truncated','empty','interrupted'])
 for(const stage of ['original','cross']){
   const txt=readFileSync(join(h.path(stage),'reading','blind.txt'),'utf8')
   assert.ok(!txt.includes('残片'))
   await assert.rejects(lab.run(stage))
 }
 assert.throws(()=>lab.next('action'))
 await assert.rejects(lab.run('action'))
 assert.equal(lab.report(1).missingUsage,1)
 assert.equal(lab.report(1).failed,4)
 assert.equal(h.calls.length,8)
})

test('设计失败标出缺组，拒绝篡改丁组或将占位符当行动发送',async()=>{
 const h=setup(),lab=await h.start()
 h.reply=(_,i)=>i===1?stream('',{finish:'length',model:'deepseek-flash'}):undefined
 await lab.run('cross')
 assert.deepEqual(result(h,'cross').samples.map(s=>s.status),['truncated','ok','missing','ok'])
 lab.next('action')
 h.fill('action','向〔人名〕询问。')
 await assert.rejects(lab.run('action'))
 h.fill('action')
 write(join(h.workspace,'batch-1','10.sqlite'),db=>db.exec("UPDATE messages SET reply=reply||' '"))
 await assert.rejects(lab.run('action'))
 assert.equal(h.calls.length,4)
})

test('重复并发领取、未完成阶段、路径链接与错误运输均不能绕过授权',async()=>{
 const h=setup(),lab=await h.start()
 await assert.rejects(controlledLab({...h,dirs,request:null}))
 const races=await Promise.allSettled([lab.run('cross'),lab.run('cross')])
 assert.equal(races.filter(v=>v.status==='fulfilled').length,1)
 assert.equal(h.calls.length,6)
 mkdirSync(h.path('roles'),{mode:0o700})
 await assert.rejects(lab.run('action'))
 assert.deepEqual(lab.report(2).incomplete,['roles'])
 const other=setup(),instance=await other.start()
 symlinkSync(h.origin,join(other.workspace,'batch-1','9.sqlite'))
 await assert.rejects(instance.run('cross'))
 assert.equal(other.calls.length,0)
})

test('冻结条件和真实返回名称单独判定，拒绝不匹配的实际请求',async()=>{
 const v=(await versions(dirs))[10],state={A:'小镇。',mode:'explore',history:[]}
 const messages=[{role:'system',content:v.B},{role:'user',content:v.guide.exploreDirector+'\n'+state.A}]
 const m={id:'mock',kind:'director',model:'deepseek-flash',group:'deepseek',context:24576,config:{max_tokens:8192},
   inputEstimate:v.estimate(messages.map(x=>x.content).join('\n'))+24}
 const body={messages,max_tokens:8192,model:m.model,stream:true,stream_options:{include_usage:true},thinking:{type:'disabled'}}
 const verify=(s,b)=>verifyWire(v,s,'director',JSON.stringify(b),m)
 const a={...verify(state,body),returnedModel:m.model,status:'ok'}
 assert.throws(()=>verify({...state,A:state.A+' '},body))
 assert.throws(()=>verify({...state,mode:'create'},body))
 assert.throws(()=>verify(state,{...body,max_tokens:4096}))
 for(const [change,reason] of [[{returnedModel:null},'返回模型未知'],[{returnedModel:'another'},'返回模型不同'],
   [{tier:'brief'},'档位混杂'],[{C:'different'},'固定条件不符'],[{params:{}},'固定条件不符']])
   assert.equal(compare(a,{...a,...change},'host'),reason)
})

test('长回复按原机制整理，派发占用第二批，余量不足时保留最后一轮缺项',async()=>{
 const h=setup(),lab=await h.start()
 h.reply=kind=>['chat','open'].includes(kind)?'门前有抄书人。'+'竹'.repeat(3500):undefined
 await lab.run('cross')
 await lab.run('roles')
 for(const stage of ['action','turn-1','turn-2','turn-3']){
   lab.next(stage)
   h.fill(stage)
   await lab.run(stage)
 }
 assert.equal(lab.report(2).dispatched,12)
 const last=result(h,'turn-3').samples[0]
 assert.deepEqual(last.calls.map(m=>m.kind),['compress','chat'])
 assert.equal(last.status,'ok')
 assert.equal(last.wire[0].tier,'memory')
 lab.next('turn-4')
 h.fill('turn-4')
 await assert.rejects(lab.run('turn-4'))
 assert.deepEqual(lab.report(2).notRun,['turn-4'])
 assert.equal(h.calls.length,18)
})

test('不同阶段共用批次锁，丢失已领用的库不能重置计数',async()=>{
 const h=setup(),lab=await h.start()
 await prepareSource(h)
 const jobs=await Promise.allSettled([lab.run('original'),lab.run('cross')])
 assert.deepEqual(jobs.map(x=>x.status),['fulfilled','rejected'])
 assert.equal(h.calls.length,2)
 write(join(h.workspace,'batch-1','9.sqlite'),db=>db.exec('DELETE FROM dispatch; DELETE FROM calls'))
 await assert.rejects(lab.run('cross'))
 assert.equal(h.calls.length,2)
})

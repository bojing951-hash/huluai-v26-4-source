// Offline provider contract. No credentials or stored material from live worlds.
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {isDeepStrictEqual} from 'node:util'
import {fullMeta,fullMeta257,fullMeta258} from '../meta.mjs'
import {memorySchema} from '../talk-memory.mjs'
import {profile,estimate,settings,validateProfile} from '../cloud-config.mjs'
import {accepts,flash} from '../model-providers.mjs'
import {price} from '../cloud-cost.mjs'
import {groupedUsage,report} from '../v25-report.mjs'
import {stream,first,next,fixture,service,metrics,read,privateC,args,fakeEnv,summary,unsafe} from './v25-0-fixture.mjs'

const group='deepseek'
const ds=(t,options={})=>fixture(t,{group,...options})
const terminal={prompt_tokens:220,completion_tokens:44,total_tokens:264,prompt_cache_hit_tokens:190,prompt_cache_miss_tokens:30}
const wire=(text,usage=terminal,model=flash)=>stream(text,{model,usage,combined:true})
test('DeepSeek 启动不需要百炼环境，凭据和授权开关隔离，兼容接口只认服务端配置',()=>{
 const env=fakeEnv()
 delete env.DASHSCOPE_API_KEY
 delete env.DASHSCOPE_WORKSPACE_ID
 const conf=settings(args(group),env,true)
 assert.ok(conf.url==='https://api.deepseek.com/chat/completions'&&conf.key===env.DEEPSEEK_API_KEY&&conf.source==='controlled')
 assert.throws(()=>settings(args(group),{...fakeEnv(),DEEPSEEK_API_KEY:''},true),/DEEPSEEK_API_KEY/)
 assert.throws(()=>settings(args('A'),env,true),/WORKSPACE/)
 for(const flag of ['--model=other','--provider=other','--url=https://other.invalid','--profile=B'])
   assert.throws(()=>settings(args(group,[flag]),env,true))
 for(const [name,approval] of [[group,'approved'],['A','deepseek']]){
   const child=spawnSync(process.execPath,['server.mjs',...args(name)],{env:{...fakeEnv(),QIANJING_V25_LIVE:approval},encoding:'utf8',timeout:3500})
   assert.ok(child.status===1&&child.stderr.includes('未明确')&&!unsafe(child.stderr))
 }
 const p=profile(group)
 assert.throws(()=>validateProfile({...p,provider:'bailian-beijing'}))
 assert.throws(()=>validateProfile({...p,models:profile('A').models}))
 assert.throws(()=>profile('__proto__'))
 assert.ok(accepts({profiles:{example:{chat:'example-lite'}}},'example-lite','example-lite'))
})
test('DeepSeek 四阶段原文、JSON 快照和估算对齐，实际报文不携带其他供应商参数',async t=>{
 const adapter=[]
 const {begin,send,h,path}=ds(t,{inspect:(kind,messages)=>adapter.push({kind,messages})})
 const setting='从今天起周二交班。'
 h.open='云'.repeat(19100)
 h.compress=summary('排班已确认。',{changes:[{ref:0,key:'时间',kind:'规则',source:1,quote:setting}]})
 const s=await begin(setting)
 const b=await send(s,'什么时候交班？')
 await send(b,'继续。')
 assert.deepEqual(h.calls.map(c=>c.kind),['director','open','compress','chat','chat'])
 const logs=metrics(path)
 for(const [i,{kind,url,secure,body}] of h.calls.entries()){
   assert.ok(secure&&url==='https://api.deepseek.com/chat/completions')
   assert.ok(body.model===flash&&body.thinking?.type==='disabled'&&body.stream&&body.stream_options.include_usage)
   assert.ok(!('enable_thinking' in body)&&!('tools' in body))
   assert.ok(isDeepStrictEqual(adapter[i],{kind,messages:body.messages}))
   const content=body.messages[0].content
   if(kind==='director')assert.ok(content===fullMeta())
   else assert.ok(![fullMeta(),fullMeta257(),fullMeta258()].some(b=>content.includes(b.slice(0,32))))
   if(kind==='compress'){
     assert.ok(isDeepStrictEqual(body.response_format,{type:'json_object'}))
     assert.ok(content.includes('JSON')&&content.includes(JSON.stringify(memorySchema)))
     assert.equal(logs[i].inputEstimate,estimate(body.messages.map(m=>m.content).join('\n'))+body.messages.length*12)
   }else assert.ok(!body.response_format)
   if(kind==='chat'||kind==='open')assert.ok(content.startsWith(privateC+'\n\n'))
   if(kind==='chat')assert.ok(content.includes(setting)&&content.includes('"cutoff":1'))
   assert.ok(logs[i].group===group&&logs[i].returnedModel===flash&&logs[i].source==='controlled')
 }
 const stored=read(path,d=>d.prepare('select doc from profiles').get().doc)
 assert.ok(!unsafe(stored)&&!unsafe(JSON.stringify(logs))&&JSON.parse(stored).provider==='deepseek')
 const r=report(path)
 assert.ok(r.reserved===5&&r.groups.length===4&&r.groups.every(g=>g.model===flash&&g.group===group&&g.knownEstimateCny===null))
})
test('DeepSeek 末包合并用量、命中数据交叉核对和未知用量',async t=>{
 const {begin,send,h,path}=ds(t)
 h.open=wire('风停了。',terminal,'DeepSeek-V4.1-Flash-1214')
 let s=await begin('山下。')
 const m=metrics(path).at(-1)
 assert.deepEqual([m.input,m.output,m.cached],[220,44,190])
 for(const [usage,expected] of [[null,null],[{...terminal,prompt_cache_hit_tokens:undefined},190],
   [{...terminal,prompt_cache_miss_tokens:32},null],[{...terminal,prompt_tokens_details:{cached_tokens:10}},null]]){
   h.chat=wire('桥下。',usage)
   s=await send(s,'看看。')
   assert.equal(metrics(path).at(-1).cached,expected)
 }
 assert.equal(report(path).groups.find(g=>g.stage==='chat').usagePending,3)
})
test('DeepSeek 整理空白、非法证据及跨包中断保留输入，原票重试不再生成设定',async t=>{
 const {h,act,path,restore}=ds(t)
 const job=first('小城。')
 h.open=stream('REMOTE_DETAIL',{done:false,combined:true})
 await assert.rejects(act(job),/设定已保存/)
 h.open='风'.repeat(26500)
 const a=await act(job),q=next(a,'回家。')
 for(const broken of ['   ','{',summary('记录。',{changes:[{ref:0,key:'任务',kind:'规则',quote:'伪造的依据。',source:1}]})]){
   h.compress=broken
   await assert.rejects(act(q))
   const held=await restore(a.id)
   assert.ok(held.rev===1&&held.pending.input===q.action)
 }
 h.compress=summary()
 assert.equal((await act(q)).rev,2)
 assert.equal(h.calls.filter(c=>c.kind==='director').length,1)
 assert.equal(read(path,d=>d.prepare('select count(*) n from memories').get().n),1)
 const parts=h.calls.filter(c=>c.kind==='compress').slice(-2).map(c=>JSON.parse(c.body.messages[1].content))
 assert.ok(parts[0].part===1&&parts[1].part===2&&parts[1].draft)
})
test('跨供应商重启只读，不给另一供应商发送设定或草稿，切回后原票继续',async t=>{
 for(const [from,to] of [[group,'A'],['B',group]]){
   const a=fixture(t,{group:from})
   const s=await a.begin('河岸。')
   const input=next(s,'乘船。')
   a.close()
   const b=fixture(t,{group:to,path:a.path,batch:'another'})
   assert.ok(isDeepStrictEqual((await b.restore(s.id)).turns,s.turns))
   await assert.rejects(b.act(input),/切回原服务/)
   assert.equal(b.h.calls.length,0)
   assert.equal(report(a.path,'another').reserved,0)
   b.close()
   const c=fixture(t,{group:from,path:a.path})
   const v=await c.act(input)
   assert.ok(v.rev===2&&c.h.calls.length===1&&c.h.calls[0].body.model===profile(from).models.chat)
 }
})
test('DeepSeek 余额不足、模型错配及泄露不补发，独立批次上限在重启后仍生效',async t=>{
 const a=await service({group,cap:5})
 t.after(a.close)
 await a.post({type:'restore'})
 const world=(await a.post(first('北岸。'))).data
 const q=next(world,'我看看。')
 for(const [reply,error] of [[{status:402},'balance'],[wire('REMOTE_DETAIL',terminal,'deepseek-v4-pro'),'unavailable'],['霜灯。','private']]){
   a.h.chat=reply
   const r=await a.post(q)
   assert.ok(r.status===503&&!unsafe(r.raw))
   assert.equal(metrics(a.path).at(-1).error,error)
 }
 assert.equal(a.h.calls.length,5)
 assert.equal((await a.post({type:'restore',id:world.id})).data.rev,1)
 await a.close()
 const b=ds(t,{path:a.path,cap:5})
 await assert.rejects(b.begin('海边。'),/上限/)
 assert.equal(b.h.calls.length,0)
})
test('DeepSeek 与百炼报价分开，缓存不重复加，高峰及节假日不确定时给区间',()=>{
 const base={model:flash,input:10000,output:1000,cached:5000,ms:2000,started:Date.parse('2026-12-28T08:00:00+08:00')}
 const a=price(base)
 assert.ok(Math.abs(a.estimateCny-.0091)<1e-10)
 assert.equal(price({...base,cached:null}).pricePending,'cacheUsage')
 const b=price({...base,started:Date.parse('2026-12-28T09:00:00+08:00')})
 assert.ok(b.pricePending==='period'&&b.minCny===a.estimateCny&&b.maxCny===2*a.estimateCny)
 assert.equal(price({...base,started:Date.parse('2026-12-27T09:00:00+08:00')}).estimateCny,a.estimateCny)
 assert.equal(price({...base,started:Date.parse('2026-12-28T08:59:59+08:00')}).pricePending,'period')
 const g=groupedUsage([a,b].map(p=>({doc:JSON.stringify({...base,...p,source:'deepseek',group,kind:'chat',status:'ok',dispatched:true})})))[0]
 assert.ok(g.knownEstimateCny===a.estimateCny&&g.pendingRangeCny.samples===1&&g.pricePending===1&&g.actualCny===null)
})
test('纯 3.7 低价候选使用与 A/B 相同的服务端注册接口，不影响原配置',async t=>{
 const a=fixture(t,{group:'qwen37'})
 await a.send(await a.begin('清晨。'),'继续。')
 assert.ok(a.h.calls.length===3&&a.h.calls.every(c=>c.secure&&c.body.model==='qwen3.7-flash'&&c.body.enable_thinking===false))
 assert.ok(profile('A').models.director==='qwen3.8-flash'&&profile('B').models.chat==='qwen3.8-flash')
})

test('受控测试始终隔离真实钥匙串，授权关闭时不读取密钥',()=>{
 const env={...fakeEnv(),QIANJING_V25_KEYCHAIN:'1'}
 assert.ok(settings(args(group),env,true).key===env.DEEPSEEK_API_KEY)
 assert.throws(()=>settings(args(group),{...env,DEEPSEEK_API_KEY:undefined},true),/DEEPSEEK_API_KEY/)
 assert.throws(()=>settings(args(group),env),/未明确/)
})
test('macOS 启动保留临时输入，启用钥匙串后不再要求输入或传递明文',{skip:process.platform!=='darwin'},async()=>{
 const {copyFileSync,mkdirSync,mkdtempSync,writeFileSync}=await import('node:fs')
 const dir=mkdtempSync('.build/ds-launch-'),script='启动千境-DeepSeek.command'
 copyFileSync(script,dir+'/'+script)
 // Never launch the real server. Only assert the environment at the boundary.
 writeFileSync(dir+'/server.mjs',`
 const {DEEPSEEK_API_KEY:key,QIANJING_V25_LIVE:live,QIANJING_V25_LIMIT:cap}=process.env
 if(key!=='DS_CONTROLLED_PLACEHOLDER'||live!=='deepseek'||cap!=='3'||process.argv.includes(key)||
    process.argv.slice(2).join(' ')!=='--test-store --v25 --profile=deepseek')process.exit(2)
 console.log('launch-checked')
 `)
 for(const key of ['',fakeEnv().DEEPSEEK_API_KEY]){
   const r=spawnSync('./'+script,{cwd:dir,encoding:'utf8',timeout:3500,input:key+'\n',env:{PATH:process.env.PATH,HOME:process.env.HOME}})
   assert.ok(r.status===0&&r.stdout.includes('launch-checked')===!!key&&!unsafe(r.stdout+r.stderr))
 }
 mkdirSync(dir+'/.data')
 writeFileSync(dir+'/.data/v25-deepseek.keychain','')
 writeFileSync(dir+'/server.mjs',`
 if(process.env.QIANJING_V25_KEYCHAIN!=='1'||process.env.DEEPSEEK_API_KEY||
    process.env.QIANJING_V25_BATCH!=='deepseek-first'||process.env.QIANJING_V25_LIMIT!=='3')process.exit(2)
 console.log('keychain-checked')
 `)
 for(let i=0;i<2;i++){
   const r=spawnSync('./'+script,{cwd:dir,encoding:'utf8',timeout:3500,input:'',env:{PATH:process.env.PATH,HOME:process.env.HOME,...fakeEnv()}})
   assert.ok(r.status===0&&r.stdout.includes('keychain-checked')&&!unsafe(r.stdout+r.stderr))
 }
})

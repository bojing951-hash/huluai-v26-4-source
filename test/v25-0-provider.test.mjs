import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {mkdtempSync} from 'node:fs'
import {resolve} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {launchCloud} from '../server.mjs'
import {fullMeta,fullMeta257,fullMeta258} from '../meta.mjs'
import {memorySchema} from '../talk-memory.mjs'
import {profile,validateProfile,estimate,settings,SetupError} from '../cloud-config.mjs'
import {qwen as models} from '../model-providers.mjs'
import {price} from '../cloud-cost.mjs'
import {report} from '../v25-report.mjs'
import {stream,data,chunk,tail,first,next,fixture,service,peer,metrics,file,read,privateC,args,fakeEnv,unsafe} from './v25-0-fixture.mjs'

test('E1 显式入口、独立数据库、无本机依赖及浏览器不可指定配置',async t=>{
 const prior=globalThis.fetch
 const requested=[]
 t.mock.method(globalThis,'fetch',(url,...rest)=>{
   const u=new URL(url)
   assert.ok(u.hostname==='127.0.0.1'&&u.port!=='18672')
   requested.push(u.port)
   return prior(url,...rest)
 })
 const root=process.cwd(),db=resolve(file())
 // No local runtime, tokenizer or GGUF in the isolated working directory.
 process.chdir(mkdtempSync('.build/empty-'))
 t.after(()=>process.chdir(root))
 const {url,server,post,path,h,close}=await service({path:db})
 t.after(close)
 const r=await fetch(url)
 assert.ok(r.ok&&(await r.text()).includes('talk.js'))
 await post({type:'restore'})
 assert.equal(h.calls.length,0)
 assert.equal(server.address().address,'127.0.0.1')
 assert.equal(read(path,d=>d.prepare('PRAGMA application_id').get().application_id),0x514a0025)
 for(const key of ['profile','model','key','apiKey','endpoint','url','budget','headers']){
   assert.equal((await post({...first('甲'),[key]:'bad'})).status,400)
 }
 assert.equal(h.calls.length,0)
 assert.equal((await post(first('河岸。'))).data.rev,1)
 assert.equal(h.calls.length,2)
 assert.ok(requested.every(port=>Number(port)===server.address().port))
 await assert.rejects(service({path:resolve('conflict.sqlite'),port:server.address().port}),/占用/)
})
test('E1 无密钥、越界主机、非法参数、未授权或混用旧版均在外发前拒绝',async()=>{
 const h=peer()
 for(const input of [['--v25','--profile=A'],args('C'),args('A',['--reuse-local']),args('B',['--mock']),
   ...['--v22','--v23','--v24','--profile=B','--window=10','--threshold=2','--model=other','--max-chat=0','--keep=0'].map(k=>args('A',[k]))]){
   await assert.rejects(launchCloud(input,{env:fakeEnv(),request:h.request,path:file()}),SetupError)
 }
 for(const override of [{DASHSCOPE_API_KEY:''},{DASHSCOPE_API_KEY:'bad\nkey'},{DASHSCOPE_WORKSPACE_ID:'a.attacker'},
   {DASHSCOPE_WORKSPACE_ID:'x@other'},{QIANJING_V25_BATCH:''},{QIANJING_V25_LIMIT:'0'}]){
   await assert.rejects(launchCloud(args(),{env:{...fakeEnv(),...override},request:h.request,path:file()}),SetupError)
 }
 const conf=profile('B')
 await assert.rejects(launchCloud(args(),{env:fakeEnv(),path:file()}),/缺少传输对端/)
 assert.throws(()=>settings(args(),{...fakeEnv(),QIANJING_V25_LIVE:'approved'}),/未明确/)
 conf.models.open='other'
 assert.throws(()=>validateProfile(conf),SetupError)
 assert.throws(()=>settings(args(),fakeEnv()),/未明确/)
 const proc=spawnSync(process.execPath,['server.mjs',...args()],{env:fakeEnv(),encoding:'utf8',timeout:4000})
 assert.ok(proc.status===1&&proc.stderr.includes('未明确')&&!unsafe(proc.stderr))
 assert.equal(h.calls.length,0)
})
test('E2 A、B 五类开局实际 HTTP 报文、两步开场、普通续聊及只在整理使用严格结构',async t=>{
 for(const group of ['A','B']){
   const requests=[]
   const {begin,send,h,path}=fixture(t,{group,inspect:(kind,messages)=>requests.push({kind,messages})})
   for(const idea of ['在宋代的渡口开船。','我是一名初入山门的修行者。','在会飞的群岛研究魔法。','在城市里开家修车铺。','创造一种没有白天的文明。']){
     const base=h.calls.length
     const s=await begin(idea)
     const v=await send(s,'暂时只讨论。')
     assert.equal(v.rev,2)
     const calls=h.calls.slice(base)
     assert.deepEqual(calls.map(x=>x.kind),['director','open','chat'])
     const [design,open,chat]=calls.map(x=>x.body.messages)
     assert.ok(design[0].content===fullMeta()&&design[1].content.endsWith(idea))
     assert.ok(open[1].content===idea&&chat[1].content===idea&&chat[2].content===h.open&&chat[3].content==='暂时只讨论。')
     assert.ok(read(path,d=>d.prepare('select manual from sessions where world=?').get(s.id).manual===privateC))
   }
   h.open='云'.repeat(19000)
   await send(await begin('考察云层。'),'继续。')
   assert.deepEqual(h.calls.slice(-2).map(x=>x.kind),['compress','chat'])
   const rows=metrics(path)
   assert.equal(rows.length,requests.length)
   assert.equal(requests.length,h.calls.length)
   for(const [i,{body,kind,url,secure}] of h.calls.entries()){
     assert.ok(isDeepStrictEqual(requests[i],{kind,messages:body.messages}))
     assert.ok(secure&&url==='https://llm-test-space.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions')
     assert.equal(body.model,group==='B'||kind==='director'?models[1]:models[0])
     assert.ok(body.enable_thinking===false&&body.stream===true&&body.stream_options.include_usage===true)
     assert.ok(Object.keys(body).every(k=>['model','messages','stream','stream_options','enable_thinking','max_tokens','response_format'].includes(k)))
     assert.equal(body.max_tokens,profile(group).budget.outputs[kind])
     if(kind!=='director')assert.ok(![fullMeta(),fullMeta257(),fullMeta258()].some(b=>JSON.stringify(body.messages).includes(b.slice(0,32))))
     if(kind==='open'||kind==='chat')assert.ok(body.messages[0].content.startsWith(privateC+'\n\n'))
     if(kind==='compress')assert.ok(isDeepStrictEqual(body.response_format,{type:'json_schema',json_schema:{name:'memory',strict:true,schema:memorySchema}}))
     else assert.ok(!body.response_format)
     const m=rows[i]
     assert.ok(m.source==='controlled'&&m.group===group&&m.model===body.model&&m.returnedModel===body.model&&m.dispatched)
     assert.ok(!m.estimateCny&&m.apiFeeCny===null)
   }
   assert.ok(!unsafe(JSON.stringify(rows)))
 }
})

test('E3 正文分块、单独用量、缺用量及活动时间，只保存完整正文',async t=>{
 const {h,act,path}=fixture(t)
 const b=first('城门。'),observed=[]
 const text='  树上的叶子。\n第二行。\r\n'
 const check=async()=>observed.push((await act({type:'restore',ticket:b.ticket})).pending.quietMs)
 h.open=stream(text,{model:models[0]+'-2026-07-15',firstChunk:check,after:check})
 const s=await act(b)
 assert.ok(s.turns[0].reply===text&&observed[0]===null&&Number.isSafeInteger(observed[1]))
 const m=metrics(path).at(-1)
 assert.deepEqual([m.input,m.output,m.cached],[123,18,31])
 assert.ok(m.ms>=m.firstMs&&Number.isSafeInteger(m.firstMs))
 assert.equal(m.returnedModel,models[0]+'-2026-07-15')
 for(const usage of [null,{...tail,total_tokens:2},{prompt_tokens:1,completion_tokens:-1}]){
   h.chat=stream(text,{usage})
   const a=await act({type:'restore',id:s.id})
   const v=await act(next(a,'再看。'))
   assert.ok(v.turns.at(-1).reply===text)
   const d=metrics(path).at(-1)
   assert.ok(d.input===null&&d.output===null&&d.cached===null)
 }
 assert.ok(!unsafe(JSON.stringify(metrics(path))))
})
const http=status=>({status,body:[Buffer.from('REMOTE_DETAIL')]})
const faults=[
 ['401','auth',()=>http(401)],['429','rate',()=>http(429)],['503','service',()=>http(503)],['302','redirect',()=>http(302)],
 ['404','unavailable',()=>http(404)],['拒绝','refusal',()=>stream('REMOTE_DETAIL',{finish:'content_filter'})],
 ['400 内容拒绝','refusal',()=>({status:400,body:[Buffer.from('{"error":{"code":"DataInspectionFailed","message":"REMOTE_DETAIL"}}')]})],
 ['400 参数','invalid',()=>http(400)],['返回其他模型','unavailable',()=>stream('REMOTE_DETAIL',{model:models[1]})],
 ['流内错误','refusal',()=>stream('REMOTE_DETAIL',{error:{code:'DataInspectionFailed',message:'REMOTE_DETAIL'}})],
 ['无正文','empty',()=>stream(' \n')],['截断','truncated',()=>stream('REMOTE_DETAIL',{finish:'length'})],
 ['无结束标记','interrupted',()=>stream('REMOTE_DETAIL',{done:false})],
 ['关闭连接','interrupted',()=>stream('REMOTE_DETAIL',{after:()=>{throw Error('REMOTE_DETAIL')}})],
 ['无原因','interrupted',()=>stream('REMOTE_DETAIL',{finish:null})],
 ['多终态','interrupted',()=>stream('REMOTE_DETAIL',{extra:data(chunk('','stop'))})],
 ['无效 UTF8','interrupted',()=>({status:200,body:[Buffer.from([255])]})],
 ['超时','timeout',(_,signal)=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))],
 ['传输','transport',()=>{throw Error('REMOTE_DETAIL')}],
 ['泄露','private',()=>'名字是霜灯。'],['控制标签','control',()=>'<think>REMOTE_DETAIL</think>']
]
for(const [name,code,respond] of faults)test('E3 '+name+' 无半篇、无自动补发、诊断不带正文',async t=>{
 const {h,post,path,close}=await service({timeoutMs:name==='超时'?50:5000})
 t.after(close)
 await post({type:'restore'})
 const a=(await post(first('城门。'))).data
 h.chat=respond
 const job=next(a,'看一眼。')
 const r=await post(job,{'X-Qianjing-After':'1'})
 const back=await post({type:'restore',id:a.id,ticket:job.ticket})
 const logs=metrics(path)
 assert.equal(r.status,503)
 assert.equal(h.calls.length,3)
 assert.equal(logs.length,3)
 assert.ok(logs.at(-1).dispatched&&logs.at(-1).status==='failed')
 assert.equal(logs.at(-1).error,code==='control'?'private':code)
 if(code==='control')assert.equal(logs.at(-1).protection,'control')
 if(code==='truncated')assert.equal(logs.at(-1).input,tail.prompt_tokens)
 assert.ok(r.frames[0].phase==='chat'&&r.frames.length===2)
 assert.ok(back.data.rev===1&&back.data.pending.input===job.action&&back.data.pending.state==='failed')
 assert.equal(read(path,d=>d.prepare('SELECT count(*) n FROM messages').get().n),1)
 assert.ok(!unsafe(r.raw+back.raw+JSON.stringify(logs)+JSON.stringify(report(path))))
})
test('E6 输入估算和实收分列，缓存用量包含在输入中，报价缺项不填零',()=>{
 assert.ok(estimate('甲乙，。| a | b |\n')>estimate('abc'))
 const m={input:10000,output:1000,cached:5000,model:models[0]}
 assert.ok(Math.abs(price(m).estimateCny-.002)<1e-12)
 assert.equal(price({...m,model:models[1]}).pricePending,'cachePrice')
 assert.equal(price({...m,cached:null}).estimateCny,null)
 assert.equal(price({...m,model:'unknown'}).listCny,null)
 assert.equal(price({...m,output:null}).estimateCny,null)
 assert.ok(price({...m,input:50000,cached:0}).estimateCny>.03)
 assert.ok(price({...m,input:300000,cached:0}).estimateCny>.36)
 assert.equal(price({...m,input:2000000}).estimateCny,null)
})

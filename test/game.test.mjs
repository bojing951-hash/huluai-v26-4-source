import test from 'node:test'
import assert from 'node:assert/strict'
import {library,web} from '../server.mjs'
import {generate} from '../engine.mjs'
const result={story:'返回正文。',fact:'',gained:'',lost:'',place:''}
test('流式解析，实际用量字段和未完成响应',async()=>{
 const frame='data: '+JSON.stringify({choices:[{delta:{content:JSON.stringify(result)}}]})+'\n'
 const end='data: {"usage":{"prompt_tokens":15,"completion_tokens":9}}\ndata: [DONE]\n'
 const metrics={started:Date.now()},partial=[]
 const r=await generate([],metrics,async()=>new Response(frame+end),x=>partial.push(x))
 assert.deepEqual(r,result);assert.deepEqual(partial,[result.story])
 assert.equal(metrics.output,9);assert.equal(metrics.input,15)
 await assert.rejects(generate([],{},async()=>new Response(frame)),/interrupted/)
})
test('仅本机 HTTP、异常负载和文件边界',async t=>{
 const lib=library(':memory:'),server=web(lib)
 await new Promise((ok,fail)=>server.on('error',fail).listen(0,'127.0.0.1',ok))
 t.after(()=>{server.close();lib.close()})
 const base='http://127.0.0.1:'+server.address().port
 const send=(body,origin=base)=>fetch(base+'/api',{method:'POST',headers:{'Content-Type':'application/json',origin},body})
 assert.equal((await send('{"type":"list"}')).status,200)
 assert.equal((await send('not-json')).status,400)
 assert.equal((await send('{}','http://example.org')).status,403)
 assert.equal((await send(JSON.stringify({type:'list',extra:'x'.repeat(13000)}))).status,200)
 assert.equal((await send('x'.repeat(262145))).status,413)
 assert.equal((await fetch(base+'/.data/game.sqlite')).status,404)
 assert.equal((await fetch(base+'/PRODUCT.md')).status,404)
 for(const path of ['/','/app.js','/paint.js','/style.css','/chat.css','/rich.js']) assert.equal((await fetch(base+path)).status,200)
 assert.equal((await fetch(base+'/chat.mjs')).status,404)
})

test('V20 长回复在同一连接接收，按阶段预留输出，截断时拒绝不完整结果',async()=>{
 const frame=content=>'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n'
 const exit='data: [DONE]\n'
 const limits=[]
 const request=data=>async(url,init)=>{
    assert.equal(init.signal.aborted,false)
    limits.push(JSON.parse(init.body).max_tokens)
    return new Response(data+exit)
 }
 const metrics={kind:'guided',protocol:20,started:Date.now()}
 const result=await generate([],metrics,request(frame('{"reply":')+frame('"已接收"}')))
 assert.equal(result.reply,'已接收')
 assert.ok(metrics.firstMs>=0)
 assert.equal(await generate([],{kind:'director',started:Date.now()},request(frame('第一部分')+frame('第二部分'))),'第一部分第二部分')
 const truncated='data: '+JSON.stringify({choices:[{finish_reason:'length'}]})+'\n'
 await assert.rejects(generate([],metrics,request(frame('{"valid":true}')+truncated)),/interrupted/)
 assert.deepEqual(limits,[5120,8192,5120])
})

// A05 wall-clock test. Each synthetic stage completes within 180s. The
// complete request lasts longer than that timeout, with no proxy retries.
import {setTimeout as delay} from 'node:timers/promises'
import {createServer,request} from 'node:http'
import {once} from 'node:events'
import {check,first,stream,peer} from './v26-fixture.mjs'
import {sandbox264} from './v26-4-fixture.mjs'
import {unsafe} from './v25-0-fixture.mjs'
const h=peer(),s=await sandbox264(null,{h,local:false})
for(const k of ['director','open']){
 const value=h[k]
 h[k]=async(_,signal)=>stream(value,{after:()=>delay(93000,null,{signal})})
}
let sends=0
const proxy=createServer((req,res)=>{
 if(req.url==='/v26/api')sends++
 const upstream=request(s.url+req.url.slice(1),{method:req.method,headers:{
   ...req.headers,host:'beta.test',origin:'https://beta.test','x-real-ip':'192.0.2.3'}},answer=>{
   res.writeHead(answer.statusCode,answer.headers)
   answer.pipe(res)
 })
 upstream.on('error',()=>res.destroy())
 req.pipe(upstream)
})
try{
 proxy.listen(0,'127.0.0.1')
 await once(proxy,'listening')
 const url='http://127.0.0.1:'+proxy.address().port+'/'
 const {client}=await import('./v26-fixture.mjs')
 const a=client({...s,url}),b=client({...s,url})
 await a.register()
 await b.register()
 const start=performance.now()
 const plain=b.request(first('长请求合成乙。'))
 const r=await fetch(url+'v26/api',{method:'POST',headers:{...a.headers(),Accept:'application/x-ndjson','X-Qianjing-Sync':'1'},
   body:JSON.stringify(first('长请求合成甲。'))})
 check(r.ok)
 let text='',last=0,maxGap=0
 const decoder=new TextDecoder()
 for await(const chunk of r.body){
   const ms=performance.now()-start
   maxGap=Math.max(ms-last,maxGap)
   last=ms
   text+=decoder.decode(chunk,{stream:true})
 }
 const frames=text.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line))
 const times=frames.filter(f=>f.elapsedMs!=null)
 check(!unsafe(text)&&frames[0].phase==='director'&&frames.at(-1).result?.rev===1)
 check(frames.slice(0,-1).every(f=>['director','open'].includes(f.phase)&&Object.keys(f).every(k=>['phase','elapsedMs','quietMs'].includes(k))))
 check(last>180000&&times.length>=11&&maxGap<25000&&times.some(f=>f.phase==='open'))
 const other=await plain
 check(other.status===200&&other.data.rev===1&&sends===2&&s.count()===4&&h.calls.length===4)
 console.log(JSON.stringify({elapsedMs:Math.round(last),heartbeats:times.length,maxGapMs:Math.round(maxGap),json:1,ndjson:1,sends,dispatch:s.count()}))
}finally{proxy.close();await s.close()}

import {once} from 'node:events'
import {web} from '../server.mjs'
import {current,file,first,next,metrics} from './v24-fixture.mjs'

export async function wire(t){
 const path=file(),h=current(path)
 const server=web(h,{verification:true})
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const url='http://127.0.0.1:'+server.address().port+'/api'
 t.after(()=>{
   server.closeAllConnections()
   server.close()
   h.close()
 })
 function client(){
   let cookie
   return async(body,{after,sync=true,stream=true}={})=>{
     const headers={'Content-Type':'application/json'}
     if(stream)headers.Accept='application/x-ndjson'
     if(sync)headers['X-Qianjing-Sync']='1'
     if(after!==undefined)headers['X-Qianjing-After']=String(after)
     if(cookie)headers.Cookie=cookie
     const r=await fetch(url,{method:'POST',headers,body:JSON.stringify(body)})
     cookie??=r.headers.get('set-cookie')?.split(';')[0]
     const raw=await r.text()
     const frames=raw.split('\n').filter(l=>l.trim()).map(l=>JSON.parse(l))
     const last=frames.at(-1)
     return {bytes:Buffer.byteLength(raw,'utf8'),data:last.result??last,frames,status:last.status||r.status}
   }
 }
 return {h,path,client,post:client()}
}

export async function sampleWire(t,n,sync,action='再看。'){
 const {h,post,path}=await wire(t)
 const opts={sync}
 await post({type:'restore'},opts)
 h.director='城里有一座桥。'
 h.open='初见。'
 const start=await post(first('进城。'),opts)
 let s=start.data
 h.chat='水'.repeat(1000)
 for(let i=0;i<n;i++)s=(await post(next(s,'继续。'),{sync,after:sync?s.rev:undefined})).data
 const gate=Promise.withResolvers(),started=Promise.withResolvers()
 h.chat=()=>{started.resolve();return gate.promise}
 const b=next(s,action)
 const progress={sync,after:sync?s.rev:undefined}
 const response=post(b,progress)
 await Promise.race([started.promise,response.then(()=>{throw Error('提前终止')})])
 const checks=[]
 try{
   for(let i=0;i<3;i++)checks.push(await post({type:'restore',id:s.id,ticket:b.ticket},progress))
 }finally{gate.resolve('天亮了。')}
 const result=await response
 const calls=metrics(path).filter(m=>m.dispatched)
 const measured={n,sync,chars:action.length,checks:checks.map(r=>r.bytes),checkTurns:checks.map(r=>r.data.turns.length),
   sent:result.bytes,turns:result.data.turns.length,row:Buffer.byteLength(JSON.stringify(result.data.turns.at(-1)),'utf8'),
   calls:calls.length,compress:calls.filter(m=>m.kind==='compress').length}
 t.diagnostic(JSON.stringify(measured))
 return {checks,result,start,measured}
}

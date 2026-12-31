// All credentials live only in this process. Avoid deep equality failures
// that would print tokens, prompts, requests or generated text.
import assert from 'node:assert/strict'
import {isDeepStrictEqual} from 'node:util'
import {randomBytes,randomUUID} from 'node:crypto'
import {startV26} from '../tools/v26-local.mjs'
import {first,next as chat,peer,read,write,stream} from './v25-0-fixture.mjs'
export {first,peer,read,write,stream}
export const next=(s,...args)=>({...chat(s,...args),restore_rev:s.restore_rev})
export const check=(ok,label='验证失败')=>assert.ok(ok,label)
export const same=(a,b,label)=>check(isDeepStrictEqual(a,b,true),label)
export const secret=()=>randomBytes(23).toString('base64url')
export function client(service){
 let cookie,page
 const headers=()=>({'Content-Type':'application/json',Origin:new URL(service.url).origin,
   'X-Qianjing-Client':'v26',...cookie&&{Cookie:cookie},...page&&{'X-Qianjing-Page':page}})
 async function request(body,{route='v26/api',extra={},sync=true,after,stream=false}={}){
   const h={...headers(),...sync&&{'X-Qianjing-Sync':'1'},...after!=null&&{'X-Qianjing-After':String(after)},
     ...stream&&{Accept:'application/x-ndjson'},...extra}
   for(const k in h)if(h[k]===null)delete h[k]
   const r=await fetch(service.url+route,{method:'POST',headers:h,body:JSON.stringify(body),redirect:'error'})
   const raw=await r.text(),lines=raw.trim().split('\n').filter(Boolean).map(s=>JSON.parse(s))
   const data=lines.at(-1),c=r.headers.get('set-cookie')
   if(c){
     check(c.includes('Path=/v26/')&&c.includes('HttpOnly')&&c.includes('SameSite=Strict')&&c.startsWith('qj26_'))
     cookie=c.split(';')[0]
     page=data.page
   }
   return {raw,lines,headers:r.headers,http:r.status,status:data.status??r.status,data:data.result??data}
 }
 const auth=(type,params={},opts={})=>request({type,...params},{route:'v26/auth',...opts})
 async function act(body,options){
   const r=await request(body,options)
   check(r.status===200,'操作 '+body.type+' 返回 '+r.status)
   return r.data
 }
 return {request,auth,act,headers,begin:(brief,worldMode='explore')=>act({...first(brief),worldMode}),
   async register(username='用户'+randomUUID().slice(0,8),password=secret()){
     const r=await auth('register',{username,password,invite:service.invite(),...service.agreement&&{agreement:service.agreement}})
     check(r.status===200&&r.data.recovery&&page&&cookie)
     return {username,password}
   }}
}
export async function sandbox(t,options={}){
 const h=peer()
 const service=await startV26({testStore:true,request:h.request,inspectBody:h.inspectBody,...options})
 t?.after(service.close)
 return {...service,h,client:()=>client(service),count:()=>read(service.path,db=>
   db.prepare('SELECT count(*) n FROM dispatch').get().n)}
}
export const deferred=()=>Promise.withResolvers()

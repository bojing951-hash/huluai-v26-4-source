import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {beforeEach} from 'node:test'
import {fileURLToPath} from 'node:url'
import {library} from '../server.mjs'
import {generate} from '../engine.mjs'
import {handbook} from './fixtures.mjs'
export const sample=handbook('隔离测试专属文档。私有标记：SILVERMOTHSECRET。')
export const file=()=>'.build/'+randomUUID()+'.sqlite'
export const summary=(summary='旧谈话已结束，没有采取行动。',props={})=>({summary,changes:[],aliases:[],corrections:[],...props})
export const first=(brief,ticket=randomUUID())=>({type:'begin',brief,ticket})
export const next=(s,action,ticket=randomUUID())=>({type:'chat',id:s.id,rev:s.rev,action,ticket})
export const read=(path,fn)=>{
 const db=new DatabaseSync(path,{readOnly:true})
 try{return fn(db)}finally{db.close()}
}
export const metrics=path=>read(path,db=>db.prepare('select doc from calls order by rowid').all().map(r=>JSON.parse(r.doc)))

// Only replace the loopback HTTP peer. Exercise the production request,
// streaming decoder, phase parsing, validation and SQLite code.
export function simulated(fetchReply,afterChunk){
 return (messages,m,_,preview,schema)=>generate(messages,m,async(url,opts)=>{
   const request=JSON.parse(opts.body)
   const value=await fetchReply(request,m,url)
   const raw=typeof value==='string'?value:JSON.stringify(value)
   const sse=row=>'data: '+JSON.stringify(row)+'\n\n'
   const event=content=>sse({choices:[{delta:{content}}]})
   const stream=event(raw.slice(0,3))+event(raw.slice(3))+sse({
     choices:[{finish_reason:value?.stop||'stop'}],usage:{prompt_tokens:42,completion_tokens:11,prompt_tokens_details:{cached_tokens:4}},
     timings:{prompt_ms:30,predicted_ms:20}})+(value?.partial?'':'data: [DONE]\n\n')
   const bytes=new TextEncoder().encode(stream)
   const head=Buffer.byteLength(event(raw.slice(0,3)))
   return {ok:true,status:200,body:(async function*(){
     for(let i=0;i<bytes.length;i+=17){
       yield bytes.slice(i,i+17)
       if(i<head&&i+17>=head)await afterChunk?.(m.kind)
     }
   })()}
 },undefined,schema)
}
export function current(path=':memory:',options={}){
 const h={calls:[],director:sample,open:'晨光落在窗前。',chat:'接着说。',compress:summary()}
 const provider=simulated(async(request,m,url)=>{
   h.calls.push({kind:m.kind,request,url})
   const value=h[m.kind]
   return typeof value==='function'?value(request,m):value
 },kind=>h.afterChunk?.(kind))
 const lib=library(path,true,provider,undefined,{newVersion:24,...options})
 return Object.assign(h,lib,{begin:(text,owner)=>lib.act(first(text),undefined,owner),
   send:(s,text,owner)=>lib.act(next(s,text),undefined,owner),
   restore:owner=>lib.act({type:'restore'},undefined,owner)})
}

export const withRecall=(path,options)=>current(path,{...options,legacyRecall:true})

// The untracked V24.1 suite imports a single factory for two different groups.
// Bind its B/C cases (including reopens) to the old comparison only. A1–A4
// and all other callers of fake keep the default, without passing a flag.
export let fake=current
if(process.argv[1]===fileURLToPath(new URL('v24-1-memory.test.mjs',import.meta.url))){
 beforeEach(t=>{
   if(!/^[BC][1-3] /.test(t.name))return
   fake=withRecall
   t.after(()=>{fake=current})
   t.diagnostic('V24.1 原文检索对照')
 })
}

// Local aggregate only. Never print rows, owner/world IDs or messages.
import {DatabaseSync} from 'node:sqlite'
import {fileURLToPath} from 'node:url'
import {accepts,liveSource,providerFor,stages} from './model-providers.mjs'
import {priceDate} from './cloud-cost.mjs'

const amount=v=>Number.isSafeInteger(v)&&v>=0
export function groupedUsage(rows){
   const groups=new Map()
   for(const row of rows){
     const m=JSON.parse(row.doc)
     const provider=providerFor(m.group)
     const label={
       source:m.source==='controlled'||liveSource(m.source)?m.source:'unknown',
       group:provider?m.group:null,
       stage:stages.includes(m.kind)?m.kind:null,
       model:accepts(provider,m.model,m.model)?m.model:null,
       context:amount(m.context)?m.context:null
     }
     const key=JSON.stringify(label)
     if(!groups.has(key))groups.set(key,{...label,attempts:0,dispatched:0,ok:0,failed:0,unfinished:0,
       knownInput:null,knownOutput:null,knownCached:null,usagePending:0,pricePending:0,knownEstimateCny:null,
       knownListCny:null,actualCny:null,returnedModels:{},errors:{},times:{}})
     const g=groups.get(key)
     g.attempts++
     if(m.status==='ok')g.ok++
     else if(m.status==='failed'){
       g.failed++
       const code=['auth','balance','rate','service','timeout','transport','refusal','unavailable','invalid','interrupted','empty','truncated',
         'redirect','memory','capacity','storage','private','control','limit','profile','integrity'].includes(m.error)?m.error:'other'
       g.errors[code]=(g.errors[code]||0)+1
     }else g.unfinished++
     if(!m.dispatched)continue
     g.dispatched++
     const returned=accepts(provider,m.model,m.returnedModel)?m.returnedModel:'unknown'
     g.returnedModels[returned]=(g.returnedModels[returned]||0)+1
     for(const [name,x] of Object.entries({firstMs:m.firstMs,totalMs:m.ms,visibleMs:row.visible_ms,
       estimatedInput:m.inputEstimate,inputError:amount(m.input)&&amount(m.inputEstimate)?m.inputEstimate-m.input:null})){
       if(!Number.isSafeInteger(x))continue
       const stat=g.times[name]??={samples:0,sum:0}
       stat.samples++
       stat.sum+=x
     }
     for(const [field,x] of Object.entries({knownInput:m.input,knownOutput:m.output,knownCached:m.cached})){
       if(amount(x))g[field]=(g[field]??0)+x
     }
     if(![m.input,m.output,m.cached].every(amount))g.usagePending++
     if(!liveSource(m.source))continue
     if(Number.isFinite(m.minCny)&&Number.isFinite(m.maxCny)){
       const range=g.pendingRangeCny??={samples:0,min:0,max:0}
       range.samples++
       range.min+=m.minCny
       range.max+=m.maxCny
     }
     if(Number.isFinite(m.listCny))g.knownListCny=(g.knownListCny??0)+m.listCny
     if(Number.isFinite(m.estimateCny))g.knownEstimateCny=(g.knownEstimateCny??0)+m.estimateCny
     else g.pricePending++
   }
   for(const g of groups.values()){
     for(const stat of Object.values(g.times)){
       stat.mean=Math.round(stat.sum/stat.samples)
       delete stat.sum
     }
   }
   return [...groups.values()]
}
export function report(path,batch){
 const db=new DatabaseSync(path,{readOnly:true})
 try{
   if(db.prepare('PRAGMA application_id').get().application_id!==0x514a0025)throw Error('version')
   db.exec('BEGIN')
   const rows=db.prepare('SELECT c.doc,d.visible_ms FROM calls c LEFT JOIN dispatch d USING(id) WHERE ? IS NULL OR d.batch=? OR (d.id IS NULL AND c.doc->>\'batch\'=?)')
   const groups=groupedUsage(rows.iterate(batch??null,batch??null,batch??null))
   const totals=db.prepare('SELECT count(*) batches,sum(cap) cap FROM batches WHERE ? IS NULL OR batch=?').get(batch??null,batch??null)
   const {reserved}=db.prepare('SELECT count(*) reserved FROM dispatch WHERE ? IS NULL OR batch=?').get(batch??null,batch??null)
   db.exec('COMMIT')
   return {...totals,reserved,priceDate,groups}
 }finally{db.close()}
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{
   const batch=process.argv[2]
   console.log(JSON.stringify(report(fileURLToPath(new URL('./.data/v25-cloud-check.sqlite',import.meta.url)),batch),null,2))
 }catch{
   console.error('没有可读的 V25 独立调用库或计量格式不符。')
   process.exitCode=1
 }
}

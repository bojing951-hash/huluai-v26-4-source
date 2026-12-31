import {DatabaseSync} from 'node:sqlite'
if(process.argv[2]==='24'){
 const db=new DatabaseSync('.data/v24-live.sqlite',{readOnly:true})
 const rows=db.prepare('SELECT doc FROM calls ORDER BY rowid').all().map(r=>JSON.parse(r.doc)).filter(m=>m.version===24)
 db.close()
 const real=rows.filter(m=>m.model!=='测试替身')
 const sent=real.filter(m=>m.dispatched)
 const totals=group=>Object.fromEntries(['input','output','cached','ms','computeMs','apiFeeCny'].map(k=>[k,
   group.every(m=>Number.isFinite(m[k]))?group.reduce((n,m)=>n+m[k],0):null]))
 console.table([...Map.groupBy(sent,m=>m.kind),['合计',sent]].map(([kind,g])=>({
   kind,count:g.length,ok:g.filter(m=>m.status==='ok').length,failed:g.filter(m=>m.status==='failed').length,
   retry:g.filter(m=>m.retry).length,...totals(g)
 })))
 console.log({simulated:rows.length-real.length,notSent:real.length-sent.length,pending:real.filter(m=>m.status==='pending').length})
 for(const {start,cutoff,before,after,status} of sent.filter(m=>m.kind==='compress'))console.log({start,cutoff,before,after,status})
 process.exit(0)
}
const paths=process.argv[2]==='23'?['.data/v23-check.sqlite','.data/v23-probes.sqlite']:['.data/verification.sqlite']
const groups=new Map()
const version=Number(process.argv[2])
const sample=[]
for(const path of paths){
const db=new DatabaseSync(path,{readOnly:true})
for(const row of db.prepare('SELECT story,doc FROM attempts ORDER BY rowid').all()){
 const r=JSON.parse(row.doc)
 if(version&&r.version!==version)continue
 if(version){sample.push({...r,seeded:path.includes('probes')});continue}
 if(!groups.has(row.story))groups.set(row.story,[])
 groups.get(row.story).push(r)
}
db.close()
}
for(const [id,rows] of groups){
 const ok=rows.filter(m=>m.status==='ok')
 const sum=k=>ok.every(r=>Number.isFinite(r[k]))?ok.reduce((s,r)=>s+r[k],0):null
 console.log(id, {total:rows.length,ok:ok.length,input:sum('input'),output:sum('output'),cached:sum('cached'),first:sum('firstMs'),ms:sum('ms'),compute:sum('computeMs')})
 console.table(rows.map(({round,retry,status,input,output,firstMs,ms,computeMs})=>({round,retry,status,input,output,firstMs,ms,computeMs})))
}
if(version){
 const attempts=sample.filter(m=>!['模拟','测试替身'].includes(m.model))
 // Early V23 builds recorded waiting but not the dispatch flag.
 const pendingOnly=m=>m.dispatched===false||m.dispatched==null&&m.error==='timeout'&&m.queueMs>=900000&&m.firstMs==null&&m.ms-m.queueMs<1000
 const real=attempts.filter(m=>!pendingOnly(m))
 const totals=rows=>Object.fromEntries(['input','output','cached','firstMs','ms','computeMs','apiFeeCny'].map(k=>[
   k,rows.length&&rows.every(m=>Number.isFinite(m[k]))?rows.reduce((s,m)=>s+m[k],0):null
 ]))
 const ok=real.filter(m=>m.status==='ok')
 const stages=Map.groupBy(real,m=>(m.seeded?'构造起点 · ':'')+(m.mode||m.kind))
 console.table([...stages].map(([phase,calls])=>({
   phase,model:[...new Set(calls.map(c=>c.model))].join(', '),calls:calls.length,
   ok:calls.filter(c=>c.status==='ok').length,...totals(calls)
 })))
 if(version===23){
   for(const seeded of [false,true]){
     const calls=real.filter(m=>m.seeded===seeded)
     console.log(seeded?'构造历史后真实请求':'全新实测局', {calls:calls.length,ok:calls.filter(m=>m.status==='ok').length,
       elapsed:calls.reduce((sum,m)=>sum+(m.ms||0),0),recordedWait:calls.reduce((sum,m)=>sum+(m.queueMs||0),0),
       measured:calls.filter(m=>m.computeMs!=null).length})
   }
 }
 console.log({version,simulated:sample.length-attempts.length,notDispatched:attempts.length-real.length,real:real.length,birth:real.filter(m=>m.kind==='birth').length,
   ok:ok.length,pending:real.filter(m=>m.status==='pending').length,
   failed:real.filter(m=>m.status==='failed').length,allAttempts:totals(real),completed:totals(ok)})
}

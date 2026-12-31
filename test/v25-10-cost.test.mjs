// Local price arithmetic and synthetic stage metrics only.
import test from 'node:test'
import assert from 'node:assert/strict'
import {quote,account} from '../tools/v25-10-cost.mjs'

for(const [batch,counts,reference,ceiling] of [
 [1,{director:2,open:6,chat:0},
   {input:28970,output:7492,cached:0,offPeakCny:.058938,peakCny:.117876,
     allCachedOffPeakCny:.0305474,noCachePeakCny:.117876},.770048],
 [2,{director:3,open:3,chat:6},
   {input:45675,output:9648,cached:16128,offPeakCny:.06846156,peakCny:.13692312,
     allCachedOffPeakCny:.0395055,noCachePeakCny:.168534},1.155072]
])test('实验批次 '+batch+' 按阶段复算历史样本与全窗口审核金额',()=>{
 const q=quote(batch)
 assert.deepEqual(q.counts,counts)
 assert.equal(q.calls,batch===1?8:12)
 assert.equal(q.priceDate,'2026-12-28')
 assert.equal(q.model,'deepseek-flash')
 assert.equal(q.context,24576)
 assert.equal(q.outputCap,counts.director*8192+(counts.open+counts.chat)*5120)
 assert.deepEqual(q.reference,reference)
 assert.deepEqual([q.longer.offPeakCny,q.longer.peakCny],batch===1?[.099,.198]:[.1635,.327])
 assert.equal(q.floorCny,0)
 assert.equal(q.ceilingCny,ceiling)
 assert.equal(q.ceilingCny,(q.calls*24576*2+q.outputCap*8)/1e6)
 assert.equal(q.actualCny,null)
})
test('批次必须明确，调用者不能篡改下一份报价',()=>{
 for(const n of ['1',0,3,true,undefined,null,{},NaN])assert.throws(()=>quote(n),RangeError)
 const q=quote(1)
 q.counts.director=0
 q.reference.input=0
 assert.equal(quote(1).counts.director,2)
 assert.equal(quote(1).reference.input,28970)
})

// Synthetic metrics use the real-source label to exercise reconciliation.
// Neither the three public example counts nor these rows represent new calls.
const alias='deepseek-v4.1-flash-1228'
const row={model:'deepseek-flash',source:'deepseek',returnedModel:alias,dispatched:true,status:'ok',
 input:10000,output:1000,cached:5000,ms:2000,started:Date.parse('2026-12-28T08:00:00+08:00')}
const peak=Date.parse('2026-12-28T10:00:00+08:00')
test('计入派发后的失败，跳过未派发请求，不累加原有估价字段',()=>{
 const a=account([row,{...row,status:'failed',estimateCny:999},{...row,status:'failed',dispatched:false}])
 assert.deepEqual([a.source,a.dispatched,a.failed,a.priced],['deepseek',2,1,2])
 assert.deepEqual([a.knownInput,a.knownOutput,a.knownCached],[20000,2000,10000])
 assert.deepEqual([a.minCny,a.maxCny,a.estimateCny,a.actualCny],[.0182,.0182,.0182,null])
 assert.deepEqual(a.returnedModels,[alias])
 assert.equal(a.aliasResponses,2)
 assert.equal(a.modelChanged,false)
 assert.equal(account([]).estimateCny,0)
 assert.throws(()=>account([{}]),TypeError)
})
test('时段不确定按价表给区间，缓存缺失或冲突时用两端假设',()=>{
 const a=account([row,{...row,started:peak}])
 assert.deepEqual([a.minCny,a.maxCny,a.periodPending,a.knownEstimateCny,a.estimateCny],
   [.0182,.0273,1,.0091,null])
 for(const cached of [null,undefined,-1,10001,1.5]){
   const b=account([{...row,cached,started:peak}])
   assert.deepEqual([b.knownInput,b.knownOutput,b.knownCached],[10000,1000,null])
   assert.deepEqual([b.minCny,b.maxCny,b.missingCache,b.periodPending,b.estimateCny],
     [.0042,.028,1,1,null])
 }
})
test('用量缺失或超出本地价格范围不以输入估计替代，不把已知部分当总价',()=>{
 for(const item of [{input:null},{output:null},{input:0},{input:1.1},{output:-1},{input:1000001}]){
   const a=account([row,{...row,...item,inputEstimate:12000,status:'pending'}])
   assert.equal(a.unfinished,1)
   assert.equal(a.unpriced,1)
   assert.equal(a.missingUsage,item.input===1000001?0:1)
   assert.equal(a.knownEstimateCny,.0091)
   assert.deepEqual([a.minCny,a.maxCny,a.estimateCny,a.actualCny],[null,null,null,null])
 }
})
test('单次核准别名可估价，跨派发版本变化单列，未知模型或返回名缺失待核对',()=>{
 const same=account([{...row,returnedModel:row.model}])
 assert.deepEqual([same.aliasResponses,same.modelChanged,same.estimateCny],[0,false,.0091])
 const a=account([row,{...row,returnedModel:'deepseek-v4.1-flash-1229'}])
 assert.equal(a.modelChanged,true)
 assert.equal(a.unsupportedModel,0)
 assert.equal(a.estimateCny,.0182)
 const b=account([{...row,returnedModel:null},{...row,returnedModel:'PRIVATE_VALUE'},
   {...row,model:'other',returnedModel:'PRIVATE_VALUE'}])
 assert.deepEqual([b.missingModel,b.unsupportedModel,b.unpriced,b.estimateCny],[1,2,3,null])
 assert.ok(!JSON.stringify(b).includes('PRIVATE_VALUE'))
})
test('受控数据及混合来源不计作已知真实费用',()=>{
 const fake={...row,source:'controlled',apiFeeCny:0}
 const a=account([fake])
 assert.deepEqual([a.source,a.unpriced,a.estimateCny,a.actualCny],['controlled',1,null,null])
 const b=account([row,fake])
 assert.deepEqual([b.source,b.knownEstimateCny,b.estimateCny,b.maxCny],['mixed',.0091,null,null])
})

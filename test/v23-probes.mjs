import {isDeepStrictEqual} from 'node:util'
import {library} from '../server.mjs'
import {rebuild} from '../snapshots.mjs'

export async function probe(task,{lib,db,source,check}){
 if(task==='separate'){
   const original=await lib.act({type:'read',id:source})
   source=(await lib.act({type:'branch',id:source,rev:original.rev,index:0,label:'独立查账与支付验证'})).id
 }
 const read=()=>lib.act({type:'read',id:source})
 let s=await read()
 if(task==='advance')check(s.turns.length===1,'expected-opening')
 if(task==='query')check(s.progress.elapsed===21600&&s.turns.length===2,'expected-advance')
 if(task==='pay')check(s.turns.length===3,'expected-query')
 const account=v=>v.progress.accounts.find(n=>n.unit==='元'&&n.access==='自有')
 check(account(s),'cash')
 async function say(action,test){
   const b={id:source,rev:s.rev}
   let next=await lib.act({type:'chat',...b,action})
   if(next.review){
     const ok=test(next.review.rows)
     next=await lib.act({type:ok?'confirm':'cancel',...b,token:next.review.token})
     check(ok,'authorization')
   }else check(!test,'expected-review')
   check(isDeepStrictEqual(next,await read()),'read')
   s=next
   return next.turns.at(-1)
 }
 if(['advance','path'].includes(task)&&s.turns.length===1){
   const n=account(s)
   check(n.amount===85000,'start')
   const action=process.argv.includes('--days')?'自然推进 15 天，店里照常营业，期末把这段时间的零售收入合计成一笔，直接计入我已有的现金。不新建任何账户，不做别的安排。回复只说最后的现金余额，省略经过和日期。':
     process.argv.includes('--total')?'继续半个月。照常营业，只需合并记下这半个月的一笔零售收入，其他不变。简短告诉我期末现金。':
     '照常营业，时间往后推半个月。请结合店里已经在做的零售推演自然收入，不追加支出或其他决定。用一句话告诉我期末余额。'
   const t=await say(action,rows=>rows.length===1&&rows[0].change.includes('15天'))
   const c=t.report.changes.find(x=>x.id===n.id)
   check(t.mode==='pass'&&s.progress.elapsed===21600,'span')
   check(c&&c.before===n.amount&&c.after===account(s).amount&&c.after>c.before&&c.items.reduce((a,x)=>a+x.delta,c.before)===c.after,'movement')
   check(t.story.includes(account(s).value)&&s.panels.some(g=>g.rows.some(x=>x.id===n.id&&x.value===account(s).value)),'render')
   console.log('自然推进、入账、正文、面板、读回一致')
 }
 if(task==='separate'||['query','path'].includes(task)&&s.progress.elapsed===21600&&s.turns.length===2){
   const last=s
   const t=await say('请只核对我现在能用多少现金。仅回答当前金额，不做任何操作。')
   check(t.mode==='ask'&&isDeepStrictEqual(last.progress,s.progress)&&t.story.includes(account(s).available+'元'),'check')
   console.log('查证可用额一致，无状态变化')
 }
 if(task==='separate'||['pay','path'].includes(task)&&s.turns.length===3){
   const n=account(s),sum=100
   const elapsed=s.progress.elapsed
   const action=process.argv.includes('--execute')?'我已决定从刚核实的个人现金中立即支出 100 元支付包装费。只执行这一笔，时间不动，结算后简短报告余额。':
     '按刚核实的可用现金，现在从我的现金实际支付100元购买包装材料，不推进时间。只告诉我还剩多少现金。'
   const t=await say(action,rows=>rows.some(r=>r.change==='-100元')&&rows.length===3&&rows.at(-1).change==='不推进时间')
   check(t.mode==='act'&&account(s).amount===n.amount-sum&&t.story.includes(account(s).value)&&s.progress.elapsed===elapsed,'payment')
   console.log('据此支出、余额与时间一致')
 }
 const raw=JSON.parse(db.prepare('SELECT doc FROM stories WHERE id=?').get(source).doc)
 const saved=JSON.parse(db.prepare('SELECT doc FROM world_states WHERE story=?').get(source).doc)
 check(isDeepStrictEqual(saved,rebuild(raw,raw.turns)),'replay')
 const reopened=library('.data/v23-check.sqlite',true)
 try{check(isDeepStrictEqual(s,await reopened.act({type:'read',id:source})),'restart')}finally{reopened.close()}
 if(task==='path'||s.turns.length===4&&task==='read'){
   const [opening,passage,query,payment]=s.turns
   check(s.turns.length===4&&opening.mode==='open'&&passage.mode==='pass'&&query.mode==='ask'&&payment.mode==='act','complete')
   const n=account(s),balance=passage.report.changes.find(c=>c.id===n.id)
   check(balance&&balance.before===85000&&balance.after>balance.before&&balance.after===balance.items.reduce((v,i)=>v+i.delta,balance.before),'journal')
   check(passage.story.includes(balance.after+n.unit)&&query.story.includes(balance.after+n.unit),'cash-text')
   check(s.progress.elapsed===21600&&n.amount===balance.after-100&&payment.story.includes(n.value),'final')
   check(s.panels.some(g=>g.rows.some(r=>r.id===n.id&&r.value===n.value)),'panel')
   console.log('从开局到据此支出的整条记录核对通过')
 }
 console.log('独立连接、原始历史回放一致',s.turns.length)
}

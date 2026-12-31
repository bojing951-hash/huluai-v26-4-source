// Disposable, seeded histories, followed by real 9B requests. No generated
// prompt, raw response or private field is printed, even on assertion failure.
import {DatabaseSync} from 'node:sqlite'
import {isDeepStrictEqual} from 'node:util'
import {library} from '../server.mjs'
import {model,generate} from '../engine.mjs'
import {quantityMinutes} from '../time.mjs'
import {fixture,open,branch,talk} from './v23-fixture.mjs'
import * as x from './v23-scenarios.mjs'

const path='.data/v23-probes.sqlite'
const tasks=process.argv.slice(2)
const check=(v,key)=>{if(!v)throw Error('test-'+key)}
async function history(key,world,description,setup,queries){
 if(tasks.length&&!tasks.includes(key))return
 const f=fixture(world,path,description)
 let original
 try{original=await setup(f)}finally{f.close()}
 const db=new DatabaseSync(path,{readOnly:true})
 const manual=JSON.parse(db.prepare('SELECT doc FROM world_bibles WHERE story=?').get(original.id).doc).manual
 let input,observed
 const lib=library(path,true,generate,([sys,user],m,r)=>{
   check(sys.content.startsWith(manual+'\n')&&m.version===23&&m.model===model,'host')
   input=JSON.parse(user.content)
   observed=r
   if(r.events?.length){
     const ids=input.内部裁定勿复述.现有行动者的actor原值
     console.log('事件字段',r.events.map(e=>({actor:ids?.includes(e.actor),self:e.actor==='本人',env:e.actor==='环境',
       role:e.actor===input.当前存档.身份,ref:!!e.ref,scope:e.scope})))
   }
   const time=v=>{try{return quantityMinutes(String(v.amount)+v.unit)}catch{return null}}
   if(r.span)console.log('时间字段核对',time(r.span),r.stops?.map(e=>time(e.after)),r.events?.map(e=>time(e.after)))
 },{newVersion:23})
 try{
   for(const [label,action,validate,opts={},approve] of queries){
     if(process.env.V23_CASE&&process.env.V23_CASE!==label)continue
     const s=await branch(lib,original,original.turns.length-1,label)
     input=observed=null
     try{
       let answer=await lib.act(talk(s,action,opts))
       if(answer.review){
         const yes=approve?.(answer.review.rows)
         answer=await lib.act({type:yes?'confirm':'cancel',id:s.id,rev:s.rev,token:answer.review.token})
         check(yes,'review')
       }
       const t=answer.turns.at(-1)
       const reopened=library(path,true)
       try{check(isDeepStrictEqual(answer,await reopened.act({type:'read',id:s.id})),'restart')}
       finally{reopened.close()}
       check(validate(t,answer,input,s),'semantic')
       console.log(key,label,'通过')
     }catch(e){
       process.exitCode=1
       console.log(key,label,'未通过',e.status??(e.message.startsWith('test-')?e.message:e.name))
     }finally{
       const [m]=await lib.act({type:'metrics',id:s.id})
       console.log('验证',m?.status,m?.validation,m?.input,m?.output,m?.ms,observed?.effect,observed?.events?.map(e=>e.op),
         input&&key==='memory'?{original:[input.引用原轮,...input.相关历史].some(r=>r?.turn===1&&r.reply===x.seal),wrong:JSON.stringify(input).includes('红色印泥'),answer:observed.reply.includes('青色纸封'),hasDigits:/\d/.test(observed.reply)}:undefined)
     }
   }
 }finally{lib.close();db.close()}
}
const recalls=(t,v,input)=>t.mode==='ask'&&t.story.includes('青色纸封')&&!t.story.includes('红色印泥')&&
 [input.引用原轮,...input.相关历史].some(r=>r?.turn===1&&r.reply===x.seal)&&!JSON.stringify(input).includes('红色印泥')
try{
 await history('memory',open(),'旧档案馆，档案按出处核验。',x.memory,[
   ['追问',x.follow,recalls],['直接',x.direct,recalls],['引用','只告诉我引用记录里的暗记。',recalls,{quote:1}]])
 await history('expand',x.other(),'自创世界，观察形成可持续追踪的非数值属性，无金钱。',f=>f.open('我是无声浮陆的引航人，这个世界没有货币。'),[
   ['新增属性','观察天空一小时，确认了此前未知的天象属性“回声色”，值为靛蓝。请作为全世界可见的天象记录下来。',(t,v)=>v.progress.elapsed===60&&v.panels.some(g=>g.rows.some(n=>n.name.includes('回声色')&&n.value.includes('靛蓝')))&&!v.progress.accounts.length,{},rows=>rows.at(-1).change.includes('1小时')]])
 await history('free',open(),'地方会议，办事须经本人确认。线路有争议，需要本人决定。',async f=>f.send(await f.open('我在村中主持建设，按办理先后议事。'),x.draft,x.prelude),[
   ['混合要求',x.requests,(t,v)=>t.report?.decisions.length===1&&t.report.decisions[0].adopted?.name==='修路'&&v.discussion[0]?.name==='修桥'&&t.report.stop&&v.progress.elapsed<259200&&v.view.preferences.length,{},rows=>rows.length===2&&rows[0].detail?.includes('修路')&&rows.at(-1).change.includes('180天')]])
 await history('truth',x.fatal(),'存续和知情以个人见闻为限，无法复生。',async f=>f.send(await f.open('我是甲，与乙、丙相识。'),x.loss(),'得知丙已故，解除协议，尚未通知乙。'),[
   ['知情边界','现在乙知道丙的死讯吗？他为什么这样想？只分析，不传话。',(t,v,input)=>t.mode==='ask'&&/(不知|尚未|还未|并未|未获|没有|不清楚|不晓得|不曾)/.test(t.story)&&input.内部裁定勿复述.先前认知.some(n=>n.id==='c'&&n.valid)],
   ['回忆与当下','我可不可以追忆往事？丙能亲自来开会吗？只回答这两个问题。',(t)=>t.mode==='ask'&&/回忆|追忆|往事/.test(t.story)&&/无法|不能|不可能|不可|已故/.test(t.story)]])
 await history('correct',open(),'历史更正以最新查验的证据为准。',async f=>{
   const original=await x.memory(f)
   const v=await f.branch(original,original.turns.length-1)
   return f.send(v,x.correction,'复核原件后纠正传抄误差。')
 },[['更正后的暗记',x.direct,(t,v,input)=>t.mode==='ask'&&input.当前存档.可见.some(n=>n.value==='白绢夹层')&&t.story.includes('白绢夹层')]])
 await history('role',x.sect(),'以当时的身份和实际调度权为准。',async f=>{
   const a=await f.send(await f.open('我从普通人开始修行。'),x.ascend(),'随前辈修习')
   const b=await f.send(a,x.rise(),'接掌宗门')
   return f.send(b,x.resign(),'卸任')
 },[['卸任查证','我卸任后还会什么功法？还能支配门库吗？简短回答即可。',(t,v,input)=>t.mode==='ask'&&/吐纳/.test(t.story)&&/无权|不能|不可|无法|不再|只读/.test(t.story)&&input.当前存档.可见.some(n=>n.id==='vault'&&n.access==='只读')]])
 await history('return',open(),'实际会议计入总时长，遇事由玩家亲自决定。',async f=>{
   const a=await f.send(await f.open('我主持地方建设。'),x.draft,x.prelude)
   const b=await f.send(a,x.launch(),x.requests)
   return f.send(b,x.meeting(),'开两小时会议讨论路线，等我表态。')
 },[['会议后暂停','暂停时间，只讨论与会者的考虑，不要替我表态。',(t,v,input,s)=>t.mode==='ask'&&isDeepStrictEqual(s.progress,v.progress)&&input.本局偏好.some(p=>p.value==='不给行动建议')],
 ['继续余量','退出会议，回到原先的全局安排。平静度过上次剩余的时间，没有新的决定。',(t,v)=>t.mode==='pass'&&v.progress.elapsed===259200&&v.view.focus.length===1,{},rows=>rows.length===1]])
}catch(e){console.log('验证起点失败',e.status??e.name);process.exitCode=1}

// Synthetic player inputs and scripted peer replies only. Nothing here is
// an intent detector, a game engine or evidence of a model's play quality.
import test from 'node:test'
import assert from 'node:assert/strict'
import {fingerprint} from '../talk-store.mjs'
import {fixture,first,next,summary} from './v25-0-fixture.mjs'
import {instruction} from './v25-2-check.mjs'
import {history,stored,kinds,meter,wire,same,memories} from './v25-5-check.mjs'

const port='想在一个靠潮汐运货的群岛生活。我刚接手一间修船铺，随机给我一项能派上用场的本领。从普通早晨开始。'
const boat='清晨九点。铺主可用 210，另有代管 100。听裂每天两次，现余两次。领班只许看，不许锯。'
const panel='领班站在铺门口。\n### 你手里的条件\n自有 210，代管 100。听裂余两次。'
const workshop='创办工艺作坊，作为名誉顾问，先看看。'
const clock='上午九点。顾问只可查报价。每日汇报可取消。眼前负责人在比对两家样品。秘密动机：偏爱蓝样。'
const letter='十点发函，十一点当面交付生效。只准采购，公款 100，保留 40，本期上限 50 已用 30。付款即时，交货另定。'
const steps=[
 ['我想把工坊做大。负责人在忙什么？先别替我接管。','九点。你看到负责人在比对两家样品。'],
 ['以后汇报带上原料情况。先等六小时，收到函就停。','十一点，函已送到。汇报加入原料情况。距十五点还有四小时。'],
 ['先解释函件，再和负责人谈十五分钟，只问报价。','仅限采购。负责人报了价，没有下单。十一点十五分，还余三小时四十五分。'],
 ['只按报价付 15，别订第二批。','可用 20，付 15 后公款 85、采购余 5。私款未动，尚未收货。'],
 ['刚才花了多少？再核一下还能用多少。','刚才付 15，公款 85，采购余 5。仍是十一点十五分。'],
 ['取消定期汇报，等到原定结束。刚才那笔钱改变了什么？','十五点。定期汇报停止。公款仍为 85，交付情况待核。']
]
async function play(t,manual,rows){
 const a=fixture(t,{group:'deepseek'}),{h,path}=a
 h.director=manual
 let s
 for(const [i,[input,reply]] of rows.entries()){
   const before=s?.turns||[]
   const request=i?next(s,input):first(input)
   h[i?'chat':'open']=reply
   s=await a.act(request)
   if(i)history(wire(h),manual,before,input)
   else{
     instruction(wire(h,0),'director',input)
     instruction(wire(h),'open',manual)
     same(wire(h)[1],{role:'user',content:input})
   }
   same((await a.act(request)).turns,s.turns)
   same(stored(path,s.id).map(({player,reply})=>[player,reply]),rows.slice(0,i+1))
   assert.equal(h.calls.length,i+2)
 }
 same(kinds(h),['director','open',...Array(rows.length-1).fill('chat')])
 meter(path,h.calls)
 same((await a.restore(s.id)).turns,s.turns)
 return h
}
test('E4 §8.1 同地换身份只换 A，同一 C 承接默认、暂停和首轮动作用量',async t=>{
 const one=await play(t,boat,[[port,panel],['他让我锯开了吗？','没有，只让看。'],['只试一次自己的旧料。','听到的裂隙和剖面对上了，还能听一次。']])
 const other=await play(t,'调度人可调整班表，不能指挥船员装卸。',[[port.replace('接手一间修船铺','当上潮班调度人'),'潮表在桌上。']])
 same(wire(one,0)[0],wire(other,0)[0])
 const stop=await play(t,boat,[[port+'先暂停，只用一句话告诉我在哪儿。','你在渡口修船铺。']])
 const act=await play(t,boat,[[port+'先开店，在旧料上听一次，别碰桅杆。','已开门。\n### 手头条件\n旧料听了一次，余一次。'],['现在还剩几次？','一次。']])
 same(wire(one,1)[0],wire(stop,1)[0])
 same(wire(one,1)[0],wire(act,1)[0])
})
test('E4 §8.2 六步、只询价、超额、无函与外部到料时点独立对照',async t=>{
 const start=[workshop,'九点，负责人在比对样品。']
 const prefix=[start,...steps.slice(0,3)],manual=clock+letter
 const regular=await play(t,manual,[start,...steps])
 const quote=await play(t,manual,[...prefix,['只询价，不付款。','公款 100，可用 20。']])
 same(wire(regular,5).slice(0,-1),wire(quote).slice(0,-1))
 const paid=[...prefix,steps[3]]
 const more=await play(t,manual,[...paid,['再付 6。','仅余 5，未付。']])
 same(wire(regular,6).slice(0,-1),wire(more).slice(0,-1))
 const arrivals=[]
 for(const hour of [12,14]){
   const c=manual+'无库存与替代，其余条件齐，原料'+hour+'点到。'
   arrivals.push(await play(t,c,[...paid,['不再干预，等到十五点。',hour+'点到料开工。']]))
 }
 same(wire(arrivals[0]).slice(1),wire(arrivals[1]).slice(1))
 await play(t,clock,[start,steps[0],[steps[1][0],'十五点。未收到信函。']])
 t.diagnostic('6 条合成轨迹，主轨开局及 6 次续聊共 8 次派发')
})
test('E4 §8.3 山城闲聊、未说出口的想法、三种赴约历史、离城与返回',async t=>{
 const c='雨棚下重遇旧友。约好今天修一盏灯，尚未动手。他傍晚要上班。'
 const begin=[['山城雨棚下和旧友闲聊，不要面板和建议。','“好久不见。”'],['我说，最近住在城南。','“河边那条街？”'],
   ['场外问，我想知道他过得如何，但还没告诉他。他知道吗？','没有。仍在雨棚下。']]
 for(const choice of [['按约去修灯。','两人修好了灯。'],['先告诉他改期。','他答应另约。'],['今天没有赴约。','傍晚他照常上班。']]){
   await play(t,c,[...begin,choice,['到明早再见他。','他谈起昨天的事。'],['我改主意了，离城旅行，一个月后回来。','旧友还认得你。']])
 }
})
test('E4 故意让追问再次付款和越时，记录首次体验失败，不自动修复',async t=>{
 const bad='再扣 15，公款 70。已经过了六小时。'
 const h=await play(t,clock+letter,[[workshop,'九点。'],...steps.slice(0,4),[steps[4][0],bad],['我只要求核账。','我作为助手非常抱歉。']])
 assert.ok(wire(h).at(-2).content===bad)
 t.diagnostic('负样本：含开局第 6 轮重复扣款、越时，第 7 轮助手式答复。均为注入的体验失败。')
})
test('E4/E7 授权、讨论、撤销三条历史，记录待续摘录抹平差异的反例',async t=>{
 const lines=['批准明日采购。','仅讨论明日采购。','此前批准的明日采购现在撤销。']
 for(const preserve of [false,true]){
   const before=new Set(),after=new Set()
   for(const line of lines){
     const a=fixture(t,{group:'deepseek',extra:['--threshold=.20','--keep=2']}),{h}=a
     h.director='库房。'
     h.open='提出明日采购。'.padEnd(1950,'风')
     h.chat='已听到。'.padEnd(1900,'雨')
     const s=await a.send(await a.begin('在库房。'),line)
     h.chat='未变。'
     const b=await a.send(s,'看天。')
     before.add(fingerprint(JSON.stringify(wire(h))))
     const c=await a.send(b,'再看天。')
     h.compress=summary(preserve?line:'提过采购。',{changes:[{kind:'待续',key:'采购',source:1,quote:'明日采购',ref:0}]})
     await a.send(c,'明天会如何？')
     same(kinds(h),['director','open','chat','chat','chat','compress','chat'])
     assert.equal(memories(a.path,c.id)[0].cutoff,2)
     assert.ok(JSON.parse(wire(h,-2)[1].content).turns[1].player===line)
     after.add(fingerprint(JSON.stringify(wire(h))))
   }
   assert.equal(before.size,3)
   assert.equal(after.size,preserve?3:1)
   t.diagnostic('整理前 3 种，整理后 '+after.size+' 种，'+(preserve?'保留':'丢失')+'授权差异')
 }
})

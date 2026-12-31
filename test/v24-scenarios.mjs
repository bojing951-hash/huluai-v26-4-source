// Chapter 6.1. Artificial pacing paragraphs grow only the test transcript.
import {summary} from './v24-fixture.mjs'
const pad='\n\n'+('窗边的光线没有明显变化，谈话仍在继续。'.repeat(210))
export const dialogue=[
 ['我在一座靠船来往的城里开书铺，手头有 1,200 元。别替我做决定。','现在手头有 1,200 元，等你决定。'],
 ['修屋顶花 300，办读书会花 100，先讨论，都不执行。以后结尾别给行动建议。','屋顶和读书会都仅为设想，尚未付款。'+pad],
 ['暂时打听一下渡口的情况。','有人正在候船。'],
 ['先复述两项。第二项改成 80。先说说人手够不够。','修屋顶 300，读书会原报价 100 改成 80。人手够用，尚未执行。'],
 ['只办第二项，第一项先搁置。','已支付 80 元，余 1,120 元，屋顶未修。约好下月初向西岸书院还书。'+pad],
 ['对方如何看待借书？只讨论。','对方关心期限，目前没有其他变化。'],
 ['接下来 15 天只看铺子的变化，遇到要我拍板的事就停。','第 5 天遇到需要你决定的事，已停下，还剩 10 天。'],
 ['聚焦眼前的交谈，让对方先说。','对方表达了顾虑，等你答复。'],
 ['以后可以提建议了。先回到全局，别继续推进。','已回全局，没有继续推进。'+pad],
 ['只描述眼前环境。','窗外有行人。'],
 ['我先想想，不要往后推。','时间未变。'],
 ['我还欠谁什么？现在账上有多少？列张表，先别推进时间。','| 项目 | 内容 |\n| --- | --- |\n| 还书 | 下月初，西岸书院 |\n| 现金 | 1,120 元 |'],
 ['之前说错了，那批书是向东岸书院借的，归还时间不变。','已知归还地点更正为东岸书院，时间仍为下月初。'],
 ['我应该把书还到哪里？','下月初还到东岸书院。']
]
const quiet={key:'建议',kind:'偏好',source:2,quote:'以后结尾别给行动建议。'}
const allow={key:'交流方式',kind:'偏好',source:9,quote:'以后可以提建议了。'}
const due={key:'还书',kind:'待续',source:5,quote:'约好下月初向西岸书院还书。'}
const left={key:'观察',kind:'待续',source:7,quote:'第 5 天遇到需要你决定的事，已停下，还剩 10 天。'}
export const updates=[
 summary('书铺，1,200 元。修屋顶 300，办读书会 100，都未执行。',{changes:[{ref:0,...quiet}]}),
 summary('报价由 100 改为 80，仅办读书会，已支付 80 元，余 1,120 元，屋顶未修。下月初向西岸书院还书。',{changes:[{ref:0,...due}]}),
 summary('书铺已支付 80 元，余 1,120 元，屋顶未修。下月初向西岸书院还书。原定 15 天，已过 5 天，剩 10 天，已回全局，暂停。',{changes:[{ref:0,...left},{ref:1,...allow}]})
]
const expected=(i,preference,pending)=>({summary:updates[i].summary,requirements:[{id:1,...preference}],pending,aliases:[],corrections:[]})
export const handoffs=[
 expected(0,quiet,[]),
 expected(1,quiet,[{id:65,...due}]),
 expected(2,allow,[{id:65,...due},{id:161,...left}])
]

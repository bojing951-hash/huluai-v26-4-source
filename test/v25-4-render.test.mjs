import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {rich} from '../public/rich.js'
import {sample,four,mixed,crossing,risky,giant} from './v25-4-cases.mjs'
const show=text=>rich(text,{sectionBreaks:true})

test('E4 说明或段落打断列表后按原号起排，文字只出现一次',()=>{
 const html=show(sample)
 assert.equal(html.match(/<ol[^>]*>/g).join(''),'<ol><ol start="2"><ol start="3"><ol start="4">')
 assert.ok(html.includes('<ol start="2"><li>去问船工</li></ol><ul><li>需要离开岗亭</li></ul>'))
 assert.equal(show('2. 单项'),'<ol start="2"><li>单项</li></ol>')
 assert.equal(show(crossing),'<ol><li>甲</li></ol><ol start="2"><li>乙</li></ol><p>解释乙</p>'+
   '<ol start="3"><li>丙</li></ol><blockquote><p>解释丙</p></blockquote><ol start="4"><li>丁</li></ol>'+
   '<div class="tableScroll" tabindex="0"><table><thead><tr><th>内容</th></tr></thead><tbody><tr><td>解释丁</td></tr></tbody></table></div>'+
   '<ol start="5"><li>戊</li></ol>')
})
test('E4 跳号、倒序、重启、零和混合分隔符使用原生编号',()=>{
 assert.equal(show('3、甲\n4)乙\n7) 丙\n10.丁\n1.重新开始\n2. 继续'),
   '<ol start="3"><li>甲</li><li>乙</li><li value="7">丙</li><li value="10">丁</li><li value="1">重新开始</li><li>继续</li></ol>')
 assert.equal(show('2. A\n4. B\n3. C\n0. D'),'<ol start="2"><li>A</li><li value="4">B</li><li value="3">C</li><li value="0">D</li></ol>')
 assert.equal(show('0. 零\n1. 一'),'<ol start="0"><li>零</li><li>一</li></ol>')
})
test('E4 连续全写 1 自动递增，分开后不继承，混合列表原号有效',()=>{
 assert.equal(show('1. A\n1. B\n1. C\n\n1. D\n\n1. E'),'<ol><li>A</li><li>B</li><li>C</li></ol><ol><li>D</li></ol><ol><li>E</li></ol>')
 assert.equal(show('1. A\n1. B\n3. C'),'<ol><li>A</li><li value="1">B</li><li value="3">C</li></ol>')
 assert.equal(show('可以等。\n- 也能走。'),'<p>可以等。</p><ul><li>也能走。</li></ul>')
})
test('E5 数字只来自可表示的标记，超长数字和标签显示为安全文本',()=>{
 assert.equal(show('0007) **甲**'),'<ol start="7"><li><strong>甲</strong></li></ol>')
 assert.equal(show('2147483647. 甲'),'<ol start="2147483647"><li>甲</li></ol>')
 for(const n of [giant,'0'.repeat(80),'2147483648','4294967295']){
   assert.equal(show(n+'. <img src="x">'),'<p>'+n+'. &lt;img src=&quot;x&quot;&gt;</p>')
 }
 assert.equal(show('7. "><img src=x>'),'<ol start="7"><li>&quot;&gt;&lt;img src=x&gt;</li></ol>')
 assert.equal(show('2" start="7. X'),'<p>2&quot; start=&quot;7. X</p>')
 assert.equal(show('3.5\n2026.12.27\n桥---船\n> ---'),'<p>3.5<br>2026.12.27<br>桥---船</p><blockquote><p>---</p></blockquote>')
})
test('E5 只识别顶层独立线，围栏内标题和数字不参与分组',()=>{
 const html=show(risky)
 assert.equal(html.match(/<h4>/g).length,2)
 assert.ok(!/<(?:hr|ol|li|img|script)\b/.test(html))
 assert.ok(html.includes('7. 围栏内')&&html.includes('2. 仍在围栏内')&&html.includes('&lt;b&gt;照录&lt;/b&gt;'))
 assert.equal(show('  --- \r\n~~~\n---\n~~~\n> ---'),'<hr class="sectionBreak"><p>~~~<br>---<br>~~~</p><blockquote><p>---</p></blockquote>')
})
test('E6 V24 和无标记 rich 输出逐字匹配 f16cc8a',()=>{
 const texts=[sample,four,mixed,crossing,risky]
 const baseline='7a25bb75730a3f3d8e966e6e56bec09d5f2e99f4cc5f2e24858b73057cba0264'
 for(const options of [undefined,{}, {sectionBreaks:false}]){
   const html=texts.map(s=>rich(s,options))
   assert.ok(createHash('sha256').update(JSON.stringify(html)).digest('hex')===baseline)
 }
})

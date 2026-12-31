import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,statSync,writeFileSync,chmodSync,symlinkSync} from 'node:fs'
import {join} from 'node:path'
import {blind} from '../tools/v25-10-blind.mjs'

mkdirSync('.build/v25-10',{recursive:true,mode:0o700})
const fresh=()=>mkdtempSync('.build/v25-10/blind-test.')
const read=path=>readFileSync(path,'utf8')
const packet=out=>[out.read,out.html,out.notes,out.failures].map(read).join('\n')
const row=(id,reply)=>({id,status:'ok',history:[],player:'我想留在海边。',reply})

test('盲看只含公开字段，映射可还原每个样本与观察记录，失败另存',()=>{
 const prior={player:'谁来了？',reply:'邻船的阿婆。',hidden:'PRIVATE_HISTORY'}
 const rows=[row('original-9','雨下得很轻。'),
   {...row('cross-10','她抬手指了指船尾。'),player:'我问她船缆在哪儿。',history:[prior],version:'V25.10',manual:'PRIVATE_C'},
   {id:'action-9',status:'refusal',history:[prior],player:'FAILED_INPUT',reply:'PARTIAL',error:'PRIVATE_ERROR'}]
 const initial=structuredClone(rows)
 const out=blind(fresh(),rows),text=read(out.read),notes=read(out.notes),failures=read(out.failures)
 const key=JSON.parse(read(out.key))
 assert.deepEqual(rows,initial)
 assert.deepEqual([out.successes,out.failed,out.withheld],[2,1,0])
 assert.equal(key.length,3)
 assert.deepEqual(key.map(x=>x.number),['01','02','03'])
 assert.deepEqual(key.map(x=>x.id).sort(),rows.map(x=>x.id).sort())
 assert.doesNotMatch(packet(out),/original-9|cross-10|action-9|V25\.10|PRIVATE|PARTIAL|FAILED_INPUT|refusal/)
 for(const {number,id,status} of key){
   const sample=rows.find(x=>x.id===id),title='样本 '+number
   assert.equal(status,sample.status)
   assert.equal(notes.includes(title),status==='ok')
   assert.equal(failures.includes(title),status!=='ok')
   assert.equal(text.includes(title),status==='ok')
   if(status==='ok'){
     const section=text.split(title)[1].split('样本 ')[0]
     let index=-1
     for(const turn of [...sample.history,sample]){
       for(const value of [turn.player,turn.reply]){
         const next=section.indexOf(value)
         assert.ok(next>index)
         index=next
       }
     }
     assert.equal(notes.includes(sample.reply),false)
   }
 }
 for(const path of [out.read,out.html,out.notes,out.failures,out.key])
   assert.equal(statSync(path).mode&0o777,0o600)
})

test('文本逐字保留，离线 HTML 把脚本、远端资源与伪造标记作为文字显示',()=>{
 const reply='\n \r\n<iframe src="//invalid"></iframe><script>1</script>\r\n</div>\t😀 &amp; " \'  '
 const player='  <img onerror="1" src="https://example.invalid/">\n'
 const out=blind(fresh(),[{...row('design-10',reply),player}])
 const html=read(out.html)
 assert.ok(read(out.read).includes(player+'\n\n回复\n\n'+reply+'\n'))
 assert.ok(html.includes("default-src 'none'")&&html.includes("form-action 'none'"))
 assert.doesNotMatch(html,/<(?:script|iframe|img|a|link|form)\b/i)
 assert.match(html,/&lt;script&gt;1&lt;\/script&gt;/)
 assert.match(html,/&#13;\n/)
 const decode=text=>text.replaceAll('&#13;','\r').replaceAll('&#39;',"'").replaceAll('&quot;','"')
   .replaceAll('&gt;','>').replaceAll('&lt;','<').replaceAll('&amp;','&')
 assert.deepEqual([...html.matchAll(/<div>([\s\S]*?)<\/div>/g)].map(m=>decode(m[1])),[player,reply])
})

test('正文、玩家输入或历史中出现版本线索时整份隔离，保留其他样本',()=>{
 const rows=[row('original-9','结果属于Ｖ２５．１０。'),{...row('cross-9','标识原文'),player:'看看 Original-9'},
   {...row('role-1','后续正文'),history:[{player:'谁在？',reply:'这里写着 D10。'}]},row('turn-2','仍能阅读。')]
 const copy=structuredClone(rows),out=blind(fresh(),rows)
 assert.deepEqual(rows,copy)
 assert.deepEqual([out.successes,out.failed,out.withheld],[1,0,3])
 assert.equal(JSON.parse(read(out.key)).filter(r=>r.withheld==='label').length,3)
 assert.doesNotMatch(packet(out),/标识原文|后续正文|结果属于|Original-9|D10/)
 assert.match(read(out.read),/仍能阅读。/)
})

test('全部失败时不显示失败详情或不完整正文，分类保留在独立映射中',()=>{
 const rows=['missing','blocked','truncated','interrupted'].map((status,i)=>({
   id:'group-'+i,status,history:[],player:'玩家原文',reply:'回传片段'
 }))
 const out=blind(fresh(),rows)
 assert.deepEqual([out.successes,out.failed,out.withheld],[0,4,0])
 assert.equal(read(out.failures).match(/样本 /g).length,4)
 assert.deepEqual(JSON.parse(read(out.key)).map(x=>x.status).sort(),rows.map(r=>r.status).sort())
 assert.doesNotMatch(packet(out),/玩家原文|回传片段|group-|missing|blocked|truncated|interrupted/)
})

test('格式错误、非私有目录、符号链接及已有文件均拒绝，原文件不覆盖',()=>{
 const root=fresh(),dir=fresh(),link=join(root,'link'),sample=[row('role-1','安静。')]
 assert.throws(()=>blind(dir,[...sample,row('turn-2',undefined)]),/材料格式/)
 assert.deepEqual(readdirSync(dir),[])
 chmodSync(dir,0o755)
 assert.throws(()=>blind(dir,sample),/独立空目录/)
 chmodSync(dir,0o700)
 symlinkSync(join(process.cwd(),dir),link,'dir')
 assert.throws(()=>blind(link,sample),/独立空目录/)
 writeFileSync(join(dir,'blind.txt'),'旧文',{mode:0o600,flag:'wx'})
 assert.throws(()=>blind(dir,sample),/独立空目录/)
 assert.deepEqual(readdirSync(dir),['blind.txt'])
 assert.equal(read(join(dir,'blind.txt')),'旧文')
})

// Local handoff only. Callers supply already protected public turns.
// Never accept a design document, wire response or provider log as a reply.
import {randomInt} from 'node:crypto'
import {lstatSync,readdirSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'

function check(ok){
 if(!ok)throw Error('盲看材料格式不完整，未写入。')
}
const valid=s=>typeof s==='string'&&s.isWellFormed()&&!s.includes('\0')
const fold=s=>s.normalize('NFKC').toLowerCase().replace(/\p{Cf}/gu,'')
const version=/\b(?:v\s*)?25[._-](?:8|9|10)\b|\b[cdoh](?:9|10)\b/i
function publicTurn({player,reply}){
 check(valid(player)&&valid(reply)&&reply.trim().length>0)
 return {player,reply}
}

// All output is inert text. Numeric CR references keep original line endings
// in the HTML text nodes, including CRLF. A div keeps leading blank lines.
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
 .replaceAll('"','&quot;').replaceAll("'",'&#39;').replaceAll('\r','&#13;')
const head=`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>匿名阅读</title>
<style>
body{max-width:40em;margin:auto;padding:1em 5% 5em;line-height:1.8;font:normal 18px/1.8 system-ui,sans-serif;color:#20272b;background:#fff}
article{border-top:1px solid #ccd6d8;padding:1em 0 3em}
h1,h2,h3{font-weight:600;line-height:1.4}
h1{font-size:1.5em}h2{font-size:1.3em}h3{font-size:1em}
p{color:#496468;font-size:.85em;margin:1.4em 0 .35em}
div{white-space:pre-wrap;overflow-wrap:anywhere;unicode-bidi:plaintext}
@media print{article+article{break-before:page}h2,h3,p{break-after:avoid}}
</style></head><body><h1>匿名阅读</h1>`

export function blind(dir,rows){
 const root=resolve(dir),stat=lstatSync(root)
 if(!stat.isDirectory()||(stat.mode&0o777)!==0o700||readdirSync(root).length)
   throw Error('盲看材料需要权限为 0700 的独立空目录。')
 check(Array.isArray(rows))
 const ids=rows.map(row=>{
   check(valid(row?.id)&&row.id.trim()&&valid(row.status)&&row.status.trim())
   return fold(row.id)
 })
 // A genuine random permutation can also leave two samples in input order.
 // Shuffle the entire set before assigning numbers, including failures.
 const order=rows.slice()
 for(let i=order.length-1;i>0;i--){
   const j=randomInt(i+1),tmp=order[i]
   order[i]=order[j]
   order[j]=tmp
 }
 const text=['匿名阅读'],html=[head],notes=['观察记录'],failures=['未展示的样本'],key=[]
 let successes=0,failed=0,withheld=0
 for(const [i,row] of order.entries()){
   const number=String(i+1).padStart(2,'0'),title='样本 '+number
   const item={number,id:row.id,status:row.status}
   key.push(item)
   if(row.status!=='ok'){
     // Never include arbitrary error details or partial output in the packet.
     failed++
     failures.push(title+'　未取得完整公开回复')
     continue
   }
   check(Array.isArray(row.history))
   const turns=[...row.history,row].map(publicTurn)
   const labelled=turns.some(({player,reply})=>[player,reply].some(value=>{
     const s=fold(value)
     return version.test(s)||ids.some(id=>s.includes(id))
   }))
   if(labelled){
     // Preserve the source. Do not edit away a potentially identifying tag.
     withheld++
     item.withheld='label'
     failures.push(title+'　已有回复，暂不展示')
     continue
   }
   successes++
   text.push(title)
   html.push('<article><h2>'+title+'</h2>')
   for(const [n,{player,reply}] of turns.entries()){
     const heading=n===turns.length-1?'本轮':'此前第 '+(n+1)+' 轮'
     text.push(heading,'玩家',player,'回复',reply)
     html.push('<h3>'+heading+'</h3><p>玩家</p><div>'+escape(player)+'</div><p>回复</p><div>'+escape(reply)+'</div>')
   }
   html.push('</article>')
   notes.push(title,'读完后我会说的下一句话（原话）\n\n','我从原文直接看懂了什么\n\n',
     '支持这一点的原句或操作结果\n\n','仍需确认的地方（如有）\n\n')
 }
 if(!successes){
   text.push('本次没有可供阅读的样本。')
   html.push('<p>本次没有可供阅读的样本。</p>')
 }
 if(!failed&&!withheld)failures.push('无')
 function save(name,body){
   const file=join(root,name)
   writeFileSync(file,body+'\n',{mode:0o600,flag:'wx'})
   return file
 }
 return {read:save('blind.txt',text.join('\n\n')),html:save('blind.html',html.join('\n')+'\n</body></html>'),
   notes:save('notes.txt',notes.join('\n\n')),failures:save('failures.txt',failures.join('\n\n')),
   key:save('key.json',JSON.stringify(key,null,2)),successes,failed,withheld}
}

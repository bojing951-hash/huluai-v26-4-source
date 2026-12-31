// Only emit our own tags. No raw HTML, remote images, links or inline styles.
export const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const inline=s=>escape(s).replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>')
const cells=s=>s.trim().replace(/^\||\|$/g,'').split('|').map(x=>x.trim())
// Buffer one list so a block of Markdown "1." placeholders keeps native
// numbering, while an explicit restart in a mixed block stays a restart.
function orderedList(items){
 const auto=items.every(item=>item.n===1)
 let next=items[0].n
 let html=next===1?'<ol>':'<ol start="'+next+'">'
 for(const {n,text} of items){
   const value=!auto&&n!==next?' value="'+n+'"':''
   html+='<li'+value+'>'+inline(text)+'</li>'
   next=n+1
 }
 return html+'</ol>'
}
export function rich(text,{sectionBreaks=false}={}){
 const rows=text.replace(/\r\n?/g,'\n').split('\n')
 let out='',group='',para=[],ordered=[]
 function flush(){
   if(para.length)out+='<p>'+para.map(inline).join('<br>')+'</p>'
   if(ordered.length){out+=orderedList(ordered);ordered=[]}
   else if(group)out+='</'+group+'>'
   group=''
   para=[]
 }
 for(let i=0;i<rows.length;i++){
   const line=rows[i].trim()
   if(!line){flush();continue}
   if(sectionBreaks){
     // Keep fenced examples literal. Neither separators nor headings inside
     // them can change the surrounding cards, even for an unfinished fence.
     const fence=line.match(/^(`{3,}|~{3,})/)?.[0]
     if(fence){
       flush()
       const start=i
       while(i+1<rows.length){
         const end=rows[++i].trim()
         if(end.startsWith(fence)&&/^(`+|~+)$/.test(end))break
       }
       out+='<p>'+rows.slice(start,i+1).map(escape).join('<br>')+'</p>'
       continue
     }
     if(line==='---'){
       flush()
       out+='<hr class="sectionBreak">'
       continue
     }
   }
   if(/^(假设|报价|预测)｜/.test(line)){
     flush()
     out+='<blockquote><p>'+inline(line)+'</p></blockquote>'
     continue
   }
   const heading=line.match(/^(#{1,6})\s+(.+)$/)
   if(heading){
     flush()
     const n=Math.min(4,heading[1].length+1)
     out+='<h'+n+'>'+inline(heading[2])+'</h'+n+'>'
     continue
   }
   if(line.includes('|')&&rows[i+1]?.includes('|')&&cells(rows[i+1]).every(x=>/^:?-{2,}:?$/.test(x))){
     flush()
     const row=(s,tag)=>'<tr>'+cells(s).map(x=>'<'+tag+'>'+inline(x)+'</'+tag+'>').join('')+'</tr>'
     out+='<div class="tableScroll" tabindex="0"><table><thead>'+row(line,'th')+'</thead><tbody>'
     i++
     while(rows[i+1]?.includes('|'))out+=row(rows[++i],'td')
     out+='</tbody></table></div>'
     continue
   }
   const item=line.match(/^([-*+](?=\s)|\d+(?:\.(?!\d)|[、)])|>)\s*(.+)$/)
   if(item){
     const tag=item[1]==='>'?'blockquote':/^\d/.test(item[1])?'ol':'ul'
     if(sectionBreaks&&tag==='ol'){
       // start and value are signed 32-bit DOM integers. Never interpolate
       // the original marker, and keep oversized input readable as text.
       const digits=item[1].slice(0,-1)
       const n=digits.length<=10?Number(digits):NaN
       if(!Number.isInteger(n)||n<0||n>2147483647){flush();para.push(line);continue}
       if(group!==tag){flush();group=tag}
       ordered.push({n,text:item[2]})
       continue
     }
     if(group!==tag){flush();group=tag;out+='<'+tag+'>'}
     const el=tag==='blockquote'?'p':'li'
     out+='<'+el+'>'+inline(item[2])+'</'+el+'>'
     continue
   }
   if(group)flush()
   para.push(line)
 }
 flush()
 return out
}

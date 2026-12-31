// Offline extraction from the authorized local plan only. Never print content.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,lstatSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {estimate} from '../cloud-config.mjs'

const hash=b=>createHash('sha256').update(b).digest('hex')
const plan=readFileSync(new URL('../V25_10_PLAN.md',import.meta.url),'utf8')
const headings=[...plan.matchAll(/^### 3\.(1|11) /gm)]
assert.ok(headings.length===2&&headings[0][1]==='1'&&headings[1][1]==='11')
const [start,stop]=headings.map(m=>m.index)
const chapter=plan.slice(start,stop)
const parts=Array.from(chapter.matchAll(/^### 3\.(\d+) [^\n]*`(\w+)`\n\n```text\n([\s\S]*?)\n```$/gm))
const keys=['exploreDirector','briefExploreDirector','createDirector','briefCreateDirector','exploreStart','createStart','open','briefOpen','chat','briefChat']
assert.ok(parts.length===keys.length&&parts.every((m,i)=>
 m[1]===String(i+1)&&m[2]===keys[i]&&m[3].trim().length>0),'章节编号、键或内容不符')
assert.ok(chapter.trim()===parts.map(m=>m[0]).join('\n\n'),'存在额外段落或围栏')
const guides=Object.fromEntries(parts.map(m=>[m[2],m[3]]))
const bytes=Buffer.from(JSON.stringify(guides))
assert.equal(bytes.length,10060)
assert.equal(hash(bytes),'70ebf330523c126520d8c6caef93f8c80032b51166c96760b3b2a225d12f5820')
const dir=new URL('../.data/',import.meta.url),file=new URL('guides-v25-10.json',dir)
const info=lstatSync(dir)
assert.ok(info.isDirectory()&&(info.mode&0o777)===0o700)
const b=readFileSync(new URL('meta-v17.txt',dir))
assert.equal(b.length,23529)
assert.equal(hash(b),'ef37b0eb036248f6e9a54e190c02aa3201c4cc6016d78b9390b280192a2b5625')
if(process.argv[2]==='--install'&&!lstatSync(file,{throwIfNoEntry:false}))
 writeFileSync(file,bytes,{flag:'wx',mode:0o600})
const stat=lstatSync(file)
assert.ok(stat.isFile()&&(stat.mode&0o777)===0o600&&bytes.equals(readFileSync(file)),'私有引导内容或权限不符，未覆盖')
console.log('B',b.length,'guides',bytes.length,hash(bytes))
for(const [name,text] of Object.entries(guides))console.log(name,estimate(text),hash(text))

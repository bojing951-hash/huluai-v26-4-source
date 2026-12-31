// Offline extraction from the authorized local plan only. Never print content.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,lstatSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {estimate} from '../cloud-config.mjs'

const hash=b=>createHash('sha256').update(b).digest('hex')
const plan=readFileSync(new URL('../V25_9_PLAN.md',import.meta.url),'utf8')
const chapter=plan.slice(plan.indexOf('### 3.1 '),plan.indexOf('### 3.9 '))
const parts=Array.from(chapter.matchAll(/^### 3\.(\d) [^\n]*`(\w+)`\n\n```text\n([\s\S]*?)\n```$/gm))
const keys=['exploreDirector','briefExploreDirector','createDirector','briefCreateDirector','exploreStart','createStart','open','briefOpen']
assert.deepEqual(parts.map(m=>[Number(m[1]),m[2]]),keys.map((k,i)=>[i+1,k]))
const guides=Object.fromEntries(parts.map(m=>[m[2],m[3]]))
const bytes=Buffer.from(JSON.stringify(guides))
assert.equal(bytes.length,6291)
assert.equal(hash(bytes),'43fe97fde24db552625c5254133febeb0cbc6214c14ed48a49801839c78a385c')
const dir=new URL('../.data/',import.meta.url),file=new URL('guides-v25-9.json',dir)
const info=lstatSync(dir)
assert.ok(info.isDirectory()&&(info.mode&0o777)===0o700)
if(process.argv[2]==='--install'&&!lstatSync(file,{throwIfNoEntry:false}))
 writeFileSync(file,bytes,{flag:'wx',mode:0o600})
const stat=lstatSync(file)
assert.ok(stat.isFile()&&(stat.mode&0o777)===0o600&&bytes.equals(readFileSync(file)),'私有引导内容或权限不符，未覆盖')
const b=readFileSync(new URL('meta-v17.txt',dir))
assert.equal(hash(b),'ef37b0eb036248f6e9a54e190c02aa3201c4cc6016d78b9390b280192a2b5625')
console.log('B',b.length,'guides',bytes.length,hash(bytes))
for(const [name,text] of Object.entries(guides))console.log(name,estimate(text),hash(text))

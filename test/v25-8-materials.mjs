// Offline only. No product code imports the review document or the installer.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,lstatSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {estimate} from '../cloud-config.mjs'
import {digests} from './v25-8-fingerprints.mjs'

const hash=bytes=>createHash('sha256').update(bytes).digest('hex')
const doc=readFileSync(new URL('../V25_8_综合修改方案_评审稿.md',import.meta.url),'utf8')
const blocks=Array.from(doc.matchAll(/^```text\n([\s\S]*?)\n```$/gm),m=>m[1])
assert.equal(blocks.length,11)
const [b,long,brief,opening,shortOpening,a,chatting,shortChatting,suffix,d,unused]=blocks
const [director]=long.split('\n'),[briefDirector]=brief.split('\n')
const lines=opening.split('\n'),turn=chatting.split('\n')
const host=lines[2],display=lines.at(-1),continued=turn[4]
const open=lines.slice(3,-1).join('\n'),chat=turn.slice(6,-1).join('\n')
const briefOpen=shortOpening.split('\n').at(-1),briefChat=shortChatting.split('\n').at(-1)
const guides={director,briefDirector,host,open,chat,display,briefOpen,briefChat}
const parts={b,...guides,continued,openLead:unused.split('\n')[0],openStart:unused.split('\n').at(-1)}
for(const [name,value] of Object.entries(parts)){
 const entry='| `'+name+'` | '+estimate(value)+' | `'+hash(value)+'` |'
 assert.ok(doc.includes(entry)&&hash(value)===digests[name],name+' 指纹不一致')
}
assert.ok(a==='{{A}}'&&d==='{{D}}'&&long===director+'\n'+a&&brief===briefDirector+'\n'+a)
const prefix='{{C}}\n\n'+host
assert.ok(opening===prefix+'\n'+open+'\n'+display&&shortOpening===prefix+'\n'+briefOpen)
const resumed=prefix+'\n\n'+continued+'\n\n'
assert.ok(chatting===resumed+chat+'\n'+display&&shortChatting===resumed+briefChat)
assert.equal(hash(suffix),'e4f4181563f590e0895994707f80875b9e47afa08160e4c30c6e20167fd0bb5d')
const dir=new URL('../.data/',import.meta.url)
const folder=lstatSync(dir)
assert.ok(folder.isDirectory()&&(folder.mode&0o777)===0o700)
const entries=[['meta-v25-8.txt',b],['guides-v25-8.json',JSON.stringify(guides)]]
const missing=[]
for(const [file,value] of entries){
 const path=new URL(file,dir)
 const stat=lstatSync(path,{throwIfNoEntry:false})
 if(!stat)missing.push([path,value])
 else assert.ok(stat.isFile()&&(stat.mode&0o777)===0o600&&readFileSync(path).equals(Buffer.from(value)),file+' 已有文件不同或权限不符，未覆盖')
}
if(process.argv[2]==='--install'){
 for(const [path,value] of missing)writeFileSync(path,value,{flag:'wx',mode:0o600})
}
for(const [file,value] of entries){
 const path=new URL(file,dir)
 assert.ok(readFileSync(path).equals(Buffer.from(value))&&(lstatSync(path).mode&0o777)===0o600)
 console.log(file,Buffer.byteLength(value),hash(value))
}
console.log('A.2',Object.keys(parts).length,'verified, A.3 inactive')

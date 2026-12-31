// The source transcript is private. Only the approved span enters the local
// engine. Preserve textutil's whitespace, list markers and line separators.
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
export const digest='ef37b0eb036248f6e9a54e190c02aa3201c4cc6016d78b9390b280192a2b5625'
const file=new URL('./.data/meta-v17.txt',import.meta.url)
export function verifyMeta(text){
 if(createHash('sha256').update(text).digest('hex')!==digest)
   throw Error('元提示词与核定原文不一致')
 return text
}
export function originalMeta(){
 const path=fileURLToPath(new URL('../临时聊天｜产品构想对话记录.docx',import.meta.url))
 const doc=execFileSync('/usr/bin/textutil',['-convert','txt','-stdout',path],{encoding:'utf8',maxBuffer:8000000,stdio:['ignore','pipe','ignore']})
 const start=doc.indexOf('无限世界模拟器生成引擎\nUniversal World Simulation Prompt Generator\n01｜核心身份')
 const end=doc.indexOf('三、你的用户只需要一个简单的输入框',start)
 return verifyMeta(doc.slice(start,end))
}
let source,bound
const material=name=>bound?bound.get(name):readFileSync(new URL('./.data/'+name,import.meta.url))
export function fullMeta(){
 if(source)return source
 try{
   try{source=verifyMeta(material('meta-v17.txt').toString('utf8'))}
   catch(e){
     if(bound||e.code!=='ENOENT')throw e
     const text=originalMeta()
     mkdirSync(new URL('./.data/',import.meta.url),{recursive:true})
     writeFileSync(file,text,{flag:'wx',mode:0o600})
     source=text
   }
   return source
 }catch{
   throw Object.assign(Error('无法核对本机完整版元提示词，已停止新局生成。请检查本机原文与备份。'),{status:503})
 }
}
export function loadedMeta(){return source||''}

// V25 new worlds only. Never rebuild this edition from the old transcript.
const digest257='e4dbef9d4c653b3f700c5720d7640f67e6c64d58971a21d89d21d929d53fae3d'
let source257
export function fullMeta257(){
 if(source257)return source257
 try{
   const bytes=material('meta-v25-7.txt')
   if(createHash('sha256').update(bytes).digest('hex')!==digest257)throw Error('digest')
   source257=bytes.toString('utf8')
   return source257
 }catch{
   throw Object.assign(Error('本机新版元提示词缺失或校验失败。请核对本机配置后重试。'),{status:503})
 }
}

// Independent cold-start checks. Cache successful reads only, so a failed
// preparation can be retried in the same process after local repair.
const digests=new Map([['meta-v17.txt',digest],['meta-v25-7.txt',digest257]])
function approved258(name,digest,decode){
 digests.set(name,digest)
 let cached
 return ()=>{
   if(cached)return cached
   try{
     const bytes=material(name)
     if(createHash('sha256').update(bytes).digest('hex')!==digest)throw Error('digest')
     cached=decode(bytes.toString('utf8'))
     return cached
   }catch{
     throw Object.assign(Error('本机提示词配置缺失或校验失败，请核对后重试。'),{status:503})
   }
 }
}
export const fullMeta258=approved258('meta-v25-8.txt',
 'a8fa061a81b4f62309bc6aa8ab37001797888a99781ea3c7070ccbdb515862aa',text=>text)
export const guides258=approved258('guides-v25-8.json',
 'b5cdd5163cca34c0db267a758f874935c1ed430af4390d922056fbb9a48eb2ae',text=>Object.freeze(JSON.parse(text)))
export const guides259=approved258('guides-v25-9.json',
 '43fe97fde24db552625c5254133febeb0cbc6214c14ed48a49801839c78a385c',text=>Object.freeze(JSON.parse(text)))
export const guides2510=approved258('guides-v25-10.json',
 '70ebf330523c126520d8c6caef93f8c80032b51166c96760b3b2a225d12f5820',text=>Object.freeze(JSON.parse(text)))

// Read and verify the complete set on every startup, even in a warm process.
// No legacy extraction, search paths or writable cache in the server path.
export function bindBetaMaterials(directory,verifyFile){
 const next=new Map()
 for(const [name,hash] of digests){
   const path=join(directory,name)
   verifyFile(path)
   const bytes=readFileSync(path)
   if(createHash('sha256').update(bytes).digest('hex')!==hash)throw Error('私有材料校验失败')
   next.set(name,bytes)
 }
 bound=next
 for(const read of [fullMeta,fullMeta257,fullMeta258,guides258,guides259,guides2510])read()
}

// Independent digests of the text blocks in V25.8 A.2 and the V24 baseline.
// Compare at the HTTP boundary. Never expose messages in assertion output.
import assert from 'node:assert/strict'
import {fingerprint} from '../talk-store.mjs'
import {opening} from '../talk-context.mjs'
import {fullMeta,fullMeta257,fullMeta258,guides259,guides2510} from '../meta.mjs'
import {digests} from './v25-8-fingerprints.mjs'
function check(value,name){
 const actual=typeof value==='string'?fingerprint(value):'missing'
 assert.equal(actual,digests[name],name+' 长度 '+value?.length+' 摘要 '+actual)
}
export function instruction(messages,kind,source,short=false,mode='explore',revision=mode==='legacy'?'25.8':'25.10'){
 const current=revision==='25.10'
 const v=current?guides2510():guides259()
 assert.equal(fingerprint(JSON.stringify(v)),current?
   '70ebf330523c126520d8c6caef93f8c80032b51166c96760b3b2a225d12f5820':
   '43fe97fde24db552625c5254133febeb0cbc6214c14ed48a49801839c78a385c')
 const system=messages[0].content
 assert.equal(messages[0].role,'system')
 if(kind==='director'){
   assert.equal(fingerprint(system),'ef37b0eb036248f6e9a54e190c02aa3201c4cc6016d78b9390b280192a2b5625')
   assert.ok(system===fullMeta()&&messages.length===2&&messages[1].role==='user')
   const text=messages[1].content
   assert.ok(text.endsWith('\n'+source))
   const part=text.slice(0,-1-source.length)
   if(mode==='legacy')check(part,short?'briefDirector':kind)
   else{
     const g=v
     const key=short?(mode==='create'?'briefCreateDirector':'briefExploreDirector'):mode+'Director'
     assert.ok(part===g[key],'建局引导 '+key)
   }
   return part
 }
 assert.ok(system.startsWith(source+'\n\n'))
 const body=system.slice(source.length+2)
 const boundary=body.indexOf('\n\n内部交接（')
 const stage=boundary<0?body:body.slice(0,boundary)
 assert.ok(![fullMeta(),fullMeta257(),fullMeta258()].some(b=>stage.includes(b.slice(0,40))))
 if(boundary>=0){
   const suffix=body.slice(boundary),f=JSON.parse(suffix.slice(suffix.indexOf('）\n')+2))
   assert.ok(kind==='chat'&&suffix==='\n\n内部交接（截至第'+f.cutoff+'轮，之后的完整对话优先）\n'+JSON.stringify(f))
 }
 const lines=stage.split('\n')
 check(lines.shift(),'host')
 if(kind==='chat'){
   assert.ok(lines.shift()==='')
   check(lines.shift(),'continued')
   assert.ok(lines.shift()==='')
 }else{
   assert.ok(kind==='open'&&messages.length===2&&!body.includes('内部交接（'))
 }
 const part=lines.join('\n')
 if(kind==='open'&&mode!=='legacy'){
   const g=v
   assert.ok(lines.shift()===g[mode+'Start'])
   if(!short)check(lines.pop(),'display')
   assert.ok(lines.join('\n')===(short?g.briefOpen:g.open))
   return part
 }
 if(kind==='chat'&&current){
   if(!short)check(lines.pop(),'display')
   assert.ok(lines.join('\n')===(short?v.briefChat:v.chat),'续聊档位或版本错误')
   return part
 }
 if(short){
   check(part,kind==='chat'?'briefChat':'briefOpen')
   assert.equal(lines.length,1)
   return part
 }
 const display=lines.pop()
 check(display,'display')
 check(lines.join('\n'),kind)
 assert.ok(body.split(display).length===2,'展示指引次数')
 return part
}

// Only the V24 host needs restoring here. Keep the original B as sent.
const legacyHost=(await opening({manual:'',input:''}))[0].content.slice(2).split('\n')[0]
assert.equal(fingerprint(legacyHost),'052a024a787164f0a993038fd77f2b2307b13b4e92e9abf5127cbf2a6efd0a76')
// Mask only verified mutable spans in an HTTP body copy. Never search the
// manual or player text for a substring that happens to resemble a guide.
export function comparable(body,kind,source,short=false){
 const copy=structuredClone(body)
 const {messages}=copy
 if(kind==='compress'){
   const system=messages[0]
   assert.ok(messages.length===2&&system.role==='system'&&messages[1].role==='user')
   const end=system.content.indexOf('逐句核对复合要求和后续撤销。')
   assert.ok(end>0&&fingerprint(system.content.slice(0,end))===
     '708a8e671999cc8c3acf09d9ae764f76ed42536a7a5c4bc09c8da75553d52115','整理首段')
   system.content='<SUMMARY>'+system.content.slice(end)
 }else{
   const part=instruction(messages,kind,source,short)
   if(kind==='director'){
     messages[1].content='<DIRECTOR>'+messages[1].content.slice(part.length)
   }else{
     const text=messages[0].content
     const start=source.length+2
     const boundary=text.indexOf('\n\n内部交接（',start)
     const end=boundary<0?text.length:boundary
     assert.ok(end-part.length>=start&&text.slice(end-part.length,end)===part)
     const placeholder=short&&kind==='chat'?'<DISPLAY>':'<STAGE>\n<DISPLAY>'
     const stop=text.indexOf('\n',start)
     messages[0].content=text.slice(0,start)+legacyHost+text.slice(stop,end-part.length)+placeholder+text.slice(end)
   }
 }
 return copy
}

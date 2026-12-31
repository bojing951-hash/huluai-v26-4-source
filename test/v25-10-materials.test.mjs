// Build the fenced fixture in an isolated directory using only the approved
// bytes. Neither the user's plan nor a transcript is required in the test tree.
import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {chmodSync,copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,statSync,symlinkSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {guides2510} from '../meta.mjs'
import {fingerprint} from '../talk-store.mjs'
test('E1 十段顺序、独占安装、拒绝覆盖、权限与公开输出',t=>{
 mkdirSync('.build',{recursive:true})
 const dir=resolve(mkdtempSync('.build/material2510-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true}))
 mkdirSync(dir+'/test')
 mkdirSync(dir+'/.data',{mode:0o700})
 const file=dir+'/.data/guides-v25-10.json',plan=dir+'/V25_10_PLAN.md'
 const root=new URL('../',import.meta.url)
 for(const name of ['test/v25-10-materials.mjs','.data/meta-v17.txt'])
   copyFileSync(new URL(name,root),dir+'/'+name)
 symlinkSync(new URL('cloud-config.mjs',root),dir+'/cloud-config.mjs')
 const g=guides2510()
 assert.ok(Object.isFrozen(g))
 const blocks=Object.entries(g).map(([k,v],i)=>'### 3.'+(i+1)+' 测试 '+String.fromCharCode(96)+k+String.fromCharCode(96)+'\n\n```text\n'+v+'\n```')
 assert.equal(blocks.length,10)
 const make=list=>list.join('\n\n')+'\n\n### 3.11 组装\n'
 const good=make(blocks)
 const run=(success,install=true)=>{
   const child=spawnSync(process.execPath,['test/v25-10-materials.mjs',...install?['--install']:[]],{cwd:dir,env:{},timeout:10000})
   assert.ok(!child.error&&!child.signal&&child.status===(success?0:1))
   const logs=String(child.stdout)+String(child.stderr)
   assert.ok(Object.values(g).every(s=>!logs.includes(s.slice(0,18))))
 }
 const bad=[
   make(blocks.slice(0,-1)),make([...blocks,blocks[3]]),
   good.replace(g.chat,''),good.replace('`chat`','`briefChat`'),good.replace('3.10 ','3.9 '),
   make([blocks[1],blocks[0],...blocks.slice(2)]),good.replace('### 3.11','```text\nx\n```\n### 3.11'),
   good.replace(g.open,g.open+'\n'),good.replaceAll('\n','\r\n')
 ]
 for(const text of bad){
   writeFileSync(plan,text,{mode:0o600})
   run(false)
   assert.ok(!existsSync(file))
 }
 writeFileSync(plan,good)
 run(false,false)
 run(true)
 const stat=statSync(file)
 assert.ok(stat.size===10060&&(stat.mode&0o777)===0o600)
 assert.equal(fingerprint(readFileSync(file)),'70ebf330523c126520d8c6caef93f8c80032b51166c96760b3b2a225d12f5820')
 run(true)
 run(true,false)
 assert.equal(statSync(file).mtimeMs,stat.mtimeMs)
 chmodSync(file,0o640)
 run(false)
 chmodSync(file,0o600)
 writeFileSync(file,'conflict')
 run(false)
 assert.ok(readFileSync(file,'utf8')==='conflict')
 t.diagnostic('9 组错序或材料错误、只读核验、权限和冲突测试通过')
})

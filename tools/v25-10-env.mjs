// Offline only. Pin the production trees, not the checkout or a movable branch.
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {closeSync,constants,fstatSync,lstatSync,mkdirSync,mkdtempSync,openSync,readdirSync,readFileSync,
  renameSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const commits={9:'752e9c66b29fd2fe4088489d6c05691599435180',10:'9eb2f570f92cb2c3ec72698f325e19f59475e1e7'}
const approved={
 'meta-v17.txt':'ef37b0eb036248f6e9a54e190c02aa3201c4cc6016d78b9390b280192a2b5625',
 'meta-v25-7.txt':'e4dbef9d4c653b3f700c5720d7640f67e6c64d58971a21d89d21d929d53fae3d',
 'meta-v25-8.txt':'a8fa061a81b4f62309bc6aa8ab37001797888a99781ea3c7070ccbdb515862aa',
 'guides-v25-8.json':'b5cdd5163cca34c0db267a758f874935c1ed430af4390d922056fbb9a48eb2ae',
 'guides-v25-9.json':'43fe97fde24db552625c5254133febeb0cbc6214c14ed48a49801839c78a385c',
 'guides-v25-10.json':'70ebf330523c126520d8c6caef93f8c80032b51166c96760b3b2a225d12f5820'
}
const digest=(kind,buf)=>createHash(kind).update(buf).digest('hex')
function check(ok){
 if(!ok)throw Error('V25.10 隔离副本、权限或材料核对失败，未覆盖已有文件。')
}
function directory(path,create=false,privateMode=true){
 if(create&&!lstatSync(path,{throwIfNoEntry:false}))mkdirSync(path,{mode:0o700})
 const s=lstatSync(path)
 check(s.isDirectory()&&s.uid===process.getuid()&&(!privateMode||(s.mode&0o777)===0o700))
}
function bytes(path){
 const s=lstatSync(path)
 check(s.isFile()&&s.nlink===1&&s.uid===process.getuid()&&(s.mode&0o777)===0o600)
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW)
 try{
   const now=fstatSync(fd)
   check(s.dev===now.dev&&s.ino===now.ino)
   return readFileSync(fd)
 }finally{closeSync(fd)}
}
function git(args,input){
 return execFileSync('git',['--no-replace-objects','--no-lazy-fetch',...args],{
   cwd:root,input,stdio:['pipe','pipe','ignore'],env:{PATH:process.env.PATH,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}})
}
function production(commit){
 const files=new Map()
 const entries=[]
 for(const line of git(['ls-tree','-rz',commit]).toString().split('\0')){
   const [metadata,path]=line.split('\t')
   if(!path||!(/^[\w-]+\.mjs$/.test(path)||path.startsWith('public/')))continue
   const [mode,type,oid]=metadata.split(' ')
   check(mode==='100644'&&type==='blob'&&/^(public\/)?[\w-]+\.\w+$/.test(path))
   entries.push({path,oid})
 }
 check(entries.length===48)
 const raw=git(['cat-file','--batch'],entries.map(e=>e.oid+'\n').join(''))
 let pos=0
 for(const {path,oid} of entries){
   const end=raw.indexOf(10,pos)
   check(end>pos)
   const [id,type,size]=raw.toString('ascii',pos,end).split(' ')
   check(id===oid&&type==='blob'&&/^\d+$/.test(size))
   const blob=raw.subarray(end+1,end+1+Number(size))
   pos=end+2+blob.length
   check(raw[pos-1]===10&&digest('sha1',Buffer.concat([Buffer.from('blob '+blob.length+'\0'),blob]))===oid)
   files.set(path,blob)
 }
 check(pos===raw.length)
 return files
}
function verify(dir,expected){
 for(const sub of ['','public','.data']){
   const path=join(dir,sub)
   directory(path)
   const names=readdirSync(path)
   const prefix=sub?sub+'/':''
   const wanted=[...expected.keys()].filter(name=>name.startsWith(prefix)&&!name.slice(prefix.length).includes('/'))
   if(!sub)wanted.push('public','.data')
   check(names.length===wanted.length&&names.every(name=>wanted.includes(prefix+name)))
 }
 for(const [name,content] of expected)check(bytes(join(dir,name)).equals(content))
}
export async function environments(){
 const build=join(root,'.build'),lab=join(build,'v25-10-lab')
 directory(build,true,false)
 directory(lab,true)
 directory(join(root,'.data'))
 // Never enumerate the project's .data or import potentially modified loaders.
 const materials=new Map()
 for(const [name,expected] of Object.entries(approved)){
   const data=bytes(join(root,'.data',name))
   check(digest('sha256',data)===expected)
   materials.set('.data/'+name,data)
 }
 const paths={}
 for(const [version,commit] of Object.entries(commits)){
   const dir=paths[version]=join(lab,version)
   const expected=production(commit)
   for(const [name,data] of materials){
     if(version==='9'&&name==='.data/guides-v25-10.json')continue
     expected.set(name,data)
   }
   if(!lstatSync(dir,{throwIfNoEntry:false})){
     const stage=mkdtempSync(join(lab,'.prepare-'))
     try{
       for(const sub of ['public','.data'])directory(join(stage,sub),true)
       for(const [name,data] of expected)writeFileSync(join(stage,name),data,{flag:'wx',mode:0o600})
       verify(stage,expected)
       renameSync(stage,dir)
     }catch(error){rmSync(stage,{recursive:true,force:true});throw error}
   }
   verify(dir,expected)
 }
 return paths
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{
   await environments()
   console.log('已核对 V25.9 752e9c6 与 V25.10 9eb2f57 的两个独立副本。')
 }catch{
   console.error('隔离副本核验失败。请检查本地提交、私有材料及目录权限。')
   process.exitCode=1
 }
}

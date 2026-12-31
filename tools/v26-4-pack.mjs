// Explicit allow-list. No directory recursion and no implicit material copy.
import {fileURLToPath} from 'node:url'
import {join,dirname,resolve} from 'node:path'
import {mkdirSync,realpathSync,lstatSync,readFileSync,writeFileSync,mkdtempSync,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
const root=resolve(fileURLToPath(new URL('../',import.meta.url)))
const modules='account-store beta-control beta-ledger beta-recovery bible chat cloud-chat cloud-config cloud-cost cycle decisions '+
  'director engine journey life memory meta model-providers model-world narrative organizations origins outlook '+
  'server session simulation snapshots society strategy talk-context talk-memory talk-store talk time v25-report '+
  'world-context world-contract world-events world-state world-store world-text worlds'
export const manifest=Object.freeze([
 ...modules.split(' ').map(x=>x+'.mjs'),
 ...['runtime','admin','backup','beta','pack','peer'].map(x=>'tools/v26-4-'+x+'.mjs'),
 ...['talk.html','talk.css','talk-view.js','talk-sync.js','talk-accounts.js','rich.js',
   'v26/talk.js','v26/talk-worlds.js'].map(x=>'public/'+x),
 ...['beta.example.json','nginx.conf','qianjing.service','qianjing-backup@.service','qianjing-alert@.service',
   'qianjing-hourly.timer','qianjing-daily.timer','qianjing-health.timer'].map(x=>'deploy/v26-4/'+x)
])
function regular(file){
 const s=lstatSync(file)
 if(!s.isFile()||s.nlink!==1||file!==realpathSync(file)||(s.mode&0o022))throw Error()
 return readFileSync(file)
}
// Source checkouts need --check without a checksum file. Installed services
// must run the strict --verify gate after checking their independent pin.
function checkInventory(){
 const paths=new Set([...manifest,'SHA256SUMS'])
 const dirs=new Set(['.'])
 for(const path of manifest)
   for(let d=dirname(path);d!=='.';d=dirname(d))dirs.add(d)
 for(const dir of dirs){
   const loc=join(root,dir),s=lstatSync(loc)
   if(!s.isDirectory()||(s.mode&0o022)||realpathSync(loc)!==loc)throw Error()
   for(const file of readdirSync(loc)){
     const path=join(dir,file)
     if(!paths.has(path)&&!dirs.has(path))throw Error()
   }
 }
}
export function verifyBundle(out,strict=false){
 const sums=join(root,'SHA256SUMS')
 const installed=strict||!!lstatSync(sums,{throwIfNoEntry:false})
 if(installed)checkInventory()
 let digest=''
 for(const filename of manifest){
   const bytes=regular(join(root,filename))
   if(!bytes.length)throw Error()
   digest+=createHash('sha256').update(bytes).digest('hex')+'  '+filename+'\n'
   if(out){
     const dest=join(out,filename)
     mkdirSync(dirname(dest),{recursive:true,mode:0o755})
     writeFileSync(dest,bytes,{flag:'wx',mode:0o644})
   }
 }
 if(installed&&!regular(sums).equals(Buffer.from(digest)))throw Error()
 if(out)writeFileSync(join(out,'SHA256SUMS'),digest,{flag:'wx',mode:0o644})
 return createHash('sha256').update(digest).digest('hex')
}
export function pack(){
 const build=join(root,'.build')
 mkdirSync(build,{recursive:true,mode:0o700})
 if(realpathSync(build)!==build)throw Error()
 const dir=mkdtempSync(join(build,'release-'))
 verifyBundle(dir)
 return dir
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
 try{
   if(process.argv.length===2)console.log(pack())
   else if(process.argv.length===3&&process.argv[2]==='--verify')
     console.log(verifyBundle(undefined,true)+'  SHA256SUMS')
   else throw Error()
 }catch{console.error('发布清单、参数或文件权限有误，禁止使用发布包。');process.exitCode=1}
}

// B1 preparation only. No site, credentials, service manager or real proxy.
import test from 'node:test'
import fs from 'node:fs'
import {dirname,join} from 'node:path'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {spawn,spawnSync} from 'node:child_process'
import {get} from 'node:http'
import {pathToFileURL} from 'node:url'
import {manifest,pack} from '../tools/v26-4-pack.mjs'
import {loadConfig,prepareControlled} from '../tools/v26-4-runtime.mjs'
import {unsafe} from './v25-0-fixture.mjs'
import {check,same} from './v26-fixture.mjs'

const options=cwd=>({cwd,encoding:'utf8',timeout:30000,env:{PATH:process.env.PATH,LANG:'en_US.UTF-8'}})
function command(cwd,name,args,status=0){
 const result=spawnSync(process.execPath,['tools/v26-4-'+name+'.mjs',...args],options(cwd))
 check(result.status===status&&!unsafe(result.stdout+result.stderr)&&!result.stderr.includes('file:///'),
   name+' 退出码及脱敏')
 return result.stdout
}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const verify=(dir,status)=>command(dir,'pack',['--verify'],status)
test('B1 包内逐项验真，拒绝缺失清单、额外内容、链接、目录权限偏差和损坏，独立摘要检测清单被替换',()=>{
 const dir=pack(),sums=join(dir,'SHA256SUMS'),content=fs.readFileSync(sums,'utf8')
 const pin=verify(dir)
 same(pin,sha(content)+'  SHA256SUMS\n')
 same(content,manifest.map(f=>sha(fs.readFileSync(join(dir,f)))+'  '+f+'\n').join(''))
 same(new Set(manifest).size,manifest.length)
 fs.renameSync(sums,dir+'.sums')
 verify(dir,1)
 fs.renameSync(dir+'.sums',sums)
 const extra=join(dir,'public/extra')
 fs.mkdirSync(extra)
 verify(dir,1)
 fs.rmdirSync(extra)
 fs.symlinkSync(sums,extra)
 verify(dir,1)
 fs.unlinkSync(extra)
 const web=join(dir,'public'),mode=fs.statSync(web).mode&0o777
 fs.chmodSync(web,0o770)
 verify(dir,1)
 fs.chmodSync(web,mode)
 const css=join(web,'talk.css'),before=sha(fs.readFileSync(css))
 fs.appendFileSync(css,'\n')
 verify(dir,1)
 fs.writeFileSync(sums,content.replace(before,sha(fs.readFileSync(css))))
 check(verify(dir)!==pin,'包内摘要同时变化也必须与外部可信记录区分')
})

test('B1 受限监听、可信转发、三卷和密钥隔离、启动校验顺序、定时任务与告警模板相互一致',()=>{
 const dir=pack(),read=file=>fs.readFileSync(join(dir,'deploy/v26-4',file),'utf8')
 const c=JSON.parse(read('beta.example.json'))
 check(!c.local&&c.policy.mode==='controlled'&&c.keyFile===null)
 const proxy=read('nginx.conf'),host=new URL(c.origin).host
 same(proxy.match(/^\s*listen\s+.+;/gm)?.map(s=>s.trim()),['listen 127.0.0.1:443 ssl;'])
 for(const policy of ['server_name '+host,'$http_host != '+host,'$ssl_server_name != '+host,
   'location = /healthz { return 404; }','proxy_pass http://127.0.0.1:'+c.port+';',
   'proxy_pass_request_headers off;','proxy_set_header X-Real-IP $remote_addr;',
   'proxy_request_buffering off;','proxy_buffering off;','proxy_next_upstream off;',
   'proxy_max_temp_file_size 0;','proxy_read_timeout 960s;','access_log off;'])
   check(proxy.includes(policy),policy)
 const app=read('qianjing.service'),backup=read('qianjing-backup@.service'),alarm=read('qianjing-alert@.service')
 for(const unit of [app,backup]){
   for(const mount of [dirname(c.dataDir),c.proofDir,c.backupDir])
     check(unit.includes('AssertPathIsMountPoint='+mount+'\n'))
   const gates=unit.split('\n').filter(line=>line.startsWith('ExecStartPre='))
   same(gates.slice(0,3),[
     'ExecStartPre=/usr/bin/sha256sum --check --strict --status /etc/qianjing-release/current.sha256',
     'ExecStartPre=/usr/bin/sha256sum --check --strict --status SHA256SUMS',
     'ExecStartPre=/usr/bin/node tools/v26-4-pack.mjs --verify'])
   for(const policy of ['User=qianjing','UMask=0077','ProtectSystem=strict','OnFailure=qianjing-alert@'])
     check(unit.includes(policy))
   check(!/--init|--new|--approve-live-owner|SuccessExitStatus/.test(unit))
 }
 check(app.includes('--controlled --config=/etc/qianjing/beta.json --serve')&&
   app.includes('InaccessiblePaths='+dirname(c.backupKeyFile))&&
   app.includes('ReadWritePaths='+c.dataDir+' '+c.proofDir+'\n')&&
   app.includes('ExecStartPost=/usr/bin/curl ')&&app.includes('http://127.0.0.1:'+c.port+'/healthz\n')&&
   app.includes('Restart=on-failure')&&app.includes('WantedBy=multi-user.target'))
 check(backup.includes('PrivateNetwork=true')&&backup.includes('--config=/etc/qianjing/beta.json --%i')&&
   backup.includes('ReadWritePaths='+[dirname(c.dataDir),c.proofDir,c.backupDir].join(' ')+'\n'))
 check(alarm.includes('StandardOutput=journal')&&alarm.includes('SyslogLevel=crit'))
 for(const kind of ['health','hourly','daily']){
   const timer=read('qianjing-'+kind+'.timer')
   check(timer.includes('Unit=qianjing-backup@'+kind+'.service')&&timer.includes('OnCalendar=')&&
     timer.includes('Persistent=true')&&timer.includes('WantedBy=timers.target'))
 }
})

function page(url,path,headers){
 return new Promise((resolve,reject)=>{
   get(url+path,{headers},res=>{
     let body=''
     res.on('data',b=>{body+=b}).on('error',reject)
     res.on('end',()=>resolve({code:res.statusCode,body}))
   }).on('error',reject)
 })
}
test('B1 两个独立发布目录，首次建库、异常退出、备份回读、切换及停写回退后同库重开',async()=>{
 const first=pack(),second=pack(),file=prepareControlled({local:false}),config=loadConfig(file)
 const current=join(dirname(file),'current'),arg='--config='+file
 const switchTo=dir=>{
   fs.symlinkSync(dir,current+'.next')
   fs.renameSync(current+'.next',current)
   same(verify(current),verify(first))
   command(current,'beta',['--check',arg])
 }
 const run=(operation,status)=>command(current,'beta',['--controlled',arg,operation],status)
 const health=status=>JSON.parse(command(current,'backup',[arg,'--health'],status))
 switchTo(first)
 run('--serve',1)
 check(fs.readdirSync(config.dataDir).length===0)
 run('--init')
 for(const name of ['beta.changes','beta.generation','beta.ledger-key']){
   const s=fs.lstatSync(join(config.proofDir,name))
   check(s.isFile()&&s.nlink===1&&s.uid===process.getuid()&&(s.mode&0o777)===0o600)
 }
 const path=join(config.dataDir,'beta.sqlite'),ino=fs.statSync(path).ino
 // Only this isolated child is terminated. No service lookup by name/port.
 const child=spawn(process.execPath,['tools/v26-4-beta.mjs','--controlled',arg,'--serve'],options(current))
 const done=once(child,'exit')
 try{
   const [line]=await Promise.race([once(child.stdout,'data'),done])
   check(String(line).includes('受控模拟服务已就绪'))
   run('--serve',1)
 }finally{
   child.kill('SIGKILL')
   same(await done,[null,'SIGKILL'])
 }
 switchTo(second)
 run('--init',1)
 check(health(2).alert)
 const saved=JSON.parse(command(current,'backup',[arg,'--manual']))
 const status=health(0)
 check(!status.alert&&!status.gap&&status.latestEligible===saved.at)
 // The app unit cannot access the archive key. The backup unit must be
 // able to read that key in order to certify a usable recovery point.
 const keyDir=dirname(config.backupKeyFile)
 fs.renameSync(keyDir,keyDir+'.private')
 const missing=health(2)
 check(missing.alert&&missing.gap&&missing.latestEligible===null)
 switchTo(first)
 const load=name=>import(pathToFileURL(join(current,'tools/v26-4-'+name+'.mjs')))
 const {startBeta}=await load('runtime'),{rehearsal}=await load('peer')
 const service=await startBeta(file,{h:rehearsal()})
 try{
   check(fs.statSync(path).ino===ino)
   same(await page(service.url,'healthz',{}),{code:200,body:'ok\n'})
   check((await page(service.url,'v26/',{})).code===403)
   const headers={Host:new URL(config.origin).host,'X-Real-IP':'192.0.2.10'}
   const via=await page(service.url,'v26/',headers)
   check(via.code===200&&via.body.includes('data-beta="controlled"'))
   check((await page(service.url,'healthz',headers)).code!==200)
   check((await page(service.url,'v26/',{...headers,'X-Forwarded-For':'192.0.2.11'})).code===403)
   check((await service.admin('status')).used===0)
 }finally{
   await service.close()
   fs.renameSync(keyDir+'.private',keyDir)
 }
 check(!health(0).alert)
})

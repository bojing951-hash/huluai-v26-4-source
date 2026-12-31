// Synthetic loopback only. The one-use certificate is scoped to this HTTPS
// client and never installed in a system or browser trust store.
import test from 'node:test'
import http from 'node:http'
import https from 'node:https'
import {once} from 'node:events'
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {check,same,secret,first,next} from './v26-fixture.mjs'
import {unsafe} from './v25-0-fixture.mjs'
import {sandbox264} from './v26-4-fixture.mjs'

const domain='beta.test',origin='https://'+domain,route='/v26/api',auth='/v26/auth'
const netA='192.0.2.24',netB='2001:db8::8'
async function proxy(t){
 const directory=mkdtempSync(join(process.cwd(),'.build','tls264-'))
 t.after(()=>rmSync(directory,{force:true,recursive:true}))
 const config=join(directory,'openssl.cnf'),crt=join(directory,'test.crt'),pem=join(directory,'test.key')
 writeFileSync(config,'[req]\nprompt=no\ndistinguished_name=name\nx509_extensions=ext\n[name]\nCN=beta.test\n[ext]\nsubjectAltName=DNS:beta.test\n')
 execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-config',config,
   '-out',crt,'-keyout',pem],{stdio:'ignore',env:{PATH:process.env.PATH,HOME:directory,TMPDIR:directory}})
 const cert=readFileSync(crt)
 const network={source:netA,backend:null}
 const server=https.createServer({cert,key:readFileSync(pem)},(req,res)=>{
   const headers={...req.headers}
   for(const key of Object.keys(headers))if(key==='forwarded'||key.startsWith('x-forwarded-'))delete headers[key]
   headers['x-real-ip']=network.source
   const channel=http.request(network.backend+req.url.slice(1),{headers,method:req.method,agent:false},answer=>{
     res.writeHead(answer.statusCode,answer.headers)
     answer.pipe(res)
   })
   channel.on('error',()=>res.destroy())
   req.pipe(channel)
 })
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>server.close())
 network.call=({path=route,body,headers={},direct=false}={})=>new Promise((resolve,reject)=>{
   const h={Host:domain,...body&&{Origin:origin,'Content-Type':'application/json','X-Qianjing-Client':'v26','X-Qianjing-Sync':'1'},...headers}
   for(const name of Object.keys(h))if(h[name]==null)delete h[name]
   const req=(direct?http:https).request({hostname:'127.0.0.1',port:direct?new URL(network.backend).port:server.address().port,
     servername:domain,ca:cert,path,headers:h,method:body?'POST':'GET',agent:false},res=>{
     let raw=''
     res.setEncoding('utf8')
     res.on('data',s=>{raw+=s})
     res.on('error',reject)
     res.on('end',()=>resolve({raw,http:res.statusCode,headers:res.headers}))
   })
   req.on('error',reject)
   req.end(body?JSON.stringify(body):undefined)
 })
 return network
}
function client(site){
 const headers={}
 async function call(body,{path=route,stream=false,extra={}}={}){
   const {http,raw,headers:h}=await site.call({path,body,headers:{...headers,...stream&&{Accept:'application/x-ndjson'},...extra}})
   check(!unsafe(raw)&&!raw.includes('本机'))
   const frames=raw.trim().split('\n').filter(Boolean).map(row=>JSON.parse(row))
   const data=frames.at(-1),cookie=h['set-cookie']?.[0]
   if(cookie){
     check(cookie.startsWith('qj26_beta=')&&!/Domain=/i.test(cookie))
     for(const attr of ['Secure','HttpOnly','Path=/v26/','SameSite=Strict'])check(cookie.split('; ').includes(attr))
     headers.Cookie=cookie.split(';')[0]
     headers['X-Qianjing-Page']=data.page
   }
   return {status:data.status??http,frames,data:data.result??data,cookie,http}
 }
 return {call,auth:body=>call(body,{path:auth})}
}

test('V26.4 A02 · 独立 HTTPS 反代，Host/Origin、来源、Cookie、页面绑定、重启和频率隔离',async t=>{
 const site=await proxy(t)
 const opts={origin,local:false,policy:{rate:50}}
 let service=await sandbox264(t,opts)
 site.backend=service.url
 const page=await site.call({path:'/'})
 check(page.raw.includes('<title>葫芦AI · 自由推演</title>')&&page.raw.includes('noindex,nofollow')&&!page.raw.includes('千境'))
 for(const path of ['/talk-accounts.js','/talk.js','/talk-view.js']){
   const asset=await site.call({path})
   check(asset.http===200&&asset.raw.includes('葫芦AI')&&!asset.raw.includes('千境'))
 }
 const login=await site.call({path:'/v26/'})
 check(login.http===200&&login.raw===page.raw)
 check(page.http===200&&page.raw.includes('data-beta="controlled"')&&page.raw.includes('data-accounts')&&!unsafe(page.raw))
 check(page.headers['cache-control']==='no-store'&&page.headers['content-security-policy'].includes("frame-ancestors 'none'"))
 same((await site.call({path:'/talk.js'})).raw,readFileSync('public/v26/talk.js','utf8'))
 for(const path of ['/api','/.data/meta-v17.txt','/server.mjs','/config','/tools/v26-4-admin.mjs','/v26/admin','/../.data/']){
   const r=await site.call({path,body:path==='/api'?{type:'restore'}:null})
   check(r.http===404&&!unsafe(r.raw))
 }
 const body={type:'me'}
 for(const headers of [{Host:'beta.test.invalid'},{Origin:'http://beta.test'},{Origin:null},{Origin:'null'},
   {'X-Qianjing-Client':null},{Origin:'https://beta.test/'},{Host:'beta.test:443'}]){
   check((await site.call({path:auth,body,headers})).http===403)
 }
 for(const headers of [{},{'X-Real-IP':'192.0.2.3, 192.0.2.4'},{'X-Real-IP':[netA,netB]},
   {'X-Real-IP':'fe80::1%1'},{'X-Real-IP':'name.test'},{'X-Real-IP':netA,'X-Forwarded-For':netB},
   {'X-Real-IP':netA,Forwarded:'for=192.0.2.9'},{'X-Real-IP':netB,'X-Forwarded-Host':domain}]){
   check((await site.call({direct:true,path:auth,body,headers})).http===403)
 }
 check((await site.call({body:{type:'worlds',padding:'x'.repeat(262145)}})).http===413)
 const a=client(site),b=client(site),who={username:'同网一',password:secret()}
 const registration={type:'register',invite:service.invite(),...who}
 check((await a.auth(registration)).status===400)
 const enrolled=await a.auth({...registration,agreement:'beta-1'})
 check(enrolled.status===200&&enrolled.cookie)
 check((await b.auth({type:'register',invite:service.invite(),username:'同网二',password:secret(),agreement:'beta-1'})).status===200)
 check((await client(site).call(first('船'),{stream:true})).status===401)
 check((await a.call({type:'worlds'},{extra:{'X-Qianjing-Page':null}})).status===401)
 const open=await a.call({...first('小舟'),worldMode:'create'},{stream:true})
 check(open.status===200&&open.data.rev===1)
 same(open.frames.slice(0,-1).map(v=>v.phase),['director','open'])
 const follow=await a.call(next(open.data,'系船'))
 check(follow.status===200&&follow.data.rev===2&&service.count()===3)
 check((await b.call({type:'read',id:open.data.id})).status===404)
 const before=service.url
 await service.close()
 service=await sandbox264(t,{...opts,configFile:service.configFile})
 check(service.url!==before)
 site.backend=service.url
 check((await a.auth(body)).status===200&&(await a.call({type:'restore',id:open.data.id})).data.rev===2)
 const badHeaders={'X-Real-IP':netB,'X-Forwarded-For':netB,Forwarded:'for="[2001:db8::8]"'}
 // Do not perform expensive password hashing to exercise source isolation.
 let denied=false
 for(let n=0;n<=60&&!denied;n++){
   const r=await site.call({path:auth,body:{type:'login',username:'无效'+n,password:'x'},headers:badHeaders})
   denied=r.http===429
 }
 check(denied)
 check((await client(site).auth({type:'login',...who})).status===429)
 site.source=netB
 const c=client(site)
 check((await c.auth({type:'login',...who})).status===200)
 const bye=await c.auth({type:'logout'})
 check(bye.cookie.includes('Max-Age=0')&&(await c.auth(body)).status===401)
 const change=await a.auth({type:'changePassword',password:who.password,newPassword:secret()})
 check(change.cookie.includes('Max-Age=0')&&(await a.auth(body)).status===401)
})

test('V26.4 A03/A08 · 同端口拒绝伪造转发头，隔离票据、回收站、反馈和个人用量',async t=>{
 const s=await sandbox264(t)
 const a=s.client(),b=s.client()
 await a.register()
 await b.register()
 const ticket={...first('合作'),worldMode:'explore'},w=await a.act(ticket)
 const mine=await a.act({type:'usage'}),other=await b.act({type:'usage'})
 check(mine.number!==other.number&&mine.used===2&&other.used===0)
 for(const body of [{type:'usage',owner:mine.number},{type:'feedback',category:'other',text:'拒收正文'},
   {type:'feedback',category:'abc'},{type:'pause'},{type:'admin'},{type:'usage',model:'client'}]){
   check((await b.request(body)).status===400)
 }
 check((await a.request({type:'usage'},{extra:{'X-Real-IP':netA}})).status===403)
 for(const body of [ticket,{type:'restore',ticket:ticket.ticket},{type:'read',id:w.id}])check((await b.request(body)).status===404)
 check(!(await b.act({type:'worlds'})).items.length)
 await a.act({type:'trash',id:w.id,rev:w.rev,meta_rev:w.meta_rev})
 check(!(await b.act({type:'trashList'})).items.length)
 const result=await b.act({type:'feedback',category:'privacy'})
 check(result.ok&&!unsafe(JSON.stringify(result))&&s.count()===2)
})

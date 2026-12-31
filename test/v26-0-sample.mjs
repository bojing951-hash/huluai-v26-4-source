// Run only against the V26.0 checkout. Nothing leaves the isolated root.
import {sandbox,stream,read,next,first,check} from './v26-fixture.mjs'
import {relative} from 'node:path'
const s=await sandbox()
try{
 const c=s.client()
 await c.register()
 s.h.open=s.h.chat='清晨，留在岸边。'+'芦'.repeat(3500)
 let game=await c.begin('渡口。')
 for(let i=0;i<4;i++)game=await c.act(next(game,'看潮。'))
 await c.begin('岛上有座塔。','create')
 s.h.open=stream('中断',{done:false})
 check((await c.request(first('东边的村子。'))).status===503)
 read(s.path,db=>{
   check(db.prepare('PRAGMA user_version').get().user_version===260)
   const count=table=>db.prepare('SELECT count(*) n FROM '+table).get().n
   check(count('sessions')===3&&count('memories')>0&&count('messages')===6)
   console.log('V26.0 合成样本',relative(process.cwd(),s.path),'世界',count('sessions'),
     '已提交',count('messages'),'记忆',count('memories'),'受控派发',count('dispatch'))
 })
}finally{await s.close()}

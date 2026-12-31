// Run with the unchanged V26.2 archive and its own request helpers.
import {sandbox,stream,read,next,first,check} from './v26-fixture.mjs'
const s=await sandbox()
try{
 const a=s.client()
 await a.register()
 const firstWorld=await a.begin('冬日的渡口。')
 await a.act(next(firstWorld,'听一听。'))
 const {id,rev,meta_rev}=await a.begin('石桥。','create')
 await a.act({type:'trash',id,rev,meta_rev})
 s.h.open=stream('中断',{done:false})
 check((await a.request(first('清晨。'))).status===503)
 read(s.path,db=>{
   const n=table=>db.prepare('SELECT count(*) n FROM '+table).get().n
   check(db.prepare('PRAGMA user_version').get().user_version===261)
   check(n('sessions')===3&&n('world_meta WHERE purge_at IS NOT NULL')===1&&
     n("requests WHERE state='failed' AND base=0")===1&&n('sessions WHERE manual IS NOT NULL')===3&&
     n('messages')===3&&n('dispatch')===7)
   console.log('V26.2 合成样本，3 局含回收与开场失败各一局，3 轮，7 次受控派发。')
 })
}finally{await s.close()}

import {prepareControlled,startBeta} from '../tools/v26-4-runtime.mjs'
import {peer,read,client} from './v26-fixture.mjs'
export async function sandbox264(t,options={}){
 const h=options.h??peer()
 const file=options.configFile??prepareControlled(options)
 const s=await startBeta(file,{...options,create:options.create??!options.configFile,h})
 t?.after(s.close)
 return {...s,h,client:()=>client(s),count:()=>read(s.path,db=>db.prepare('SELECT count(*) n FROM dispatch').get().n)}
}

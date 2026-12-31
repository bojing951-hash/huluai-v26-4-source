// Against the running V23 loopback service. Only open existing 9B results.
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {createRequire} from 'node:module'
import {model} from '../engine.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const db=new DatabaseSync('.data/v23-check.sqlite',{readOnly:true})
const url='http://127.0.0.1:4176/'
const browser=await chromium.launch()
try{
 const row=db.prepare(`SELECT s.id,s.doc,r.doc AS runtime FROM stories s JOIN world_states r ON s.id=r.story
   WHERE json_extract(s.doc,'$.simVersion')=23 AND json_extract(s.doc,'$.turns[0].source')=?
   ORDER BY s.updated DESC LIMIT 1`).get(model)
 assert.ok(row,'需要先在隔离库完成真实开局')
 const {turns}=JSON.parse(row.doc)
 const runtime=JSON.parse(row.runtime)
 const total=()=>db.prepare('SELECT count(*) AS n FROM attempts').get().n
 const before=total()
 for(const width of [1366,375]){
   const page=await browser.newPage({viewport:{width,height:850}})
   const errors=[]
   page.on('pageerror',e=>errors.push(e.name))
   await page.route('**/api',route=>{
     const {type}=route.request().postDataJSON()
     return ['list','read'].includes(type)?route.continue():route.abort()
   })
   await page.goto(url+'#play/'+row.id)
   for(let i=0;i<2;i++){
     await page.locator('#step textarea').waitFor({timeout:12000})
     assert.equal(await page.locator('.exchange').count(),turns.length)
     const visible=await page.locator('.exchange .rich').last().innerText()
     assert.ok(visible.trim()&&!visible.includes('{{'))
     await page.getByRole('button',{name:'局势',exact:true}).click()
     const state=await page.locator('.stateSheet').innerText()
     for(const n of runtime.nodes){
       if(n.archived||!(n.scope==='公开'||n.known.includes('本人')))continue
       assert.ok(state.includes(n.name),'可见项缺失')
       if(n.amount!=null)assert.ok(state.includes(n.amount+n.unit),'账面值不一致')
     }
     assert.ok(await page.evaluate(()=>[document.documentElement,document.querySelector('dialog[open]')].every(e=>e.scrollWidth<=e.clientWidth+1)))
     if(!i)await page.reload()
   }
   assert.equal(errors.length,0)
   console.log('真实隔离档直达、局势、刷新通过',width,turns.length)
   await page.close()
 }
 assert.equal(total(),before)
}finally{await browser.close();db.close()}

// Server-side Chat Completions capabilities. New vendors get a distinct ID,
// credential and fixed HTTPS destination. Never trust a URL from a save or UI.
export class SetupError extends Error {}
export const stages=['director','open','chat','compress']
const all=model=>Object.fromEntries(stages.map(stage=>[stage,model]))
export const qwen=['qwen3.7-flash','qwen3.8-flash']
export const flash='deepseek-flash'

const providers=[
 {
   id:'deepseek',source:'deepseek',keyEnv:'DEEPSEEK_API_KEY',approval:'deepseek',
   endpoint:()=> 'https://api.deepseek.com/chat/completions',
   profiles:{deepseek:all(flash)},
   parameters:{thinking:{type:'disabled'}},memory:'json_object',
   matches:(requested,name)=>requested===flash&&/^deepseek-v4\.1-flash-\d{4}$/i.test(name)
 },
 {
   id:'bailian-beijing',source:'bailian',keyEnv:'DASHSCOPE_API_KEY',approval:'approved',
   endpoint:env=>{
     const workspace=env.DASHSCOPE_WORKSPACE_ID
     if(typeof workspace!=='string'||!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(workspace))
       throw new SetupError('北京业务空间 ID 缺失或无效，请检查 DASHSCOPE_WORKSPACE_ID。')
     return 'https://'+workspace+'.cn-beijing.maas.aliyuncs.com/compatible-mode/v1/chat/completions'
   },
   profiles:{A:{...all(qwen[0]),director:qwen[1]},B:all(qwen[1]),qwen37:all(qwen[0])},
   parameters:{enable_thinking:false},memory:'json_schema',
   matches:(requested,name)=>name.startsWith(requested)&&/^-\d{4}-\d\d-\d\d$/.test(name.slice(requested.length))
 }
]
export const providerFor=group=>typeof group==='string'?providers.find(p=>Object.hasOwn(p.profiles,group)):undefined
export const liveSource=source=>providers.some(p=>p.source===source)
export function accepts(provider,model,name){
 if(!provider||typeof name!=='string'||!Object.values(provider.profiles).some(set=>Object.values(set).includes(model)))return false
 return name===model||provider.matches?.(model,name)===true
}

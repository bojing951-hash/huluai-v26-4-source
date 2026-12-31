import {request as localHttp} from 'node:http'
export const model = 'Qwen3.5-9B-Q4_K_M'
export const modelFile = '.build/'+model+'.gguf'
export const endpoint = 'http://127.0.0.1:18672'
export const config = {temperature:0.6,max_tokens:950,top_p:0.9,repeat_penalty:1.05}
export const modelConfig=kind=>kind==='director'?{...config,temperature:0.35,max_tokens:8192}:kind==='chat'?{...config,max_tokens:5120}:kind==='guided'?{...config,max_tokens:2600}:config
export const textConfig=kind=>kind==='director'?modelConfig(kind):kind==='compress'?
  {...config,temperature:0.2,max_tokens:2048}:modelConfig('chat')
// Tokenization uses the loaded model's local vocabulary, with no generation.
export async function tokenCount(content){
  const res=await fetch(endpoint+'/tokenize',{method:'POST',redirect:'error',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({content,add_special:false}),
    signal:AbortSignal.timeout(10000)})
  if(!res.ok)throw Error('tokenizer')
  const {tokens}=await res.json()
  if(!Array.isArray(tokens))throw Error('tokenizer')
  return tokens.length
}
export async function verifyLocalModel(request=fetch){
  const res=await request(endpoint+'/v1/models',{redirect:'error',signal:AbortSignal.timeout(5000)})
  const list=res.ok?(await res.json()).data:[]
  if(!list?.some(row=>row.id===model))throw Error('本机服务未加载 '+model+'，已停止调用。')
}
// This installation has one inference slot. Wait before sending the POST,
// rather than keeping a second generation queued behind a long streaming
// response. There is never a second generation on transport failure.
export async function waitForLocalSlot(metrics,request=fetch,pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))){
  const start=Date.now()
  let waiting=false
  for(;;){
    const response=await request(endpoint+'/slots',{redirect:'error',signal:AbortSignal.timeout(10000)})
    if(!response.ok)break
    const slots=await response.json()
    if(!Array.isArray(slots)||!slots.length||slots.some(s=>!s.is_processing))break
    waiting=true
    metrics.queueMs=Date.now()-start
    if(metrics.queueMs>=900000)throw new DOMException('模型仍在处理上一项请求','TimeoutError')
    await pause(2000)
  }
  if(waiting)metrics.queueMs=Date.now()-start
}
// Node fetch also enforces its own body timer. The loopback stream already
// has a refreshable inactivity timer. Keep only that timer on this route.
function localStream(url,{method,headers,body,signal}){
  if(url!==endpoint+'/v1/chat/completions')throw Error('endpoint')
  return new Promise((resolve,reject)=>{
    const req=localHttp(url,{method,headers,signal,agent:false},res=>{
      const ok=res.statusCode===200
      if(!ok)res.resume()
      resolve({ok,status:res.statusCode,body:res})
    })
    req.on('error',reject)
    req.end(body)
  })
}
export async function generate(messages, metrics, request=fetch,preview,schema) {
  const local=metrics.version===23||metrics.version===24
  if(local)metrics.dispatched=false
  if(request===fetch)await verifyLocalModel()
  if(request===fetch&&local){
    await waitForLocalSlot(metrics)
    request=localStream
  }
  // A long, healthy local generation can outlive a single wall-clock timer.
  // Bound output by modelConfig and reset the inactivity timer on content.
  if(metrics.version===24||metrics.protocol===20||metrics.kind==='director'){
    const controller=new AbortController()
    const idle=setTimeout(()=>controller.abort(new DOMException('模型长时间未返回内容','TimeoutError')),900000)
    try{
      return await stream(messages,metrics,request,preview,schema,controller.signal,()=>idle.refresh())
    }finally{clearTimeout(idle)}
  }
  return stream(messages,metrics,request,preview,schema,AbortSignal.timeout(metrics.kind==='guided'?600000:300000))
}
async function stream(messages,metrics,request,preview,schema,signal,activity){
  const text=metrics.kind==='director'||(metrics.version===24&&metrics.kind!=='compress')
  const params=metrics.version===24?textConfig(metrics.kind):modelConfig(metrics.protocol===20?'chat':metrics.kind)
  if(metrics.version===23||metrics.version===24)metrics.dispatched=true
  if(metrics.version===24)metrics.onDispatch?.()
  const res=await request(endpoint+'/v1/chat/completions',{
    method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({model,messages,...params,chat_template_kwargs:{enable_thinking:false},stream:true,stream_options:{include_usage:true},
      ...(text?{}:{response_format:{type:'json_schema',json_schema:{name:metrics.version===24?'memory':'scene',strict:true,schema}}})}),
    signal
  })
  if(!res.ok) throw Error('http-'+res.status)
  let buffer='', content='', finished=false,truncated=false
  const decoder=new TextDecoder()
  for await(const data of res.body){
    buffer+=decoder.decode(data,{stream:true})
    let i
    while((i=buffer.indexOf('\n'))>=0){
      const line=buffer.slice(0,i).trim()
      buffer=buffer.slice(i+1)
      if(!line.startsWith('data:')) continue
      const val=line.slice(5).trim()
      if(val==='[DONE]') {finished=true; continue}
      const json=JSON.parse(val)
      if(json.error) throw Error('server')
      const finish=json.choices?.[0]?.finish_reason
      if(finish==='length'||(metrics.version===24&&finish&&finish!=='stop'))truncated=true
      const part=json.choices?.[0]?.delta?.content
      if(metrics.version===24&&part!=null&&typeof part!=='string')throw Error('interrupted')
      if(part) {
        activity?.()
        if(metrics.version===24)metrics.onActivity?.()
        metrics.firstMs??=Date.now()-metrics.started
        content+=part
        const partial=preview&&content.match(/"story"\s*:\s*"((?:[^"\\]|\\.)*)/)
        if(preview && partial){
          try{preview(JSON.parse('"'+partial[1]+'"'))}catch{}
        }
      }
      if(json.usage) {
        metrics.input=json.usage.prompt_tokens??null
        metrics.output=json.usage.completion_tokens??null
        metrics.cached=json.usage.prompt_tokens_details?.cached_tokens??null
      }
      if(json.timings) metrics.computeMs=Math.round(json.timings.prompt_ms+json.timings.predicted_ms)
    }
  }
  if(!finished||truncated) throw Error('interrupted')
  if(text)return content
  if(metrics.version!==24)return JSON.parse(content)
  if(!content.trim())throw Error('empty')
  try{return JSON.parse(content)}
  catch{throw Object.assign(Error('memory'),{reason:'format'})}
}

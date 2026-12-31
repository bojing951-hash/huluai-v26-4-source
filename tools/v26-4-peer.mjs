// Deliberately synthetic. Never selected by the owner channel.
export function rehearsal(){
 let kind
 const replies={
   director:'受控演练内部材料，仅供本机链路测试。',
   open:'已完成受控开场。此处显示模拟回复，可测试续聊和跨端读取。',
   chat:'已收到本轮输入。这是受控回复，可在另一端核对已保存的进度。',
   compress:JSON.stringify({summary:'受控演练内容摘要。',changes:[],aliases:[],corrections:[]})
 }
 return {inspectBody:phase=>{kind=phase},async request(){
   const content=replies[kind]
   kind=undefined
   if(!content)throw Error()
   const frame={model:'deepseek-flash',choices:[{index:0,delta:{content},finish_reason:'stop'}]}
   return {status:200,body:[Buffer.from('data: '+JSON.stringify(frame)+'\n\ndata: [DONE]\n\n')]}
 }}
}

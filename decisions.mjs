// A decision changes the world. Discussion only changes the conversation.
export function prepare(turns, input, requested, before) {
  let mode=['say','consult','advance'].includes(requested)?requested:'do'
  if(mode==='do' && !/执行|实施|照办/.test(input) && /^(只分析|先评估|请分析|如果.{1,500}(会怎样|会如何|有什么风险|会发生什么)|查看(当前|局势|面板)|咨询[：:])/.test(input))mode='consult'
  if(mode==='do' && /^(继续(推演|推进|发展)|推进时间|静观其变|暂不行动|什么都不做|我什么也不做|我什么都不做|旁观|原地等待|等待|不采取行动|按兵不动)/.test(input)&&!/[，。；].*(我决定|安排|执行)/.test(input))mode='advance'
  const draft=turns.at(-1)
  const useDraft=mode==='do' && draft?.mode==='consult' &&
    /按.{0,12}(执行|办|做|推进|实施)|就这么办|综合上述|采纳|照办|沿用(上述|之前)|执行(上|这|该)/.test(input)
  const action=useDraft?draft.action+'。补充指令：'+input:input
  const span=input.match(/(?:花费|花|耗时|用时|度过|推进|推演|等待|过了|观察|经过|过去|再等|继续|过)(?:到|至|了|接下来的|下)?\s*(半个?(?:月|小时|天)|[0-9一二三四五六七八九十两]+个?(?:分钟|小时|星期|月|年|周|天|日)|一段时间)/)?.[1]
  const stage=before.stage??turns.filter(t=>t.mode!=='consult').length
  return {mode,action,adopted:useDraft?draft.action:null,stage:mode==='consult'?stage:stage+1,
    span:mode==='consult'?'时间不变':span||'自然经过'}
}

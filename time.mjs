const units={分钟:1,小时:60,天:1440,日:1440,周:10080,星期:10080,月:43200,季度:129600,季:129600,年:525600}
const digits='零一二三四五六七八九'
function number(s){
  if(s==='半')return .5
  if(/^\d+$/.test(s))return Number(s)
  s=s.replace('两','二')
  if(s.includes('十')){
    const [a,b]=s.split('十')
    return (a?digits.indexOf(a):1)*10+(b?digits.indexOf(b):0)
  }
  return digits.indexOf(s)
}
export function duration(text){
  const m=text?.match(/(半|\d+|[一二两三四五六七八九十]+)个?(分钟|小时|天|日|星期|周|月|季度|季|年)/)
  if(m?.[1]==='半'&&m[2]==='年')return 180*1440
  return m?Math.round(number(m[1])*units[m[2]]):0
}
// V20 receives a single quantity selected by the model. This function never
// searches player prose for an instruction, a date, or a project duration.
export function quantityMinutes(span){
  // Parse the entire duration field. Never accept a duration embedded in prose.
  const part=/([0-9]+(?:\.[0-9]+)?|半|零|[一二两三四五六七八九]|[一二三四五六七八九]?十[一二三四五六七八九]?)\s*(个半|个)?\s*(分钟|小时|天|日|星期|周|月|季度|季|年)(半)?/y
  const value=span.normalize('NFKC').trim()
  let at=0,previous=Infinity,total=0
  if(!value||value.length>80)throw Error('format')
  while(at<value.length){
    part.lastIndex=at
    const match=part.exec(value)
    if(!match)throw Error('format')
    const [,amount,middle,unit,end]=match
    const scale=units[unit]
    if(scale>=previous||middle==='个半'&&end)throw Error('format')
    const extraHalf=middle==='个半'||end
    if(extraHalf&&(amount==='半'||amount.includes('.')))throw Error('format')
    // Exact decimal arithmetic keeps fractional minutes out of the ledger.
    const [whole,fraction='']=(/^\d/.test(amount)?amount:String(number(amount))).split('.')
    const denominator=10n**BigInt(fraction.length)
    const numerator=BigInt(whole+fraction)
    const half=unit==='年'?180*1440:scale/2
    const scaled=numerator*BigInt(scale)
    const minutes=(unit==='年'&&numerator%denominator*2n===denominator?Number(numerator/denominator)*scale+half:
      scaled%denominator===0n?Number(scaled/denominator):NaN)+(extraHalf?half:0)
    if(!Number.isSafeInteger(minutes)||minutes<0||total+minutes>52560000)throw Error('format')
    total+=minutes
    previous=scale
    at=part.lastIndex
    while(/\s/.test(value[at]||''))at++
  }
  return total
}
export function timeText(t){
  return [t>=1440?Math.floor(t/1440)+'天':'', t%1440>=60?Math.floor(t%1440/60)+'小时':'',t%60?t%60+'分钟':''].join('')||'起点'
}

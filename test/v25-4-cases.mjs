// Synthetic messages for the renderer. No production code reads these data.
export const sample='轮值开始。\n### 雨中的栈桥\n你把绳索收好，脚下的船板又响了一声。\n---\n'+
 '### 这一班\n换岗的人还没来。\n### 手边的东西\n- 一盏灯\n### 河对岸\n> 有人说下游起雾了。\n'+
 '### 先做什么\n1. 等一等\n- 会耽误交接\n2. 去问船工\n- 需要离开岗亭\n3. 查值班簿\n- 记录可能过时\n4. 试试别的办法\n---\n岸上传来一声招呼。'
export const scenes=Array.from({length:46},(_,i)=>'第'+(i+1)+'根桥桩下，水漫过了昨晚留下的白印。'+
 (i%2?'细碎的雨声里，船篷被风轻轻掀起，露出一角湿透的蓑衣。':'水面映出一排模糊的灯火，远处船工的吆喝声渐渐低了下去。'))
export const long=sample.replace('你把绳索收好，脚下的船板又响了一声。',scenes.join('\n\n'))
export const four='### 雨歇了\n鞋底还沾着水。\n---\n### 灯下\n字迹模糊。\n### 口信\n消息未证实。\n### 眼前\n桥头有人撑起了伞。'
export const parts=['等一等','会耽误交接','去问船工','需要离开岗亭','查值班簿','记录可能过时','试试别的办法']
export const giant='9'.repeat(150)
export const risky='### 纸条\n3.5\n2026.12.27\n桥---船\n> ---\n'+
 '~~~md\n---\n### 假标题\n7. 围栏内\n~~~\n### 标签\n'+
 '<script>window.executed=1</script>\n<img src="https://invalid.test/x" onerror="window.executed=1">\n'+
 giant+'. <b>照录</b>\n~~~\n---\n### 未闭合\n2. 仍在围栏内'
export const mixed='3、拾起\n4. 观察\n7) 搁下\n10. 归还\n\n2. 雨\n4. 风\n3. 云\n1. 雾\n\n1. 甲\n1. 乙\n1. 丙\n\n1. 丁\n\n1. 戊\n\n0. 起点'
export const mixedNumbers=[3,4,7,10,2,4,3,1,1,2,3,1,1,0]
export const crossing='1. 甲\n\n2. 乙\n解释乙\n3. 丙\n> 解释丙\n4. 丁\n| 内容 |\n| --- |\n| 解释丁 |\n5. 戊'
export const headings=['雨中的栈桥','这一班','手边的东西','河对岸','先做什么']
export const start='轮值开始。',end='岸上传来一声招呼。'

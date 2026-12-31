// Adapt the existing deterministic fixtures to the structured ruling contract.
export const ruling=(mode,overrides={})=>({
 outcome:mode==='pass'?'经过':mode==='talk'?'交谈':'成立',
 minutes:mode==='pass'?60:1,cause:'符合当下条件',actor:'无',development:'',updates:[],speech:'',...overrides
})

// Deterministic protocol sample. No generated world or private instructions.
export const handbook=body=>[
 '## 一、世界模拟器名称','测试环境','## 二、游戏定位','自由推演','## 三、初始设定','依据玩家输入',
 '## 四、核心游戏系统','按环境裁定','## 五、完整模拟器提示词','你是主持人。按此条件开局：',
 body,'根据玩家行动推进时间，记录影响。读档恢复资产。等待玩家决定。','## 六、可选配置','无'
].join('\n')

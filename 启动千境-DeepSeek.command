#!/bin/zsh -f
# Local foreground launcher. No credentials in the arguments, files or output.
unsetopt XTRACE VERBOSE
set -eu
cd "${0:A:h}"
unset NODE_DEBUG NODE_DEBUG_NATIVE NODE_OPTIONS NODE_TLS_REJECT_UNAUTHORIZED DASHSCOPE_API_KEY DASHSCOPE_WORKSPACE_ID DEEPSEEK_API_KEY QIANJING_V25_KEYCHAIN
runtime="$(command -v node || true)"
if [[ -z "$runtime" ]] || ! "$runtime" -e 'process.exit(Number(process.versions.node.split(".")[0])>=24?0:1)'; then
  runtime="$HOME/.nvm/versions/node/v24.13.1/bin/node"
fi
if [[ ! -x "$runtime" ]]; then
  print -u2 '找不到项目使用的 Node 24，请从开发终端启动。'
  exit 1
fi
print '千境 V25.0 · DeepSeek V4.1 Flash'
print '首次试玩批次 deepseek-first 最多 3 次请求，重启也不清零。开局通常用 2 次，续聊通常用 1 次。'
print '启动、读档和刷新不调用模型。发送新消息时会按阶段向 DeepSeek 发送完整元提示词、世界设定、相关对话及必要记忆，可能按量扣费。'
if [[ -f .data/v25-deepseek.keychain ]]; then
  print '已启用本机登录钥匙串，正在启动千境…'
  export QIANJING_V25_KEYCHAIN=1
else
  print '只用新建测试世界。确认同意以上范围后输入本机密钥，输入不会显示，直接回车退出。'
  IFS= read -rs 'DEEPSEEK_API_KEY?DeepSeek API Key > ' || exit 1
  print
  [[ -n "$DEEPSEEK_API_KEY" ]] || exit 0
  export DEEPSEEK_API_KEY
fi
export QIANJING_V25_LIVE=deepseek QIANJING_V25_BATCH=deepseek-first QIANJING_V25_LIMIT=3
print '看到本机地址后在浏览器打开。结束试玩时按 Ctrl+C。'
exec "$runtime" server.mjs --test-store --v25 --profile=deepseek

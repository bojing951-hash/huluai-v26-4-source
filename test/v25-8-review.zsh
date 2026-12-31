#!/bin/zsh -f
# Offline only, from the project root. Each invocation gets a new private tree.
set -euo pipefail
umask 077
project="${0:A:h:h}"
cd "$project"
mkdir -p .build/v25-8
review="$(mktemp -d "$project/.build/v25-8/review.XXXXXXXX")"
candidate="$review/after"
mkdir -p "$review/tmp" "$candidate"/{.build,.data,test}
print -r -- "$review"
qianjing258_node() {
  env -i PATH="$PATH" HOME="$HOME" TMPDIR="$review/tmp" LANG=en_US.UTF-8 \
    NODE_PATH="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules" node "$@"
}
qianjing258_check() {
  local log="$review/$1.log"
  shift
  if ! qianjing258_node "$@" > "$log" 2>&1; then
    print -u2 -r -- "复验失败，检查 $log"
    return 1
  fi
  print -r -- "通过 ${log:t}"
}
qianjing258_check materials test/v25-8-materials.mjs
for id in f719722 bd142f4 fcd6ce0 de6d9e5 f16cc8a; do
  dir="$review/$id"
  mkdir -p "$dir"/{.data,.build}
  git archive "$id" | tar -x -C "$dir"
  ln -s "$project/.data/meta-v17.txt" "$dir/.data/"
done
ln -s "$project/.data/meta-v25-7.txt" "$review/bd142f4/.data/"
cp test/v25-7-compat.mjs "$review/f719722/test/"
cp test/v25-7-compat.mjs "$review/bd142f4/test/"
cp test/v25-7-compat.mjs "$review/fcd6ce0/test/"
cp test/v25-5-compat.mjs "$review/de6d9e5/test/"
cp test/v25-4-{browser,cases}.mjs "$review/f16cc8a/test/"
cp *.mjs 启动千境-DeepSeek.command "$candidate/"
cp -R public "$candidate/"
cp test/*.mjs "$candidate/test/"
for f in meta-v17.txt meta-v25-7.txt meta-v25-8.txt guides-v25-8.json; do
  ln -s "$project/.data/$f" "$candidate/.data/"
  if [[ "$f" != meta-v17.txt ]]; then ln -s "$project/.data/$f" "$review/f719722/.data/"; fi
done

# The old extraction checks require this exact name outside the checkout.
# Feed textutil a plain-text fixture with only approved B and its delimiter.
cd "$review"
qianjing258_node --input-type=module <<'JS'
import {fullMeta,originalMeta} from './bd142f4/meta.mjs'
import {writeFileSync} from 'node:fs'
writeFileSync('临时聊天｜产品构想对话记录.docx',fullMeta()+'三、你的用户只需要一个简单的输入框',{flag:'wx',mode:0o600})
if(originalMeta()!==fullMeta())throw Error('V17 合成提取校验失败')
JS
cd "$review/bd142f4"
qianjing258_check baseline --test test/v25-{1-presentation,2-opening,3-guidance,4-opening,5-growth,5-memory,7-prompts,7-hosting}.test.mjs
cd "$candidate"
qianjing258_check special --test test/v25-8-*.test.mjs
qianjing258_check old25 --test test/v25-{0,1,2,3,4,5,7}-*.test.mjs
qianjing258_check old24 --test test/v24-*.test.mjs
qianjing258_check chat --test test/chat.test.mjs
qianjing258_check all --test test/*.test.mjs
tail -8 "$review/all.log"
cd "$review"
mkdir -p .build/v25-2/after .build/v25-0
qianjing258_check compat58 f719722/test/v25-7-compat.mjs --before --original-b
qianjing258_check compat57 bd142f4/test/v25-7-compat.mjs --before --v25-8
qianjing258_check compat55 fcd6ce0/test/v25-7-compat.mjs --before
qianjing258_check compat54 de6d9e5/test/v25-5-compat.mjs --before
qianjing258_check resume58 "$candidate/test/v25-7-compat.mjs" --original-b
qianjing258_check resume57 "$candidate/test/v25-7-compat.mjs" --v25-8
qianjing258_check resume55 "$candidate/test/v25-7-compat.mjs"
qianjing258_check resume54 "$candidate/test/v25-5-compat.mjs"
qianjing258_check compare "$candidate/test/v25-8-compare.mjs"
qianjing258_check before-browser f16cc8a/test/v25-4-browser.mjs --before
qianjing258_check new-browser "$candidate/test/v25-7-browser.mjs" --v25-8
if [[ "${1:-}" != --focused ]]; then
  for suite in v25-7-browser v25-5-browser v25-4-browser v25-3-browser v25-2-browser v25-1-browser v25-0-browser v24-browser; do
    qianjing258_check "$suite" "$candidate/test/$suite.mjs"
  done
fi
cd "$project"
git diff --check
git diff --cached --check

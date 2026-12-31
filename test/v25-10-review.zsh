#!/bin/zsh -f
# Offline only, from the project root. Each invocation gets a new private tree.
set -euo pipefail
umask 077
project="${0:A:h:h}"
cd "$project"
mkdir -p .build/v25-10
review="$(mktemp -d "$project/.build/v25-10/review.XXXXXXXX")"
candidate="$review/after"
mkdir -p "$review/tmp" "$candidate"/{.build,.data,test}
print -r -- "$review"
qianjing2510_node() {
  env -i PATH="$PATH" HOME="$HOME" TMPDIR="$review/tmp" LANG=en_US.UTF-8 QJ2510_TEST_CANDIDATE="$candidate" \
    NODE_PATH="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules" node "$@"
}
qianjing2510_check() {
  local log="$review/$1.log"
  shift
  if ! qianjing2510_node "$@" > "$log" 2>&1; then
    print -u2 -r -- "复验失败，检查 $log"
    return 1
  fi
  print -r -- "通过 ${log:t}"
}
qianjing2510_check materials test/v25-10-materials.mjs
for id in 752e9c6 ea1c627 f719722 bd142f4 fcd6ce0 de6d9e5 f16cc8a; do
  dir="$review/$id"
  mkdir -p "$dir"/{.data,.build}
  git archive "$id" | tar -x -C "$dir"
  cp "$project/.data/meta-v17.txt" "$dir/.data/"
done
cp "$project/.data/meta-v25-7.txt" "$review/bd142f4/.data/"
cp test/v25-7-compat.mjs "$review/f719722/test/"
cp test/v25-7-compat.mjs "$review/bd142f4/test/"
cp test/v25-7-compat.mjs "$review/fcd6ce0/test/"
cp test/v25-5-compat.mjs "$review/de6d9e5/test/"
cp test/v25-4-{browser,cases}.mjs "$review/f16cc8a/test/"
cp *.mjs 启动千境-DeepSeek.command "$candidate/"
cp -R public "$candidate/"
cp test/*.mjs "$candidate/test/"
mkdir -p "$candidate/tools"
cp tools/v25-10-*.mjs "$candidate/tools/"
for f in meta-v17.txt meta-v25-7.txt meta-v25-8.txt guides-v25-8.json; do
  cp "$project/.data/$f" "$candidate/.data/"
  if [[ "$f" != meta-v17.txt ]]; then
    for id in 752e9c6 f719722 ea1c627; do cp "$project/.data/$f" "$review/$id/.data/"; done
  fi
done

cp "$project/.data/guides-v25-9.json" "$candidate/.data/"
cp "$project/.data/guides-v25-9.json" "$review/752e9c6/.data/"
cp "$project/.data/guides-v25-10.json" "$candidate/.data/"
# The old extraction checks require this exact name outside the checkout.
# Feed textutil a plain-text fixture with only approved B and its delimiter.
cd "$review"
qianjing2510_node --input-type=module <<'JS'
import {fullMeta,originalMeta} from './bd142f4/meta.mjs'
import {writeFileSync} from 'node:fs'
writeFileSync('临时聊天｜产品构想对话记录.docx',fullMeta()+'三、你的用户只需要一个简单的输入框',{flag:'wx',mode:0o600})
if(originalMeta()!==fullMeta())throw Error('V17 合成提取校验失败')
JS
if [[ "${1:-}" == --prepare ]]; then exit 0; fi
cd "$review/752e9c6"
qianjing2510_check baseline59 --test test/v25-*.test.mjs
cd "$review/ea1c627"
qianjing2510_check baseline58 --test test/v25-*.test.mjs
cd "$review/bd142f4"
qianjing2510_check baseline --test test/v25-{1-presentation,2-opening,3-guidance,4-opening,5-growth,5-memory,7-prompts,7-hosting}.test.mjs
cd "$candidate"
qianjing2510_check special --test test/v25-10-*.test.mjs
qianjing2510_check old59 --test test/v25-9-*.test.mjs
qianjing2510_check old58 --test test/v25-8-*.test.mjs
qianjing2510_check old25 --test test/v25-{0,1,2,3,4,5,7}-*.test.mjs
qianjing2510_check old24 --test test/v24-*.test.mjs
qianjing2510_check chat --test test/chat.test.mjs
qianjing2510_check all --test test/*.test.mjs
tail -8 "$review/all.log"
qianjing2510_check experiments test/v25-10-experiments.mjs "$review/752e9c6"
qianjing2510_check trial-browser test/v25-10-trial-browser.mjs
cd "$review"
mkdir -p .build/v25-2/after .build/v25-0
qianjing2510_check compat58 f719722/test/v25-7-compat.mjs --before --original-b
qianjing2510_check compat57 bd142f4/test/v25-7-compat.mjs --before --v25-8
qianjing2510_check compat55 fcd6ce0/test/v25-7-compat.mjs --before
qianjing2510_check compat54 de6d9e5/test/v25-5-compat.mjs --before
qianjing2510_check resume58 "$candidate/test/v25-7-compat.mjs" --original-b
qianjing2510_check resume57 "$candidate/test/v25-7-compat.mjs" --v25-8
qianjing2510_check resume55 "$candidate/test/v25-7-compat.mjs"
qianjing2510_check resume54 "$candidate/test/v25-5-compat.mjs"
qianjing2510_check compare58 ea1c627/test/v25-8-compare.mjs
qianjing2510_check compare59 752e9c6/test/v25-9-compat.mjs
qianjing2510_check compare "$candidate/test/v25-10-compat.mjs"
qianjing2510_check modes-browser "$candidate/test/v25-9-browser.mjs"
qianjing2510_check tabs-browser "$candidate/test/v25-9-tabs.mjs"
qianjing2510_check before-browser f16cc8a/test/v25-4-browser.mjs --before
qianjing2510_check new-browser "$candidate/test/v25-7-browser.mjs" --v25-8
if [[ "${1:-}" != --focused ]]; then
  for suite in v25-7-browser v25-5-browser v25-4-browser v25-3-browser v25-2-browser v25-1-browser v25-0-browser v24-browser; do
    qianjing2510_check "$suite" "$candidate/test/$suite.mjs"
  done
fi
cd "$project"
git diff --check
git diff --cached --check

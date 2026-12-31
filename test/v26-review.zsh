#!/bin/zsh -f
# Private checkout only. Restrict every transport to in-process peers.
set -euo pipefail
umask 077
project="${0:A:h:h}"
cd "$project"
export TMPDIR="$project/.build/tmp"
mkdir -p "$TMPDIR"
prepared="$(zsh -f test/v25-10-review.zsh --prepare)"
review="${prepared%%$'\n'*}"
candidate="$review/after"
print -r -- "$review"
cp tools/v26-*.mjs "$candidate/tools/"
mkdir -p "$candidate/deploy"
cp -R deploy/v26-4 "$candidate/deploy/"
if [[ "${1:-}" == --before ]]; then
  # Exercise the same scenarios with the original code, not a live checkout.
  base="$review/e3e6ca4"
  mkdir -p "$base"/{.data,.build}
  git archive e3e6ca4 | tar -x -C "$base"
  cp "$candidate"/.data/{meta-v17.txt,meta-v25-7.txt,meta-v25-8.txt,guides-v25-8.json,guides-v25-9.json,guides-v25-10.json} "$base/.data/"
  cp "$candidate"/test/{v26-1-browser.mjs,v26-2-begin-browser.mjs,v26-2-bin-browser.mjs} "$base/test/"
fi
for commit in f2401d2 cb35e32 020b13b 6bc095b; do
  mkdir -p "$review/$commit"/{.data,.build}
  git archive "$commit" | tar -x -C "$review/$commit"
  for file in meta-v17.txt meta-v25-7.txt meta-v25-8.txt guides-v25-8.json guides-v25-9.json guides-v25-10.json; do
    cp "$candidate/.data/$file" "$review/$commit/.data/"
  done
done
v26_check(){
  local log="$review/$1.log"
  shift
  if ! env -i PATH="$PATH" HOME="$HOME" TMPDIR="$review/tmp" LANG=en_US.UTF-8 \
    NODE_PATH="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules" \
    QJ2510_TEST_CANDIDATE="$candidate" QJ26_BASELINE="$review/f2401d2" \
    QJ263_BASELINE="$review/6bc095b" node "$@" > "$log" 2>&1; then
    print -u2 -r -- "复验失败，检查 $log"
    return 1
  fi
  print -r -- "通过 ${log:t}"
}
# Archive and sample preparation must succeed. Once they do, collect independent
# suite failures and join the long-running probe before deciding the exit code.
typeset -a failed_suites
failed_suites=()
v26_run(){
  v26_check "$@" || failed_suites+=("$1")
}
v26_finish(){
  if (( ${#failed_suites[@]} )); then
    print -u2 -r -- "复验失败 ${(j:, :)failed_suites}"
    return 1
  fi
  print -r -- "全部复验套件执行完成"
}
if [[ "${1:-}" == --before-v263 ]]; then
  cd "$review/020b13b"
  # Keep the old client, server, store and request helper together.
  cp "$candidate/test/v26-3-browser.mjs" test/
  v26_run before-restore test/v26-3-browser.mjs --before
  v26_finish
  exit 0
fi
if [[ "${1:-}" == --before ]]; then
  cd "$base"
  v26_run before-begin test/v26-2-begin-browser.mjs --before
  v26_run before-bin test/v26-2-bin-browser.mjs --before
  v26_run before-draft test/v26-1-browser.mjs --before
  v26_finish
  exit 0
fi
cd "$review/cb35e32"
v26_check sample test/v26-0-sample.mjs
mkdir "$candidate/.build/previous"
cp .build/v26-stores/run-*/trial.sqlite "$candidate/.build/previous/sample.sqlite"
cd "$review/020b13b"
cp "$candidate/test/v26-3-sample.mjs" test/
v26_check sample261 test/v26-3-sample.mjs
cp .build/v26-stores/run-*/trial.sqlite "$candidate/.build/previous/sample261.sqlite"
cd "$candidate"
if [[ "${1:-}" == --prepare ]]; then exit 0; fi
if [[ "${1:-}" == --beta ]]; then
  v26_run preflight263 tools/v26-3-trial.mjs --check
  v26_run preflight264 tools/v26-4-beta.mjs --check
  v26_run beta --test test/v26-4-*.test.mjs
  v26_check long test/v26-4-long.mjs &
  slow=$!
fi
v26_run accounts --test test/v26-0-*.test.mjs
v26_run worlds --test test/v26-1-*.test.mjs
v26_run v263 --test test/v26-3-*.test.mjs
v26_run all --test test/*.test.mjs
grep -E '^[#ℹ] (tests|suites|pass|fail|cancelled|skipped|todo|duration_ms) [0-9.]+$' "$review/all.log" || true
v26_run legacy --test test/v25-10-*.test.mjs
cd "$review"
v26_run baseline-compat f2401d2/test/v25-10-compat.mjs
cd "$candidate"
if [[ "${1:-}" == --beta ]]; then
  v26_run chromium test/v26-4-chromium.mjs --check
  v26_run beta-browser test/v26-4-browser.mjs
  v26_run quota-browser test/v26-4-quota-browser.mjs
fi
v26_run restore-browser test/v26-3-browser.mjs
v26_run limit-browser test/v26-3-limit-browser.mjs
v26_run accounts-browser test/v26-browser.mjs
v26_run trial-browser test/v25-10-trial-browser.mjs
v26_run modes-browser test/v25-9-browser.mjs
v26_run tabs-browser test/v25-9-tabs.mjs
v26_run worlds-browser test/v26-1-browser.mjs
v26_run failure-browser test/v26-1-failure-browser.mjs
v26_run begin-browser test/v26-2-begin-browser.mjs
v26_run bin-browser test/v26-2-bin-browser.mjs
v26_run draft-update test/v26-1-browser.mjs --d1
v26_run draft-browser test/v26-1-browser.mjs --draft
if [[ "${1:-}" == --beta ]]; then
  wait "$slow" || failed_suites+=(long)
fi
v26_finish

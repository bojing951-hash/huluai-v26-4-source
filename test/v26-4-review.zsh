#!/bin/zsh -f
set -euo pipefail
umask 077
cd "${0:A:h:h}"
# The V26 harness archives all baselines and runs the non-browser tests first.
exec zsh -f test/v26-review.zsh --beta

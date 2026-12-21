#!/bin/bash
# One thorough Codex review of this branch before its PR opens (owner, 21 Dec 2026: "Bigger PRs only": over ~200 changed lines, or it touches sending, money, saved data or servers).
# Usage, in the worktree with everything committed: tools/early-review.sh [base, default origin/main]. Read-only; the owner's ChatGPT plan, no API money. ~5 minutes.
set -euo pipefail
umask 077   # the answer and the log hold parts of an unshipped diff
base=$(git merge-base "${1:-origin/main}" HEAD)
head=$(git rev-parse HEAD)   # the commit reviewed: a later commit or a merge of main is not covered
rc=0; git diff --quiet "$base" "$head" || rc=$?
[ "$rc" != 0 ] || { echo "early-review: nothing committed against ${1:-origin/main}" >&2; exit 2; }
[ "$rc" = 1 ] || { echo "early-review: git could not compare ${1:-origin/main} with HEAD" >&2; exit 2; }
dirty=$(git status --porcelain --untracked-files=no)
[ -z "$dirty" ] || { echo "early-review: commit first, uncommitted changes are not reviewed" >&2; exit 2; }
out=$(mktemp "${TMPDIR:-/tmp}/early-review.XXXXXX")
echo "early-review: ${head:0:8}, $(git diff --shortstat "$base" "$head"), started $(date +%H:%M); log $out.log"
# The owner's ChatGPT plan, never API money: a key left in the shell by another task is not passed on.
if ! env -u OPENAI_API_KEY -u CODEX_API_KEY codex exec -s read-only -o "$out" - > "$out.log" 2>&1 <<PROMPT
Review the change \`git diff $base $head\` in this repository before its pull request opens. Change no file. Read every changed function, its callers and the tests.
If the change has states (a run, a session, a server, a saved record), list every state it can be in and every event (timer, close or cancel, a switch turned off, a limit reached, a failed or slow call, a retry, a clean-up, a restart, two events at once) and check each pair.
Report EVERY real defect this change adds, not only the worst one or two: file:line, the concrete failing scenario, severity P1 to P3. No style notes, nothing that was there before the change. End with the state and event pairs you checked.
PROMPT
then echo "early-review: FAILED (usage limit?), last lines:" >&2; tail -5 "$out.log" >&2; exit 1; fi
[ -s "$out" ] || { echo "early-review: FAILED, Codex gave no answer; log $out.log" >&2; exit 1; }
cat "$out"
rm -f "$out" "$out.log"

#!/bin/bash
# One thorough Codex review of this branch before its PR opens (owner, 21 Dec 2026: "Bigger PRs only": over ~200 changed lines, or it touches sending, money, saved data or servers).
# Usage, in the worktree with everything committed: tools/early-review.sh [base, default origin/main]. Read-only; the owner's ChatGPT plan, no API money. ~5 minutes.
set -euo pipefail
base=$(git merge-base "${1:-origin/main}" HEAD)
if git diff --quiet "$base" HEAD; then echo "early-review: nothing committed against ${1:-origin/main}" >&2; exit 2; fi
[ -z "$(git status --porcelain --untracked-files=no)" ] || { echo "early-review: commit first, uncommitted changes are not reviewed" >&2; exit 2; }
out=$(mktemp "${TMPDIR:-/tmp}/early-review.XXXXXX")
echo "early-review: $(git diff --shortstat "$base" HEAD), started $(date +%H:%M)"
if ! codex exec -s read-only -o "$out" - > "$out.log" 2>&1 <<PROMPT
Review the change \`git diff $base HEAD\` in this repository before its pull request opens. Change no file. Read every changed function, its callers and the tests.
If the change has states (a run, a session, a server, a saved record), list every state it can be in and every event (timer, close or cancel, a switch turned off, a limit reached, a failed or slow call, a retry, a clean-up, a restart, two events at once) and check each pair.
Report EVERY real defect this change adds, not only the worst one or two: file:line, the concrete failing scenario, severity P1 to P3. No style notes, nothing that was there before the change. End with the state and event pairs you checked.
PROMPT
then echo "early-review: FAILED (usage limit?), last lines:" >&2; tail -5 "$out.log" >&2; exit 1; fi
[ -s "$out" ] || { echo "early-review: FAILED, Codex gave no answer; log $out.log" >&2; exit 1; }
cat "$out"

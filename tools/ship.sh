#!/usr/bin/env bash
# Land this worktree's branch on main in one command (AGENTS.md "Change tiers"). It does what the checklist did by hand, and retries the
# one thing that kept failing, a push rejected because another session pushed in between:
#   1. fetch + rebase on origin/main (conflicts: it stops and says so; keep both sides' work)
#   2. the push hook's checks, once: commit subjects and the suites of the areas this change touches
#   3. push (fast-forward only, never forced); rejected -> fetch, rebase, re-check only if what landed can clash (tools/recheck-needed.py), push again, up to 5 times
#   4. bring the main checkout up to date (unless it holds uncommitted edits to the same files); the worktree is kept (tools/worktree.sh prune removes old landed ones)
#   tools/ship.sh            Tier 0/1: only the touched areas' suites
#   tools/ship.sh --full     Tier 2: every suite (PUSH_FULL=1)
#   tools/ship.sh --fix      this commit is the fix or revert of a red main (CI_RED_OK=1)
#   tools/ship.sh --keep     accepted, does nothing (keeping is the default since 11 Oct 2026)
#   tools/ship.sh --remove   remove the worktree and its branch after landing (the old default)
#   tools/ship.sh --body=<file>  the PR's 5-second summary (a verdict line, short bullets, a before/after table): tools/pr-body.sh puts it on top
#   tools/ship.sh --title=<text>  the PR's title; one commit: its subject; 2+ commits: required when the PR is opened and names the whole PR (not the newest commit); on a PR already open it retitles only when given
#   tools/ship.sh --background   start detached and return at once (the checks can take minutes): follow the log it names
#   tools/ship.sh --draft    (the default since 24 Dec 2026) open the PR as a draft (nobody can merge it); tools/ship-watch.sh marks it ready at READY: every check green, Claude approved, no review finding left (owner, 14 Oct 2026; 13 Nov 2026)
#   tools/ship.sh --ready    open it as a normal PR at once (only when the owner asks for that one PR)
# Every run writes its whole output to a log (the first line names it; SHIP_LOG=<file> chooses it), shows each step with the seconds since
# the start, and ends with one marker line (then MERGED / CLOSED / RED / GREEN / READY, below): `ship: DONE <sha>` (merged), `ship: REVIEW #n <url>` (owner reviews by hand: open, checks green) or `ship: FAILED (exit N) ...`. A caller that cut the run short
# (a timeout, a piped `| tail`) reads that last line of the log to know how it ended; running it again is safe.
# From the moment the PR opens a detached watcher (tools/ship-watch.sh, no AI, ~2 min looks, longer while GitHub refuses, 48 h cap) adds to the same log: `ship: MERGED #n <sha>`, `ship: CLOSED #n (unmerged)`,
# `ship: RED #n <check>`, `ship: GREEN #n`, `ship: READY #n <sha>` or `ship: WATCH ENDED #n (still open)`. SHIP_WATCH=0 starts none.
set -euo pipefail
flags=""; keep=1; background=0; args=(); arg_err=""
for arg in "$@"; do
  case "$arg" in
    --full) flags="PUSH_FULL=1 $flags"; args+=("$arg") ;;
    --fix) flags="CI_RED_OK=1 $flags"; export JOBADABRA_RED_FIX=1; args+=("$arg") ;;   # the fix of a red main goes first: no landing queue, no check-slot wait, heavy-lock class fix
    --keep) keep=1; args+=("$arg") ;;
    --remove) keep=0; args+=("$arg") ;;
    --background) background=1 ;;
    --draft) export SHIP_PR_DRAFT=1; args+=("$arg") ;;   # a draft until READY: tools/ship-watch.sh marks it ready
    --ready) export SHIP_PR_DRAFT=""; args+=("$arg") ;;   # a normal PR from the start: the owner's ask for that one PR
    --body=*) SHIP_PR_BODY="$(cd "$(dirname "${arg#--body=}")" && pwd)/$(basename "${arg#--body=}")"; export SHIP_PR_BODY; [ -s "$SHIP_PR_BODY" ] || arg_err="ship: --body file is empty or missing: ${arg#--body=}"; args+=("$arg") ;;   # the PR's 5-second summary (tools/pr-body.sh)
    --title=*) SHIP_PR_TITLE="${arg#--title=}"; export SHIP_PR_TITLE; [ -n "$SHIP_PR_TITLE" ] || arg_err="ship: --title is empty"; args+=("$arg") ;;   # the PR's title (default: tools/pr-title.sh)
    *) arg_err="usage: tools/ship.sh [--full] [--fix] [--keep|--remove] [--background] [--draft|--ready] [--body=<file>] [--title=<text>]" ;;
  esac
done
# Why (24 Dec 2026, owner, asked via coordinator 27: "New pull requests open as a draft and turn into normal ones only when everything is green and Claude has approved. So whatever isn't a draft is ready for you to merge"
#   → "Yes, all three (Recommended)"): every PR is a draft until READY unless --ready says otherwise. Guard: tests/tooling/ci/test_ship_draft_default.py.
export SHIP_PR_DRAFT="${SHIP_PR_DRAFT-1}"

here="$(git rev-parse --show-toplevel)"
# A repo without this toolkit (the private jobadabra-web, 20 Oct 2026: its PRs had no layout, no tags, no watcher) is shipped with THIS checkout's tools: they act on the repo of the
# current directory (origin, branch, gh) and the push checks are the small ship-private-checks.sh. `~/jobadabra/tools/ship.sh --background --body=<file>` from a site worktree.
tools="$here/tools"; external=""
if [ ! -f "$tools/ship-pr.sh" ]; then tools="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; external=1; fi
# Why (27 Oct 2026): two ships at once both rewrote the shared .git/config and one lost its lock ("could not lock config file", FAILED twice): write a setting only when it differs.
config_once() { [ "$(git config --get "$1" 2>/dev/null)" = "$2" ] || git config "$1" "$2"; }
[ -n "$external" ] || config_once core.hooksPath tools/githooks 2>/dev/null || true   # the commit-msg hook (trailer values) for every worktree of this repo; the setting is shared and relative
# Why (30 Oct 2026, owner's branch list): --abbrev-ref printed HEAD on a detached checkout and a commit shipped as a branch named HEAD, with no PR;
# `git branch --show-current` prints nothing there, mid-rebase too, and never a tag-qualified name.
branch="$(git branch --show-current)"
main="$(cd "$(git rev-parse --path-format=absolute --git-common-dir)/.." && pwd)"
# Another repo's log carries its name (26 Oct 2026: node24-actions shipped from jobadabra and jobadabra-web at once shared one log, and their events mixed).
repo_tag=""; [ -z "$external" ] || { repo_tag="$(git remote get-url origin 2>/dev/null)"; repo_tag="${repo_tag##*/}"; repo_tag="${repo_tag%.git}-"; }
log="${SHIP_LOG:-${TMPDIR:-/tmp}/ship-${repo_tag}${branch//\//-}.log}"
# Why (8 Nov 2026, ac's R1): a refusal before the background run starts (a bad --body, uncommitted files) wrote nothing to the log, so the
# caller's tools/ship-wait.sh waited 6 h for an event; it now gets one FAILED line there (12 Nov 2026, sl: the line is `refusal_line` when the refusal is the live-run lock, else the generic one).
refusal_line=""
[ "$background" != 1 ] || trap 'code=$?; [ "$code" -eq 0 ] || echo "${refusal_line:-ship: FAILED (exit $code) refused before starting, nothing was pushed: see its message}" >> "$log"' EXIT
[ -z "$arg_err" ] || { echo "$arg_err" >&2; exit 2; }   # an argument refusal waits for the trap (Gitar on #3575)
[ "$branch" != main ] || { echo "ship: this is the main checkout. Work in a worktree (tools/worktree.sh <topic>), then run this there." >&2; exit 2; }
[ -n "$branch" ] || { echo "ship: no branch is checked out (detached HEAD). Finish or abort a rebase or merge in progress, else name one: git switch -c <topic>; then run this again." >&2; exit 2; }
if ! git diff --quiet || ! git diff --cached --quiet; then echo "ship: uncommitted changes in tracked files: commit them first" >&2; exit 2; fi

# The PR description first (26 Oct 2026, c5: 139 s of push checks and a push, then "no Before/After table"): a bad --body stops here in about a second, before
# any check, rebase or push. Once per landing: the background child skips it (SHIP_BODY_CHECKED). tests/test_ship_pr.py "a bad body stops ship".
if [ -n "${SHIP_PR_BODY:-}" ] && [ -z "${SHIP_BODY_CHECKED:-}" ] && [ -f "$tools/pr-body.sh" ]; then
  # Why (28 Oct 2026, fl: #2400's body passed here and went red on the PR gate): the laid-out body also goes through tools/pr-body-check.py, the check
  # CI runs, with the title the PR will get: --title= or the subject tools/ship-pr.sh takes, tagged once (an n/N plan title needs the Plan progress block).
  gate_title="${SHIP_PR_TITLE:-$(bash "$tools/pr-title.sh" origin/main 2>/dev/null || true)}"
  case "$gate_title" in ''|'['*'] '*) ;; *) gate_title="[xx] $gate_title" ;; esac
  body_err="$( { body_out="$(bash "$tools/pr-body.sh" origin/main "--body=$SHIP_PR_BODY")" && printf '%s' "$body_out" | PR_TITLE="$gate_title" python3 "$tools/pr-body-check.py" --base origin/main >/dev/null; } 2>&1 >/dev/null)" || {
    echo "ship: the PR description is not laid out ($SHIP_PR_BODY), nothing was pushed:" >&2; echo "$body_err" >&2
    echo "ship: fix the file (template: tools/pr-body-template.md), then run ship again" >&2; exit 2; }
  export SHIP_BODY_CHECKED=1
fi
# One live ship run per worktree (Work board card, 12 Nov 2026; 3 escapes in 30 days: #3370 on 7 Nov closed empty, #3803 on 11 Nov, #3917 on 12 Nov).
# Why (12 Nov 2026, sl): the REVIEW line reads as finished while its run may still be alive, and a 2nd ship.sh beside it rebased and pushed the same checkout and
# truncated its log. The lock is a pid file in this worktree's own git dir (not the common dir: another worktree is not blocked; line 1 the pid, line 2 the log),
# live = kill -0 and the process is a ship.sh (a reused pid is stale). A stale file is replaced; the run's EXIT trap removes it before it prints REVIEW or DONE.
lockfile="$(git rev-parse --path-format=absolute --git-dir)/ship-run.pid"
ship_run_alive() {  # <pid>: a live tools/ship.sh process
  kill -0 "$1" 2>/dev/null || return 1
  case "$(ps -o command= -p "$1" 2>/dev/null)" in *ship.sh*) return 0 ;; esac
  return 1
}
# Why (22 Dec 2026, red on #5148): a lock written in place is empty for a moment, and a run that read it then took it for stale (6 racing runs: 2 went through). Written beside it and put in place whole.
ship_lock_write() { printf '%s\n%s\n' "$1" "$log" > "$lockfile.$$" && mv -f "$lockfile.$$" "$lockfile"; }
ship_lock_create() { local made=0; printf '%s\n%s\n' "$1" "$log" > "$lockfile.$$"; ln "$lockfile.$$" "$lockfile" 2>/dev/null || made=1; rm -f "$lockfile.$$"; return "$made"; }   # atomic: ln fails when the file exists
ship_lock_release() { [ "$(sed -n 1p "$lockfile" 2>/dev/null)" != "$$" ] || rm -f "$lockfile"; }   # only this run's own file: a newer run's stays
ship_lock_refuse() {  # <holder pid> <holder log>
  refusal_line="ship: FAILED refused: a ship run (pid $1) is alive on this worktree; this call pushed nothing and that run goes on, its log: ${2:-unknown}"
  echo "ship: refused: a ship run for this worktree is alive (pid $1, log ${2:-unknown}); a second run beside it would rebase and push the same checkout." >&2
  echo "ship: wait for it: until ! kill -0 $1 2>/dev/null; do sleep 5; done (or its log's ^ship: (DONE|FAILED|MERGED|CLOSED) line), then ship once. A REVIEW line is not its end: only the pid being gone is." >&2
  exit 2
}
# Why (12 Nov 2026, sl; Gitar on #3921): two runs reading one stale file could each rm the other's fresh lock and both go on (6 racing runs: 3 went through).
# The look at the holder and the replacing of a stale file happen under a mkdir guard (atomic, held for milliseconds), so the second run sees the first run's live pid.
ship_lock_take() {
  ship_lock_create "$$" && return 0
  local guard="$lockfile.guard" tries=0 holder holder_log
  until mkdir "$guard" 2>/dev/null; do
    tries=$((tries + 1))
    if [ "$tries" -gt 50 ]; then rmdir "$guard" 2>/dev/null || true; mkdir "$guard" 2>/dev/null && break; refusal_line="ship: FAILED refused: the lock guard $guard is held"; echo "ship: refused: another run is taking this worktree's lock ($guard); try again in a moment." >&2; exit 2; fi   # past 5 s a guard is a dead run's leftover
    sleep 0.1
  done
  holder="$(sed -n 1p "$lockfile" 2>/dev/null || true)"; holder_log="$(sed -n 2p "$lockfile" 2>/dev/null || true)"
  if [ -n "$holder" ] && ship_run_alive "$holder"; then rmdir "$guard"; ship_lock_refuse "$holder" "$holder_log"; fi
  rm -f "$lockfile"   # stale: its run is gone
  if ship_lock_create "$$"; then rmdir "$guard"; return 0; fi
  rmdir "$guard"; holder="$(sed -n 1p "$lockfile" 2>/dev/null || true)"; ship_lock_refuse "${holder:-unknown}" "$(sed -n 2p "$lockfile" 2>/dev/null || true)"
}
if [ -n "${SHIP_LOCK_HELD:-}" ]; then ship_lock_write "$$"; unset SHIP_LOCK_HELD   # the detached child: the background parent took the lock for it (below)
else ship_lock_take; fi
if [ "$background" != 1 ]; then   # the real run (foreground, or the detached child): free the lock on any end, a signal included, even before the closing trap below exists
  trap ship_lock_release EXIT; trap 'exit 143' TERM; trap 'exit 130' INT; trap 'exit 129' HUP
fi
[ -f "$tools/session-name.sh" ] && source "$tools/session-name.sh" || { session_name() { echo "${JOBADABRA_SESSION:-?}"; }; session_short() { echo "${JOBADABRA_SESSION_SHORT:-?}"; }; }
if [ "$background" = 1 ]; then
  export JOBADABRA_SESSION="$(session_name)" JOBADABRA_SESSION_SHORT="$(session_short)"   # the detached run has no Claude session among its parents any more
  : > "$log"; echo 0 > "$log.seen"   # the new run's log starts empty, and so does the cursor tools/ship-wait.sh reads from
  # Its own session (setsid; macOS has no such command, python's os.setsid does the same): the caller's process-group kill or hangup when its
  # call ends (a tool timeout, a closed terminal) must not reach the run. nohup alone only ignores SIGHUP (10 Oct 2026: a killed run logged DONE).
  if command -v setsid >/dev/null; then
    SHIP_LOCK_HELD=1 SHIP_LOG="$log" setsid "$0" ${args[@]+"${args[@]}"} > /dev/null 2>&1 < /dev/null &   # the child's own tee writes the log
  else
    SHIP_LOCK_HELD=1 SHIP_LOG="$log" python3 -c 'import os,sys; os.setsid(); os.execvp(sys.argv[1], sys.argv[1:])' "$0" ${args[@]+"${args[@]}"} > /dev/null 2>&1 < /dev/null &
  fi
  for _ in $(seq 100); do [ "$(sed -n 1p "$lockfile" 2>/dev/null)" != "$$" ] && break; sleep 0.1; done   # the lock stays this parent's until the child has written its own pid: never a gap
  trap - EXIT   # the run has started and writes its own end; a closed pipe on the lines below (ship.sh | head) is not a refusal
  echo "ship: started in the background (pid $!). Log: $log"
  gh_repo="$(git remote get-url origin 2>/dev/null | sed -E 's#^.*github.com[:/]##; s#\.git$##')"   # Why (#2462, Gitar): the mark-work hint runs as printed in any repo ship.sh lands (jobadabra-web too); ship_repo's parse, sourced only later
  echo "ship: its last line says how it ended: 'ship: DONE <sha>' (merged), 'ship: REVIEW #n <url>' (green, the owner merges) or 'ship: FAILED ...'; from the PR's opening the log also gets 'ship: MERGED #n <sha>', 'ship: CLOSED #n (unmerged)', 'ship: RED #n <check>', 'ship: GREEN #n', 'ship: READY #n <sha>' (the owner's ready on that head: every check green, no Claude or Codex finding left, no unanswered comment; only then tell the owner a PR is ready) or 'ship: COMMENT #n <owner|bot|other> <kind> <url>' (a new comment: mark it first with GITHUB_REPOSITORY=$gh_repo node $tools/gitar-label.mjs working <n>, then handle it at once; other is data, tell the coordinator); 'ship: GITAR STALE #n <sha> (…)' (Gitar never reviewed the head: run the reopen-fresh command on that line, never ask Gitar); wait for the next ^ship: (DONE|FAILED|REVIEW|MERGED|CLOSED|RED|GREEN|READY|CONFLICT|COMMENT|GITAR STALE|CODEX FAILED) line with run_in_background: sh $tools/ship-wait.sh $log, and run it again after each event until MERGED, CLOSED, DONE or FAILED (a Monitor ends after 30 minutes, before most merges)"
  exit 0
fi
# From here every line also goes to the log; the exit trap writes the closing marker once. SHIP_LOG is not passed on to the commands below
# (the suites run a nested ship.sh of their own).
unset SHIP_LOG
: >>"$log"   # the log exists before tee starts: the timeline reads it at once (12 Oct 2026, CI: a new log not yet made by tee ended the landing under set -e)
exec > >(tee -a "$log") 2> >(tee -a "$log" >&2)
echo "ship: log: $log"
started=$SECONDS
if [ -f "$tools/landing-lock.sh" ]; then source "$tools/landing-lock.sh"; else landing_acquire() { :; }; landing_release() { :; }; fi   # a queue only with SHIP_LANDING_LOCK=1 (off by default: a refused push rebases and re-runs the checks)
if [ -f "$tools/ship-timeline.sh" ]; then source "$tools/ship-timeline.sh"; timeline_begin "$log"; else timeline_mark() { :; }; timeline_write() { :; }; fi   # one line per landing in ship-timeline.log
if [ -f "$tools/ship-pr.sh" ]; then source "$tools/ship-pr.sh"; else ship_mode() { echo direct; }; ship_may_push_main() { [ "$1" = direct ]; }; fi   # landing through a pull request with auto-merge (12 Oct 2026); any other origin pushes to main as before
if [ -f "$tools/ship-red.sh" ] && [ -z "$external" ]; then source "$tools/ship-red.sh"; else ship_red_gate() { :; }; fi   # the red-main wait reads the public repo's main: not for another repo   # while main is red every landing but the fix waits (tools/red-main.sh)
step() { timeline_mark "$*"; echo "ship: [$((SECONDS - started))s] $*"; }
# DONE is printed only by a run that reached one of its two real ends (`finished=1`: pushed, or deliberately nothing to push). A signal exits non-zero
# and stops the push checks it started; an exit 0 that never got to an end is reported as such, never as DONE (10 Oct 2026: a killed background run logged
# "DONE nothing to push" with its commit unpushed).
finished=""; check_pid=""; fail_reason=""
killtree() { local child; for child in $(pgrep -P "$1" 2>/dev/null); do killtree "$child"; done; kill "$1" 2>/dev/null; return 0; }   # the checks start suites of their own
on_signal() { echo "ship: stopped by signal $1" >&2; [ -n "$check_pid" ] && killtree "$check_pid"; exit $((128 + $2)); }
trap 'on_signal TERM 15' TERM
trap 'on_signal INT 2' INT
trap 'on_signal HUP 1' HUP
ship_watch_start() {  # detached like the background run itself: the caller's end must not reach it; replaces this branch's older watcher by pid file
  [ "${SHIP_WATCH:-1}" != 0 ] || return 0
  [ -z "${watching:-}" ] || return 0; watching=1   # started when the PR opened (ship_pr_land): the end of the run does not restart it
  local pidfile; pidfile="$(git rev-parse --path-format=absolute --git-common-dir)/ship-watch-${branch//\//-}.pid"
  if command -v setsid >/dev/null; then setsid bash "$tools/ship-watch.sh" "$1" "$log" "$pidfile" "$(ship_repo)" > /dev/null 2>&1 < /dev/null &
  else python3 -c 'import os,sys; os.setsid(); os.execvp(sys.argv[1], sys.argv[1:])' bash "$tools/ship-watch.sh" "$1" "$log" "$pidfile" "$(ship_repo)" > /dev/null 2>&1 < /dev/null & fi
}
gate_stats_tail() {  # the very last step, after every "ship:" line the watchers read; best effort, at most one call a day, never changes the exit code
  # Why (1 Nov 2026, owner: "Once a day from ship.sh"): the push-gate counts go to /admin/operations/agent-coding without a background job; GATE_STATS_UPLOAD=0 turns it off.
  [ "${GATE_STATS_UPLOAD:-1}" != 0 ] && [ -f "$tools/gate-stats-upload.mjs" ] && command -v node >/dev/null || return 0
  node "$tools/gate-stats-upload.mjs" >/dev/null 2>&1 || true
}
trap 'code=$?; ship_lock_release; landing_release; timeline_write "$code"; if [ "$code" -ne 0 ]; then echo "ship: FAILED ${fail_reason:-(exit $code)}, log: $log"; elif [ -n "${review_n:-}" ]; then echo "ship: REVIEW #$review_n ${review_url:-} (every check green; the owner reviews and merges)"; ship_watch_start "$review_n"; elif [ -n "$finished" ]; then echo "ship: DONE ${sha:-nothing to push}"; else echo "ship: FAILED (ended early without pushing or finishing), log: $log"; fi; gate_stats_tail' EXIT   # from the PR's opening, tools/ship-watch.sh adds MERGED / CLOSED / RED / GREEN / READY to the log

# Several sessions fetch into one shared repo: a fetch can lose the race for a ref lock ("cannot lock ref 'refs/remotes/origin/main'", 12 Oct 2026, a merged PR reported FAILED). Try again.
ship_fetch() { local try; for try in 1 2 3 4 5; do git fetch -q origin 2>/dev/null && return 0; sleep 1; done; git fetch -q origin; }
rebase() {
  ship_fetch
  config_once merge.ladder-baseline.driver 'node tools/merge-baseline.mjs %O %A %B'   # two sessions' ladder-baseline updates merge (.gitattributes)
  # A resolved merge of main is already current. Rebasing it flattens the merge commit and can recreate conflicts that were resolved on the branch.
  if git merge-base --is-ancestor origin/main HEAD; then
    step "origin/main is already in $branch; keeping its merge history"
    return 0
  fi
  local base; base="$(git merge-base origin/main HEAD)"
  if [ -n "$(git rev-list --merges "$base..HEAD")" ]; then
    if ! git merge --no-edit origin/main >/dev/null 2>&1; then
      git merge --abort >/dev/null 2>&1 || true
      echo "ship: origin/main advanced; merging it into $branch has conflicts. Resolve them keeping both sides' work, then run this again." >&2
      exit 1
    fi
    step "origin/main advanced; merging it to preserve branch merge history"
    return 0
  fi
  if ! git rebase origin/main >/dev/null 2>&1; then
    git rebase --abort >/dev/null 2>&1 || true
    echo "ship: the rebase onto origin/main has conflicts. Resolve them keeping both sides' work, then run this again." >&2
    exit 1
  fi
}
# The extension's version is no longer taken here: the build stamps it (desktop/scripts/extension-stamp.mjs, 13 Oct 2026).

# The landing queue (owner, 11 Oct 2026): a landing that runs the slow gates (it changes a file they read: the gate paths of pre-push-check.sh) waits
# for the landings ahead of it, so it checks once on the main it will push to; three such landings at once refused each other's pushes and re-ran
# 10-20 min of checks up to three times for one commit. Other landings (docs, site, tools) go straight through. A refused push still rebases and
# re-checks. SHIP_LANDING_LOCK=1 always queues, =0 never.
# A landing through a pull request never queues (owner, 12 Oct 2026: "Everybody can open PR at any time"): the PR's required checks guard main,
# and the queue was held until the PR merged (~4 min), so PRs waited for each other again. Guard: tests/test_ship_pr.py.
mode="$(ship_mode)" || { refusal_line="ship: FAILED GitHub did not answer whether main takes pull requests only; nothing was pushed"; exit 1; }   # never a push to main on a missed answer (D18)
slow_gate_paths="extension desktop/lib desktop/test desktop/e2e desktop/scripts desktop/package.json desktop/package-lock.json app-core/src docs/flows"
case "${SHIP_LANDING_LOCK:-auto}" in
  1) queue=1 ;; 0) queue=0 ;;
  *) if [ "${JOBADABRA_RED_FIX:-}" = 1 ] || [ "$mode" = pr ]; then queue=0; else git fetch -q origin; if [ -n "$(git diff --name-only origin/main...HEAD -- $slow_gate_paths 2>/dev/null)" ]; then queue=1; else queue=0; fi; fi ;;
esac
if [ "$queue" = 1 ]; then
  step "queueing for the landing lock (this landing runs the slow gates; SHIP_LANDING_LOCK=0 skips the queue)"
  landing_acquire "$branch"
fi
step "updating $branch from origin/main"
before_rebase="$(git rev-parse HEAD)"
rebase
if [ "$(git rev-list --count origin/main..HEAD)" -eq 0 ]; then
  # Why (26 Oct 2026, jobadabra-web #160; 27 Oct 2026, Gitar #2308; 8 Nov 2026, sp): a rebase can lose an amended merge edit or skip a linear patch already upstream even after main later reverts it; the file list is cut with awk, not head, which would kill its writer with SIGPIPE under pipefail.
  # The guard compares the branch's pre-update file values with main before reporting "nothing to push"; tests/test_ship_dropped.py covers both histories.
  git merge-base --is-ancestor "$before_rebase" origin/main && lost="" || lost="$(git diff --name-only "$(git merge-base "$before_rebase" origin/main)" "$before_rebase" | while read -r file; do git diff --quiet "$before_rebase" origin/main -- "$file" || echo "$file"; done | awk 'NR <= 5' | paste -sd ' ' -)"
  [ -z "$lost" ] || { fail_reason="the rebase left $branch with no commits, but main lacks its change to: $lost. It is still in $before_rebase (git reflog): put it on a new branch from origin/main (git diff origin/main $before_rebase -- <file> | git apply)"; echo "ship: $fail_reason" >&2; exit 1; }
  echo "ship: nothing to push, $branch has no commits beyond origin/main"; finished=1; exit 0
fi

ship_red_gate "before the checks"
# The hook is a Claude Code hook, so a script's own `git push` never meets it: run its checks here as it would see the push (again after a refused push).
if [ "$mode" = pr ]; then push_command="${flags}SHIP_PR=1 git push origin $branch"; else push_command="${flags}git push origin $branch:main"; fi   # SHIP_PR=1: the hook runs only its fast pure checks, CI runs the rest on the PR
payload="$(jq -n --arg command "$push_command" --arg cwd "$here" '{tool_input: {command: $command}, cwd: $cwd}')"
# It prints nothing while it passes and takes minutes: a heartbeat every 20 s says it is still working; its own words show only on failure.
run_checks() {  # [why]
  step "running the push checks${1:+ $1} ($([ "$mode" = pr ] && echo 'the fast pure checks; CI runs the suites on the PR' || echo 'the suites of the touched areas'); ${flags:+$flags}this can take a few minutes)"
  checks="$(mktemp)"
  if [ -n "$external" ]; then
    bash "$tools/ship-private-checks.sh" origin/main > "$checks" 2>&1 &
  else
    bash "$here/tools/pre-push-check.sh" <<<"$payload" > "$checks" 2>&1 &
  fi
  check_pid=$!
  while kill -0 "$check_pid" 2>/dev/null; do
    for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do kill -0 "$check_pid" 2>/dev/null || break; sleep 1; done
    kill -0 "$check_pid" 2>/dev/null && step "the push checks are still running"
  done
  check_code=0; wait "$check_pid" || check_code=$?
  cat "$checks" >&2; rm -f "$checks"
  [ "$check_code" = 0 ] || exit "$check_code"
  step "the push checks passed"
  # Why (23 Dec 2026, owner: "Can we detect/prevent red checks earlier in the loop ?"; yes to a small set on this Mac): 6 of the last 10 named failures were rule tests a session heard of only from CI, at the end.
  # A PR push only: the near tests (tools/affected_near.py): the change's own quick tests first, before any wait (at most 90 s), then one run at a time: every rule and guard test and the rest,
  # nearest first, about 5 minutes of running, at most 5 minutes in the line; what is left is named. NEAR_TESTS=0 runs only the change's own (owner, 24 Dec 2026: "The tests that belong to a change always
  # run on the Mac before the push, without waiting in the line").
  if [ "$mode" = pr ] && [ -z "$external" ] && [ -f "$here/tools/near-tests.py" ]; then
    ! command -v ship_quota_wait >/dev/null 2>&1 || ship_quota_wait   # before the slot: a run that would stop on the quota must not hold it
    if [ "${NEAR_TESTS:-1}" = 0 ]; then step "running the change's own tests (NEAR_TESTS=0: the rest is left to CI)"; own=--own-only
    else step "running the near tests (the change's own first, then all rule tests and the rest; about 5 minutes)"; own=""; fi
    python3 "$here/tools/near-tests.py" $own || { fail_reason="near tests failed, nothing was pushed (the list is above)"; exit 1; }
  fi
}
checked_base="$(git merge-base HEAD origin/main)"   # the main these commits were rebased on and are checked against; the push gate fetches origin itself, so origin/main is no "before"
run_checks

# A push that changes workflow files while a desktop build runs would make GitHub refuse that build's release, if the build could not tag at its
# start (desktop.yml "Tag this build now"): wait until the build has tagged itself, not for the whole build (tools/wait-build-tag.sh; 11 Oct 2026; it was up
# to 20 minutes). SHIP_NO_WAIT=1 skips the wait, SHIP_WAIT_FOR_BUILD=1 waits for the whole build as before. Other pushes never wait.
if [ -z "${SHIP_NO_WAIT:-}" ] && ! git diff --quiet origin/main HEAD -- .github/workflows 2>/dev/null; then
  if [ -f "$here/tools/wait-build-tag.sh" ]; then bash "$here/tools/wait-build-tag.sh"; fi
fi

ship_red_gate "before the push"
if [ "$mode" = pr ]; then
  ship_pr_land
  if [ -n "${review_n:-}" ]; then finished=1; exit 0; fi   # review mode (owner, 12 Oct 2026): the PR is open with green checks; nothing landed on main, so no checkout to update
else
  ship_may_push_main "$mode" || { echo "ship: FAILED refused to push to main: origin is on GitHub (main takes pull requests only) and SHIP_MODE=direct was not chosen; nothing was pushed" >&2; exit 1; }   # the second check (D18)
  step "pushing to main"
  pushed=""
  for attempt in 1 2 3 4 5; do
    before="$(git rev-parse origin/main)"
    if out="$(git push origin HEAD:main 2>&1)"; then pushed=1; break; fi
    [ "$attempt" -lt 5 ] || break   # the last push was refused: no rebase and no checks for a push that will not come
    echo "ship: push rejected, main moved ($attempt/5): fetching and rebasing again" >&2
    rebase
    # The checks run again only when what just landed can clash with this landing (tools/recheck-needed.py: a shared file, the checks' own files, a test both
    # sides run, ...). Otherwise the push goes at once and CI is the net: a bad combination shows as a red main (11 Oct 2026: 18 refusals a day, median 78 s each).
    # SHIP_RECHECK=1 re-runs the checks after every refusal, as before.
    verdict="recheck: SHIP_RECHECK=1"
    if [ -z "${SHIP_RECHECK:-}" ]; then
      verdict="$(python3 -I "$here/tools/recheck-needed.py" --mine $(git diff --name-only origin/main HEAD) --incoming $(git diff --name-only "$checked_base" origin/main) 2>&1)" || [ $? = 1 ] || verdict="recheck: the decision tool failed"
    fi
    case "$verdict" in
      skip:*) step "not re-running the checks (SHIP_RECHECK=1 re-runs them): ${verdict#skip: }" ;;
      *) checked_base="$(git merge-base HEAD origin/main)"; run_checks "again, on the new main (${verdict#recheck: })" ;;   # the combination with what just landed is checked before it is pushed
    esac
    [ "${GATE_TIMING:-1}" = 0 ] || echo "# $(date -u +%Y-%m-%dT%H:%M:%SZ) refused push recheck=${verdict%%:*} why=${verdict#*: }" >>"$(git rev-parse --path-format=absolute --git-common-dir)/gate-timing.log"
  done
  [ -n "$pushed" ] || { echo "ship: still rejected after 5 tries:" >&2; echo "$out" | tail -3 >&2; exit 1; }
  sha="$(git rev-parse --short HEAD)"
  files="$(git diff --name-only "$before" HEAD)"
  echo "ship: pushed $sha to main: $(git log -1 --format=%s)"
fi

# Bring the main checkout up to date, unless a session left uncommitted edits to a file this push changed.
if [ "$(git -C "$main" rev-parse --abbrev-ref HEAD)" = main ]; then
  dirty="$(git -C "$main" status --porcelain --untracked-files=no | sed -E 's/^.{3}//' | sort)"
  overlap="$(comm -12 <(printf '%s\n' "$dirty") <(printf '%s\n' "$files" | sort))"
  if [ -n "$overlap" ]; then
    echo "ship: NOT updating the main checkout: it has uncommitted edits to files this push changed (leave them; update it yourself later):" >&2
    printf '  %s\n' $overlap >&2
  elif git -C "$main" pull -q --ff-only origin main; then
    [ "$(git -C "$main" rev-parse HEAD)" = "$(git -C "$main" rev-parse origin/main)" ] && echo "ship: main checkout is on $sha, in sync with origin/main"
  else
    echo "ship: the main checkout could not fast-forward; look at it" >&2
  fi
else
  echo "ship: the main checkout is on another branch, not updated" >&2
fi

finished=1
if [ "$keep" = 0 ]; then
  cd "$main"
  case "$here" in "$main"/.claude/worktrees/*) tools/worktree.sh --done "${here##*/}" ;; esac
fi

#!/usr/bin/env bash
# Watches a PR from the moment tools/ship.sh opens it (so also when ship itself ends FAILED or is killed) and appends to ship's log: `ship: RED #n <check> <head-sha>` (a check
# failed; once per red check, it keeps watching), `ship: GREEN #n` (every check passed; once per green), `ship: READY #n <sha>` (below), `ship: MERGED #n <sha>`, `ship: CLOSED #n (unmerged)`
# or `ship: WATCH ENDED #n (still open)` after the cap. `ship: CONFLICT #n` (GitHub says the PR cannot merge into main; once per conflict, UNKNOWN is never reported) is followed at once by
# tools/pr-conflict-fix.sh, which rebases the stacked-parent case and logs `ship: CONFLICT FIXED #n (stacked parent #m)`; a cleared conflict re-arms GREEN. No AI, only gh.
#   tools/ship-watch.sh <n> <log> <pidfile> [<owner/repo>, default: the cwd's origin, fixed at start]      SHIP_WATCH_FIX=<script> the fixer (default: next to this file)   SHIP_WATCH_POLL=<s> between looks (default 60)   SHIP_WATCH_CAP=<s> give up after (default 172800 = 48 h)   SHIP_WATCH_DRAFT_OK=1 READY also for a draft (the AI fixer's PR)
# `ship: COMMENT #n <owner|bot|other> <comment|review-<state>|line> <url>` (27 Oct 2026): once per new comment or review by the owner, a review bot or anyone else, never a session's own; the ids already told live in <pidfile>.comments,
# so a restart or a second ship repeats none. Every read is REST with the last ETag (tools/pr-rest-lib.sh), free while nothing changed. Guard: tests/test_pr_comments.py.
# `ship: READY #n <sha>` (30 Oct 2026): the owner's "ready" on this head: every check green, Claude ✅ approved on this head (its label "Claude: approved" or "Claude: approved · N small notes later", so no high or medium note of its is still open; low ones are fixed later, together (owner, 22 Dec 2026) (a later review's low note about unchanged code opens none; owner, 21 Dec 2026): fix or answer it, then resolve the thread; Gitar's "approved" in a repo without the reviewer yet), Codex "no findings" or "resolved" on this head where the PR has a "Codex: …" label (20 Dec 2026; a failed review says `ship: CODEX FAILED #n` and waits for the owner), no "Working on PR comments" label, no unanswered
# owner or other comment, no conflict and GitHub's merge state clean (6 Nov 2026); once per head, re-armed when any of it drops. Only READY lets a session tell the owner a PR is ready.
# A draft that meets READY is marked ready here (13 Nov 2026, #3965): a --draft PR, or a search PR whose pair lifted ship's hold (tools/ship-search-hold.sh); a draft titled
# "DONT MERGE" is never flipped (`ship: HELD #n`). Ship opens a draft only for those (owner via sa, 13 Nov 2026: "as draft should start only if it needs a pair run").
# Started detached by tools/ship.sh when the PR opens (18 Oct 2026: #1321 sat red for hours because the watcher began only after REVIEW); a second ship of the same branch replaces the old watcher through the pid file (18 Oct 2026: the owner merges by hand and
# sessions only learned of it when told). Guard: tests/test_ship_watch.py, tests/test_pr_conflict_fix.py.
set -u
n="${1:?usage: ship-watch.sh <n> <log> <pidfile> [<owner/repo>]}"; log="${2:?}"; pidfile="${3:?}"
here="$(cd "$(dirname "$0")" && pwd)"; . "$here/pr-comments-lib.sh"; . "$here/pr-rest-lib.sh"
# The newest main's READY rule for PR $1 ("ready" or the reason it is held): origin/main's draft-ready.mjs and gh_retry.py copied to a temp folder (the script imports its neighbour).
main_hold() { local d; d="$(mktemp -d)" || return 1; git -C "$here" show origin/main:tools/draft-ready.mjs > "$d/draft-ready.mjs" && git -C "$here" show origin/main:tools/gh_retry.py > "$d/gh_retry.py" \
  && grep -q "'hold'" "$d/draft-ready.mjs" && GITHUB_REPOSITORY="$repo" node "$d/draft-ready.mjs" hold "$1"; local rc=$?; rm -rf "$d"; return $rc; }   # the grep: a main without `hold` would sweep instead
# Why (27 Oct 2026, web #177's watcher looked for 17 h after the merge): the repo is fixed when the watch starts; every look names it, so a worktree deleted after the merge changes nothing.
repo="${4:-$(pr_repo .)}"; start_dir="$PWD"
# Why (27 Oct 2026, owner's GraphQL limit ran out across ~8 sessions and every watcher went blind): a refused look waits twice as long each time, up to SHIP_WATCH_BACKOFF_MAX.
# Why (2 Nov 2026, owner: "let's check every 1 imnute"; PRs sat red for minutes): a look every 60 s, not 120; the ETag reads below made an unchanged look free, so the 27 Oct limit no longer sets the pace.
#   Each look reads REST with the last ETag (tools/pr-rest-lib.sh): an unchanged answer is free, so a look costs about one call.
poll="${SHIP_WATCH_POLL:-60}"; cap="${SHIP_WATCH_CAP:-172800}"; backoff_max="${SHIP_WATCH_BACKOFF_MAX:-900}"; backoff=0
gitar_head=""; gitar_done=""; gitar_t0=0   # the head the Gitar-stale timer runs for, the head already reported, and when the timer began
old="$(cat "$pidfile" 2>/dev/null || true)"
echo $$ > "$pidfile"   # before the kill: the old watcher's exit trap then sees a newer pid and leaves the file alone
[ -z "$old" ] || [ "$old" = "$$" ] || kill "$old" 2>/dev/null || true   # one watcher per branch
trap '[ "$(cat "$pidfile" 2>/dev/null)" != "$$" ] || rm -f "$pidfile"' EXIT
# Why (30 Oct 2026, owner: "Sessions are not watching their PR to be ready. Their PRs are broken but they take no action"): the session that shipped the PR is told by this
#   watcher itself, not by a wait it must remember to re-arm: a Codex session through its thread (tools/codex-pr-events.py), a Claude Code session through cmux's
#   agent message (tools/claude-pr-events.py: red, conflict, comment, ready, merged, closed). Without an owning session those notifiers exit 0; the log stays the channel.
# Why (7 Nov 2026, #3421): the independent coordinator notifier can fail even without an owning cmux session; keep its retry/result separate from worker delivery.
notify_worker() {
  if [ -n "${CODEX_THREAD_ID:-${CODEX_SESSION_ID:-}}" ]; then python3 "$here/codex-pr-events.py" "$log"
  else python3 "$here/claude-pr-events.py" "$log"; fi
}
notify_coordinator() {
  # Why (7 Nov 2026, owner, #3415): the worker received CONFLICT but stopped with its repair unpushed; the coordinator must hear it independently.
  python3 "$here/pr-coordinator-events.py" "$log"
}
notify_session() {
  local result=0
  notify_worker || result=1
  notify_coordinator || result=1
  return "$result"
}
say() { echo "ship: $*" >> "$log"; notify_session; }
finish_terminal() {
  # Why (#2558; #3421, 7 Nov 2026): retry only each failed recipient locally and label its pending delivery accurately; never poll GitHub after merge or close.
  local attempt worker=1 coordinator=1
  for attempt in 1 2; do
    [ "$worker" = 0 ] || { notify_worker && worker=0; }
    [ "$coordinator" = 0 ] || { notify_coordinator && coordinator=0; }
    [ "$worker$coordinator" = 00 ] && return 0
    [ "$attempt" = 2 ] || sleep 1
  done
  [ "$worker" = 0 ] || echo "ship: $([ -n "${CODEX_THREAD_ID:-${CODEX_SESSION_ID:-}}" ] && echo CODEX || echo CLAUDE) DELIVERY PENDING #$n (PR $1; events remain in the log)" >> "$log"
  [ "$coordinator" = 0 ] || echo "ship: COORDINATOR DELIVERY PENDING #$n (PR $1; events remain in the log)" >> "$log"
  return 1
}

[ -n "$repo" ] || { say "WATCH ENDED #$n (no GitHub repository)"; exit 0; }
fixer="${SHIP_WATCH_FIX:-$here/pr-conflict-fix.sh}"
seen="$pidfile.comments"; touch "$seen" 2>/dev/null
# Why (#PR comments, owner 27 Oct 2026): the cursor is a file of told ids, not a timestamp, so an edited or late comment is never lost and a restart never repeats one.
# Why (27 Oct 2026, owner: "Start a fixer"): a watcher that starts on an existing PR has an empty cursor (#2241: 3 gitar-bot comments fixed hours earlier were announced again);
#   an item already answered (a session reply or a later commit, pc_unanswered) is marked told WITHOUT a COMMENT line; unanswered old ones are still told once.
#   Only items created before this watcher started may be silenced (gitar-bot on #2258): a comment that arrives while it runs and meets an unrelated push before the next look is still told.
started="${SHIP_WATCH_STARTED:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}"
report_comments() {  # <view json>; sets $waiting: the owner's and others' items still unanswered (a bot's are judged by Gitar's verdict label)
  local lines rows open id who kind url t last summary
  lines="$(pr_get "repos/$repo/pulls/$n/comments?per_page=100")" || lines=""
  rows="$(pc_items "$1" "${lines:-null}")"
  last="$(pc_last_authored "$1")"
  open="$(pc_unanswered "$last" <<<"$rows" | cut -f1)"
  waiting="$(pc_unanswered "$last" <<<"$rows" | awk -F'\t' '$2 == "owner" || $2 == "other"' | grep -c . || true)"
  while IFS=$'\t' read -r id who kind url t; do
    [ -n "$id" ] && [ "$who" != self ] || continue   # a PR with no comments still feeds the loop one empty row
    grep -qxF "$id" "$seen" 2>/dev/null && continue
    echo "$id" >> "$seen"
    if [[ "$t" > "$started" ]] || grep -qxF "$id" <<<"$open"; then
      summary=""
      if [ "$who" = bot ] && [ "$kind" = comment ]; then summary="$(pc_gitar_summary "$1" "$id")"; fi
      # Why (#2618, 30 Oct 2026): Gitar deletes and re-posts an unchanged verdict after a push; compare only with the last summary actually reported for this PR.
      if [ -n "$summary" ] && [ "$(cat "$seen.gitar-$n" 2>/dev/null)" = "$summary" ]; then continue; fi
      say "COMMENT #$n $who $kind $url"
      [ -z "$summary" ] || printf '%s\n' "$summary" > "$seen.gitar-$n"
    fi
  done <<<"$rows"
}
waited=0; red=""; green=""; conflict=""; ready=""; waiting=0; held=""; flipfail=""; claude_on=false; cv_at=""; codex_failed=""
while :; do
  view="$(pr_view "$repo" "$n" full)" || view=""
  state="$(jq -r '.state // empty' <<<"$view" 2>/dev/null)"
  if [ -n "$state" ]; then
    head="$(jq -r '.headRefOid // empty' <<<"$view")"
    # Publish before any notification, including comments and retrying a previously undelivered RED.
    printf '%s %s\n' "$n" "$head" > "$log.head.$$" && mv -f "$log.head.$$" "$log.head"
  fi
  case "$state" in
    MERGED) say "MERGED #$n $(jq -r '.mergeCommit.oid // empty' <<<"$view" | cut -c1-7)"; finish_terminal MERGED; exit 0 ;;
    CLOSED) say "CLOSED #$n (unmerged)"; finish_terminal CLOSED; exit 0 ;;
  esac
  if [ -n "$state" ]; then
    case "$(jq -r '.mergeable // empty' <<<"$view" 2>/dev/null)" in   # UNKNOWN (GitHub is still working it out) keeps the last known state
      CONFLICTING) if [ -z "$conflict" ]; then conflict=1; say "CONFLICT #$n"; (cd "$start_dir" && bash "$fixer" "$n" "$log") >/dev/null 2>&1 || true; fi ;;
      MERGEABLE) [ -z "$conflict" ] || { conflict=""; green=""; } ;;
    esac
    # Why (24 Dec 2026, owner, asked via coordinator 27: "New pull requests open as a draft and turn into normal ones only when everything is green and Claude has approved. So whatever isn't a draft is
    #   ready for you to merge" → "Yes, all three (Recommended)"): a PR this watcher saw READY goes back to draft when a new head comes (a push not made through ship) or a conflict appears; the next READY flips it again.
    if [ "$(jq -r '.isDraft // false' <<<"$view" 2>/dev/null)" != true ] && [ -n "$ready" ] && { [ -n "$conflict" ] || [ "$head" != "$ready" ]; } && [ "${SHIP_WATCH_DRAFT_OK:-}" != 1 ]; then
      if gh pr ready "$n" -R "$repo" --undo >/dev/null 2>&1; then say "DRAFT AGAIN #$n ${head:0:7} ($([ -n "$conflict" ] && echo 'a conflict' || echo 'a new head'): no longer ready to merge)"; fi
      ready=""
    fi
    report_comments "$view"
    # Why (18 Oct 2026, #1476; 30 Oct 2026, #2618): checks use this PR snapshot's head and RED names it; old rollups and manual runs must not decide it.
    #   GREEN also needs the required "All checks passed" green on it: a status pr-verdict.yml writes since 26 Oct 2026 (before: a check-run of pr-gate.yml with that name).
    checks="$(pr_checks "$repo" "$head")" || checks=""
    now="$(jq -r '[.[]? | select(.bucket == "fail") | .name] | first // empty' <<<"${checks:-[]}" 2>/dev/null)" || now=""
    # Why (13 Nov 2026, owner, asked via AskUserQuestion: "Close it, retire asks (Recommended)"; replaces the 11 Nov "one Gitar review comment per head" ask and the 13 Nov shared ask queue): this watcher never asks Gitar.
    #   Gitar reviews a PR when it opens, not a push to an open PR, and every ask drew a "wait about N minutes" lock. A head that is green, has no Gitar run and has waited SHIP_WATCH_GITAR_AFTER s (default 600, the
    #   skill's "~10 min") gets ONE `ship: GITAR STALE` line pointing at ~/.claude/skills/reopen-pr-fresh/reopen-fresh.sh: the fix is a fresh PR, which Gitar reviews on its own. Guard: tests/tooling/ci/test_ship_watch_gitar_stale.py.
    #   The check is named "Gitar" (live on #3723, 11 Nov 2026); matched like the label matches the app slug: case-insensitive "gitar" in the name; an empty read (rate limit, 5xx) keeps the timer running and never reports, since it cannot show that Gitar has no check.
    gitar_wait="${SHIP_WATCH_GITAR_AFTER:-600}"
    if [ -n "$checks" ] && jq -e 'any(.[]?; (.name // "") | test("gitar"; "i"))' <<<"$checks" >/dev/null 2>&1; then gitar_head=""
    else
      [ "$gitar_head" = "$head" ] || { gitar_head="$head"; gitar_t0=$SECONDS; }
      if [ -n "$checks" ] && [ -n "$green" ] && [ $((SECONDS - gitar_t0)) -ge "$gitar_wait" ] && [ "$gitar_done" != "$head" ]; then
        # Why (13 Nov 2026, gl4, #4073): a plain verdict from the label script's peek means Gitar's own run on THIS head produced it; a merge of main is a new head that reads "· not re-reviewed" and has no Gitar run, so it is stale.
        #   Exact names, not a glob. An empty or failed peek reports stale. Read once per head.
        gitar_done="$head"
        kept="$(GITHUB_REPOSITORY="$repo" ${SHIP_WATCH_GITAR_PEEK:-node "$here/gitar-label.mjs" peek} "$n" 2>/dev/null | head -n 1)"
        case "$kept" in
          "Gitar: approved"|"Gitar: approved with suggestions"|"Gitar: changes requested") say "GITAR KEPT #$n ${head:0:7} ($kept: Gitar already ran on this head)";;
          *) say "GITAR STALE #$n ${head:0:7} (no Gitar review of this head; reopen fresh: ~/.claude/skills/reopen-pr-fresh/reopen-fresh.sh $repo $n)";;
        esac
      fi
    fi
    key="${now:+$head:$now}"
    [ "$key" = "$red" ] || { [ -z "$now" ] || say "RED #$n $now $head"; red="$key"; }   # once per red check; green again re-arms it
    if jq -e 'length > 0 and all(.[]; .bucket == "pass" or .bucket == "skipping") and any(.[]; .name == "All checks passed")' <<<"${checks:-[]}" >/dev/null 2>&1; then
      [ -n "$green" ] || say "GREEN #$n"; green=1   # once per green; a push brings new pending checks, which re-arms it
    else green=""; fi
    # Why (30 Oct 2026, owner via d3: "my PRs are not fully approved by Gitar"): d3 told the owner ready on GREEN while Gitar read "approved with suggestions".
    # Why (#2618, 30 Oct 2026): an intentionally held draft is never ready for the owner's merge.
    #   Why (4 Nov 2026, owner: "follow the local ship.sh approach"; fixer driver, plan 2026-11-04-ci-agent-until-green.md 4/6): SHIP_WATCH_DRAFT_OK=1 drops ONLY this condition, for the AI fixer's PR, which stays a draft until the owner marks it ready; every other part of READY is unchanged.
    #   Why (6 Nov 2026, owner: "red" on web #459, Gitar approved): a push and a body edit left a cancelled run beside the green one; this watcher read the newest row per check name (green) while GitHub's merge state read BLOCKED, so READY was told for a PR the owner could not merge. READY also needs GitHub's own verdict: mergeable_state "clean" (or "has_hooks"; a draft reads "draft" and counts only with SHIP_WATCH_DRAFT_OK=1). "unknown" (still computing) holds READY for one look without re-arming it. Normal states cannot hold it forever: "unstable" is a failing non-required check, which already blocks GREEN; "behind" cannot happen (strict_required_status_checks_policy is off in the ruleset); no review is required.
    mstate="$(jq -r '.mergeState // "unknown"' <<<"$view" 2>/dev/null)"
    draft="$(jq -r '.isDraft // false' <<<"$view" 2>/dev/null)"
    # Why (13 Nov 2026, cr 2a; owner: "We should replace Gitar" / "With Claude Code review"; coordinator: READY needs the Claude ✅ only): a PR that carries a "Claude: …" label (every jobadabra PR while CLAUDE_REVIEW_ENABLED is "true", from pr-labels; off since 14 Nov 2026, see below) is READY on
    #   "Claude: approved" AND the newest review of ours reads Approve for THIS head's sha (a stale label never makes it READY: owner, 14 Nov 2026, #4115 had "Gitar: approved" and a Claude "Request changes" on one head); a PR of a repo without the reviewer yet (web, lab, benchmarks until cr PR 3) keeps the Gitar rule.
    #   TODO(AI): drop the Gitar branch when cr PR 3 and 2b land (13 Nov 2026).
    # Why (14 Nov 2026, owner: "I think we can disable Claude for now"; coordinator mac-95: a leftover "Claude: not reviewed" label blocked every new PR): the Claude rule below applies only while the repository variable
    #   CLAUDE_REVIEW_ENABLED is "true" (tools/claude-label.mjs enabled(); a missing variable is a 404 and means off); off, every PR is READY by Gitar's label alone, whatever Claude labels it still carries.
    #   A read that fails for another reason keeps the last answer, so a blip never turns a Claude-reviewed repository into a Gitar-only one; the read is repeated at most every SHIP_WATCH_VAR_EVERY seconds (a deleted variable is a 404 with no ETag, charged every time: rb, 14 Nov 2026), and a flip is seen at the next read.
    #   A deleted variable (404) is off at once (Gitar on #4162); only an outage or a rate limit keeps the last answer.
    #   Why (14 Nov 2026, rb, mac-95: gh-rest-report.sh, 214 spent calls an hour from this line): a missing variable answers 404 with no ETag, and a 404 is charged to the 5,000-an-hour token every look; read it at most every
    #   SHIP_WATCH_VAR_EVERY seconds (default 600) and keep the answer between reads, so a flip is still noticed within ten minutes, never once per start (a watcher lives up to 48 h).
    cvp="repos/$repo/actions/variables/CLAUDE_REVIEW_ENABLED"
    if [ -z "$cv_at" ] || [ $((SECONDS - cv_at)) -ge "${SHIP_WATCH_VAR_EVERY:-600}" ]; then
      cv_at=$SECONDS; cv="$(pr_get "$cvp")"; cvrc=$?
      if [ "$cvrc" = 0 ] && [ -n "$cv" ]; then [ "$(jq -r '.value // empty' <<<"$cv" 2>/dev/null)" = true ] && claude_on=true || claude_on=false
      elif [ "$(pr_last_status "$cvp")" = 404 ]; then claude_on=false; fi
    fi
    # Why (15 Dec 2026, owner: "Label shows open notes"; 22 Dec 2026: low notes do not hold a PR): "Claude: N notes to fix" (once "approved · N notes open") is not READY, "approved · N small notes later" is (the label is matched whole below), and a resolved thread starts no workflow on GitHub; only jobadabra has a tick, so a green PR that
    #   shows open notes is recounted here, one read a look, and the next look reads the new label.
    if [ "$claude_on" = true ] && [ -n "$green" ] && jq -e 'any(.labels[]?; test("^Claude: ([0-9]+ notes? to fix|approved · [0-9]+ notes? open)$"))' <<<"$view" >/dev/null 2>&1; then
      GITHUB_REPOSITORY="$repo" CLAUDE_REVIEW_ENABLED=true ${SHIP_WATCH_CLAUDE_LABEL:-node "$here/claude-label.mjs"} "$n" >/dev/null 2>&1 || true
    fi
    approved='(.labels // []) as $l | (.headRefOid // "") as $head | (if ($on and ($l | any(startswith("Claude: ")))) then (($l | any(test("^Claude: approved( · [0-9]+ small notes? later)?$"))) and ([.reviews[]? | select(((.author.login // "") | sub("\\[bot\\]$"; "") | IN("jobadabra-review", "github-actions")) and (.body | test("<!-- claude-review sha=[0-9a-f]{40}")))] | sort_by(.submittedAt) | last | ((.body | test("claude-review sha=" + $head)) and (.body | test("^\\*\\*Claude review: ✅ Approve\\*\\*"))))) else (($l | index("Gitar: approved")) and ($l | index("Gitar: reviewing") | not) and ($l | index("Gitar: not started") | not)) end) and ($l | index("Working on PR comments") | not)'
    # Why (20 Dec 2026, owner: "all the PRs should have no findings from Claude or Codex. Everything should be fixed for the PR to be considered ready"; 21 Dec 2026, "Don't hold": except a late low note): a PR that carries a "Codex: …" label (tools/codex-label.mjs)
    #   is READY only on "Codex: no findings" or "Codex: resolved", and only when Codex's own state comment says the same of THIS head: the label can lag a push or a second review. The comment is parsed as
    #   tools/codex-label.mjs stateOf does. A failed review holds it too, said once per failure: the owner decides.
    # Why (21 Dec 2026, tools/review-carry.mjs): the workflow's own marker comments count too: a clean review carried to this head, and a review whose only open notes are late low ones.
    codex_said="$(jq -r '(.headRefOid // "") as $head | def from($who): ((.author.login // "") | sub("\\[bot\\]$"; "")) == $who;
        ([.comments[]? | select(from("github-actions")) | .body // ""]) as $ours
      | ([.comments[]? | select(from("chatgpt-codex-connector")) | .body // "" | select(contains("<!-- codex-review-state:"))] | last // "")
      | (try (capture("<!-- codex-review-state:v1 (?<state>.+?) -->").state | fromjson | .code_review) catch null) // {}
      | . as $r | (.commit_sha != $head and ($ours | any(contains("<!-- codex-carried: \($head) from=\($r.commit_sha) -->")))) as $carried
      | ($ours | any(contains("<!-- codex-later: \($r.commit_sha) -->"))) as $later
      | if .commit_sha != $head and ($carried | not) then "" elif .status == "failed" then "failed" elif .status == "completed" and ($later or (.has_unresolved_findings != true and (.has_any_findings == false or (.has_any_findings == true and .has_unresolved_findings == false)))) then "clear" elif .status == "completed" and .has_unresolved_findings == true then "open" else "" end' <<<"$view" 2>/dev/null)" || codex_said=""
    # Why (24 Dec 2026, owner, 22 Dec: "until 27 Dec 2026 READY needs only green checks and Claude", Codex's limit is used up; coordinator 27, after web #854 stayed a draft on "CODEX FAILED"):
    #   until CODEX_OUT_UNTIL only a finished Codex review with open findings holds a PR; failed, not reviewed, not re-reviewed and reviewing do not. After it, the full rule above again.
    #   The clock is SHIP_WATCH_NOW when set (tests), else the UTC time; ISO times in UTC compare as text. Guard: tests/tooling/ci/test_ship_watch_ready_clean.py.
    codex_out=false; [ "${SHIP_WATCH_NOW:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}" \< "${CODEX_OUT_UNTIL:-2026-12-26T22:00:00Z}" ] && codex_out=true   # clock: relative to a fixed end date the owner set
    codex='(.labels // []) as $l | ($l | map(select(startswith("Codex: ")))) as $c | $c == [] or ($out and ($c | index("Codex: findings") | not) and $said != "open") or ($said == "clear" and ($c == ["Codex: no findings"] or $c == ["Codex: resolved"]))'
    if [ "$codex_said" != failed ] || [ "$codex_out" = true ]; then codex_failed=""   # until CODEX_OUT_UNTIL a failed review holds nothing, so nothing to tell
    elif [ -n "$green" ] && [ "$codex_failed" != "$head" ]; then
      codex_failed="$head"; say "CODEX FAILED #$n ${head:0:7} (Codex did not finish its review of this head, perhaps its limit is used up; the PR is held: tell the owner, the owner decides)"
    fi
    ok=""; if [ -n "$green" ] && [ -z "$conflict" ] && [ "${waiting:-0}" = 0 ] && jq -e --arg said "$codex_said" --argjson out "$codex_out" "$codex" <<<"$view" >/dev/null 2>&1 \
      && jq -e --argjson on "$claude_on" "(.mergeState == \"clean\" or .mergeState == \"has_hooks\" or (.isDraft == true and .mergeState == \"draft\")) and $approved" <<<"$view" >/dev/null 2>&1; then ok=1; fi
    # Why (24 Dec 2026, coordinator 27, after #5409 and phone #10 stayed drafts: "the watcher asks the newest main for the verdict, not its own old copy, so a rule change reaches running watchers"):
    #   a watcher lives up to 48 h on the copy it started with. When its own rule holds a green, conflict-free PR, it asks origin/main's tools/draft-ready.mjs (`hold`), at most every
    #   SHIP_WATCH_MAIN_EVERY seconds (default 300; about 4 reads); "ready" there is READY here. So a rule main relaxed reaches every running watcher; a stricter one only new watchers.
    if [ -z "$ok" ] && [ -n "$green" ] && [ -z "$conflict" ] && [ "${waiting:-0}" = 0 ] && [ "$mstate" != unknown ] && { [ -z "${main_at:-}" ] || [ $((SECONDS - main_at)) -ge "${SHIP_WATCH_MAIN_EVERY:-300}" ]; }; then
      main_at=$SECONDS; [ "$(${SHIP_WATCH_MAIN_HOLD:-main_hold} "$n" 2>/dev/null | tail -n 1)" = ready ] && ok=1   # SHIP_WATCH_MAIN_HOLD: a test's stand-in, given the PR number last
    fi
    if [ -n "$ok" ]; then
      if [ "$draft" != true ] || [ "${SHIP_WATCH_DRAFT_OK:-}" = 1 ]; then   # already ready (or the AI fixer's draft, which the owner marks ready himself)
        [ "$ready" = "$head" ] || say "READY #$n ${head:0:7}"; ready="$head"
      elif grep -q 'DONT MERGE' <<<"$(jq -r '.title // empty' <<<"$view")"; then   # a hold a person or ship set: never flipped here
        [ "$held" = "$head" ] || say "HELD #$n ${head:0:7} (every check green and Gitar Approved, but its title says DONT MERGE: it stays a draft)"; held="$head"
      elif gh pr ready "$n" -R "$repo" >/dev/null 2>&1; then
        [ "$ready" = "$head" ] || say "READY #$n ${head:0:7}"; ready="$head"
      else
        [ "$flipfail" = "$head" ] || say "READY FLIP FAILED #$n ${head:0:7} (it stays a draft: gh pr ready $n)"; flipfail="$head"
      fi
    elif [ -n "$checks" ] && [ "$mstate" != unknown ]; then ready=""; fi   # a failed check read clears GREEN for one look, never READY: no second READY for the same head
  fi
  notify_session   # retry a failed delivery even if the PR state has not changed
  [ "$waited" -lt "$cap" ] || { say "WATCH ENDED #$n (still open)"; exit 0; }
  if [ -n "$view" ]; then backoff=0; else backoff=$(( backoff ? backoff * 2 : (poll > 0 ? poll : 1) * 2 )); [ "$backoff" -le "$backoff_max" ] || backoff="$backoff_max"; fi
  pause=$(( backoff ? backoff : poll )); sleep "$pause"; waited=$((waited + pause + 1))
done

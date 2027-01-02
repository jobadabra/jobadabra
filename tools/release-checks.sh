#!/usr/bin/env bash
# The release checks every platform's beta approval shares (e2e.yml promote for Mac/Linux, e2e-windows.yml approve-windows): the unit suites are green on the
# commit, and (soak on) the Notion schema is additive over the current stable. Each platform's own end-to-end suites are checked by its own job.
#   tools/release-checks.sh <tag> <commit sha>      exit 1, with the reason on stdout, when the build must not be offered
#   tools/release-checks.sh --known-red <tag> <sha>  desktop.yml's "Main's CI" job: refuses only a red that has already FINISHED; never waits
#   tools/release-checks.sh --after-ci <tag> <sha>   only the rest (the soak's schema check): the Release jobs, after reading that job's result
set -euo pipefail
mode=all; case "${1:-}" in --known-red|--after-ci) mode=${1#--}; shift;; esac
tag=${1:?usage: tools/release-checks.sh [--known-red|--after-ci] <tag> <sha>}; ref=${2:?usage: tools/release-checks.sh [--known-red|--after-ci] <tag> <sha>}
. "$(dirname "${BASH_SOURCE[0]}")/repos.sh"
repo=${GITHUB_REPOSITORY:-$JOBADABRA_PUBLIC_REPO}
# Why (3 Nov 2026, owner: "Both (Recommended)"; beta 41639241372's Windows release died on GitHub's "504 Gateway Timeout"): every gh call goes through
# tools/gh_retry.py, the one helper pr-labels.mjs uses too: a GitHub 500/502/503/504 gets one more try after ~10 s; anything else, or a second failure, still fails here.
gh() { python3 "$(dirname "${BASH_SOURCE[0]}")/gh_retry.py" "$@"; }

# Why (3 Jan 2027, owner: "I want as a target to have around 15m from beta start to release"): the beta's start waits for nothing. Each merge cancels main's running build.yml,
# so the wait moved to the newer run again and again (run 53334916320: over 27 minutes). It reads what has finished: main's newest verdict, and the checks of the commit's own PR.
if [ "$mode" = known-red ]; then
  # a failed read is never "no red found": it stops the beta
  unread() { echo "$tag stays a pre-release: $1 could not be read. Start the beta again."; exit 1; }
  runs=$(gh run list -R "$repo" --workflow build.yml --branch main --status completed -L 30 --json conclusion,databaseId,headSha) || unread "main's runs"
  read -r verdict sha <<<"$(printf '%s' "$runs" | python3 "$(dirname "${BASH_SOURCE[0]}")/e2e_gate.py" latest-verdict "$repo")"
  case "$verdict" in red|green|none) ;; *) unread "main's verdict" ;; esac
  red_main() { echo "$tag stays a pre-release: main is red (build.yml on ${sha:0:7}). If this commit fixes it: tools/beta-release.sh --force \"<why>\"."; exit 1; }
  if [ "$verdict" = red ] && [ "$sha" = "$ref" ]; then red_main; fi
  # main's own green run of this very commit is newer evidence than its PR's checks
  if [ "$verdict" != green ] || [ "$sha" != "$ref" ]; then
    head=$(gh api "repos/$repo/commits/$ref/pulls" --jq '[.[] | select(.merged_at != null)][0].head.sha // ""') || unread "the commit's PR"
    state=""; [ -z "$head" ] || state=$(gh api "repos/$repo/commits/$head/status" --jq '[.statuses[] | select(.context == "All checks passed")][0].state // ""') || unread "the PR's checks"
    case "$state" in failure|error) echo "$tag stays a pre-release: the PR of ${ref:0:7} was merged with red checks."; exit 1;; esac
    # Why (3 Jan 2027, owner: "yes" to loosening it): a red on an OLDER commit is passed over when this commit's own PR was green, so the fix of a red main ships without --force.
    if [ "$verdict" = red ]; then
      order=$(gh api "repos/$repo/compare/$sha...$ref" --jq .status) || unread "the order of the two commits"
      [ "$order" = ahead ] && [ "$state" = success ] || red_main
      echo "main's finished red is on the older ${sha:0:7} and this commit's PR was green."
    fi
  fi
  echo "No finished red (main's newest verdict: $verdict ${sha:0:7}): the beta goes on."
  exit 0
fi

# The wait below is for beta-approve.yml (no mode): the beta's own Release jobs run --after-ci.
if [ "$mode" != after-ci ]; then
  # A beta cut right after a push to main meets main's own build.yml still running on the same commit (beta 17, 24 Oct 2026: "build.yml on b5c13d0: none", the run was 35 min in):
  # wait for it, bounded, and decide on its result; only red, cancelled (see below) or a run still going after the wait stop the release.
  wait_max=${RELEASE_CI_WAIT:-3600}; poll=${RELEASE_CI_POLL:-30}; waited=0; said=-60; seen=""; shown=""
  # Why (19 Dec 2026, owner, via coordinator 27: "can we show here in the logs the url of the job we're waiting?"): each awaited run's address once (and in the step summary),
  # and every waiting line names the jobs still running in it (at most 3, then "+N more").
  show_runs() {
    local id
    for id in $1; do
      case " $shown " in *" $id "*) continue;; esac
      shown="$shown $id"
      echo "Waiting for build.yml on ${ref:0:7}: https://github.com/$repo/actions/runs/$id"
      if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "Waiting for main's [build.yml run $id](https://github.com/$repo/actions/runs/$id) on \`${ref:0:7}\`." >> "$GITHUB_STEP_SUMMARY"; fi
    done
  }
  running_jobs() {
    local id names=""
    for id in $(printf '%s\n' $1 | sort -u); do names="$names$(gh run view "$id" -R "$repo" --json jobs --jq '.jobs[] | select(.status != "completed") | .name' 2>/dev/null || true)"$'\n'; done
    printf '%s' "$names" | awk 'NF && !seen[$0]++ {n++; if (n <= 3) list = list (n > 1 ? ", " : "") $0} END {if (n) printf "; still running: %s%s", list, (n > 3 ? " +" (n - 3) " more" : "")}'
  }
  while :; do
    # One read per poll: the count of open runs and their ids come from the same response, so a run that ends between two reads cannot be counted open and then lost (Gitar on #2896).
    ids=$(gh run list -R "$repo" --workflow build.yml --commit "$ref" --json databaseId,status --jq '[.[] | select(.status != "completed") | .databaseId | tostring] | join(" ")' 2>/dev/null) || ids=""
    [ -n "$ids" ] || break
    seen="$seen $ids"; show_runs "$ids"
    if [ "$waited" -ge "$wait_max" ]; then echo "build.yml on ${ref:0:7} is still running after ${waited} s: not waiting any longer."; break; fi
    if [ $((waited - said)) -ge 60 ]; then echo "build.yml on ${ref:0:7} is still running; waiting (${waited} s of ${wait_max} s)$(running_jobs "$ids")"; said=$waited; fi
    sleep "$poll"; waited=$((waited + poll))
  done
  # Why (1 Nov 2026, a8; beta 9 "build.yml on c0d23bb: none", mac-07): a run seen open is read by its id until it is completed, bounded by the same wait; the completed list only finds runs and never gives
  # the verdict of one we waited for, because it lags a few seconds behind a run that just ended (beta 9: empty 4 s after a green run).
  seen=$(echo $seen | tr ' ' '\n' | sort -u | tr '\n' ' ')
  if [ -n "${seen// /}" ]; then
    while :; do
      verdict=$(python3 "$(dirname "${BASH_SOURCE[0]}")/e2e_gate.py" run-verdict "$repo" $seen)
      [ "$verdict" = pending ] || break
      if [ "$waited" -ge "$wait_max" ]; then echo "build.yml on ${ref:0:7} is still running after ${waited} s: not waiting any longer."; verdict=none; break; fi
      if [ $((waited - said)) -ge 60 ]; then echo "build.yml on ${ref:0:7} is still running; waiting (${waited} s of ${wait_max} s)$(running_jobs "$seen")"; said=$waited; fi
      sleep "$poll"; waited=$((waited + poll))
    done
  else
    verdict=$(gh run list -R "$repo" --workflow build.yml --commit "$ref" --status completed --json conclusion,databaseId | python3 "$(dirname "${BASH_SOURCE[0]}")/e2e_gate.py" ci "$repo")
  fi
  # A push to main cancels the older commit's build.yml run (15 Oct 2026): the newest commit's run decides, so a cancelled run is green when a NEWER commit of main passed.
  # Why (28 Oct 2026, owner): a cancelled beta must wait for the newer main build that decides for it.
  while [ "$verdict" = superseded ]; do
    newer=$(python3 "$(dirname "${BASH_SOURCE[0]}")/e2e_gate.py" newer-green "$repo" "$ref" || true)
    if [ -n "$newer" ]; then verdict=green; echo "build.yml on ${ref:0:7} was replaced by a newer push; ${newer:0:7} (newer, on main) is green"; break; fi
    newer=$(python3 "$(dirname "${BASH_SOURCE[0]}")/e2e_gate.py" newer-running "$repo" "$ref" || true)
    # Why (28 Oct 2026, owner): only absence of both newer green and pending builds is a final red verdict.
    if [ -z "$newer" ]; then verdict=red; break; fi
    # Why (28 Oct 2026, owner): own and replacement builds share one bounded wait, even across repeated pushes.
    if [ "$waited" -ge "$wait_max" ]; then echo "build.yml on newer commit ${newer:0:7} is still running after ${waited} s: not waiting any longer."; verdict=red; break; fi
    if [ $((waited - said)) -ge 60 ]; then echo "waiting for the newer commit ${newer:0:7}'s build.yml (${waited} s of ${wait_max} s)"; said=$waited; fi
    sleep "$poll"; waited=$((waited + poll))
  done
  echo "build.yml on ${ref:0:7}: $verdict"
  if [ "$verdict" != green ]; then echo "$tag stays a pre-release: build.yml is not green on its commit."; exit 1; fi
fi

# The schema is additive over the current stable, so "Back to stable" cannot split anybody's data.
if [ "${JOBADABRA_SOAK:-}" = on ]; then
  stable=$(gh release list -R "$repo" -L 20 --json tagName,isPrerelease,isDraft -q '[.[] | select(.isDraft | not) | select(.isPrerelease | not)][0].tagName')
  if [ -z "$stable" ] || [ "$stable" = "$tag" ]; then echo "No older stable to compare the schema with."; exit 0; fi
  tmp=$(mktemp -d)
  gh api "repos/$repo/contents/config/notion_schema.json?ref=$stable" -q .content | base64 -d > "$tmp/stable-schema.json"
  gh api "repos/$repo/contents/config/notion_schema.json?ref=$tag" -q .content | base64 -d > "$tmp/candidate-schema.json"
  status=0
  echo "Schema $tag vs stable $stable:"
  python3 "$(dirname "${BASH_SOURCE[0]}")/check_schema_additive.py" "$tmp/stable-schema.json" "$tmp/candidate-schema.json" || status=$?
  if [ "$status" != 0 ]; then echo "$tag is not offered to beta testers: it changes the Notion schema in a way the older app cannot undo."; exit 1; fi
fi

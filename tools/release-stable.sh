#!/usr/bin/env bash
# Promote a desktop build to the stable release: friends' apps offer it as an update ("Update to …" in the menu),
# and the website's download links serve it. Every push to main only makes a pre-release.
#   tools/release-stable.sh                 # by hand: starts "Release · Promote to stable" for the latest beta (below)
#   tools/release-stable.sh desktop-v0.5.3  # in GitHub (that workflow, the release run, beta-approve): this tag
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/repos.sh"
repo=$JOBADABRA_PUBLIC_REPO
# Why (2 Nov 2026, owner: "are we going to move the promotion to stable on a workflow? … It can be in this workflow … we just promote the latest beta"): 0.8.86 was promoted
# from a Mac, where the Telegram secrets do not exist, so its stable alert never went out and no run showed the promotion. Started by hand outside GitHub, this starts
# "Release · Promote to stable" (canary-promote.yml, promote_latest_beta), which runs this same script with the secrets; DRY_RUN=1 still only prints, here.
if [ -z "${GITHUB_ACTIONS:-}" ] && [ "${DRY_RUN:-0}" != 1 ]; then
  if [ -n "${1:-}" ]; then
    echo "By hand, the promotion runs in GitHub and takes the latest beta: run tools/release-stable.sh with no tag. Another tag goes through the hot path:
gh workflow run canary-promote.yml -R $repo --ref main -f force_tag=$1 -f force_reason='<why>'" >&2
    exit 1
  fi
  gh workflow run canary-promote.yml -R "$repo" --ref main -f promote_latest_beta=true -f dry_run=false
  echo "Started \"Release · Promote to stable\" for the latest beta: ${GITHUB_SERVER_URL:-https://github.com}/$repo/actions/workflows/canary-promote.yml"
  exit 0
fi
tag=${1:-$(python3 "$(dirname "${BASH_SOURCE[0]}")/e2e_gate.py" latest-beta "$repo")}   # no tag: the latest beta, the one the workflow promotes
[ -n "$tag" ] || { echo "No pre-release newer than stable is approved on both Mac and Windows: nothing to promote." >&2; exit 1; }

# The Windows installer must be THIS build's own. When the windows job fails, desktop.yml's mac-only fallback
# uploads the previous release's generic Jobadabra-/Job-Pilotto-windows-x64.exe, so the release looks promotable while its
# Windows app is an older version (30 Sep 2026: alpha.131-133 shipped that way). A generic name alone proves
# nothing; the versioned installer beside it, the same bytes, does.
version=${tag#desktop-v}
assets=$(gh release view "$tag" -R "$repo" --json assets -q '.assets[] | "\(.name)\t\(.size)"')
# Why (8 Nov 2026, sp): a pipe into a reader that exits early (awk exit, grep -q, head) makes the writer die of SIGPIPE, and pipefail turns that into 141 (it reddened
# test_a_release_alert_that_fails_does_not_undo_the_promotion on #3621 with the code unchanged). A here-string has no writer process to kill.
size_of() { awk -F'\t' -v want="$1" '$1 == want {print $2; exit}' <<<"$assets"; }
# Jobadabra-* are the names since 25 Oct 2026; a build before that (a rollback to 0.8.27) has only the Job-Pilotto-* ones, which is then the brand compared.
brand=Job-Pilotto; [ -z "$(size_of "Jobadabra-${version}-x64.exe")" ] || brand=Jobadabra
generic=$(size_of "${brand}-windows-x64.exe")
own=$(size_of "${brand}-${version}-x64.exe")
[ -n "$generic" ] || { echo "$tag has no Windows installer yet: wait for its build to finish." >&2; exit 1; }
[ -n "$own" ] || { echo "$tag carries no installer of its own (${brand}-${version}-x64.exe): its Windows build
failed and the previous release's installer was carried over. Promote a build whose Windows job passed." >&2; exit 1; }
[ "$own" = "$generic" ] || { echo "$tag's Windows installer is not the one its build made: ${brand}-${version}-x64.exe
is ${own} bytes, ${brand}-windows-x64.exe is ${generic}. Promote a build whose Windows job passed." >&2; exit 1; }

# The end-to-end journey (.github/workflows/e2e.yml: a new user through the wizard and every page, on a real Mac) must be green for THIS build's commit: it is the one
# gate on a release, and it runs here, not on every push. No usable run for the commit (none, or older than two days): this script starts one on the tag and waits for
# it (about 15 minutes), then decides by its result. E2E_NO_START=1 (the daily canary auto-promote, which cannot start a run) never starts one and accepts the newest
# run on main instead. SKIP_E2E=1 promotes anyway (a hotfix while the journey itself is broken): say why in the release notes.
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# Why (21 Dec 2026, owner's hot path for betas): a hot beta ran no test on the built app. No switch below (SKIP_E2E, E2E_ALREADY_GREEN, E2E_NO_START, FRESH_E2E) makes it stable: the full gate
# on the same tag replaces its "Beta-approved: hot:" lines first (tools/beta-approve.sh). Notes that cannot be read stop here too.
hot=$(gh release view "$tag" -R "$repo" --json body -q .body | python3 "$here/e2e_gate.py" hot) || { echo "The release notes of $tag could not be read: not promoted." >&2; exit 1; }
if [ "$hot" != no ]; then
  echo "$tag is a hot beta: tested on main, not on the built app. It never becomes stable without the full gate. Promote a fully tested beta, or run the gate on this tag:
gh workflow run e2e.yml -R $repo --ref main -f gate_tag=$tag   (it starts the Windows gate too)" >&2
  exit 1
fi
# E2E_ALREADY_GREEN=1: the promote job of e2e.yml, which runs after every suite of the nightly run passed on this build's commit (that run is still in progress, so it
# cannot be looked up; it is its own proof). DRY_RUN=1 prints what would happen and changes nothing.
sha=$(gh api "repos/$repo/commits/$tag" -q .sha)
# Why (3 Jan 2027): a beta no longer waits for the unit tests (#5695), so "latest beta" by hand reads build.yml of this exact commit itself. The soak has its own check
# (tools/canary_promote.py); the hot path (SKIP_E2E=1) stays the owner's override.
if [ "${BY_HAND_LATEST:-0}" = 1 ]; then
  runs=$(gh run list -R "$repo" --workflow=build.yml --commit "$sha" --status completed --json conclusion,databaseId) || runs=''
  unit=$([ -n "$runs" ] && python3 "$here/e2e_gate.py" ci "$repo" <<<"$runs" || echo unread)
  again="Open its run (https://github.com/$repo/actions/workflows/build.yml?query=branch%3Amain), \"Re-run all jobs\", and promote again once it is green."
  case "$unit" in
    green) echo "Unit tests (build.yml): green on commit ${sha:0:7}." ;;
    red) echo "Not promoted: build.yml (the unit tests) is red on $tag's commit ${sha:0:7}." >&2; exit 1 ;;
    superseded) echo "Not promoted: build.yml was cancelled on $tag's commit ${sha:0:7}, so its unit tests never ran to the end. $again" >&2; exit 1 ;;
    none) echo "Not promoted: build.yml has no finished run on $tag's commit ${sha:0:7}. $again" >&2; exit 1 ;;
    *) echo "Not promoted: build.yml's result on commit ${sha:0:7} could not be read. Try again." >&2; exit 1 ;;
  esac
fi
# A manual promotion (the hot path) takes the beta's approval as the proof, for the SAME tag, version and build (owner, 12 Oct 2026: a beta approved on both platforms goes to stable as
# it is, with no fresh run; the canary and a staged rollout come with more installs). Both Beta-approved lines in the release notes must name this commit. FRESH_E2E=1 asks for a
# fresh end-to-end run as before; the daily auto-promote and the e2e promote job keep their own rules.
beta=none
if [ "${E2E_ALREADY_GREEN:-0}" != 1 ] && [ "${E2E_NO_START:-0}" != 1 ] && [ "${FRESH_E2E:-0}" != 1 ] && [ "${SKIP_E2E:-0}" != 1 ]; then
  beta=$(gh release view "$tag" -R "$repo" --json body -q .body | python3 "$here/e2e_gate.py" beta "$sha" || echo none)
fi
if [ "${E2E_ALREADY_GREEN:-0}" = 1 ]; then
  echo "End-to-end (Mac + Linux): green (the run that is promoting it)."
elif [ "$beta" = green ]; then
  echo "End-to-end: green, by the beta's approval of this exact build ($tag, commit ${sha:0:7}: Mac and Windows both approved it; no fresh run). FRESH_E2E=1 asks for one."
elif [ "${SKIP_E2E:-0}" != 1 ]; then
  mode=commit; branch=(); [ "${E2E_NO_START:-0}" = 1 ] && { mode=latest; branch=(--branch main); }
  gate() { gh run list -R "$repo" --workflow=e2e.yml ${branch[@]+"${branch[@]}"} --status completed -L 30 --json conclusion,headSha,createdAt,displayTitle | python3 "$here/e2e_gate.py" "$sha" "$mode" "$tag"; }
  verdict=$(gate)
  if { [ "$verdict" = none ] || [ "$verdict" = stale ]; } && [ "${E2E_NO_START:-0}" != 1 ]; then
    echo "No fresh end-to-end run for $tag's commit (${sha:0:7}): starting one on the tag and waiting for it (about 15 minutes)..."
    started=$(date -u +%s)
    gh workflow run e2e.yml -R "$repo" --ref "$tag"
    id=""
    for _ in $(seq 1 40); do
      id=$(gh run list -R "$repo" --workflow=e2e.yml --event workflow_dispatch --commit "$sha" -L 5 --json databaseId,createdAt \
        -q "[.[] | select((.createdAt | fromdateiso8601) >= $((started - 5)))][0].databaseId // empty")
      [ -n "$id" ] && break
      sleep "${E2E_POLL_SECONDS:-5}"
    done
    [ -n "$id" ] || { echo "The end-to-end run did not appear on GitHub: look at gh run list --workflow=e2e.yml -R $repo, then run this again." >&2; exit 1; }
    echo "Watching run $id: https://github.com/$repo/actions/runs/$id"
    gh run watch "$id" -R "$repo" --exit-status > /dev/null || true   # its result is read back below, by the same rule as any other run
    verdict=$(gate)
  fi
  case "$verdict" in
    green) echo "End-to-end (Mac + Linux): green." ;;
    none) echo "No finished end-to-end run for this build yet. Run it: gh workflow run e2e.yml -R $repo --ref $tag (about 15 minutes), then promote. SKIP_E2E=1 overrides." >&2; exit 1 ;;
    stale) echo "The last green end-to-end run is over two days old. Run it again: gh workflow run e2e.yml -R $repo. SKIP_E2E=1 overrides." >&2; exit 1 ;;
    red*) echo "The end-to-end journey is RED (${verdict#red }): a new user would not get through the app. Fix it, or SKIP_E2E=1 to promote anyway." >&2; exit 1 ;;
  esac
fi

if [ "${DRY_RUN:-0}" = 1 ]; then echo "Dry run: would make $tag stable (its Windows installer is its own, the end-to-end gate holds)."; exit 0; fi
was_beta=$(gh release view "$tag" -R "$repo" --json isPrerelease -q .isPrerelease 2>/dev/null || echo true)
gh release edit "$tag" -R "$repo" --prerelease=false --latest
echo "Stable: $tag (friends' apps offer it within 10 minutes, or at their next start)"
# Why (7 Nov 2026, code review of the weekly Store PR): a release's published_at is its BETA's publish time and promoting changes nothing the API shows, so "has been stable for a day" (owner: "only after it has run a day on the .exe")
# needs its own date: an annotated tag dated now, read by tools/msix-store-weekly.mjs. Only when this run made it stable; a failed tag never hides or undoes the promotion.
if [ "$was_beta" = true ]; then
  if sha=$(gh api "repos/$repo/commits/$tag" --jq .sha 2>/dev/null) && tagsha=$(gh api "repos/$repo/git/tags" -f tag="stable-promoted-${tag#desktop-v}" -f message="$tag promoted to stable" -f object="$sha" -f type=commit -f "tagger[name]=github-actions[bot]" -f "tagger[email]=41898282+github-actions[bot]@users.noreply.github.com" -f "tagger[date]=$(date -u +%Y-%m-%dT%H:%M:%SZ)" --jq .sha 2>/dev/null); then
    gh api "repos/$repo/git/refs" -f ref="refs/tags/stable-promoted-${tag#desktop-v}" -f sha="$tagsha" --silent 2>/dev/null || echo "(promotion date not recorded: tag exists or was refused)" >&2
  else echo "(promotion date not recorded)" >&2; fi
fi
# Why (1 Nov 2026, owner: "I'd like to receive on Telegram, CI Alerts, when a new version (beta or stable) is released"): one Telegram alert on EVERY way a release becomes stable (all of them end here),
# only when this run made it stable: a re-run on a tag that already is stable says nothing. A failed alert never hides or undoes the promotion.
if [ "$was_beta" = true ]; then GITHUB_REPOSITORY="$repo" node "$here/../desktop/e2e/release-alert.mjs" stable "$tag" || echo "(release alert not sent)" >&2; fi
# Why (3 Nov 2026, owner: "when we release a new beta/stable version which includes a feedback fix, we should automatically inform all the reporters"; stable only, his answer the same day):
# the reporters whose fix is in this release hear it from their own run (feedback-released.yml), started here and never waited for: a start that fails is one log line and one Telegram note, never
# a red promotion (mac-07: it must not fail, delay or block a release). Only when this run made it stable, like the alert above.
if [ "$was_beta" = true ]; then
  if ! out=$(gh workflow run feedback-released.yml -R "$repo" --ref main -f tag="$tag" 2>&1); then
    echo "(feedback reporters not told: ${out}. By hand: gh workflow run feedback-released.yml -R $repo --ref main -f tag=$tag)" >&2
    NOTICE_TITLE="Feedback reporters were not told" NOTICE_VERDICT="$tag is stable, but the run that tells the feedback reporters did not start" NOTICE_BULLETS="By hand: gh workflow run feedback-released.yml -R $repo --ref main -f tag=$tag" NOTICE_EVENT=feedback-not-told NOTICE_LEVEL=problem node "$here/../desktop/e2e/notify.mjs" || echo "(alert not sent)" >&2
  fi
fi
# The Chrome Web Store publish starts on EVERY way a release becomes stable (the daily canary, the release run, beta-approve with the soak off, the hot path): the switches above
# (SKIP_E2E, E2E_NO_START, ...) only skip the end-to-end gate, and only DRY_RUN stops before this point. A start that fails never undoes the promotion, but it is no longer one echoed line
# in a green run. Why (31 Oct 2026, owner: "We should have this always, even if we go on the hot path"): the job ends red (exit 4 below), with an annotation and one Telegram alert.
failed=(); by_hand=()
# Why (2 Nov 2026, owner on run 41484802919: "BUt where the publishing to Chrome web store, to microsoft store... is happening?"): each store is its own run, so the
# run's summary page links both (gh prints the run it created). A summary that cannot be written never fails a promotion.
summary() { if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "$1" >> "$GITHUB_STEP_SUMMARY" || true; fi; }
summary "### Store publishes of $tag"
start_store() {   # <store name> <workflow file> <what it does>
  local command="gh workflow run $2 -R $repo --ref main -f tag=$tag" out url
  if out=$(gh workflow run "$2" -R "$repo" --ref main -f tag="$tag" 2>&1); then
    [ -z "$out" ] || echo "$out"
    echo "$1: $3"
    url=$(printf '%s\n' "$out" | grep -oE 'https://[^ ]+/actions/runs/[0-9]+' | tail -1 || true)
    summary "- **$1** → ${url:-started (no link from gh: Actions → $2)}"
  else
    echo "$out" >&2
    failed+=("$1"); by_hand+=("$command")
    echo "::error title=$1 publish not started::$tag is stable, but its $1 publish did not start. Start it by hand: $command"
    summary "- **$1** → ❌ did not start: \`$command\`"
  fi
}
start_store "Chrome Web Store" extension-store-publish.yml "publishing its extension (Extension · Chrome Web Store publish; the store reviews it, then Chrome updates every copy)"
# The Microsoft Store is NOT started here: the pick sends it (msix-store-weekly.yml, after each acceptance and on Mondays and Thursdays, at most two in 7 days; owner, 24 Dec 2026: "publishing twice a week").
python3 "$here/sync_release_labels.py" || echo "(release labels not refreshed: run tools/sync_release_labels.py)"   # the list says STABLE / BETA / Build; best effort, never fails a promotion
if [ "${#failed[@]}" -gt 0 ]; then
  names=$(printf '%s, ' "${failed[@]}"); names=${names%, }
  bullets=""
  for command in "${by_hand[@]}"; do bullets+="By hand: $command"$'\n'; done
  # Why (5 Nov 2026, Gitar on #3298): a store publish that did not start is a failure: it goes out as release-failed at level problem, not as the stable announcement, which the owner may switch off or set to problems-only and would then never hear this.
  # The one alert path the other CI checks use (desktop/e2e/ci-alert.mjs, shaped by notify.mjs; CI_ALERTS_TELEGRAM_BOT_TOKEN and _CHAT_ID from the calling step); an alert that cannot go out never hides the failure.
  NOTICE_TITLE="Store publish did not start" NOTICE_VERDICT="$tag is stable, but the publish to the $names did not start" NOTICE_BULLETS="$bullets" NOTICE_RUN="${GITHUB_SERVER_URL:-https://github.com}/$repo/actions/runs/${GITHUB_RUN_ID:-0}" NOTICE_EVENT=release-failed NOTICE_LEVEL=problem node "$here/../desktop/e2e/notify.mjs" || echo "(alert not sent)" >&2
  echo "$tag is stable, but the $names publish did not start: this run ends red (exit 4) so it is seen. Start it by hand, as above." >&2
  exit 4
fi

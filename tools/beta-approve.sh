#!/usr/bin/env bash
# Mark a pre-release as approved for beta testers: it passed every end-to-end suite on its own commit (and the unit suites, where its caller waited for them).
# Only approved builds are offered to people who switched on "Beta" in the app (desktop/lib/updater.js looks for the marker line
# in the release notes). It does NOT make the build stable: that is canary-promote.yml (more end-to-end runs, no blocking finding, healthy beta use).
#   tools/beta-approve.sh desktop-v0.5.3             Mac (and Linux): unit suites + every Mac/Linux end-to-end suite (e2e.yml promote)
#   tools/beta-approve.sh --windows desktop-v0.5.3   Windows: unit suites + every Windows end-to-end suite (e2e-windows.yml approve-windows). Each platform
#   reads only its own line (desktop/lib/updater.js approvedFor; one release, one version, neither platform waits for the other; owner, 6 Oct 2026).
#   tools/beta-approve.sh --hot [--windows] desktop-v0.5.3   a hot beta (tools/beta-release.sh --hot): main's own tests are the proof, nothing ran on the built app. Its line starts
#   "Beta-approved: hot:", so the app offers it like any beta, and no road to stable accepts it (tools/e2e_gate.py HOT_LINE). The full gate on the same tag later replaces that line.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/repos.sh"
repo=$JOBADABRA_PUBLIC_REPO
windows='' hot=''
while :; do case "${1:-}" in --windows) windows=1; shift ;; --hot) hot=1; shift ;; *) break ;; esac; done
tag=${1:?usage: tools/beta-approve.sh [--hot] [--windows] <tag>}
marker='Beta-approved:'; [ -n "$windows" ] && marker='Beta-approved (Windows):'
body=$(gh release view "$tag" -R "$repo" --json body -q .body)
# Why (21 Dec 2026, owner: hot path): a hot line is no gate's verdict, so the full gate replaces it instead of reading "already approved".
if [ -z "$hot" ] && grep -qF -- "$marker hot:" <<<"$body"; then body=$(grep -vF -- "$marker hot:" <<<"$body" || true); fi
if grep -qF -- "$marker" <<<"$body"; then echo "$tag is already approved ($marker)."; exit 0; fi
sha=$(gh api "repos/$repo/commits/$tag" -q '.sha[0:7]')
# Only what ran: the unit suites are named where release-checks.sh waited for them (beta-approve.yml, UNIT_SUITES_GREEN=1); a release run no longer waits (#5695).
unit=''; [ "${UNIT_SUITES_GREEN:-0}" = 1 ] && unit='unit suites and '
line="$marker ${unit}every end-to-end suite passed on commit $sha ($(date -u +%Y-%m-%d))"
[ -n "$windows" ] && line="$marker ${unit}every Windows end-to-end suite passed on commit $sha ($(date -u +%Y-%m-%d))"
[ -n "$hot" ] && line="$marker hot: tested on main at $sha, not again on the built app ($(date -u +%Y-%m-%d))"
# Why (1 Nov 2026, owner: "Auto-retry in betas only"): a beta released past a step that passed on its retry lists it ("Passed on retry in this beta: <suite · step>, …"); desktop.yml writes the line to the file, empty when none retried.
retry=''; [ -n "${PASSED_ON_RETRY_FILE:-}" ] && [ -s "$PASSED_ON_RETRY_FILE" ] && retry=$(cat "$PASSED_ON_RETRY_FILE")
# Why (1 Nov 2026, owner: "Safety strict, rest tolerant"): the gate let a red through that is neither safety nor data ("Red on main, not safety or data: <suite · step>, …", tools/red-main-gate.sh); the notes carry it too.
red="${RED_ON_MAIN_NOTE:-}"
gh release edit "$tag" -R "$repo" --notes "$(printf '%s\n\n%s' "$body" "$line${retry:+$'\n'$retry}${red:+$'\n'$red}")"
echo "$tag: $line"
python3 "$(dirname "${BASH_SOURCE[0]}")/sync_release_labels.py" || echo "(release labels not refreshed: run tools/sync_release_labels.py)"

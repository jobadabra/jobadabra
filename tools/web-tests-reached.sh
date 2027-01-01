#!/usr/bin/env bash
# Runs the jobadabra-web tests that read a file this PR changes, in the joined tree web CI uses (this repo with web laid over it). Red only for a test THIS PR turns red.
#   tools/web-tests-reached.sh <base> <head>        WEB_DIR=<a jobadabra-web checkout> skips the clone; WEB_REPO_URL and CLONE_WAIT (seconds between tries, 5) are for the tests.
# Step "Web tests that read this PR's files" of .github/workflows/pr-gate.yml. Which tests: tools/web-tests-reached.mjs. Guard: desktop/test/tooling/ci/web-tests-reached-run.test.js.
# Why (13 Nov 2026, owner, asked via AskUserQuestion: "Add the check (Recommended)"): #3684 and #3939 each turned a web test red on every web PR after they merged; the red showed in web, a day later.
# Why (13 Nov 2026, coordinator, after Gitar's 4th finding on #3950; owner 6 Nov: web goes private at launch): a token-less clone of a private web fails, and a green "could not clone" would make this check catch nothing, unseen.
# So a clone that fails says why in the first words of the warning ("web tests NOT run: ... (private?)"). No token here: the job is never skipped, so it may hold no secret (tests/tooling/ci/test_workflow_ai_secret_jobs.py); giving the check a token is parked on the Work board.
# The four outcomes (coordinator, 13 Nov 2026, after Gitar's three findings on #3950):
#   - an outside failure (web cannot be cloned or laid over the tree, a package this job lacks) is a ::warning:: that starts "web tests NOT run: <reason>", never a red: the PR is not at fault and a GitHub outage must not hold every PR, but a no-op must never be silent;
#   - a test that needs a package this job does not install (playwright-core, a non-stdlib python module) is not run here, and the log says so (web's own CI runs it);
#     but a picked test that stops on a package the app lists (desktop/package.json) is run again after `npm ci` in that tree's desktop/, and only then does the job install anything.
#     Why (31 Dec 2026, coordinator): web's test that preparing never fills or sends checks code that lives here, and it was never run on the PR that could break it;
#   - a test red on the head and green on the base is this PR's break: red, with the test's own message;
#   - a test red on both is already red without this PR: a warning naming it (a broken web main must not hold every PR that touches a workflow).
set -uo pipefail
base="${1:?usage: web-tests-reached.sh <base> <head>}"; head="${2:?usage: web-tests-reached.sh <base> <head>}"
here="$(git rev-parse --show-toplevel)"
notrun() { echo "::warning::web tests NOT run: $1"; exit 0; }   # the one way a no-op is ended: green, but never silent
changed="$(git -C "$here" diff --name-only --no-renames "$base...$head")" || { echo "::error::could not read this PR's changed files (git diff $base...$head)"; exit 1; }
# Why (13 Nov 2026, coordinator): no clone and no work when the PR changes nothing. Whether a changed file is read by a web test only web's tests can say (97 of the last 120 merged PRs reach one; docs/map/index.md alone is read by 11 web tests, so "a .md is never read" is false),
# so the clone below is the question's price; a hand-kept list of "never read" paths would drift into the next escape.
[ -n "$changed" ] || { echo "this PR changes no file: no jobadabra-web test can read it"; exit 0; }
scratch="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/web-tests-reached.$$"
mkdir -p "$scratch"; trap 'git -C "$here" worktree remove --force "$scratch/head" 2>/dev/null; git -C "$here" worktree remove --force "$scratch/base" 2>/dev/null; rm -rf "$scratch"' EXIT
web="${WEB_DIR:-$scratch/web}"
if [ -z "${WEB_DIR:-}" ]; then
  for try in 1 2 3; do
    GIT_TERMINAL_PROMPT=0 git clone -q --depth 1 "${WEB_REPO_URL:-https://github.com/jobadabra/jobadabra-web.git}" "$web" 2>"$scratch/clone.err" && break
    if [ "$try" = 3 ]; then
      # GitHub answers a private repo without a token with a username prompt or "not found", not with "private": say that, it is the cause that matters
      if grep -Eqi 'could not read (username|password)|terminal prompts disabled|authentication failed|repository not found' "$scratch/clone.err"; then
        notrun "jobadabra-web refused a clone without a token (private?) and this job had none: a token path is parked on the Work board ($(tail -n 1 "$scratch/clone.err" | cut -c1-140))"
      fi
      notrun "could not clone jobadabra-web in 3 tries ($(tail -n 1 "$scratch/clone.err" | cut -c1-140))"
    fi
    sleep $((try * ${CLONE_WAIT:-5}))
  done
fi
picks="$(printf '%s\n' "$changed" | (cd "$here" && node tools/web-tests-reached.mjs --web "$web" --tree . 2>"$scratch/skipped"))" || { echo "::error::web-tests-reached.mjs failed: $(cat "$scratch/skipped")"; exit 1; }
[ ! -s "$scratch/skipped" ] || { echo "not run here (they need a package this job does not install; jobadabra-web's own CI runs them):"; sed 's/^/  /' "$scratch/skipped"; }
if [ -z "$picks" ]; then echo "no jobadabra-web test that this job can run reads a file this PR changes: nothing to run"; exit 0; fi
echo "jobadabra-web tests that read this PR's files ($(printf '%s\n' "$picks" | wc -l | tr -d ' ')):"; printf '  %s\n' $picks

# The joined tree of a commit: jobadabra at <ref> with web laid over it, and web itself at .private/, as .private/tools/tree.sh does in web CI (web's own-files tests look for `.private`).
join() {
  git -C "$here" worktree add -q --detach "$scratch/$1" "$2" || return 1
  "$web/tools/lay-private.sh" "$web" "$scratch/$1" || return 1
  (cd "$scratch/$1" && git ls-files -o --exclude-standard -z | xargs -0 -n 500 git add -N -- 2>/dev/null)   # tests that list files with `git ls-files` must see web's files too
  cp -R "$web" "$scratch/$1/.private"   # a real folder, as web CI checks it out: a symlink would be listed and followed differently
}
# Runs one test in a tree and prints its output; the status is the test's. Same environment as web's tests.yml.
run_one() {
  local tree="$1" test="$2" reporter=()
  [ -f "$web/tools/site-test-reporter.mjs" ] && reporter=("--test-reporter=$web/tools/site-test-reporter.mjs")
  (
    cd "$tree" || exit 1
    export SITE_REPO_DIR="$tree/.private" JOBADABRA_FOLLOW_APP=0 JOBADABRA_DISABLE=mail,notion,telegram,google_jobs
    case "$test" in
      *.py) python3 -m unittest discover -s tests -p "$(basename "$test")" 2>&1 ;;
      *) node --test ${reporter[@]+"${reporter[@]}"} "$test" 2>&1 ;;
    esac
  )
}
# Whether a test stopped on one of the app's own packages: 0 = its output names one (desktop/package.json), 1 = it does not, or there is no lockfile.
needs_app_package() {   # $1 = tree, $2 = the test's output
  [ -f "$1/desktop/package-lock.json" ] || return 1
  PACKAGES="$1/desktop/package.json" node -e '
    const {dependencies = {}, devDependencies = {}} = JSON.parse(require("fs").readFileSync(process.env.PACKAGES, "utf8"));
    const named = [...require("fs").readFileSync(0, "utf8").matchAll(/Cannot find (?:module|package) .([^ \x27"]+)./g)].map(hit => hit[1].split("/").slice(0, hit[1].startsWith("@") ? 2 : 1).join("/"));
    process.exit(named.some(name => name in dependencies || name in devDependencies) ? 0 : 1);' <<< "$2"
}
# The app's packages in a joined tree: 0 = installed just now; 1 = there already, or the install failed (said in a warning).
install_app() {   # $1 = tree
  [ -e "$1/desktop/node_modules" ] && return 1
  echo "installing the app's packages in the $(basename "$1") tree: a picked test needs them"
  (cd "$1/desktop" && npm ci --ignore-scripts --no-audit --no-fund > "$scratch/npm.log" 2>&1) || { echo "::warning::npm ci in desktop/ failed: $(tail -n 3 "$scratch/npm.log" | tr '\n' ' ' | cut -c1-200)"; rm -rf "$1/desktop/node_modules"; return 1; }
}
join head "$head" || notrun "could not lay jobadabra-web over the PR head (did web's layout change?)"
# A package the scan could not see (a computed import) still shows as a missing module: that is this job's gap, not the PR's break.
MISSING='Cannot find (module|package)|ERR_MODULE_NOT_FOUND|ModuleNotFoundError|No module named'
red=(); gaps=$(wc -l < "$scratch/skipped" | tr -d ' '); for test in $picks; do
  out="$(run_one "$scratch/head" "$test")" && continue
  if needs_app_package "$scratch/head" "$out" && install_app "$scratch/head"; then out="$(run_one "$scratch/head" "$test")" && continue; fi
  if grep -Eq "$MISSING" <<< "$out"; then echo "::warning::web test NOT run: $test needs a package this job does not install ($(grep -Em1 "$MISSING" <<< "$out" | cut -c1-160))"; gaps=$((gaps + 1)); continue; fi
  red+=("$test"); printf '\n::group::red on this PR: %s\n%s\n::endgroup::\n' "$test" "$out"
done
[ "${#red[@]}" = 0 ] && { echo "every jobadabra-web test that reads this PR's files passes$([ "$gaps" -gt 0 ] && echo " (web tests NOT run: $gaps, see above)")"; exit 0; }
# Red on the head: is it this PR's? Run the same tests on the base.
mine=()
if join base "$base"; then
  # The base gets the packages the head got. Why (1 Jan 2027, Gitar and Codex on #5569): when only the base's install failed, a test already red there was blamed on the PR.
  [ ! -e "$scratch/head/desktop/node_modules" ] || install_app "$scratch/base" || true
  for test in "${red[@]}"; do
    if out="$(run_one "$scratch/base" "$test")"; then mine+=("$test")
    elif grep -Eq "$MISSING" <<< "$out"; then echo "::warning::web tests NOT run: $test cannot be compared, the base lacks a package it needs, so whether it was red already is unknown"
    else echo "::warning::$test is red on the base too (jobadabra-web main with jobadabra main): not this PR's"; fi
  done
else
  echo "::warning::could not lay jobadabra-web over the base: cannot tell whether ${red[*]} was red already, so it counts as this PR's"; mine=("${red[@]}")
fi
[ "${#mine[@]}" = 0 ] && exit 0
echo "::error::this PR turns jobadabra-web test(s) red: ${mine[*]} (its own message is above; the fix is in this PR, or in jobadabra-web first when that test is out of date)"
exit 1

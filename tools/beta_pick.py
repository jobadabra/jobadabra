"""Picks the main commit a beta by hand is built from: the newest one whose CI · Tests run (build.yml) finished fully green.

    python3 tools/beta_pick.py <owner/repo> [--commit <sha>] [--hot]   ->  stdout "<sha> <commits behind main's head>"; stderr says what it skipped and why

Why (1 Nov 2026, owner: "beta should just promote the latest main CI commit that ran fully and it was green", "2-3-4 commits olds... or 5 commits olds"): main's CI proved that commit
(unit suites, worker, harness, integration, recorded pages, smoke, fill check), so the beta does not wait for main's queue (beta 41339598113 idled 24 min on three commits) or run those jobs again.
Why (1 Nov 2026, owner: "latest green one"): its workflow files used to have to match main's head, because GitHub refused a tag on a commit whose workflow files differ unless the token held the workflows
permission. desktop.yml's tag steps now use the CI App's token (Workflows: write), so only "is it green and on main" is asked here.
--hot (owner, 21 Dec 2026: "why not assuming the master commit tests as being the truth?"): the beta runs no test of its own, so the commit's own journeys (its "E2E after merge" run) must be green
too, not running, red or cancelled; a commit whose files reach no journey has no such run and may be picked. A commit also holds the ones before it, so none of their journeys may still be
running or waiting to start; a run counts for the commit it actually tested, which is main's head when it started, not the merge in its title (a red one is tools/red-main-gate.sh's to judge). Unreadable runs pick nothing.
"""
import re
import subprocess
import sys

RUNS = 30   # successful runs read; main merges often, so a green commit is rarely older than a few


def pick(green, usable, forced=None, untested=lambda sha: ''):
    """(sha, [(skipped sha, reason)]) from `green` (newest first); sha is '' when nothing qualifies. `forced` must itself be green and `usable`; `untested` says why a commit is not proven (hot)."""
    skipped = []
    for sha in green:
        if forced and not sha.startswith(forced):
            continue
        why = "it is not on main's history" if not usable(sha) else untested(sha)
        if why:
            skipped.append((sha, why))
            if forced:
                return '', skipped
            continue
        return sha, skipped
    return '', skipped


def _run(*args):
    return subprocess.run(args, capture_output=True, text=True)


def green_commits(repo):
    """The head shas of main's successful CI · Tests runs, newest first, each once (a run is only `success` when every one of its jobs passed or was skipped)."""
    out = _run('gh', 'api', f'repos/{repo}/actions/workflows/build.yml/runs?branch=main&status=success&per_page={RUNS}', '--jq', '.workflow_runs[].head_sha')
    seen = []
    for sha in out.stdout.split():
        if sha not in seen:
            seen.append(sha)
    return seen


AFTER_MERGE = re.compile(r'^E2E after merge · ([0-9a-f]{7,40}) · ')


def journey_problem(runs, sha, before=lambda other: False):
    """Why the journeys do not prove `sha`, or '' (all green, or none: its files reach no journey). `runs`: (merge it was started for, commit it tested, status, conclusion); `before` says whether a commit is an ancestor of `sha`."""
    for commit, tested, status, conclusion in runs:
        named, exact = sha.startswith(commit), tested == sha
        own = named or exact
        if status != 'completed' and (own or before(commit)):
            return f'the journeys of {"it" if own else "the earlier " + commit[:7]} (E2E after merge) are not finished'
        if named and not exact:   # a green run of a later commit may hold the fix for what is broken in this one
            return f'its journeys (E2E after merge) ran on the later {tested[:7]}, not on it'
        if own and conclusion != 'success':
            return f'its journeys (E2E after merge) ended {conclusion or "without a result"}'
    return ''


def journey_runs(repo):
    """(merge, tested commit, status, conclusion) of main's last 100 e2e.yml runs after a merge and of the 100 last main-steps.yml runs that start them, or None when GitHub cannot say."""
    found = []
    for workflow in ('e2e.yml', 'main-steps.yml'):
        out = _run('gh', 'api', f'repos/{repo}/actions/workflows/{workflow}/runs?branch=main&per_page=100',
                   '--jq', '.workflow_runs[] | [.head_sha, .status, .conclusion // "", .display_title] | @tsv')
        if out.returncode != 0:
            return None
        for line in out.stdout.splitlines():
            tested, status, conclusion, title = line.split('\t', 3)
            sha = tested
            if workflow == 'e2e.yml':   # started on main's head of that moment: only the title says which merge it tests
                match = AFTER_MERGE.match(title)
                if not match:
                    continue
                sha = match.group(1)
            found.append((sha, tested, status, conclusion))
    return found


def main(argv):
    """CLI: prints "<sha> <behind>" and exits 0, or says why nothing qualifies and exits 1."""
    repo = argv[0]
    forced = argv[argv.index('--commit') + 1] if '--commit' in argv else None
    hot = '--hot' in argv
    _run('git', 'fetch', '-q', 'origin', 'main')
    head = _run('git', 'rev-parse', 'origin/main').stdout.strip()
    on_main = lambda sha: _run('git', 'merge-base', '--is-ancestor', sha, head).returncode == 0
    green = green_commits(repo)
    runs = journey_runs(repo) if hot else []
    if runs is None:
        print("Main's journeys (e2e.yml) could not be read: unknown is not green, so nothing is picked.", file=sys.stderr)
        return 1
    sha, skipped = pick(green, on_main, forced, lambda one: journey_problem(runs, one, lambda other: _run('git', 'merge-base', '--is-ancestor', other, one).returncode == 0))
    for other, why in skipped:
        print(f'skipped {other[:7]}: {why}', file=sys.stderr)
    if not sha:
        print('No commit of main qualifies: ' + (f'{forced} is not a fully green CI · Tests commit of main' if forced else f'none of the last {len(green)} green CI · Tests runs is on main')
              + ('.' if hot else ". Name another green commit, or run tools/beta-release.sh without --commit." if forced else ". tools/beta-release.sh builds main's head instead; its Release waits for that commit's CI."), file=sys.stderr)
        return 1
    behind = int(_run('git', 'rev-list', '--count', f'{sha}..{head}').stdout.strip() or 0)
    print(f'{sha} {behind}')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))

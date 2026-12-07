"""Who a red stable-canary run blames: the stable build (a suite failed), our own harness (the plan job or a job's setup failed, no suite ran on the build), or nobody yet (every failed step only ran out of time)."""
import json
import re
import sys
from pathlib import Path

# Why (1 Nov 2026, a8; stable canary 41312012476, owner: "Fix the input, no retry"): three applyflows steps failed with "the fill did not finish within 257.365 s (last seen: null)",
# "... 176.41 s ..." and "the app never saw the earlier form closed after waiting 45027 ms": every note was a wait running out, none a wrong answer, and the issue said "promote the
# previous build". The cause was a form tab the extension never saw, not a broken build and not a slow runner, so a red made ONLY of waits running out is reported as "timeouts",
# whose text says to look again before any rollback. These are the shapes of a wait running out; desktop/e2e/lib/triage-match.mjs TIMEOUT_FAILURE is the wider list the UI loop
# uses (a subset here on purpose: a note this does not recognise stays a stable red).
TIMEOUT_NOTE = re.compile(r'did not (?:appear|finish|go quiet) within|never saw .{0,160}? after waiting \d+ ?ms|\(it hung\)|Timeout \d+\s?ms exceeded|budget ran out|still busy after')
FAILED = ('failure', 'timed_out', 'startup_failure')
# The step that runs a suite on the build, as both e2e workflows name it (e2e.yml "Run the <key> suite (the only try)", e2e-windows.yml "... suite on Windows ...").
# Why (8 Dec 2026, #4518): a job whose Chromium download timed out never reached this step, yet the canary blamed the stable build and asked for a rollback.
SUITE_STEP = re.compile(r'^Run the \S+ suite\b')
# e2e.yml's setup steps that never touch the stable build: a download or a runner package for the harness. A failure anywhere else before the suite
# (installing the app, the engine's packages from the tag's requirements) can be the build's, so it stays a stable red (Gitar on #4531).
# Guard: tests/tooling/release/test_canary_verdict.py checks each name is still a step of e2e.yml.
HARNESS_SETUP = (
    "Chromium for the suites that use a browser (the real extension, the extension's page code)",
    "Electron's zip from the cache (a GitHub 504 only hits a cold cache)",
    "Install the tests",
    "A virtual display and Electron's libraries (Linux only)",
    "Does the suite use a browser",
)


def suite_of(name):
    """A job name's suite key: 'applyflows-2of3' -> 'applyflows', 'windows-apply' -> 'apply'.
    Why (Gitar on #2874): a substring match let records of `apply` cover a crashed `applyflows-2of3` (same for quality/qualityai) and hide a real failure behind "re-look"."""
    return re.sub(r'-\d+of\d+$', '', re.sub(r'^windows-', '', str(name)))


def timeouts_only(bad, failures):
    """True when every failed job is a suite job with a recorded failure and every recorded failure note is a wait running out.
    `failures`: the run's suite-failures.json records ([{suite, step, message}]); `bad`: its failed jobs. No record for a failed job = a crash we cannot read: not timeouts."""
    if not failures or any(not TIMEOUT_NOTE.search(str(item.get('message', ''))) for item in failures):
        return False
    suites = {str(item.get('suite', '')) for item in failures if item.get('suite')}
    return bool(suites) and all(suite_of(job.get('name', '')) in suites for job in bad)


def never_ran(job):
    """True when a failed job's steps are known, its suite step did not run, and every failed step is a harness-only setup step (HARNESS_SETUP): the build was never tested."""
    steps = job.get('steps') or []
    suite = [step for step in steps if SUITE_STEP.match(str(step.get('name', '')))]
    failed = [str(step.get('name', '')) for step in steps if step.get('conclusion') in FAILED]
    return (bool(suite) and all(step.get('conclusion') in ('skipped', None) for step in suite)
            and bool(failed) and all(name in HARNESS_SETUP for name in failed))


def verdict(jobs, failures=None):
    """jobs = the e2e run's jobs ([{name, conclusion}]) -> 'green' | 'stable' | 'harness' | 'timeouts'.
    A failed `plan` job (main's harness unit tests, the suite list), or a suite job whose setup failed before its suite step (never_ran), never tested the stable tag:
    that is not the stable build failing. When another job's suite did fail, those jobs are left out and the rest decide.
    `timeouts`: the suites' own failure records are all waits running out (see TIMEOUT_NOTE); nobody knows yet whether the build is at fault."""
    bad = [j for j in jobs if j.get('conclusion') in FAILED]
    if not bad:
        return 'green'
    bad = [j for j in bad if j.get('name') != 'plan' and not never_ran(j)]
    if not bad:
        return 'harness'
    if timeouts_only(bad, failures):
        return 'timeouts'
    return 'stable'


def failures_in(folder):
    """Every suite-failures.json under a downloaded run's artifacts, as one list; a missing or unreadable file adds nothing."""
    found = []
    for path in sorted(Path(folder).rglob('suite-failures.json')):
        try:
            records = json.loads(path.read_text())
        except (OSError, ValueError):
            continue
        if isinstance(records, list):
            found.extend(item for item in records if isinstance(item, dict))
    return found


if __name__ == '__main__':
    # python3 tools/canary_verdict.py [--failures <folder of downloaded e2e-artifacts-*>] < jobs.json
    args = sys.argv[1:]
    where = args[args.index('--failures') + 1] if '--failures' in args else ''
    print(verdict(json.load(sys.stdin).get('jobs', []), failures_in(where) if where else None))

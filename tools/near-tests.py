#!/usr/bin/env python3
"""Run the near tests (tools/affected_near.py) before a PR push, and first on CI: one run at a time on this computer, two workers, a live line every few seconds, every failure
listed at the end.

Nearest first: the tests the change itself touched and the import-cycle check, then the tests that import a changed file, reach one through a helper or name one, then the rule
tests. At the time limit (waiting for another run not counted) it stops, names every file left to CI, and lets the push go. A test that times out runs once more alone; if it
times out again it is not decided and left to CI. CI runs everything it always did.

  python3 tools/near-tests.py [--base origin/main] [--budget 300]     exit 1: a test failed, or one of the change's own tests could not run here
                                                                     exit 0: no failure (some may be left to CI, named), or this tool could not start (said on screen)
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BEAT = 5           # seconds between live lines
FOLDERS = {'desktop': 'desktop', 'worker': 'app-core', 'integration': 'desktop'}
STAGE = {'desktop': ['scripts/stage.mjs', '--files-only'], 'worker': ['scripts/stage-shared.mjs']}
SLOW_FILE = 20     # seconds: a file that took longer last time starts after the quick ones
CYCLES = 'import cycles (tools/arch-check.py)'
# What a test that ran out of time prints (node:test, Playwright, the app probe's hang guard, Python), and what a real wrong answer prints: the second always counts as a failure.
TIMEOUT_RE = re.compile(r'test timed out after \d+ms|TimeoutError|TimeoutExpired|Timeout \d+ms exceeded|hung waiting for')
WRONG_RE = re.compile(r'AssertionError|ERR_ASSERTION')
ERROR_RE = re.compile(r'^\s*✖ |^(?:FAIL|ERROR): ')   # where a failing run's own output starts to say why
SHOWN = 25         # lines of a failure printed


def order(near, RULES, seconds):
    """(area, path relative to its folder) of every test, in the order they run: by how near it is (affected_near: changed, imports, through a helper, names it), slow ones of the
    same nearness after the quick ones; then the named rules in affected_near.RULES' order (most often red first), then the guards."""
    direct, named, guards = [], [], []
    for area, kinds in near.items():
        cut = len(FOLDERS.get(area, '')) + 1 if area in FOLDERS else 0
        rank = kinds.get('rank', {})
        for name in kinds['direct']:
            direct.append((rank.get(name, 1), seconds.get(label_of(area, name[cut:]), 0) > SLOW_FILE, len(direct), (area, name[cut:])))
        for name in kinds['rules']:
            if '/guards/' in name:
                guards.append((area, name[cut:]))
            else:
                named.append((RULES.index(name) if name in RULES else len(RULES), area, name[cut:]))
    return [item for *_, item in sorted(direct)] + [(area, name) for _, area, name in sorted(named)] + guards


def label_of(area, name):
    """The repo-relative path of one test (the check's own name for 'check'): what is shown, and the key of the durations file."""
    return f'{FOLDERS[area]}/{name}' if area in FOLDERS else name


def command(area, name, node, base):
    """(folder, argv) for one test file."""
    if area == 'check':
        return ROOT, [sys.executable, 'tools/arch-check.py', '--base', base]
    if area == 'python':
        return ROOT, [sys.executable, '-m', 'unittest', name[:-3].replace('/', '.')]
    if area == 'integration':   # as integration.yml starts each layer: the app's from desktop/, the browser's and the store's from desktop/e2e/
        layer = name.split('/')[1]
        flags = {'app': ['--import', './test/no-live-site.mjs'], 'store': ['--import', './test/stdout-to-stderr.mjs', '--test-timeout=180000']}.get(layer, [])
        folder, path = (ROOT / 'desktop', name) if layer == 'app' else (ROOT / 'desktop/e2e', f'../{name}')
        return folder, [node, *flags, '--test', f'--test-reporter={ROOT}/desktop/test/reporter-by-file.mjs', path]
    folder = ROOT / FOLDERS[area]
    flags = ['--test']
    if area == 'desktop':   # `npm test`'s own flags: every desktop run keeps the no-live-site import
        words = json.loads((folder / 'package.json').read_text())['scripts']['test'].split('&&')[-1].split()
        flags = [w for w in words[1:] if not w.strip('\'"').startswith('test/') and not w.startswith('--test-reporter')]
    return folder, [node, *flags, f'--test-reporter={ROOT}/desktop/test/reporter-by-file.mjs', name]


def excerpt(text):
    """The lines of a failed run that say why: from its first failure on, else its last ones."""
    lines = text.rstrip().split('\n')
    start = next((i for i, line in enumerate(lines) if ERROR_RE.match(line)), None)
    return '\n'.join(lines[-SHOWN:] if start is None else lines[start:start + SHOWN])


def stop(process):
    """Kill a test and everything it started (its own process group)."""
    if hasattr(os, 'killpg'):
        try:
            os.killpg(process.pid, 9)
        except (ProcessLookupError, PermissionError):   # already gone: macOS answers "not permitted" for a group that has only finished processes left
            process.kill()
    else:
        process.kill()
    process.wait()


def run(items, env, node, base, deadline, say, seconds):
    """(failing files, files left to CI, files that timed out twice) over order()'s list, one process per file, two at a time. Nothing starts or keeps running past `deadline`.
    A file that timed out runs once more, alone, after the others."""
    queue = [(label_of(area, name), area, name) for area, name in items]
    again, running, failed, left, undecided, total = [], {}, [], [], [], len(queue)
    beat = time.monotonic() + BEAT
    try:
        while (queue or again or running) and time.monotonic() < deadline:
            while queue and len(running) < 2 or again and not queue and not running:
                retry = not queue
                label, area, name = (again if retry else queue).pop(0)
                folder, argv = command(area, name, node, base)
                output = tempfile.TemporaryFile('w+', errors='replace')
                running[subprocess.Popen(argv, cwd=folder, env=env, stdout=output, stderr=subprocess.STDOUT, start_new_session=True)] = (label, area, name, output, time.monotonic(), retry)
            for process in [p for p in running if p.poll() is not None]:
                label, area, name, output, began, retry = running.pop(process)
                seconds[label] = round(time.monotonic() - began, 1)
                if process.returncode and not (area == 'python' and process.returncode == 5):   # 5: unittest ran no test
                    output.seek(0)
                    text = output.read()
                    timed_out = TIMEOUT_RE.search(text) and not WRONG_RE.search(text)
                    if timed_out and not retry:
                        say(f'{label} timed out: it runs once more, alone, after the others')
                        again.append((label, area, name))
                    elif timed_out:
                        undecided.append(label)
                        say(f'{label} timed out again: not decided, left to CI')
                    else:
                        failed.append(label)
                        say(f'✖ {label}\n{excerpt(text)}')
                output.close()
            if time.monotonic() > beat:
                now = ', '.join('%s %.0fs' % (v[0].rsplit('/', 1)[-1], time.monotonic() - v[4]) for v in running.values())
                say(f'{total - len(queue) - len(again) - len(running)} of {total} files done, {len(failed)} failed, running: {now}')
                beat += BEAT
            time.sleep(0.05)
    finally:
        for process, (label, *_, retry) in running.items():
            (undecided if retry else left).append(label)
            stop(process)
        undecided += [label for label, _, _ in again]   # timed out once and no time to ask again
        left += [label for label, _, _ in queue]
    return failed, left, undecided


def cannot_run(items, changed_tests):
    """The change's own tests this computer cannot run, with why. A skipped or half-installed test would otherwise read as passed or as a red of the change."""
    layers = {name.split('/')[1] for area, name in items if area == 'integration' and label_of(area, name) in changed_tests}
    if 'app' in layers and not (ROOT / 'desktop/node_modules/electron/path.txt').exists():
        return 'the app is not downloaded (run once: cd desktop && node node_modules/electron/install.js)'
    if layers - {'app'} and not (ROOT / 'desktop/e2e/node_modules/playwright').exists():
        return 'the browser tests have no packages here (desktop/e2e/node_modules)'
    return ''


def one_at_a_time(say):
    """A lock for this computer: two sessions' runs beside each other would both miss the budget. The file stays open (and locked) until this process ends."""
    handle = open(Path(tempfile.gettempdir()) / 'jobadabra-near-tests.lock', 'w')
    try:
        import fcntl
    except ImportError:   # Windows: no lock, nothing runs this beside another there
        return handle
    said = False
    while True:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            return handle
        except OSError:
            if not said:
                say('waiting: another near-tests run is on this computer')
                said = True
            time.sleep(1)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--base', default='origin/main')
    ap.add_argument('--budget', type=int, default=300, help='seconds of running after which what is left goes to CI')
    args = ap.parse_args(argv)
    started = time.monotonic()
    say = lambda words: print(f'near-tests: [{time.monotonic() - started:.0f}s] {words}', flush=True)
    try:
        changed = subprocess.run(['git', 'diff', '--name-only', f'{args.base}...HEAD'], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split()
        out = subprocess.run([sys.executable, str(ROOT / 'tools/affected-tests.py'), '--near', '--files', *changed], cwd=ROOT, capture_output=True, text=True, check=True).stdout
        near = json.loads(out) if changed else {}
        if os.environ.get('CI') and near.pop('integration', None) is not None:
            say('integration tests are not run here: the Integration workflow runs them on CI')
        sys.path.insert(0, str(ROOT / 'tools'))
        from affected_near import RULES
        from check import find_node
        record = Path(tempfile.gettempdir()) / 'jobadabra-near-seconds.json'   # how long each file took last time, only to start slow ones later
        try:
            seconds = json.loads(record.read_text())
        except (OSError, ValueError):
            seconds = {}
        ordered = order(near, RULES, seconds)
        if any(f.endswith(('.js', '.mjs', '.cjs')) and f.startswith(('desktop/', 'extension/', 'app-core/')) for f in changed):
            ordered.insert(0, ('check', CYCLES))   # Why (23 Dec 2026, #5329): an import cycle turned "pure checks" red after green near tests
        node = find_node()[0] if any(area in FOLDERS or area == 'integration' for area, _ in ordered) else None
        env = dict(os.environ, JOBADABRA_DISABLE='mail,notion,telegram,google_jobs')   # as tools/check.py runs a suite
        env.pop('E2E_HEADED', None)   # never a visible browser from a push
        # Why (23 Dec 2026): ship.sh's own settings reached the tests it ran; with SHIP_MODE=pr a test of ship.sh took the PR path and failed only here.
        env = {name: value for name, value in env.items() if not name.startswith('SHIP_')}
        waited = time.monotonic()
        held = one_at_a_time(say)
        waited = time.monotonic() - waited   # another run's time is not this one's budget
        for area in {'desktop' if area == 'integration' else area for area, _ in ordered} & set(STAGE):
            subprocess.run([node, *STAGE[area]], cwd=ROOT / FOLDERS[area], env=env, check=True, capture_output=True)
    except (OSError, ValueError, ImportError, RuntimeError, subprocess.CalledProcessError) as error:
        print(f'near-tests: not run ({error}); CI runs every test', flush=True)
        return 0
    if not ordered:
        print('near-tests: no test is near this change', flush=True)
        return 0
    missing = cannot_run(ordered, set(changed))
    if missing:
        print(f'near-tests: a test of what you changed cannot run: {missing}. Nothing was pushed.', file=sys.stderr, flush=True)
        return 1
    say(f'{len(ordered)} test files are near this change, nearest first; at {args.budget}s of running the rest is left to CI')
    # Why (23 Dec 2026): a test killed at the budget never removes its temp folder, and this computer's disk filled up. So each run has its own, removed whole at the end.
    scratch = tempfile.mkdtemp(prefix='nt-')
    try:
        failed, left, undecided = run(ordered, dict(env, TMPDIR=scratch, TEMP=scratch, TMP=scratch), node, args.base, started + waited + args.budget, say, seconds)
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
        try:
            record.write_text(json.dumps(seconds))
        except OSError:
            pass
    held.close()
    if left:
        print(f'near-tests: {len(left)} of {len(ordered)} files left to CI, not run here (limit {args.budget}s):\n  ' + '\n  '.join(left), flush=True)
    if undecided:
        print(f'near-tests: {len(undecided)} timed out, not decided, left to CI:\n  ' + '\n  '.join(undecided), flush=True)
    if failed:
        print(f'near-tests: {len(failed)} failed, fix before the push:\n  ' + '\n  '.join(failed), file=sys.stderr, flush=True)
        return 1
    print(f'near-tests: {len(ordered) - len(left) - len(undecided)} files passed in {time.monotonic() - started:.0f}s', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())

#!/usr/bin/env python3
"""Run the near tests (tools/affected_near.py) before a PR push, and first on CI: one run at a time on this computer, two workers, a live line every few seconds, every failure
listed at the end.

The order: the import-cycle check; then every rule and guard test, one batch per language, which always runs whole; then the tests the change itself touched; then the ones
that import a changed file, reach one through a helper or name one. At the time limit (waiting for another run not counted) it stops, names every file left to CI, and lets the
push go. A test over the test runner's own time limit runs once more alone; over it again, it is not decided and left to CI (any other
time-out is a failure). CI runs everything it always did.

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
HANG = 900         # seconds: the rule batch is never cut by the limit; past this something hangs and the push is stopped
SLOW_FILE = 20     # seconds: a file that took longer last time starts after the quick ones
CYCLES = 'import cycles (tools/arch-check.py)'
# Only the test runner's own time limit counts as "ran out of time" (load). A wait inside a test that never came true (a Playwright or app-probe time-out, a TimeoutError) or any
# thrown error is a real failure and stops the push.
TIMEOUT_RE = re.compile(r'test timed out after \d+ms')
WRONG_RE = re.compile(r'AssertionError|ERR_ASSERTION|TimeoutError|TimeoutExpired|Timeout \d+ms exceeded|hung waiting for|TypeError|ReferenceError|SyntaxError')
ERROR_RE = re.compile(r'^\s*✖ |^(?:FAIL|ERROR): ')   # where a failing run's own output starts to say why
SHOWN = 25         # lines of a failure printed


def order(near, seconds):
    """(rules, others): lists of (area, path relative to its folder). rules is every rule and guard test (one batch per area). others is the rest in the order they run: by how
    near each is (affected_near: changed, imports, through a helper, names it), slow ones of the same nearness after the quick ones."""
    rules, direct = [], []
    for area, kinds in near.items():
        cut = len(FOLDERS.get(area, '')) + 1 if area in FOLDERS else 0
        rank = kinds.get('rank', {})
        for name in kinds['direct']:
            direct.append((rank.get(name, 1), seconds.get(label_of(area, name[cut:]), 0) > SLOW_FILE, len(direct), (area, name[cut:])))
        rules += [(area, name[cut:]) for name in kinds['rules']]
    return rules, [item for *_, item in sorted(direct)]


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


def jobs(rules, others, node, base, cycles):
    """What to run, in order: dicts of {label, folder, argv, weight (workers it takes), files (a batch's own, else none), required (never cut by the limit)}."""
    out = []
    if cycles:
        folder, argv = command('check', CYCLES, node, base)
        out.append({'label': CYCLES, 'folder': folder, 'argv': argv, 'weight': 1, 'files': [], 'required': True, 'area': 'check', 'name': CYCLES})
    for area in sorted({area for area, _ in rules}, key=lambda area: area != 'python'):   # python is one process: it fits beside the cycle check
        names = [name for found, name in rules if found == area]
        folder, argv = command(area, names[0], node, base)
        if area == 'python':
            argv = argv[:-1] + [name[:-3].replace('/', '.') for name in names]
        else:
            argv = argv[:-1] + ['--test-concurrency=2'] + names
        out.append({'label': f'{len(names)} rule and guard tests ({area})', 'folder': folder, 'argv': argv, 'weight': 1 if area == 'python' else 2,
                    'files': [(area, name) for name in names], 'required': True, 'area': area, 'name': ''})
    for area, name in others:
        folder, argv = command(area, name, node, base)
        out.append({'label': label_of(area, name), 'folder': folder, 'argv': argv, 'weight': 1, 'files': [], 'required': False, 'area': area, 'name': name})
    return out


def failed_files(job, text):
    """Which files of a failed batch failed, as jobs' (area, name); the whole batch's list when its output does not say."""
    if job['area'] == 'python':
        modules = set(re.findall(r'^(?:FAIL|ERROR): \S+ \((\S+?)\)', text, re.M))
        found = [(a, n) for a, n in job['files'] if any(m.startswith(n[:-3].replace('/', '.') + '.') for m in modules)]
    else:
        said = {line.split()[1].replace('\\', '/') for line in text.split('\n') if line.startswith('FAILED  ') and len(line.split()) > 1}
        found = [(a, n) for a, n in job['files'] if n in said]
    return found or job['files']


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


def judge(job, text, retry, node, base, say):
    """What a job that did not pass means: (failed files, files not decided, jobs to run again alone). A time-out with no wrong answer is asked once more, then left to CI."""
    if TIMEOUT_RE.search(text) and not WRONG_RE.search(text):
        if retry:
            say(f'{job["label"]} timed out again: not decided, left to CI')
            return [], [job['label']], []
        say(f'{job["label"]}: timed out, it runs once more, alone, after the others')
        alone = failed_files(job, text) if job['files'] else [(job['area'], job['name'])]
        return [], [], [dict(one, required=job['required']) for one in jobs([], alone, node, base, False)]
    say(f'✖ {job["label"]}\n{excerpt(text)}')
    return [label_of(a, n) for a, n in failed_files(job, text)] if job['files'] else [job['label']], [], []


def run(queue, env, node, base, deadline, hang, say, seconds):
    """(failing files, files left to CI, files that timed out twice) over jobs()'s list, two workers. A job that is not required does not start or keep running past `deadline`;
    a required one only stops at `hang`. A file that timed out runs once more, alone, after the others."""
    queue, again, running, failed, left, undecided = list(queue), [], {}, [], [], []
    total, beat = len(queue), time.monotonic() + BEAT
    try:
        while queue or again or running:
            now = time.monotonic()
            if now >= hang:
                break
            if now >= deadline:
                left += [job['label'] for job in queue if not job['required']]
                queue = [job for job in queue if job['required']]
                undecided += [job['label'] for job in again]   # timed out once and no time to ask again
                again = []
                for process, (job, output, _, retry) in list(running.items()):
                    if not job['required']:
                        stop(process)
                        output.close()
                        (undecided if retry else left).append(job['label'])
                        del running[process]
            while True:
                used = sum(job['weight'] for job, *_ in running.values())
                if queue and used + queue[0]['weight'] <= 2:
                    job, retry = queue.pop(0), False
                elif not queue and again and not running:
                    job, retry = again.pop(0), True
                else:
                    break
                output = tempfile.TemporaryFile('w+', errors='replace')
                process = subprocess.Popen(job['argv'], cwd=job['folder'], env=env, stdout=output, stderr=subprocess.STDOUT, start_new_session=True)
                running[process] = (job, output, time.monotonic(), retry)
            for process in [p for p in running if p.poll() is not None]:
                job, output, began, retry = running.pop(process)
                seconds[job['label']] = round(time.monotonic() - began, 1)
                if process.returncode and not (job['area'] == 'python' and process.returncode == 5):   # 5: unittest ran no test
                    output.seek(0)
                    new_failed, new_undecided, new_again = judge(job, output.read(), retry, node, base, say)
                    failed += new_failed
                    undecided += new_undecided
                    again += new_again
                elif job['required']:
                    say(f'✔ {job["label"]} {seconds[job["label"]]:.0f}s')
                output.close()
            if time.monotonic() > beat:
                running_now = ', '.join('%s %.0fs' % (job['label'].rsplit('/', 1)[-1], time.monotonic() - began) for job, _, began, _ in running.values())
                say(f'{total - len(queue) - len(running)} of {total} done, {len(failed)} failed, running: {running_now}')
                beat += BEAT
            time.sleep(0.05)
    finally:
        for process, (job, output, _, retry) in running.items():
            (undecided if retry else failed if job['required'] else left).append(job['label'])
            stop(process)
        undecided += [job['label'] for job in again]
        failed += [job['label'] for job in queue if job['required']]   # past `hang` a rule test that never finished stops the push: it may be the broken one
        left += [job['label'] for job in queue if not job['required']]
    return failed, left, undecided


def not_installed():
    """{integration layer: what is missing to run it here}; empty when everything is installed. A test run without it would skip (read as passed) or fail (read as red)."""
    out = {}
    if not (ROOT / 'desktop/node_modules/electron/path.txt').exists():
        out['app'] = 'the app is not downloaded (run once: cd desktop && node node_modules/electron/install.js)'
    if not (ROOT / 'desktop/e2e/node_modules/playwright').exists():
        out['extension'] = out['store'] = 'the browser tests have no packages here (desktop/e2e/node_modules)'
    return out


def cannot_run(items, changed_tests, missing):
    """(why the push must stop, the items that can run, the labels left to CI). A test the change itself touched must run here; any other that cannot is left to CI, named."""
    runnable, left = [], []
    for area, name in items:
        why = missing.get(name.split('/')[1]) if area == 'integration' else None
        if why and label_of(area, name) in changed_tests:
            return why, [], []
        (left if why else runnable).append(label_of(area, name) if why else (area, name))
    return '', runnable, left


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
        from check import find_node
        record = Path(tempfile.gettempdir()) / 'jobadabra-near-seconds.json'   # how long each file took last time, only to start slow ones later
        try:
            seconds = json.loads(record.read_text())
        except (OSError, ValueError):
            seconds = {}
        rules, others = order(near, seconds)
        cycles = any(f.endswith(('.js', '.mjs', '.cjs')) and f.startswith(('desktop/', 'extension/', 'app-core/')) for f in changed)   # Why (23 Dec 2026, #5329): a cycle turned "pure checks" red
        ordered = rules + others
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
    if not ordered and not cycles:
        print('near-tests: no test is near this change', flush=True)
        return 0
    missing = not_installed()
    stopped, ordered, uninstalled = cannot_run(ordered, set(changed), missing)
    if stopped:
        print(f'near-tests: a test of what you changed cannot run: {stopped}. Nothing was pushed.', file=sys.stderr, flush=True)
        return 1
    others = [item for item in others if item in ordered]
    if uninstalled:
        print(f'near-tests: {len(uninstalled)} files left to CI, they cannot run here ({"; ".join(sorted(set(missing.values())))}):\n  ' + '\n  '.join(uninstalled), flush=True)
    say(f'waited {waited:.0f}s for another run; {len(rules)} rule and guard tests (all of them), then {len(others)} tests of the change, nearest first, until {args.budget}s of running')
    # Why (23 Dec 2026): a test killed at the budget never removes its temp folder, and this computer's disk filled up. So each run has its own, removed whole at the end.
    scratch = tempfile.mkdtemp(prefix='nt-')
    try:
        began = started + waited
        failed, left, undecided = run(jobs(rules, others, node, args.base, cycles), dict(env, TMPDIR=scratch, TEMP=scratch, TMP=scratch), node, args.base, began + args.budget, began + HANG, say, seconds)
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
        try:
            record.write_text(json.dumps(seconds))
        except OSError:
            pass
    held.close()
    say(f'ran {time.monotonic() - started - waited:.0f}s, waited {waited:.0f}s for another run')
    if left:
        print(f'near-tests: {len(left)} of {len(ordered)} files left to CI, not run here (limit {args.budget}s):\n  ' + '\n  '.join(left), flush=True)
    if undecided:
        print(f'near-tests: {len(undecided)} timed out, not decided, left to CI:\n  ' + '\n  '.join(undecided), flush=True)
    if failed:
        print(f'near-tests: {len(failed)} failed, fix before the push:\n  ' + '\n  '.join(failed), file=sys.stderr, flush=True)
        return 1
    print(f'near-tests: no failure; ran {time.monotonic() - started - waited:.0f}s, waited {waited:.0f}s for another run', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())

#!/usr/bin/env python3
"""Run the near tests (tools/affected_near.py) before a PR push, and first on CI: one run at a time on this computer in the order they came (tools/near_queue.py), two workers, a live line every few seconds, every failure
listed at the end.

The order: the import-cycle check; then every rule and guard test, one batch per language, which always runs whole; then the tests the change itself touched; then the ones
that import a changed file, reach one through a helper or name one. At the time limit (waiting for another run not counted) it stops, names every file left to CI, and lets the
push go. A test over the test runner's own time limit runs once more alone; over it again, it is not decided and left to CI (any other
time-out is a failure). CI runs everything it always did.

A second push of a branch runs the rule tests and, of the change's tests, only those near what differs from the last run (main's new files too) and those that did not pass then
(tools/near_record.py); the same commit on the same main needs no run. A failing test of the change that fails on main too is named and does not stop the push (tools/near_main.py).

  python3 tools/near-tests.py [--base origin/main] [--budget 300] [--wall 0]     exit 1: a test failed, or one of the change's own tests could not run here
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
sys.path.insert(0, str(ROOT / 'tools'))
import near_main    # noqa: E402  beside this file
import near_own     # noqa: E402
import near_queue   # noqa: E402
import near_record  # noqa: E402
BEAT = 5           # seconds between live lines
FOLDERS = {'desktop': 'desktop', 'worker': 'app-core', 'integration': 'desktop'}
STAGE = {'desktop': ['scripts/stage.mjs', '--files-only'], 'worker': ['scripts/stage-shared.mjs']}
HANG = 900         # seconds: the rule batch is never cut by the limit; past this something hangs and the push is stopped; only --wall cuts it sooner
SLOW_FILE = 20     # seconds: a file that took longer last time starts after the quick ones
# The change's own quick tests (changed, imports a changed file, names one) run before the rule batches; those reached only through a helper, and slow ones, after them.
# Why (24 Dec 2026, coordinator 27 after cp's #5373): on a loaded Mac the rule batches used ~270 of the 300 s before the change's tests started, and the picked extension-contract test never ran.
# The rule batches still run whole: never cut by the limit, only stopped past HANG.
FIRST = (0, 1, 3)   # affected_near CHANGED, IMPORTS, NAMES
# Four workers only while the Mac is quiet: at least this percent of the processor idle, measured (not the load number, which stood at 400 at 25% idle). Else two, as before.
QUIET_IDLE = 60
CYCLES = 'import cycles (tools/arch-check.py)'
# Only the test runner's own time limit counts as "ran out of time" (load). A wait inside a test that never came true (a Playwright or app-probe time-out, a TimeoutError) or any
# thrown error is a real failure and stops the push.
TIMEOUT_RE = re.compile(r'test timed out after \d+ms')
WRONG_RE = re.compile(r'AssertionError|ERR_ASSERTION|TimeoutError|TimeoutExpired|Timeout \d+ms exceeded|hung waiting for|TypeError|ReferenceError|SyntaxError')
ERROR_RE = re.compile(r'^\s*✖ |^(?:FAIL|ERROR): ')   # where a failing run's own output starts to say why
SHOWN = 25         # lines of a failure printed


def order(near, seconds):
    """(rules, others, first): `first`, the labels of others that run before the rule batches (first_of). (rules, others): lists of (area, path relative to its folder). rules is every rule and guard test (one batch per area). others is the rest in the order they run: by how
    near each is (affected_near: changed, imports, through a helper, names it), slow ones of the same nearness after the quick ones."""
    rules, direct = [], []
    for area, kinds in near.items():
        cut = len(FOLDERS.get(area, '')) + 1 if area in FOLDERS else 0
        rank = kinds.get('rank', {})
        for name in kinds['direct']:
            direct.append((rank.get(name, 1), seconds.get(label_of(area, name[cut:]), 0) > SLOW_FILE, len(direct), (area, name[cut:])))
        rules += [(area, name[cut:]) for name in kinds['rules']]
    return rules, [item for *_, item in sorted(direct)], {label_of(*item) for rank, slow, _, item in direct if rank in FIRST and not slow}


def label_of(area, name):
    """The repo-relative path of one test (the check's own name for 'check'): what is shown, and the key of the durations file."""
    return f'{FOLDERS[area]}/{name}' if area in FOLDERS else name


def command(area, name, node, base, root=None):
    """(folder, argv) for one test file, in this checkout or in `root`."""
    root = root or ROOT
    if area == 'check':
        return root, [sys.executable, 'tools/arch-check.py', '--base', base]
    if area == 'python':
        return root, [sys.executable, '-m', 'unittest', name[:-3].replace('/', '.')]
    if area == 'integration':   # as integration.yml starts each layer: the app's from desktop/, the browser's and the store's from desktop/e2e/
        layer = name.split('/')[1]
        flags = {'app': ['--import', './test/no-live-site.mjs'], 'store': ['--import', './test/stdout-to-stderr.mjs', '--test-timeout=180000']}.get(layer, [])
        folder, path = (root / 'desktop', name) if layer == 'app' else (root / 'desktop/e2e', f'../{name}')
        return folder, [node, *flags, '--test', f'--test-reporter={ROOT}/desktop/test/reporter-by-file.mjs', path]
    folder = root / FOLDERS[area]
    flags = ['--test']
    if area == 'desktop':   # `npm test`'s own flags: every desktop run keeps the no-live-site import
        words = json.loads((folder / 'package.json').read_text())['scripts']['test'].split('&&')[-1].split()
        flags = [w for w in words[1:] if not w.strip('\'"').startswith('test/') and not w.startswith('--test-reporter')]
    return folder, [node, *flags, f'--test-reporter={ROOT}/desktop/test/reporter-by-file.mjs', name]


def workers():
    """2, or 4 while at least QUIET_IDLE percent of the processor stood idle over 2 s (measured, near_queue.idle_share)."""
    return 4 if near_queue.idle_share() >= QUIET_IDLE else 2


def jobs(rules, others, node, base, cycles, first=frozenset(), width=2):
    """What to run, in order: dicts of {label, folder, argv, weight (workers it takes), files (a batch's own, else none), required (never cut by the limit)}.
    The cycle check, then the change's tests in `first` (labels), then the rule batches, then the rest of the change's tests. `width`: the workers (workers())."""
    lead, batches = [], []
    if cycles:
        folder, argv = command('check', CYCLES, node, base)
        lead.append({'label': CYCLES, 'folder': folder, 'argv': argv, 'weight': 1, 'files': [], 'required': True, 'area': 'check', 'name': CYCLES})
    for area in sorted({area for area, _ in rules}, key=lambda area: area != 'python'):   # python is one process: it fits beside the cycle check
        names = [name for found, name in rules if found == area]
        folder, argv = command(area, names[0], node, base)
        if area == 'python':
            argv = argv[:-1] + [name[:-3].replace('/', '.') for name in names]
        else:
            argv = argv[:-1] + [f'--test-concurrency={width}'] + names
        batches.append({'label': f'{len(names)} rule and guard tests ({area})', 'folder': folder, 'argv': argv, 'weight': 1 if area == 'python' else 2,
                        'files': [(area, name) for name in names], 'required': True, 'area': area, 'name': ''})

    def single(area, name):
        folder, argv = command(area, name, node, base)
        return {'label': label_of(area, name), 'folder': folder, 'argv': argv, 'weight': 1, 'files': [], 'required': False, 'area': area, 'name': name}
    early = [single(*item) for item in others if label_of(*item) in first]
    rest = [single(*item) for item in others if label_of(*item) not in first]
    return lead + early + batches + rest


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


def close(queue, again, running, over, failed, left, undecided):
    """Stops what still runs and files every job that did not finish. `over`: the CI job's own limit passed, so what has not run is not a failure (the Unit jobs run it)."""
    def unrun(job):
        return [label_of(a, n) for a, n in job['files']] or [job['label']]
    for process, (job, output, _, retry) in running.items():
        if retry:
            undecided.append(job['label'])
        elif job['required'] and over:
            undecided += unrun(job)   # still running at the limit: maybe hung, so named as not decided
        elif job['required']:
            failed.append(job['label'])
        else:
            left += unrun(job) if over else [job['label']]
        stop(process)
    undecided += [job['label'] for job in again]
    for job in queue:
        if job['required'] and not over:
            failed.append(job['label'])   # past `hang` a rule test that never finished stops the push: it may be the broken one
        else:
            left += unrun(job) if over else [job['label']]


def run(queue, env, node, base, deadline, hang, say, seconds, told, width=2, wall=float('inf')):
    """(failing files, files left to CI, files that timed out twice) over jobs()'s list, two workers. A job that is not required does not start or keep running past `deadline`;
    a required one only stops at `hang`. A file that timed out runs once more, alone, after the others. `told` gets the output of each failed single file, by label."""
    queue, again, running, failed, left, undecided = list(queue), [], {}, [], [], []
    hang = min(hang, wall)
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
                if queue and used + queue[0]['weight'] <= width:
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
                    text = output.read()
                    if not job['files']:
                        told[job['label']] = text
                    new_failed, new_undecided, new_again = judge(job, text, retry, node, base, say)
                    failed += new_failed
                    undecided += new_undecided
                    again += new_again
                elif job['required']:
                    say(f'✔ {job["label"]} {seconds[job["label"]]:.0f}s' + slowest(job, output, seconds))
                output.close()
            if time.monotonic() > beat:
                running_now = ', '.join('%s %.0fs' % (job['label'].rsplit('/', 1)[-1], time.monotonic() - began) for job, _, began, _ in running.values())
                say(f'{total - len(queue) - len(running)} of {total} done, {len(failed)} failed, running: {running_now}')
                beat += BEAT
            time.sleep(0.05)
    finally:
        close(queue, again, running, time.monotonic() >= wall, failed, left, undecided)
    return failed, left, undecided


FILE_LINE = re.compile(r'^(?:OK|FAILED) +(\S+) +\(.*?, (\d+) ms\)$', re.M)   # desktop/test/reporter-by-file.mjs: one line per file with its time


def slowest(job, output, seconds, top=5):
    """', slowest: a.test.js 41s, …' for a passed node rule batch (its per-file times kept in `seconds` as 'rule <label>'), else ''. Python's batch prints no per-file time.
    Why (24 Dec 2026, coordinator 27): only the batch's total was kept, so nobody could say which rule tests cost the ~270 s on a loaded Mac."""
    if job['area'] == 'python' or not job['files']:
        return ''
    output.seek(0)
    found = [(int(ms) / 1000, name) for name, ms in FILE_LINE.findall(output.read())]
    for took, name in found:
        seconds[f'rule {job["folder"].name}/{name}'] = round(took, 1)
    return (', slowest: ' + ', '.join(f'{name.rsplit("/", 1)[-1]} {took:.0f}s' for took, name in sorted(found, reverse=True)[:top])) if found else ''


def early_python(rules, env, node, base, say, seconds, told, wall=float('inf')):
    """Run the python rule batch outside the one-run lock -> (failed, not decided, seconds it took); nothing when there is none. Never cut by the limit, as every rule batch."""
    batch = [item for item in rules if item[0] == 'python']
    if not batch:
        return [], [], 0.0
    began = time.monotonic()
    with near_queue.python_slot(say):
        scratch = tempfile.mkdtemp(prefix='nt-py-')
        try:
            failed, left, undecided = run(jobs(batch, [], node, base, False), dict(env, TMPDIR=scratch, TEMP=scratch, TMP=scratch), node, base, began + HANG, began + HANG, say, seconds, told, 1, wall)
        finally:
            shutil.rmtree(scratch, ignore_errors=True)
    return failed + left, undecided, time.monotonic() - began


def stage(items, node, env):
    """Copy the shared files each area of `items` needs before its tests run (scripts/stage*.mjs)."""
    for area in {'desktop' if area == 'integration' else area for area, _ in items} & set(STAGE):
        subprocess.run([node, *STAGE[area]], cwd=ROOT / FOLDERS[area], env=env, check=True, capture_output=True)


def before_line(rules, others, first, env, node, base, say, seconds, told, own_only=False, wall=float('inf')):
    """What runs before the line, never waiting for another run: the python rule batch (not with own_only), then the change's own quick tests under near_own.OWN_CAP.
    -> (failed, not decided, seconds it took, the others still to run in the line, labels that ran). Own tests the cap cut stay in the line's list."""
    failed, undecided, took = ([], [], 0.0) if own_only else early_python(rules, env, node, base, say, seconds, told, wall)
    own = [item for item in near_own.own_items(others, first, label_of) if item[0] != 'integration' or item[1].split('/')[1] not in not_installed()]
    ran = [label_of(*item) for item in rules if item[0] == 'python'] if not own_only else []
    if not own:
        return failed, undecided, took, others, ran
    began = time.monotonic()
    stage(own, node, env)
    say(f'{len(own)} tests of the change first, before any wait (at most {near_own.OWN_CAP}s)')
    scratch = tempfile.mkdtemp(prefix='nt-own-')
    try:
        own_failed, cut, own_undecided = run(jobs([], own, node, base, False, {label_of(*item) for item in own}), dict(env, TMPDIR=scratch, TEMP=scratch, TMP=scratch), node, base,
                                             began + near_own.OWN_CAP, began + near_own.OWN_CAP, say, seconds, told, wall=wall)
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    done = [label_of(*item) for item in own if label_of(*item) not in cut]
    return failed + own_failed, undecided + own_undecided, took + time.monotonic() - began, [item for item in others if label_of(*item) not in done], ran + done


def mentioned(base, ran):
    """The log line naming the tests that mention a changed function but did not run, or ''."""
    try:
        names = near_own.changed_names(git('diff', '-U0', f'{base}...HEAD'))
        return near_own.mention_line(near_own.mentioning(ROOT, names, ran))
    except (OSError, subprocess.SubprocessError, RuntimeError):
        return ''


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


def git(*words):
    """One git answer about this checkout, stripped."""
    return subprocess.run(['git', *words], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()


def near_of(files):
    """tools/affected-tests.py --near for these files."""
    out = subprocess.run([sys.executable, str(ROOT / 'tools/affected-tests.py'), '--near', '--files', *files], cwd=ROOT, capture_output=True, text=True, check=True).stdout
    return json.loads(out) if files else {}


def second_push(record, head, main_commit, others, seconds):
    """Of the change's tests, those this push has to run (tools/near_record.py); all of them without a usable record."""
    if not record:
        return others
    try:
        since = order(near_of(git('diff', '--name-only', record['head'], 'HEAD').split()), seconds)[1]
    except subprocess.CalledProcessError:   # the recorded commit is gone
        return others
    plan = near_record.plan(record, head, main_commit, others, since, lambda item: label_of(*item))
    print(f'near-tests: second push: {len(plan["run"])} of {len(others)} files of the change (and every rule test); the rest passed on {plan["passed_on"][:8]} or before', flush=True)
    # Why (24 Dec 2026, cp's #5373 via coordinator 27): the first push's "left to CI" list sat in the same ship log this push writes over, so nobody saw that extension-contract never ran here.
    if record.get('left'):
        print(f'near-tests: the last push left {len(record["left"])} to CI; each runs now (not passed yet):\n  ' + '\n  '.join(record['left']), flush=True)
    return plan['run']


def run_on_main(label, items, tree, env, node, base, deadline):
    """The failing test names of one file on the main checkout `tree`, or None when it did not run there within the time left."""
    area, name = items[label]
    try:
        for staged in {'desktop' if area == 'integration' else area} & set(STAGE):
            subprocess.run([node, *STAGE[staged]], cwd=tree / FOLDERS[staged], env=env, check=True, capture_output=True, timeout=max(deadline - time.monotonic(), 0.1))
        folder, argv = command(area, name, node, base, tree)
        done = subprocess.run(argv, cwd=folder, env=env, capture_output=True, text=True, errors='replace', timeout=max(deadline - time.monotonic(), 0.1))
    except (OSError, subprocess.SubprocessError):
        return None
    return near_main.names(done.stdout + done.stderr)


def excuse(failed, told, changed, rules, items, env, node, base, deadline, say):
    """(failures that still stop the push, lines of those red on main too). One checkout of main, made only when a failure could be excused."""
    wanted = [label for label in failed if label in items and label not in rules and label not in changed and near_main.names(told.get(label, ''))]
    if not wanted or time.monotonic() >= deadline:
        return failed, []
    commit = git('rev-parse', '--short', base)
    try:
        with near_main.checkout(ROOT, commit) as tree:
            say(f'{len(wanted)} failed: running them on main {commit} to see whether they fail there too')
            stop, excused = near_main.judge(failed, told, changed, rules, lambda label: run_on_main(label, items, tree, env, node, base, deadline))
    except (OSError, subprocess.SubprocessError) as error:
        say(f'could not check main {commit} ({error}): the failures stop the push')
        return failed, []
    return stop, [f'red on main too: {line} (main {commit})' for line in excused]


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--base', default='origin/main')
    ap.add_argument('--budget', type=int, default=300, help='seconds of running after which what is left goes to CI')
    # Why (2 Jan 2027): --budget does not count the tests run before the line (~160 s on CI), so the 9-minute job was cancelled and its PR went red with no failed test.
    ap.add_argument('--wall', type=int, default=0, help='seconds from the start after which everything stops, rule tests too, and what did not run is left to CI (for a CI job with its own time limit)')
    ap.add_argument('--own-only', action='store_true', help="only the change's own quick tests (ship.sh with NEAR_TESTS=0)")
    args = ap.parse_args(argv)
    started = time.monotonic()
    say = lambda words: print(f'near-tests: [{time.monotonic() - started:.0f}s] {words}', flush=True)
    try:
        changed = git('diff', '--name-only', f'{args.base}...HEAD').split()
        head, main_commit = git('rev-parse', 'HEAD'), git('rev-parse', args.base)
        # The record speaks only for committed files; CI runs have none.
        path = None if os.environ.get('CI') or git('status', '--porcelain', '--untracked-files=no') else near_record.place(ROOT, git('rev-parse', '--abbrev-ref', 'HEAD'))
        record = near_record.load(path) if path else None
        done = near_record.plan(record, head, main_commit, [], [], str)
        if done['done']:
            print(f'near-tests: already passed on {head[:8]} (same main): no run' + (f'; left to CI then: {len(done["left"])}:\n  ' + '\n  '.join(done['left']) if done['left'] else ''), flush=True)
            return 0
        near = near_of(changed)
        if os.environ.get('CI') and near.pop('integration', None) is not None:
            say('integration tests are not run here: the Integration workflow runs them on CI')
        from check import find_node
        durations = Path(tempfile.gettempdir()) / 'jobadabra-near-seconds.json'   # how long each file took last time, only to start slow ones later
        try:
            seconds = json.loads(durations.read_text())
        except (OSError, ValueError):
            seconds = {}
        rules, others, first = order(near, seconds)
        others = second_push(record, head, main_commit, others, seconds)
        cycles = any(f.endswith(('.js', '.mjs', '.cjs')) and f.startswith(('desktop/', 'extension/', 'app-core/')) for f in changed)   # Why (23 Dec 2026, #5329): a cycle turned "pure checks" red
        ordered = rules + others
        wall = started + args.wall if args.wall else float('inf')
        node = find_node()[0] if any(area in FOLDERS or area == 'integration' for area, _ in ordered) else None
        env = dict(os.environ, JOBADABRA_DISABLE='mail,notion,telegram,google_jobs')   # as tools/check.py runs a suite
        env.pop('E2E_HEADED', None)   # never a visible browser from a push
        # Why (23 Dec 2026): ship.sh's own settings reached the tests it ran; with SHIP_MODE=pr a test of ship.sh took the PR path and failed only here.
        env = {name: value for name, value in env.items() if not name.startswith('SHIP_')}
        # The python rule batch reads files only: it runs before this run waits in line, at most two on this computer at once (near_queue.python_slot).
        # Why (24 Dec 2026, coordinator 27; --wall added 2 Jan 2027; then the owner: "The tests that belong to a change always run on the Mac before the push, without waiting in the line"): four sessions waited in one line while
        #   that batch (~73 s) held the lock, and #5392 went red on CI on one own test of 64 s. So the batch, then the change's own tests (near_own), run before the line; a failure stops the push before any wait. With --wall those stop at it too: a CI job must end inside its own limit.
        early_failed, early_undecided, early_took, others, ran_early = before_line(rules, others, first, env, node, args.base, say, seconds, told_early := {}, args.own_only, wall)
        if early_failed or args.own_only:
            return near_own.stop_early(early_failed, early_undecided, mentioned(args.base, ran_early))
        waited = time.monotonic()
        held = near_queue.one_at_a_time(say, follow_up=record is not None, max_wait=near_queue.MAX_WAIT)   # a follow-up push (a fix) waits before new branches' first
        waited = time.monotonic() - waited   # another run's time is not this one's budget
        if held is None:   # the owner's 5 minutes (near_queue.MAX_WAIT): the push goes, CI tests it
            return near_own.gave_up(near_queue.MAX_WAIT, len([i for i in rules if i[0] != 'python']) + len(others), mentioned(args.base, ran_early))
        stage(ordered, node, env)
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
    every_other = list(others)
    others = [item for item in others if item in ordered]
    if uninstalled:
        print(f'near-tests: {len(uninstalled)} files left to CI, they cannot run here ({"; ".join(sorted(set(missing.values())))}):\n  ' + '\n  '.join(uninstalled), flush=True)
    width = workers()   # measured once: the log says the width the run uses
    say(f'waited {waited:.0f}s for another run; {len(first & {label_of(*item) for item in others})} quick tests of the change, then {len(rules)} rule and guard tests (all of them), then the other tests of the change, nearest first, until {args.budget}s of running; {width} workers')
    # Why (23 Dec 2026): a test killed at the budget never removes its temp folder, and this computer's disk filled up. So each run has its own, removed whole at the end.
    scratch = tempfile.mkdtemp(prefix='nt-')
    told, excused = {}, []
    try:
        began = started + waited + early_took   # the time the python batch took before the line is not this run's budget
        own = dict(env, TMPDIR=scratch, TEMP=scratch, TMP=scratch)
        failed, left, undecided = run(jobs([item for item in rules if item[0] != 'python'], others, node, args.base, cycles, first, width), own, node, args.base, began + args.budget, began + HANG, say, seconds, told, width, wall)
        failed, undecided = early_failed + failed, early_undecided + undecided
        told = {**told_early, **told}
        stop_rules = {label_of(*item) for item in rules} | {CYCLES}
        failed, excused = excuse(failed, told, set(changed), stop_rules, {label_of(*item): item for item in others}, own, node, args.base, min(began + args.budget, wall), say)
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
        try:
            durations.write_text(json.dumps(seconds))
        except OSError:
            pass
    held.close()
    if path:
        not_run = left + undecided + uninstalled + near_main.excused_files(line.removeprefix('red on main too: ') for line in excused)
        near_record.save(path, near_record.after(record, head, main_commit, every_other, lambda item: label_of(*item), failed, not_run))
    say(f'ran {time.monotonic() - started - waited:.0f}s, waited {waited:.0f}s for another run')
    near_own.show(mentioned(args.base, ran_early + [label_of(*item) for item in rules + others if label_of(*item) not in set(left + uninstalled)]))
    if left:
        print(f'near-tests: {len(left)} of {len(ordered)} files left to CI, not run here (limit {args.wall or args.budget}s):\n  ' + '\n  '.join(left), flush=True)
    if undecided:
        print(f'near-tests: {len(undecided)} timed out, not decided, left to CI:\n  ' + '\n  '.join(undecided), flush=True)
    if failed:
        print(f'near-tests: {len(failed)} failed, fix before the push:\n  ' + '\n  '.join(failed), file=sys.stderr, flush=True)
        print('\n'.join(excused), flush=True)
        return 1
    print('\n'.join(excused + ['']), end='', flush=True)
    print(f'near-tests: no failure; ran {time.monotonic() - started - waited:.0f}s, waited {waited:.0f}s for another run', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())

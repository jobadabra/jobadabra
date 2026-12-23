#!/usr/bin/env python3
"""Run the near tests of this branch (tools/affected_near.py) before a PR push, and first on CI: one run at a time on this computer, two workers, a live line every few seconds, every
failure listed at the end. At the time budget it stops, says what it did not run, and lets the push go on: CI runs everything it always did.

  python3 tools/near-tests.py [--base origin/main] [--budget 90]     exit 1: a test failed; exit 0: passed, or stopped by the budget, or this tool could not run (said on screen)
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
FOLDERS = {'desktop': 'desktop', 'worker': 'app-core'}
STAGE = {'desktop': ['scripts/stage.mjs', '--files-only'], 'worker': ['scripts/stage-shared.mjs']}
ERROR_RE = re.compile(r'^\s*✖ |^(?:FAIL|ERROR): ')   # where a failing run's own output starts to say why
SHOWN = 25         # lines of a failure printed


def order(near, changed, RULES):
    """One list of (area, path relative to its folder) per worker: the changed test files then the direct tests; and the rule tests, the named ones first in affected_near.RULES'
    order (most often red first). A lane of its own, so slow tests next to the change never keep the rules waiting past the budget."""
    first, direct, named, guards = [], [], [], []
    for area, kinds in near.items():
        cut = len(FOLDERS.get(area, '')) + 1 if area in FOLDERS else 0
        for name in kinds['direct']:
            (first if name in changed else direct).append((area, name[cut:]))
        for name in kinds['rules']:
            if '/guards/' in name:
                guards.append((area, name[cut:]))
            else:
                named.append((RULES.index(name) if name in RULES else len(RULES), area, name[cut:]))
    return [first + direct, [(area, name) for _, area, name in sorted(named)] + guards]


def command(area, name, node):
    """(folder, argv) for one test file."""
    if area == 'python':
        return ROOT, [sys.executable, '-m', 'unittest', name[:-3].replace('/', '.')]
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


def run(lanes, env, node, deadline, say):
    """(failing files, files not run) over order()'s lanes: one process per file, one worker per lane (it helps the other when its own is done), so the budget costs only the files still running or waiting."""
    queues = [[(f'{FOLDERS[area]}/{name}' if area in FOLDERS else name, area, name) for area, name in lane] for lane in lanes]
    running, failed, total = {}, [], sum(map(len, queues))
    beat = time.monotonic() + BEAT
    try:
        while (any(queues) or running) and time.monotonic() < deadline:
            while any(queues) and len(running) < len(queues):
                lane = next(i for i in range(len(queues)) if i not in {v[4] for v in running.values()})
                label, area, name = (queues[lane] or max(queues, key=len)).pop(0)
                folder, argv = command(area, name, node)
                output = tempfile.TemporaryFile('w+', errors='replace')
                running[subprocess.Popen(argv, cwd=folder, env=env, stdout=output, stderr=subprocess.STDOUT, start_new_session=True)] = (label, area, output, time.monotonic(), lane)
            for process in [p for p in running if p.poll() is not None]:
                label, area, output, _, _ = running.pop(process)
                if process.returncode and not (area == 'python' and process.returncode == 5):   # 5: unittest ran no test
                    output.seek(0)
                    failed.append(label)
                    say(f'✖ {label}\n{excerpt(output.read())}')
                output.close()
            if time.monotonic() > beat:
                now = ', '.join('%s %.0fs' % (v[0].rsplit('/', 1)[-1], time.monotonic() - v[3]) for v in running.values())
                say(f'{total - sum(map(len, queues)) - len(running)} of {total} files done, {len(failed)} failed, running: {now}')
                beat += BEAT
            time.sleep(0.05)
    finally:
        left = [v[0] for v in running.values()] + [label for queue in queues for label, _, _ in queue]
        for process in running:
            stop(process)
    return failed, left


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
    ap.add_argument('--budget', type=int, default=90)
    args = ap.parse_args(argv)
    started = time.monotonic()
    say = lambda words: print(f'near-tests: [{time.monotonic() - started:.0f}s] {words}', flush=True)
    try:
        changed = subprocess.run(['git', 'diff', '--name-only', f'{args.base}...HEAD'], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split()
        out = subprocess.run([sys.executable, str(ROOT / 'tools/affected-tests.py'), '--near', '--files', *changed], cwd=ROOT, capture_output=True, text=True, check=True).stdout
        near = json.loads(out) if changed else {}
        sys.path.insert(0, str(ROOT / 'tools'))
        from affected_near import RULES
        from check import find_node
        lanes = order(near, set(changed), RULES)
        ordered = [item for lane in lanes for item in lane]
        node = find_node()[0] if any(area in FOLDERS for area, _ in ordered) else None
        env = dict(os.environ, JOBADABRA_DISABLE='mail,notion,telegram,google_jobs')   # as tools/check.py runs a suite
        waited = time.monotonic()
        held = one_at_a_time(say)
        waited = time.monotonic() - waited   # another run's time is not this one's budget
        for area in {area for area, _ in ordered if area in STAGE}:
            subprocess.run([node, *STAGE[area]], cwd=ROOT / FOLDERS[area], env=env, check=True, capture_output=True)
    except (OSError, ValueError, ImportError, RuntimeError, subprocess.CalledProcessError) as error:
        print(f'near-tests: not run ({error}); CI runs every test', flush=True)
        return 0
    if not ordered:
        print('near-tests: no test is near this change', flush=True)
        return 0
    say(f'{len(ordered)} test files are near this change')
    # Why (23 Dec 2026): a test killed at the budget never removes its temp folder, and this computer's disk filled up. So each run has its own, removed whole at the end.
    scratch = tempfile.mkdtemp(prefix='nt-')
    try:
        failed, left = run(lanes, dict(env, TMPDIR=scratch, TEMP=scratch, TMP=scratch), node, started + waited + args.budget, say)
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    held.close()
    if left:
        print(f'near-tests: stopped at {args.budget}s: {len(left)} of {len(ordered)} files not run (CI runs them): {" ".join(left[:8])}{" …" if len(left) > 8 else ""}', flush=True)
    if failed:
        print(f'near-tests: {len(failed)} failed, fix before the push:\n  ' + '\n  '.join(failed), file=sys.stderr, flush=True)
        return 1
    print(f'near-tests: {len(ordered) - len(left)} files passed in {time.monotonic() - started:.0f}s', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())

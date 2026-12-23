#!/usr/bin/env python3
"""Run the near tests of this branch (tools/affected_near.py) before a PR push, and first on CI: one run at a time on this computer, two workers, a live line every few seconds, every
failure listed at the end. At the time budget it stops, says what it did not run, and lets the push go on: CI runs everything it always did.

  python3 tools/near-tests.py [--base origin/main] [--budget 90]     exit 1: a test failed; exit 0: passed, or stopped by the budget, or this tool could not run (said on screen)
"""
import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORKERS = 2
BEAT = 5           # seconds between live lines
CHUNK = 24         # files per node process group: small enough that the budget is kept
FOLDERS = {'desktop': 'desktop', 'worker': 'app-core'}
STAGE = {'desktop': ['scripts/stage.mjs', '--files-only'], 'worker': ['scripts/stage-shared.mjs']}
FAILED_RE = re.compile(r'^FAILED\s+(\S+)|^\s*✖ .*\((test/\S+?)\)\s*$|^(?:FAIL|ERROR): (.+)$')


def order(near, changed):
    """[(area, path relative to its folder)] in the order to run: the changed test files, then rule tests outside guards/ (each has turned a PR red), then direct tests and guards."""
    first, second, rest = [], [], []
    for area, kinds in near.items():
        cut = len(FOLDERS.get(area, '')) + 1 if area in FOLDERS else 0
        for name in kinds['direct']:
            (first if name in changed else rest).append((area, name[cut:]))
        for name in kinds['rules']:
            (rest if '/guards/' in name else second).append((area, name[cut:]))
    return first + second + rest


def command(area, files, node):
    if area == 'python':
        return ROOT, [sys.executable, '-m', 'unittest', *[f[:-3].replace('/', '.') for f in files]]
    folder = ROOT / FOLDERS[area]
    flags = ['--test']
    if area == 'desktop':   # `npm test`'s own flags: every desktop run keeps the no-live-site import
        words = json.loads((folder / 'package.json').read_text())['scripts']['test'].split('&&')[-1].split()
        flags = [w for w in words[1:] if not w.strip('\'"').startswith('test/') and not w.startswith('--test-reporter')]
    return folder, [node, *flags, f'--test-concurrency={WORKERS}', f'--test-reporter={ROOT}/desktop/test/reporter-by-file.mjs', *files]


def run_one(folder, argv, env, deadline, say):
    """(exit code, or None when the budget cut it; the failing files it named)."""
    failed, lines = [], []
    process = subprocess.Popen(argv, cwd=folder, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors='replace', start_new_session=True)

    def read():
        for line in process.stdout:
            lines.append(line)
            found = FAILED_RE.match(line)
            if found:
                name = next(group for group in found.groups() if group)
                if name not in failed:
                    failed.append(name)
                    say(f'✖ {name}')
    reader = threading.Thread(target=read, daemon=True)
    reader.start()
    beat = time.monotonic() + BEAT
    while process.poll() is None:
        if time.monotonic() > deadline:
            os.killpg(process.pid, 9) if hasattr(os, 'killpg') else process.kill()
            process.wait()
            reader.join(5)
            return None, failed
        if time.monotonic() > beat:
            say('running')
            beat += BEAT
        time.sleep(0.2)
    reader.join(5)
    if process.returncode and not failed:   # it failed without naming a file: show its last words
        failed.append(f'{folder.name}: ' + ''.join(lines[-6:]).strip())
    return process.returncode, failed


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


def run(groups, env, node, budget, say):
    """(failing files, files not run) over [(area, [files])] within `budget` seconds."""
    deadline = time.monotonic() + budget
    failed, left = [], []
    for area, files in groups:
        if time.monotonic() > deadline:
            left += files
            continue
        folder, argv = command(area, files, node)
        code, names = run_one(folder, argv, env, deadline, say)
        failed += [f'{FOLDERS[area]}/{name}' if area in FOLDERS and name.startswith('test/') else name for name in names]
        if code is None:
            left += files
    return failed, left


def chunks(ordered):
    groups = []
    for area, name in ordered:
        if not groups or groups[-1][0] != area or len(groups[-1][1]) >= CHUNK:
            groups.append((area, []))
        groups[-1][1].append(name)
    return groups


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--base', default='origin/main')
    ap.add_argument('--budget', type=int, default=90)
    args = ap.parse_args(argv)
    started = time.monotonic()
    done = {'files': 0}
    say = lambda words: print(f'near-tests: [{time.monotonic() - started:.0f}s, {done["files"]} of {done.get("all", "?")} files] {words}', flush=True)
    try:
        changed = subprocess.run(['git', 'diff', '--name-only', f'{args.base}...HEAD'], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split()
        out = subprocess.run([sys.executable, str(ROOT / 'tools/affected-tests.py'), '--near', '--files', *changed], cwd=ROOT, capture_output=True, text=True, check=True).stdout
        ordered = order(json.loads(out), set(changed)) if changed else []
        sys.path.insert(0, str(ROOT / 'tools'))
        from check import find_node
        node = find_node()[0] if any(area in FOLDERS for area, _ in ordered) else None
        env = dict(os.environ, JOBADABRA_DISABLE='mail,notion,telegram,google_jobs')   # as tools/check.py runs a suite
        held = one_at_a_time(say)
        for area in {area for area, _ in ordered if area in STAGE}:
            subprocess.run([node, *STAGE[area]], cwd=ROOT / FOLDERS[area], env=env, check=True, capture_output=True)
    except (OSError, ValueError, ImportError, RuntimeError, subprocess.CalledProcessError) as error:
        print(f'near-tests: not run ({error}); CI runs every test', flush=True)
        return 0
    if not ordered:
        print('near-tests: no test is near this change', flush=True)
        return 0
    done['all'] = len(ordered)
    failed, left = [], []
    deadline = time.monotonic() + args.budget
    for area, files in chunks(ordered):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            left += files
            continue
        more_failed, more_left = run([(area, files)], env, node, remaining, say)
        failed += more_failed
        left += more_left
        done['files'] += len(files) - len(more_left)
        say('running')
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

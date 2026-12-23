"""What the pre-push tests (tools/near-tests.py) already passed on this branch, so a second push runs only what is near the new change and what was left over."""
# Why (24 Dec 2026): a fix or a retried push ran the whole of the change's tests again: #5346's second push had 35 of 386 files near its new commit.
import hashlib
import json
import tempfile
from pathlib import Path


def place(root, branch, temp=None):
    """The record file of this checkout's branch, in the computer's temp folder."""
    name = hashlib.sha1(f'{root}\n{branch}'.encode()).hexdigest()[:16]
    return Path(temp or tempfile.gettempdir()) / 'jobadabra-near-passed' / f'{name}.json'


def load(path):
    """The record at `path`, or None when there is none or it cannot be read (then everything runs)."""
    try:
        record = json.loads(Path(path).read_text())
        return record if {'head', 'main', 'ok', 'passed', 'left'} <= set(record) else None
    except (OSError, ValueError, TypeError):
        return None


def save(path, record):
    """Write the record; a failed write is ignored (the next push then runs everything)."""
    try:
        Path(path).parent.mkdir(exist_ok=True)
        Path(path).write_text(json.dumps(record))
    except OSError:
        pass


def plan(record, head, main, others, near_since, label):
    """What this push must run of `others` (the change's near tests, nearest first). `near_since`: the tests near what differs from the recorded head, main's new files among them;
    `label(item)`: its name in the record. Returns {done: nothing at all to run, run, passed_on: the recorded head or None, left: files left to CI when done}."""
    if record is None:
        return {'done': False, 'run': list(others), 'passed_on': None, 'left': []}
    if record['ok'] and record['head'] == head and record['main'] == main:
        return {'done': True, 'run': [], 'passed_on': head, 'left': record['left']}
    near = set(near_since)
    return {'done': False, 'run': [item for item in others if item in near or label(item) not in record['passed']], 'passed_on': record['head'], 'left': []}


def after(record, head, main, ran, label, failed, left):
    """The record to keep after running `ran` on `head`. A pass from an earlier head stays only for a file that did not have to run now."""
    passed = dict(record['passed']) if record else {}
    not_passed = set(failed) | set(left)
    for item in ran:
        passed.pop(label(item), None)
        if label(item) not in not_passed:
            passed[label(item)] = head
    return {'head': head, 'main': main, 'ok': not failed, 'passed': passed, 'left': list(left)}

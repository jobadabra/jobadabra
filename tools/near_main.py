"""A near test that fails on main as well does not stop a push (tools/near-tests.py): it is run once on a checkout of main and every failing test name is compared."""
# Why (24 Dec 2026): desktop/integration/app/session-tabs.test.js failed on every Mac with nobody's change, and could stop any session's push.
import contextlib
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

NODE_RE = re.compile(r'^\s*✖ (.+?)   \((.+?)\)\s*$', re.M)   # desktop/test/reporter-by-file.mjs
PY_RE = re.compile(r'^(?:FAIL|ERROR): (\S+ \(\S+?\))', re.M)
MODULES = ('desktop/node_modules', 'desktop/e2e/node_modules', 'app-core/node_modules')


def names(text):
    """The failing test names in a run's output; empty when any failure is a whole file's (it did not load or finish): such a run can never be excused."""
    found = {name for name, _ in NODE_RE.findall(text)} | set(PY_RE.findall(text))
    return set() if any(name.endswith(('.js', '.mjs')) or '_FailedTest' in name for name in found) else found


def excused_files(lines):
    """The files named in judge()'s excused lines: they did not pass here, so the next push runs them again."""
    return sorted({line.split(' · ')[0] for line in lines})


def judge(failed, told, changed, rules, on_main):
    """(the files that still stop the push, the 'file · test' lines excused). `told`: {label: the branch run's output}; `rules`: labels that always stop, as a `changed` file does;
    `on_main(label)`: the failing names of that file on main, or None when it could not be run there."""
    stop, excused = [], []
    for label in failed:
        mine = names(told.get(label, ''))
        there = None if label in rules or label in changed or not mine else on_main(label)
        if there is not None and mine <= there:
            excused += [f'{label} · {name}' for name in sorted(mine)]
        else:
            stop.append(label)
    return stop, excused


@contextlib.contextmanager
def checkout(root, commit):
    """A temporary detached checkout of `commit` with this checkout's installed packages linked in; removed afterwards. Raises when it cannot be made."""
    folder = Path(tempfile.mkdtemp(prefix='nm-'))
    tree = folder / 'main'
    try:
        subprocess.run(['git', 'worktree', 'add', '-q', '--detach', str(tree), commit], cwd=root, check=True, capture_output=True, timeout=120)
        for name in MODULES:
            if (root / name).is_dir() and (tree / name).parent.is_dir() and not os.path.lexists(tree / name):   # a checkout hook may link them already
                (tree / name).symlink_to((root / name).resolve(), target_is_directory=True)
        yield tree
    finally:
        subprocess.run(['git', 'worktree', 'remove', '--force', str(tree)], cwd=root, capture_output=True)
        shutil.rmtree(folder, ignore_errors=True)

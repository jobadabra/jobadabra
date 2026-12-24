"""The change's own tests before the line, and the tests that mention a changed function but did not run (tools/near-tests.py).
Why (24 Dec 2026, owner, asked via coordinator 27: "The tests that belong to a change always run on the Mac before the push, without waiting in the line" → "Yes, all three (Recommended)"):
#5392 went red on CI on one test its author would have seen in 64 s, while the push waited in the line. The change's own quick tests (it changed them, they import or name a changed file)
now run first, outside the one-run lock, under their own cap (OWN_CAP), also with NEAR_TESTS=0; a failure stops the push before any wait. Guard: tests/tooling/ci/test_near_own.py."""
import re
import subprocess
import sys
from pathlib import Path

OWN_CAP = 90   # seconds of running for the change's own tests before the line; what does not finish runs in the line as before
TEST_FOLDERS = ('desktop/test', 'desktop/integration', 'app-core/test', 'extension/test', 'tests')
NAME = re.compile(r'^[+-](?!\+\+|--).*?(?:\bfunction\s+|\bdef\s+|\b(?:const|let)\s+)([A-Za-z_][A-Za-z0-9_]{3,})\s*(?:\(|=\s*(?:async\s*)?(?:\(|[A-Za-z_]+\s*=>))')
SHOWN = 20
COMMON = 10   # a name found in more test files than this is a common word (show, stage, watch), not a sign that a test reaches this function


def own_items(others, first, label_of):
    """The change's own quick tests, in their order: the items of `others` whose label is in `first` (near-tests order())."""
    return [item for item in others if label_of(*item) in first]


def is_test(path):
    """Whether a repo-relative path is a test file's (under TEST_FOLDERS, or a test/ folder)."""
    return path.startswith(tuple(folder + '/' for folder in TEST_FOLDERS)) or '/test/' in path


def changed_names(diff):
    """The functions a diff (git diff -U0) adds, removes or edits by their defining line (function x(, def x(, const x = (…) =>) in a file that is not a test. -> sorted names."""
    names, path = set(), ''
    for line in diff.splitlines():
        if line.startswith('+++ '):
            path = line[6:] if line.startswith('+++ b/') else ''
        elif path and not is_test(path) and (match := NAME.match(line)) and not match.group(1).startswith('test_'):
            names.add(match.group(1))
    return sorted(names)


def mentioning(root, names, ran, grep=None):
    """Test files under TEST_FOLDERS that name one of `names` as a word and are not in `ran` (repo-relative labels); a name in more than COMMON files counts for nothing. -> sorted paths."""
    grep = grep or (lambda args: subprocess.run(['git', 'grep', '-l', '-w', *args], cwd=root, capture_output=True, text=True, timeout=60).stdout)
    folders = [folder for folder in TEST_FOLDERS if (Path(root) / folder).is_dir()]
    found = set()
    for name in names:
        files = {path for path in grep(['-e', name, '--', *folders]).split() if path.endswith(('.py', '.js', '.mjs', '.cjs'))}   # test code, not a fixture's data
        found |= files if len(files) <= COMMON else set()
    return sorted(found - set(ran))


def mention_line(paths):
    """The log line for `mentioning`, or '' when there is none: what to look at by hand, never a failure."""
    if not paths:
        return ''
    more = f'\n  … and {len(paths) - SHOWN} more' if len(paths) > SHOWN else ''
    return f'near-tests: {len(paths)} tests mention a changed function but were not run (CI runs them):\n  ' + '\n  '.join(paths[:SHOWN]) + more


def show(line):
    """Print a log line when there is one."""
    if line:
        print(line, flush=True)


def stop_early(failed, undecided, mention):
    """The end of a run that stopped before the line: the change's own tests or the python rules failed (fix before the push), or NEAR_TESTS=0 asked for only the change's own. -> exit code."""
    show(mention)
    if undecided:
        print(f'near-tests: {len(undecided)} timed out, not decided, left to CI:\n  ' + '\n  '.join(undecided), flush=True)
    if failed:
        print(f'near-tests: {len(failed)} failed, fix before the push (before any wait in the line):\n  ' + '\n  '.join(failed), file=sys.stderr, flush=True)
        return 1
    print("near-tests: the change's own tests passed; the rest is left to CI (NEAR_TESTS=0)", flush=True)
    return 0


def gave_up(max_wait, left, mention):
    """The push waited `max_wait` seconds in the line: it goes without the rest of the local tests and says how many files CI takes (owner, 24 Dec 2026). -> 0."""
    show(mention)
    print(f'near-tests: waited {max_wait // 60} min, went without local tests: {left} files left to CI', flush=True)
    return 0

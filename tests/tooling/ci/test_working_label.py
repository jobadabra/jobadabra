"""Guard: release — a "Working on PR comments" mark holds READY: one a push did not end holds a PR for ever, one removed too early calls it READY while a session is still fixing (tools/pr-labels.mjs)."""
import json
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
MARK = 'Working on PR comments'


def calls(function, marked, since, pushed='2026-12-31T10:00:00Z', state='open'):
    """The `gh pr …` calls of `function` against a fake gh: a head that arrived at `pushed`, the mark (if `marked`) set at `since`."""
    code = f"""
import('{(ROOT / 'tools' / 'pr-labels.mjs').as_posix()}').then(m => {{
  const done = [], answers = {json.dumps({
        'pulls': {'state': state, 'head': {'sha': 'abc'}, 'labels': [{'name': MARK}] if marked else []},
        'commit': {'commit': {'committer': {'date': '2026-12-31T09:00:00Z'}}},
        'suites': {'check_suites': [{'created_at': pushed}]},
        'events': [[{'event': 'labeled', 'label': {'name': MARK}, 'created_at': since}]] if marked else [[]]})};
  const run = (...args) => {{
    if (args[0] === 'pr') {{ done.push(args.slice(3, 5).join(' ')); return ''; }}
    const path = args[1];
    return JSON.stringify(answers[path.includes('/pulls/') ? 'pulls' : path.endsWith('check-suites') ? 'suites' : path.includes('/commits/') ? 'commit' : 'events']);
  }};
  m.{function}('o/r', 7, run);
  console.log(JSON.stringify(done));
}});"""
    return json.loads(subprocess.run(['node', '-e', code], capture_output=True, text=True, check=True, timeout=60).stdout)


@unittest.skipUnless(shutil.which('node'), 'needs node')
class WorkingLabelTest(unittest.TestCase):
    ADD, REMOVE = f'--add-label {MARK}', f'--remove-label {MARK}'

    def test_a_push_ends_an_earlier_mark_and_keeps_a_later_one(self):
        self.assertEqual(calls('clearPushed', True, '2026-12-31T09:30:00Z'), [self.REMOVE])
        self.assertEqual(calls('clearPushed', True, '2026-12-31T10:30:00Z'), [])
        self.assertEqual(calls('clearPushed', False, ''), [])
        self.assertEqual(calls('clearPushed', True, '2026-12-31T09:30:00Z', state='closed'), [])

    def test_marking_sets_it_again_only_when_it_is_older_than_the_head(self):
        self.assertEqual(calls('markWorking', False, ''), [self.ADD])
        self.assertEqual(calls('markWorking', True, '2026-12-31T09:30:00Z'), [self.REMOVE, self.ADD])
        self.assertEqual(calls('markWorking', True, '2026-12-31T10:30:00Z'), [])


if __name__ == '__main__':
    unittest.main()

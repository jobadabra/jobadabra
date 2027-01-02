"""Guard: release — a search PR held for its pending number (tools/ship-search-hold.sh) is let go only by its own pair, and only when its row is green (tools/persona-search/pair_rule.py).
Without it an unmeasured or worse search change becomes mergeable (owner via sa, 13 Nov 2026: "anything not a draft is safe to merge"), or a hold a person set is lifted by a tool.
Plays tools/persona-search/pair.py pending and settle on bodies shaped like a real PR's, and checks the lines it writes pass tools/pr-body-check.py."""
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'tools' / 'persona-search'))
import pair  # noqa: E402

spec = importlib.util.spec_from_file_location('pr_body_check', ROOT / 'tools' / 'pr-body-check.py')
check = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check)

BODY = ('🟢 A job board\'s first jobs are judged while the rest is still read\n\n'
        'Moves: p1 right jobs 0 → pending (1 run a side, same minute, usual difference 2)\n'
        '- Moves: p4 right jobs 20 → pending (1 run a side, same minute, usual difference not measured yet)\n')
TITLE = '[2d] DONT MERGE A job board\'s first jobs are judged while the rest is still read'


def done(**people):
    """measured()'s shape for (before, after, d) per person."""
    out = {}
    for person, (before, after, d) in people.items():
        out[person] = {'before': before, 'after': after, 'd': d, 'line': f'Moves: {person} right jobs {before:g} → {after:g} (1 run a side, same minute, usual difference '
                                                                       + (f'{d:g})' if d is not None else 'not measured yet)')}
    return out


class SearchHoldTest(unittest.TestCase):
    def test_pending_names_the_people_to_dispatch(self):
        self.assertEqual(pair.pending(BODY), [1, 4])
        self.assertEqual(pair.pending('Moves: b02 right jobs 3 → pending (1 run a side, same minute, usual difference not measured yet)'), ['b02'])
        for finished in ('Moves: p1 right jobs 0 → 9 (1 run a side, same minute, usual difference 2)', 'Moves: nothing (the run → pending later)',
                         'Moves: p1 right jobs 0 → 4 (1 run a side, same minute, usual difference 2; next → pending)'):
            self.assertEqual(pair.pending(finished), [], finished)

    def test_no_loss_lifts_ships_hold_and_the_written_body_passes_the_check(self):
        out = pair.settle(BODY, TITLE, ['search-hold'], done(p1=(0, 9, 2), p4=(20, 35, None)), ['p1', 'p4'], 'success')
        self.assertTrue(out['lift'])
        self.assertEqual(out['title'], '[2d] A job board\'s first jobs are judged while the rest is still read')
        self.assertIn('Moves: p1 right jobs 0 → 9 (1 run a side, same minute, usual difference 2)', out['body'])
        self.assertIn('- Moves: p4 right jobs 20 → 35', out['body'])
        self.assertEqual(pair.pending(out['body']), [])
        self.assertIsNone(check.moves_gap(out['body'], ['src/sources/feeds.py']))

    def test_a_loss_beyond_the_usual_difference_keeps_the_hold(self):
        out = pair.settle(BODY, TITLE, ['search-hold'], done(p1=(20, 6, 2), p4=(20, 20, None)), ['p1', 'p4'], 'failure')
        self.assertFalse(out['lift'])
        self.assertEqual(out['title'], TITLE)
        self.assertIn('stays until this check is green', out['verdict'][0])
        self.assertIn('Moves: p1 right jobs 20 → 6', out['body'])   # the number is written either way

    def test_a_person_not_measured_keeps_the_hold_until_the_second_run_counts(self):
        first = pair.settle(BODY, TITLE, ['search-hold'], done(p1=(0, 9, 2)), ['p1', 'p4'], '')
        self.assertFalse(first['lift'])
        self.assertEqual(pair.pending(first['body']), [4])
        third = pair.settle(first['body'], TITLE, ['search-hold'], done(p4=(20, 22, None)), ['p4'], 'success')
        self.assertTrue(third['lift'])

    def test_the_pair_writes_the_improves_line_and_the_written_body_passes_the_check(self):
        body = 'Improves: jobs read from board.example 0 → pending (p18)\n'
        self.assertEqual(pair.pending(body), [18])
        self.assertIsNone(check.moves_gap(body, ['src/sources/feeds.py']))
        things = [{'what': 'jobs read from board.example', 'board': 'board.example', 'person': 'p18', 'before': 0, 'after': 40}]
        out = pair.settle(body, TITLE, ['search-hold'], done(p18=(2, 3, None)), ['p18'], 'success', things=things)
        self.assertEqual(out['body'], 'Improves: jobs read from board.example 0 → 40 (p18)\n')
        self.assertTrue(out['lift'])
        self.assertIsNone(check.moves_gap(out['body'], ['src/sources/feeds.py']))

    def test_a_retitled_held_pr_loses_the_label_when_its_numbers_are_in(self):
        """Gitar on #3967: the label is the hold; a title without DONT MERGE still gets it lifted, the title unchanged."""
        out = pair.settle(BODY, '[2d] Read boards', ['search-hold'], done(p1=(0, 9, 2), p4=(20, 35, None)), ['p1', 'p4'], 'success')
        self.assertTrue(out['lift'])
        self.assertEqual(out['title'], '[2d] Read boards')

    def test_a_hold_ship_did_not_set_is_never_lifted(self):
        out = pair.settle(BODY, TITLE, ['Gitar: approved'], done(p1=(0, 9, 2), p4=(20, 35, None)), ['p1', 'p4'], 'success')
        self.assertFalse(out['lift'])
        self.assertEqual(out['title'], TITLE)
        self.assertEqual(pair.pending(out['body']), [])
        self.assertIn('remove it by hand', out['verdict'][0])


class TheReviewAfterTheHold(unittest.TestCase):
    """3 Jan 2027, #5688: Claude's review skips a title with DONT MERGE and only a push starts it, so a search PR whose hold the pair lifted waited for a review that never came."""
    def lifted(self, lift, dispatch_fails=False):
        text = (ROOT / '.github' / 'workflows' / 'search-pair.yml').read_text(encoding='utf-8')
        start = text.index('              if [ "$(jq -r .lift settle.json)" = true ]; then')
        step = text[start:text.index('\n              fi\n', start) + len('\n              fi\n')]
        with tempfile.TemporaryDirectory() as folder:
            Path(folder, 'settle.json').write_text(json.dumps({'lift': lift}))
            Path(folder, 'gh').write_text('#!/bin/sh\necho "$*" >> calls.txt\n' + ('case "$1" in workflow) exit 1;; esac\n' if dispatch_fails else ''))
            os.chmod(Path(folder, 'gh'), 0o755)
            ran = subprocess.run(['bash', '-c', 'set -euo pipefail\n' + step], cwd=folder, capture_output=True, text=True,
                                 env={**os.environ, 'PATH': f"{folder}{os.pathsep}{os.environ['PATH']}", 'PR': '7', 'GITHUB_REPOSITORY': 'o/r', 'GITHUB_REF_NAME': 'main', 'now': 'abc123'})
            self.assertEqual(ran.returncode, 0, ran.stderr)
            calls = Path(folder, 'calls.txt')
            return calls.read_text().splitlines() if calls.exists() else []

    @unittest.skipIf(os.name == 'nt', 'the step runs on Linux')
    def test_a_lifted_hold_asks_for_the_review_of_that_head_once_and_a_kept_one_does_not(self):
        review = 'workflow run claude-review.yml --repo o/r --ref main -f prs=7 -f sha=abc123'   # with a sha it is the automatic way: one review per head (tools/claude-review.mjs decide)
        self.assertEqual(self.lifted(True), ['pr edit 7 --repo o/r --remove-label search-hold', review])
        self.assertEqual(self.lifted(False), [])
        self.assertEqual(self.lifted(True, dispatch_fails=True)[-1], review, 'a review that could not start never turns the pair red')


if __name__ == '__main__':
    unittest.main()

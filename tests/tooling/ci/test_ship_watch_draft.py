"""Guard: release — "anything not a draft is safe to merge" (owner via sa, 13 Nov 2026): READY has ONE definition (tools/ship-watch.sh), and a draft becomes ready only there.
Without it a green PR not yet approved by its reviewer was marked ready and merged (12 Nov 2026), or a "DONT MERGE" hold was lifted by a tool.
A draft that meets READY is marked ready (`gh pr ready`) and says READY; a draft titled DONT MERGE says HELD and is never flipped. SHIP_WATCH_DRAFT_OK=1 (the AI fixer's PR) keeps its draft and says READY, as before.
A PR the watcher saw READY goes back to draft on a new head or a conflict (owner, 24 Dec 2026: "whatever isn't a draft is ready for you to merge").
Runs the real watcher against the fake gh of tests/fake_gh_rest.py (answers from files, no network)."""
import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from tests.fake_gh_env import NO_GH_LOGS
from tests.ship_watch_guard import WATCH_HANG_GUARD_S

ROOT = Path(__file__).resolve().parents[3]
APPROVED = 'Claude: approved'
HEAD, NEXT = '1' * 40, '2' * 40


@unittest.skipUnless(shutil.which('jq') and shutil.which('bash'), 'needs jq and bash')
class ShipWatchDraftTest(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp, True)
        (self.tmp / 'bin').mkdir()
        gh = self.tmp / 'bin' / 'gh'
        gh.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{ROOT / "tests" / "fake_gh_rest.py"}" "$@"\n')
        gh.chmod(gh.stat().st_mode | stat.S_IEXEC)
        (self.tmp / 'fix.sh').write_text('#!/bin/sh\nexit 0\n')
        self.log, self.pidfile = self.tmp / 'ship.log', self.tmp / 'watch.pid'

    def watch(self, labels, draft_ok, drafts='true', titles='', heads=HEAD + '\n' + HEAD + '\n' + HEAD, checks='', states='OPEN\nCLOSED', mergeables=''):
        self.log.write_text('ship: opened\n')
        for name, text in (('states', states + '\n'), ('drafts', drafts + '\n'), ('labels', labels + '\n'), ('mergeables', mergeables), ('fixes', ''), ('checks', checks), ('runs', ''), ('verdicts', ''),
                           ('heads', heads + '\n'), ('titles', titles), ('looks', '0'), ('calls', '')):
            (self.tmp / name).write_text(text)
        (self.tmp / 'rest').mkdir(exist_ok=True)   # Claude reviews are on, and our review approves every head these cases use
        (self.tmp / 'rest' / 'repos_o_r_actions_variables_CLAUDE_REVIEW_ENABLED').write_text(json.dumps({'name': 'CLAUDE_REVIEW_ENABLED', 'value': 'true'}))
        approvals = [{'node_id': 'r1', 'user': {'login': 'github-actions[bot]'}, 'state': 'COMMENTED', 'submitted_at': '2026-12-31T10:00:00Z',
                      'body': f'**Claude review: ✅ Approve**\n\n<!-- claude-review sha={HEAD} findings= -->'}]
        (self.tmp / 'reviews.json').write_text(json.dumps(approvals))
        Path(f'{self.pidfile}.comments').write_text('r1\n')   # the approval is already told: these cases are about READY, not comments
        env = {**os.environ, **NO_GH_LOGS, 'CODEX_THREAD_ID': '', 'CODEX_SESSION_ID': '', 'CMUX_SURFACE_ID': '', 'PATH': f'{self.tmp / "bin"}{os.pathsep}{os.environ["PATH"]}', 'FAKE_GH_DIR': str(self.tmp),
               'PR_REST_CACHE': str(self.tmp / 'cache'), 'SHIP_WATCH_POLL': '0', 'SHIP_WATCH_CAP': '60', 'SHIP_WATCH_FIX': str(self.tmp / 'fix.sh')}
        env.pop('SHIP_WATCH_DRAFT_OK', None)
        if draft_ok:
            env['SHIP_WATCH_DRAFT_OK'] = '1'
        subprocess.run(['bash', str(ROOT / 'tools' / 'ship-watch.sh'), '7', str(self.log), str(self.pidfile), 'o/r'], env=env, timeout=WATCH_HANG_GUARD_S, check=True)
        self.flips = [line for line in (self.tmp / 'calls').read_text().splitlines() if line.startswith('pr ready')]
        return self.log.read_text().splitlines()[1:]

    def test_a_draft_that_meets_ready_is_marked_ready_then_says_ready(self):
        self.assertEqual(self.watch(APPROVED, draft_ok=False), ['ship: GREEN #7', 'ship: READY #7 1111111', 'ship: CLOSED #7 (unmerged)'])
        self.assertEqual(self.flips, ['pr ready 7 -R o/r'])

    def test_the_fixers_draft_says_ready_and_stays_a_draft(self):
        self.assertEqual(self.watch(APPROVED, draft_ok=True), ['ship: GREEN #7', 'ship: READY #7 1111111', 'ship: CLOSED #7 (unmerged)'])
        self.assertEqual(self.flips, [])

    def test_a_dont_merge_draft_is_held_never_flipped(self):
        lines = self.watch(APPROVED, draft_ok=False, titles='[rs] DONT MERGE Read boards\n')
        self.assertIn('ship: HELD #7 1111111 (every check green and approved, but its title says DONT MERGE: it stays a draft)', lines)
        self.assertFalse(any('READY' in line for line in lines), lines)
        self.assertEqual(self.flips, [])

    def test_nothing_short_of_ready_flips_a_draft(self):
        for labels in ('Claude: 1 note to fix', 'Claude: changes requested', 'Claude: approved,Working on PR comments', ''):
            for draft_ok in (False, True):
                self.assertFalse(any('READY' in line for line in self.watch(labels, draft_ok=draft_ok)), (labels, draft_ok))
                self.assertEqual(self.flips, [], labels)

    def test_a_ready_pr_goes_back_to_draft_on_a_new_head_or_a_conflict(self):
        """Owner, 24 Dec 2026, asked via coordinator 27: "whatever isn't a draft is ready for you to merge" → "Yes, all three (Recommended)": a push or a conflict after READY makes it a draft again."""
        lines = self.watch(APPROVED, draft_ok=False, drafts='true\nfalse\nfalse', heads=f'{HEAD}\n{NEXT}\n{NEXT}', checks='\npending\npending', states='OPEN\nOPEN\nCLOSED')
        self.assertIn('ship: DRAFT AGAIN #7 2222222 (a new head: no longer ready to merge)', lines)
        self.assertEqual(self.flips, ['pr ready 7 -R o/r', 'pr ready 7 -R o/r --undo'])
        lines = self.watch(APPROVED, draft_ok=False, drafts='true\nfalse\nfalse', states='OPEN\nOPEN\nCLOSED')
        self.assertFalse(any('DRAFT AGAIN' in line for line in lines), 'the same head, no conflict: it stays ready')

    def test_a_conflict_after_ready_makes_it_a_draft_again(self):
        lines = self.watch(APPROVED, draft_ok=False, drafts='true\nfalse\nfalse', mergeables='MERGEABLE\nCONFLICTING\nCONFLICTING\n', states='OPEN\nOPEN\nCLOSED')
        self.assertIn('ship: DRAFT AGAIN #7 1111111 (a conflict: no longer ready to merge)', lines)
        self.assertEqual(self.flips, ['pr ready 7 -R o/r', 'pr ready 7 -R o/r --undo'])

if __name__ == '__main__':
    unittest.main()

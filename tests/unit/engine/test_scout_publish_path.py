"""The central scout's publish path end to end with every network piece replaced (seconds, no CI run): the checks, the publish, and the board pass's own job.
Why: 24 Oct 2026 the board pass was merged without ever running its path; CI showed it silently skipped (the checks used all the time) and a first fix
used a name before its import. This drives scout.main's --publish-index branch, so both would have failed here. Skill: check-central-scout-locally."""
import contextlib
import io
import json
import os
import sqlite3
import sys
import tempfile
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from src import scout, scout_boards, scout_carry, scout_core, scout_overrun, scout_workable, trial
from src.ai import cost


class PublishPathTest(unittest.TestCase):
    def run_main(self, board_run, seed=lambda *a, **k: 0, flags=()):
        feed = {'company': 'Acme', 'ats': 'greenhouse', 'slug': 'acme', 'countries': ['ch'], 'jobs': 3}
        seen = self.seen = {}

        def build_index(db, sources, **kwargs):
            seen['check_deadline'] = kwargs['deadline']
            return [feed], []
        patches = [mock.patch.dict(os.environ, {'INDEX_PUBLISH_KEY': 'k', 'JOBADABRA_INDEX_URL': 'http://127.0.0.1:1/api/index',
                                             'JOB_STARTED_AT': str(int(time.time()) - 20 * 60)}),   # the job began 20 min ago: the publish deadline is near, as in a slow run
                   mock.patch.object(scout, 'employer_store', lambda: None), mock.patch.object(scout, 'synced_key', lambda stores: False), mock.patch.object(trial, 'pause_run', lambda *a, **k: False),
                   mock.patch.object(scout, 'run', lambda *a, **k: ({}, [])), mock.patch.object(scout, 'telegram_summary', lambda *a, **k: 'summary'),
                   mock.patch.object(scout, 'fetch_contributions', lambda *a, **k: ([], {})),
                   mock.patch.object(scout.employer_index, 'fresh_nofeed', lambda dead: {}),
                   mock.patch.object(scout, 'build_index', build_index), mock.patch.object(scout_carry, 'seed', seed),
                   mock.patch.object(scout, 'market_coverage', lambda *a, **k: []),
                   mock.patch.object(scout, 'central_stats', lambda *a, **k: {'market': []}),
                   mock.patch.object(scout, 'fetch_boards', lambda *a, **k: []), mock.patch.object(scout, 'board_stats', lambda *a, **k: []),
                   mock.patch.object(scout, 'publish_index', lambda feeds, *a, **k: seen.setdefault('board_facts', k.get('board_facts')) or len(feeds)),
                   mock.patch.object(scout, 'publish_summary', lambda *a, **k: 'summary'), mock.patch.object(scout, 'dead_ends', lambda *a, **k: []),
                   mock.patch.object(scout, 'run_record', lambda *a, **k: {}),
                   mock.patch.object(scout_boards, 'run', board_run),
                   mock.patch.object(scout_workable, 'run', lambda db, feeds, deadline, trial: seen.setdefault('workable', ([f['slug'] for f in feeds], trial))),   # never the real feed
                   mock.patch.object(scout_overrun, 'arm', lambda *a, **k: None)]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)
        self.addCleanup(setattr, scout_core, 'CENTRAL', scout_core.CENTRAL)
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(sys, 'argv', ['scout', '--batch', '1', '--publish-index', *flags, '--db', str(Path(tmp) / 'jobs.sqlite')]):
            scout.main()
        return seen

    def test_an_empty_cache_and_an_unread_index_publish_nothing(self):
        """#2915: the real seed on an empty store, its index out of reach (127.0.0.1:1): no feed is checked and nothing goes up."""
        with self.assertRaises(SystemExit) as stopped, contextlib.redirect_stdout(io.StringIO()):
            self.run_main(lambda db, **kwargs: self.fail('the board pass ran'), seed=scout_carry.seed)
        self.assertTrue(stopped.exception.code, 'the job must end red, so the owner is told')
        self.assertEqual(self.seen, {}, 'neither the checks nor the publish ran')

    def test_the_calls_by_topic_are_in_the_log_even_when_a_stuck_check_ends_the_process(self):
        """Why (#2915): a stuck check leaves through os._exit, which skips atexit; decide's own line never reached a central run's log."""
        out, at_the_leave = io.StringIO(), []
        leave = mock.patch.object(scout_overrun, 'leave_if_stuck', lambda: at_the_leave.append(out.getvalue()))
        with mock.patch.dict(cost.TOPICS, {'geo': 3}, clear=True), leave, contextlib.redirect_stdout(out):
            self.run_main(lambda db, **kwargs: [])
        self.assertEqual(len(at_the_leave), 1, 'the run reached the leave')
        self.assertIn('AI calls by topic: geo 3', at_the_leave[0])

    def test_the_run_publishes_the_kept_board_facts_and_never_runs_the_board_pass(self):
        """Why (12 Nov 2026, owner: "own job"): run last inside this run, the pass found the run's AI calls spent by the passes before it (lab France run,
        "its AI calls: 1 of 24", then every call refused at the relay's cap). The board pass is its own job; this run only publishes what it kept."""
        db_facts = [{'host': 'a.example', 'url': 'https://a.example/q={role}', 'country': 'md', 'families': ['sales_retail'], 'local_jobs': 4}]
        with mock.patch.object(scout_boards, 'facts', lambda db: db_facts):
            seen = self.run_main(lambda db, **kwargs: self.fail('the scout run ran the board pass'))
        self.assertEqual(seen['board_facts'], db_facts, 'the facts the board pass job kept go out with the index')
        self.assertGreater(seen['check_deadline'], scout_overrun.publish_deadline(time.monotonic()) - 5, 'the feed checks keep the time up to the publish: no reserve for a pass')

    def test_the_board_pass_job_runs_the_pass_alone(self):
        calls, flags = [], []
        build = mock.patch.object(scout, 'build_index', lambda *a, **k: flags.append('feeds') or ([], []))
        with build, mock.patch.dict(os.environ, {'SCOUT_BOARD_COUNTRY': 'Moldova', 'SCOUT_BOARD_KINDS': 'Trades, education'}), mock.patch.object(scout_boards, 'run', lambda db, **kwargs: calls.append(kwargs) or []), \
                tempfile.TemporaryDirectory() as tmp, mock.patch.object(sys, 'argv', ['scout', '--board-pass', '--db', str(Path(tmp) / 'jobs.sqlite')]):
            self.addCleanup(setattr, scout_core, 'CENTRAL', scout_core.CENTRAL)
            self.assertEqual(scout.main(), 0)
            self.assertTrue(scout_core.CENTRAL, "the pass asks the AI as the central scout, on the cap its job's relay sets")
        self.assertEqual((calls, flags), ([{'named': 'md', 'kinds': ['trades', 'education']}], []), 'the pass ran once, for the country and the kinds of work named by hand, and no feed was checked')

    def test_a_trial_run_does_everything_but_upload_the_index(self):
        """Why (sk, 11 Nov 2026): a by-hand trial of an unmerged branch (lab central-scout.yml engine_ref) reads the live index and must never write it. Guard: data."""
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            trial_seen = self.run_main(lambda db, **kwargs: [], flags=['--no-upload'])
        self.assertIn('check_deadline', trial_seen, 'the feeds were checked as in a real run')
        self.assertNotIn('board_facts', trial_seen, 'publish_index was never called')
        self.assertTrue(trial_seen['workable'][1], 'the Workable count is told this is a trial')
        self.assertIn('nothing was uploaded', out.getvalue())

    def test_without_the_flag_the_index_is_published(self):
        seen = self.run_main(lambda db, **kwargs: [])
        self.assertIn('board_facts', seen)
        self.assertEqual(seen['workable'], (['acme'], False), 'the Workable count follows the upload')

    def test_a_board_fact_goes_up_with_the_day_it_was_read(self):
        """Why (14 Nov 2026, zb for sa, #4346): a fact went up with no read day and the site stored the publish date, so a board board discovery read on 13 Nov
        was served dated 14 Nov and every publish moved its day forward. Played through the publish over board discovery's own database (SCOUT_BOARD_DB)."""
        read = (datetime.now(timezone.utc).date() - timedelta(days=1)).isoformat()  # clock: relative, the publish reads facts on the real date (scout_boards.facts today=None)
        with tempfile.TemporaryDirectory() as tmp:
            beside = str(Path(tmp) / 'boards.sqlite')
            with sqlite3.connect(beside) as db:
                scout_boards.ensure(db)
                db.execute('INSERT INTO scout_board_facts (host, country, url, families, local_jobs, read_at, family_jobs) VALUES (?, ?, ?, ?, ?, ?, ?)',
                           ('board.example', 'hr', 'https://board.example/posao/{role}', 'marketing_social', 7, read, json.dumps({'marketing_social': 7})))
            with mock.patch.dict(os.environ, {'SCOUT_BOARD_DB': beside}), contextlib.redirect_stdout(io.StringIO()):
                seen = self.run_main(lambda db, **kwargs: [])
        self.assertEqual([(fact['host'], fact.get('day')) for fact in seen['board_facts']], [('board.example', read)])


if __name__ == '__main__':
    unittest.main()

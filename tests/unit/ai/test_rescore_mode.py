"""The Re-score run (mode rescore) gives a new score to the jobs that already have an old one and does nothing else: no crawl, no reading, no new job
(3 Nov 2026, owner via the coordinator: "if those jobs are already in the jobs list that the users sees, and we just need to rescore, then that should not
be handled by find jobs at all"). Played with a real store, the real score queue and a fake AI; the network is forbidden."""
import json
import os
import socket
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from src import daily_helpers, store, time_budget
from src.ai import engine, score
from src.daily_args import build_parser
from src.daily_modes import rescore_mode
from src.stores import memory
from tests.unit.ai.test_score import fit
from tests.unit.ai.test_score_scope import EDITED, PROFILE, job_row


class Client:
    def __init__(self):
        self.messages, self.titles = self, []

    def create(self, **params):
        self.titles.append(json.dumps(params['messages'][0]['content']))
        return SimpleNamespace(stop_reason='end_turn', content=[SimpleNamespace(type='text', text=json.dumps(fit(70)))],
                               usage=SimpleNamespace(input_tokens=1, output_tokens=1, cache_read_input_tokens=0))


class RescoreModeTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.stores = memory.open_store()
        self.stores.texts.set('profile', PROFILE)
        self.client = Client()
        self.addCleanup(time_budget.start, 0)
        time_budget.start(0)
        for patch in (mock.patch.dict(os.environ, {'JOBADABRA_DATA_DIR': str(self.root), 'JOBADABRA_CONFIG_DIR': str(self.root)}),
                      mock.patch.object(socket.socket, 'connect', side_effect=AssertionError('network forbidden')),
                      mock.patch.object(engine, 'client', return_value=self.client), mock.patch.object(engine, 'ready', return_value=True),
                      mock.patch.object(daily_helpers, 'REPORTS', self.root), mock.patch('src.paths.local_profile', return_value=None)):
            patch.start()
            self.addCleanup(patch.stop)
        self.db_path = self.root / 'jobs.sqlite'
        with store.connect(self.db_path) as db:
            store.import_watch_report(db, {'jobs': [job_row(n) for n in range(1, 5)]})
            self.jobs = sorted(store.digest_jobs(db, only_new=False), key=lambda job: job['title'])   # the store's order is not promised: SRE 1-3 are the first three by title
            for job in self.jobs[:3]:   # jobs 1-3 are in the list with a score made from the first Profile; job 4 was found and never scored
                score.save(db, job, 'm', fit(80), score.scoring_profile(PROFILE))

    def run_mode(self, *extra):
        args = build_parser('test').parse_args(['--mode', 'rescore', '--score-max', '60', '--db', str(self.db_path), *extra])
        return rescore_mode(args, self.stores)

    def fits(self):
        with store.connect(self.db_path) as db:
            return {job['title']: (score.load(db).get(job['id']) or {}).get('score') for job in self.jobs}

    def test_the_mode_is_one_the_engine_accepts(self):
        self.assertIn('rescore', daily_helpers.MODES)

    def test_old_scores_are_replaced_and_a_never_scored_job_is_left_to_find_jobs(self):
        self.stores.texts.set('profile', EDITED)   # the Profile changed: jobs 1-3 are old scores
        self.assertEqual(self.run_mode(), 0)
        self.assertEqual(self.fits(), {'SRE 1': 70, 'SRE 2': 70, 'SRE 3': 70, 'SRE 4': None})
        self.assertEqual(len(self.client.titles), 3, 'one AI call per old score, none for the new job')

    def test_nothing_old_calls_no_ai(self):
        self.assertEqual(self.run_mode(), 0)
        self.assertEqual(self.client.titles, [])
        self.assertEqual(self.fits(), {'SRE 1': 80, 'SRE 2': 80, 'SRE 3': 80, 'SRE 4': None})

    def test_newly_read_facts_alone_are_not_re_scored(self):
        with store.connect(self.db_path) as db:   # the reading step ran after the scores on every search: facts exist, the Profile is unchanged
            from src.ai import enrich
            enrich.load(db)   # creates the table
            for job in self.jobs[:3]:
                enrich.save(db, job, 'claude-haiku-4-5', {'languages': [{'language': 'English', 'level': 'preferred'}]})
        self.assertEqual(self.run_mode(), 0)
        self.assertEqual(self.client.titles, [])

    def test_the_run_scores_at_most_score_max(self):
        self.stores.texts.set('profile', EDITED)
        self.run_mode()
        self.assertEqual(len(self.client.titles), 3)
        self.client.titles.clear()
        self.stores.texts.set('profile', EDITED + '- Terraform\n')
        self.assertEqual(self.run_cap(2), 2, 'the cap holds; the third stays old for the next Re-score')

    def run_cap(self, cap):
        args = build_parser('test').parse_args(['--mode', 'rescore', '--score-max', str(cap), '--db', str(self.db_path)])
        rescore_mode(args, self.stores)
        return len(self.client.titles)


    # One job, asked by the person: the ring's refresh mark or the job menu's Re-score (owner, 13 Dec 2026: "clicking on this should re-score").
    def test_one_asked_job_is_scored_again_even_when_its_score_is_current(self):
        from src.notion.client import job_code
        self.assertEqual(self.run_mode('--job', job_code(self.jobs[1]['url'])), 0)
        self.assertEqual(self.fits(), {'SRE 1': 80, 'SRE 2': 70, 'SRE 3': 80, 'SRE 4': None})
        self.assertEqual(len(self.client.titles), 1, 'one job, one AI call')

    def test_one_asked_job_leaves_the_other_old_scores_for_the_big_re_score(self):
        from src.notion.client import job_code
        self.stores.texts.set('profile', EDITED)
        self.run_mode('--job', job_code(self.jobs[0]['url']))
        self.assertEqual(self.fits(), {'SRE 1': 70, 'SRE 2': 80, 'SRE 3': 80, 'SRE 4': None})

    def test_a_re_score_the_ai_did_not_answer_keeps_the_score_and_its_state(self):
        from src.notion.client import job_code
        hashes = lambda: self.read('SELECT job_id, input_hash FROM scores ORDER BY job_id')
        before = hashes()
        with mock.patch.object(self.client, 'create', side_effect=RuntimeError('no answer')):
            try:
                self.run_mode('--job', job_code(self.jobs[1]['url']))
            except Exception:  # noqa: BLE001 — how the run ends is the scorer's; the stored score is what this checks
                pass
        self.assertEqual(self.fits()['SRE 2'], 80)
        self.assertEqual(hashes(), before, 'a current score is not turned into an old one by a failed try')

    def test_a_job_with_no_score_or_unknown_calls_no_ai(self):
        from src.notion.client import job_code
        self.run_mode('--job', job_code(self.jobs[3]['url']))
        self.run_mode('--job', 'deadbeef')
        self.assertEqual(self.client.titles, [])

    def read(self, sql):
        with store.connect(self.db_path) as db:
            return [tuple(row) for row in db.execute(sql)]


if __name__ == '__main__':
    unittest.main()

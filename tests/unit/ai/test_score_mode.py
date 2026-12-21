"""The scoring queue (mode score) scores the jobs Find jobs found and had no time to score, best first, and does nothing else: no crawl, no new job, no
old score replaced (owner, 11 Nov 2026, asked via AskUserQuestion: "After the run, own queue (Recommended)"; "Keep 60, rest show 'Score' (Recommended)").
Played with a real store, the real score queue and a fake AI; the network is forbidden."""
import contextlib
import io
import json
import os
import socket
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src import daily_helpers, store, time_budget
from src.ai import engine, score
from src.daily_args import build_parser
from src.daily_modes import score_mode
from src.notion.client import job_code
from src.stores import memory
from tests.unit.ai.test_rescore_mode import Client
from tests.unit.ai.test_score import fit
from tests.unit.ai.test_score_scope import PROFILE, job_row


class ScoreModeTests(unittest.TestCase):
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
            store.import_watch_report(db, {'jobs': [job_row(n) for n in range(1, 8)]})
            self.jobs = sorted(store.digest_jobs(db, only_new=False), key=lambda job: job['title'])   # the store's order is not promised
            score.save(db, self.jobs[0], 'm', fit(80), score.scoring_profile(PROFILE))   # SRE 1 has its score; SRE 2-7 were found and never scored

    def run_mode(self, cap=60):
        args = build_parser('test').parse_args(['--mode', 'score', '--score-max', str(cap), '--db', str(self.db_path)])
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            code = score_mode(args, self.stores)
        return code, said.getvalue().splitlines()

    def test_send_digest_lists_only_good_jobs_scored_by_this_run_then_nothing_on_repeat(self):
        from types import SimpleNamespace

        replies = iter([80, 40])
        client = Client()
        run_statuses = []
        client.create = lambda **params: SimpleNamespace(stop_reason='end_turn', content=[SimpleNamespace(type='text', text=json.dumps(fit(next(replies))))],
                                                          usage=SimpleNamespace(input_tokens=1, output_tokens=1, cache_read_input_tokens=0))
        sent = []
        before = self.fits()
        with mock.patch.object(engine, 'client', return_value=client), \
                mock.patch('src.daily_search_reporting.send_messages', side_effect=lambda messages, keyboards, token, chat: sent.extend(messages) or None), \
                mock.patch('src.telegram.credentials', return_value=('token', 'chat')), \
                mock.patch('src.daily_helpers.save_run', side_effect=lambda run: run_statuses.append(run.get('telegram'))):
            args = build_parser('test').parse_args(['--mode', 'score', '--score-max', '2', '--db', str(self.db_path), '--send'])
            with contextlib.redirect_stdout(io.StringIO()):
                score_mode(args, self.stores)
            self.assertEqual(len(sent), 1)
            fits = self.fits()
            good_title = next(title for title, value in fits.items() if value == 80 and before[title] is None)
            low_title = next(title for title, value in fits.items() if value == 40 and before[title] is None)
            self.assertIn(good_title, sent[0])
            self.assertNotIn(low_title, sent[0])
            sent.clear()
            with contextlib.redirect_stdout(io.StringIO()):
                score_mode(args, self.stores)
        self.assertEqual(sent, [], 'a second queue run has no newly scored jobs to send')
        self.assertEqual(run_statuses[0], 'sent 1 message(s), 1 new')
        self.assertEqual(run_statuses[1], 'nothing new; not sent')
        with store.connect(self.db_path) as db:
            marked = {row[0] for row in db.execute('SELECT job_id FROM shown')}
        self.assertIn(next(job['id'] for job in self.jobs if job['title'] == good_title), marked)
        self.assertNotIn(next(job['id'] for job in self.jobs if job['title'] == low_title), marked)

    def test_refused_queue_digest_does_not_mark_jobs_shown(self):
        statuses = []
        with mock.patch('src.daily_search_reporting.send_messages', return_value='Telegram refused it') as sender, \
                mock.patch('src.telegram.credentials', return_value=('token', 'chat')), \
                mock.patch('src.daily_helpers.save_run', side_effect=lambda run: statuses.append(run.get('telegram'))):
            args = build_parser('test').parse_args(['--mode', 'score', '--score-max', '1', '--db', str(self.db_path), '--send'])
            with contextlib.redirect_stdout(io.StringIO()):
                score_mode(args, self.stores)
        sender.assert_called_once()
        self.assertEqual(statuses, ['not sent: Telegram refused it'])
        with store.connect(self.db_path) as db:
            table = db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='shown'").fetchone()
            self.assertFalse(table and db.execute('SELECT COUNT(*) FROM shown').fetchone()[0], 'refused delivery must leave all queue jobs unshown')

    def test_search_digest_shown_job_is_not_repeated_by_the_scoring_queue(self):
        from src import digest

        with store.connect(self.db_path) as db:
            # The clock's second passed while SRE 4 to 7 were saved: they are the newest, so the queue starts with one of them (seen on CI, 21 Dec 2026, #5080).
            db.execute("UPDATE jobs SET last_seen_at='2099-01-01T00:00:00+00:00' WHERE title >= 'SRE 4'")
            first = score.queue(db, store.digest_jobs(db, only_new=False), PROFILE, scope='new')[0]
            digest.mark_shown(db, [first['id']], seed=123)
        sent = []
        with mock.patch('src.daily_search_reporting.send_messages', side_effect=lambda messages, keyboards, token, chat: sent.extend(messages) or None), \
                mock.patch('src.telegram.credentials', return_value=('token', 'chat')):
            args = build_parser('test').parse_args(['--mode', 'score', '--score-max', '1', '--db', str(self.db_path), '--send'])
            with contextlib.redirect_stdout(io.StringIO()):
                score_mode(args, self.stores)
        self.assertEqual(sent, [], 'the search digest already told the person about this queue job')
        with store.connect(self.db_path) as db:
            self.assertEqual(db.execute('SELECT times FROM shown WHERE job_id=?', (first['id'],)).fetchone()[0], 1)
        self.assertIsNotNone(self.fits()[first['title']], 'positive control: the job already shown is the one this run scored')

    def test_queue_next_button_saves_its_scored_job_scope(self):
        from types import SimpleNamespace
        from src import digest

        with store.connect(self.db_path) as db:
            store.import_watch_report(db, {'jobs': [job_row(n) for n in range(8, 21)]})
            jobs = store.digest_jobs(db, limit=100, only_new=False)
            queue_ids = {job['id'] for job in score.queue(db, jobs, PROFILE, scope='new')[:12]}
        client = Client()
        client.create = lambda **params: SimpleNamespace(stop_reason='end_turn', content=[SimpleNamespace(type='text', text=json.dumps(fit(80)))],
                                                          usage=SimpleNamespace(input_tokens=1, output_tokens=1, cache_read_input_tokens=0))
        sent = []
        with mock.patch.object(engine, 'client', return_value=client), \
                mock.patch('src.daily_search_reporting.send_messages', side_effect=lambda messages, keyboards, token, chat: sent.append((messages, keyboards)) or None), \
                mock.patch('src.telegram.credentials', return_value=('token', 'chat')):
            args = build_parser('test').parse_args(['--mode', 'score', '--score-max', '12', '--db', str(self.db_path), '--send'])
            with contextlib.redirect_stdout(io.StringIO()):
                score_mode(args, self.stores)
        self.assertEqual(len(sent), 1)
        next_button = sent[0][1][0]['inline_keyboard'][-1][0]['callback_data']
        _, raw_seed, page = next_button.split(':')
        self.assertEqual(page, '2')
        with store.connect(self.db_path) as db:
            self.assertEqual(set(digest.page_scope(db, int(raw_seed))['ids']), queue_ids)

    def test_queue_digest_page_order_stays_stable_after_first_page_is_marked(self):
        from src import digest

        with store.connect(self.db_path) as db:
            store.import_watch_report(db, {'jobs': [job_row(n) for n in range(8, 20)]})
            jobs = [job for job in store.digest_jobs(db, limit=100, only_new=False) if 8 <= int(job['title'].split()[-1]) <= 19]
            ids = {job['id'] for job in jobs}
            for job in jobs:
                score.save(db, job, 'm', fit(80), score.scoring_profile(PROFILE))
            first = []
            digest.build_digest(db, limit=50, page=1, seed=777, shown_ids=first, hide_unscored=True, only_ids=ids)
            digest.mark_shown(db, first, seed=777)
            second = []
            digest.build_digest(db, limit=50, page=2, seed=777, shown_ids=second, hide_unscored=True, only_ids=ids)
        self.assertEqual(len(first), 10)
        self.assertEqual(set(first) & set(second), set(), 'the Next page cannot repeat jobs from the first queue page')
        self.assertEqual(set(first) | set(second), ids, 'the remaining queue jobs stay reachable on the Next page')

    def test_queue_next_keeps_its_ranking_after_another_digest_is_sent(self):
        from src import digest

        with store.connect(self.db_path) as db:
            store.import_watch_report(db, {'jobs': [job_row(n) for n in range(8, 20)]})
            jobs = [job for job in store.digest_jobs(db, limit=100, only_new=False) if 8 <= int(job['title'].split()[-1]) <= 19]
            ids = {job['id'] for job in jobs}
            for job in jobs:
                score.save(db, job, 'm', fit(80), score.scoring_profile(PROFILE))
            seed = 777
            since = digest.last_sent(db, exclude_seed=seed)
            recent = digest.recently_shown(db, seed)
            first = []
            digest.build_digest(db, limit=50, page=1, seed=seed, shown_ids=first, hide_unscored=True,
                                only_ids=ids, since_override=since, recent_override=recent)
            digest.save_page_scope(db, seed, ids, since=since, recent_ids=recent)
            expected_second = []
            digest.build_digest(db, limit=50, page=2, seed=seed, shown_ids=expected_second, hide_unscored=True,
                                only_ids=ids, since_override=since, recent_override=recent)
            digest.mark_shown(db, first, seed=seed)
            # A separate digest marks the queue jobs meanwhile, changing both the new/older split and rotation.
            digest.mark_shown(db, [sorted(ids - set(first))[0]], seed=888)
            scope = digest.page_scope(db, seed)
            second = []
            digest.build_digest(db, limit=50, page=2, seed=seed, shown_ids=second, hide_unscored=True,
                                only_ids=set(scope['ids']), since_override=scope['since'],
                                recent_override=set(scope['recent']))
        overlap = set(first) & set(second)
        self.assertEqual(overlap, set(), 'a separate digest cannot reorder the queue continuation')
        self.assertEqual(set(first) | set(second), ids, 'every queued job remains reachable exactly once')
        self.assertEqual(second, expected_second, 'the saved first-page ranking must survive another digest send')

    def fits(self):
        with store.connect(self.db_path) as db:
            return {job['title']: (score.load(db).get(job['id']) or {}).get('score') for job in self.jobs}

    def test_the_mode_is_one_the_engine_accepts(self):
        self.assertIn('score', daily_helpers.MODES)

    def test_found_jobs_get_their_score_and_a_scored_job_is_left_alone(self):
        code, _ = self.run_mode()
        self.assertEqual(code, 0)
        self.assertEqual(self.fits(), {'SRE 1': 80, **{f'SRE {n}': 70 for n in range(2, 8)}})
        self.assertEqual(len(self.client.titles), 6, 'one AI call per found job, none for the job that has a score')

    def test_the_ceiling_holds_and_the_rest_wait(self):
        _, lines = self.run_mode(cap=2)
        self.assertEqual(len(self.client.titles), 2)
        self.assertEqual(sum(1 for value in self.fits().values() if value is None), 4, 'the four past the ceiling stay listed, unscored')
        told = json.loads(next(line for line in lines if line.startswith('Score queue: '))[len('Score queue: '):])
        self.assertEqual((len(told['queue']), told['left']), (2, 4), 'the app is told who is in the queue and how many are past it')

    def test_a_connection_error_leaves_jobs_for_next_check_with_its_reason(self):
        import sys
        from types import SimpleNamespace

        # CI leaves the optional provider SDK out. Preserve its type relationships at our import boundary.
        status_error = type('APIStatusError', (Exception,), {})
        sdk = SimpleNamespace(APIConnectionError=ConnectionError, APIStatusError=status_error,
                              RateLimitError=type('RateLimitError', (status_error,), {}),
                              InternalServerError=type('InternalServerError', (status_error,), {}))
        self.client.create = mock.Mock(side_effect=ConnectionError())
        with mock.patch.dict(sys.modules, {'anthropic': sdk}):
            code, lines = self.run_mode(cap=3)
        self.assertEqual(code, 0)
        self.assertIn('Warning: AI unavailable (the connection to the AI service was interrupted), 3 job(s) left for the next check', lines)
        self.assertEqual(self.fits(), {'SRE 1': 80, **{f'SRE {n}': None for n in range(2, 8)}})

    def test_the_app_is_told_the_queue_in_order_and_who_is_scored_now(self):
        _, lines = self.run_mode()
        told = json.loads(next(line for line in lines if line.startswith('Score queue: '))[len('Score queue: '):])
        codes = {job_code(job['url']) for job in self.jobs[1:]}
        self.assertEqual(set(told['queue']), codes)
        now = [code for line in lines if line.startswith('Scoring now: ') for code in line[len('Scoring now: '):].split(',')]
        self.assertEqual(now, told['queue'], 'every queued job is announced once, in the queue\'s own order, before its score is asked')

    def test_nothing_waiting_calls_no_ai(self):
        self.run_mode()
        self.client.titles.clear()
        code, lines = self.run_mode()
        self.assertEqual((code, self.client.titles), (0, []))
        self.assertEqual(json.loads(next(line for line in lines if line.startswith('Score queue: '))[len('Score queue: '):]), {'queue': [], 'left': 0})

    def test_a_job_the_search_had_no_time_to_judge_is_checked_listed_and_scored_by_the_queue(self):
        """Owner, 12 Nov 2026 (asked via AskUserQuestion: "Yes, build it (Recommended)"): a board that came back after the AI's stop had its jobs dropped; they wait now and the
        queue lists them before it scores. The app is told the count for its bar (owner: "Yes, one bar, a count (Recommended)")."""
        from contextlib import closing
        from datetime import datetime, timezone
        from src.ai import title_triage
        from src.paths import load_search_config
        from src.sources import feed_places, feeds, waiting_jobs
        late = {'company': 'Example', 'id': 'late', 'title': 'SRE late', 'location': 'Zurich', 'url': 'https://board.example.test/late', 'description': 'Kubernetes.',
                'date_posted': '', 'remote': False, 'salary': ''}
        with closing(feeds.database(self.db_path)) as feed_db, mock.patch.object(waiting_jobs, '_worth', return_value=True):
            waiting_jobs.keep(feed_db, 'Example board', [late], datetime(2026, 11, 12, tzinfo=timezone.utc), search=load_search_config())
        with mock.patch.object(title_triage, 'decide', lambda titles, search, **kw: {feeds.title_key(title): True for title in titles}), \
                mock.patch.object(feed_places, 'place_jobs'), mock.patch.object(feeds, 'placing', return_value=True), mock.patch.object(feeds, 'wanted_location', return_value=True):   # the AI's own yes lists it
            code, lines = self.run_mode()
        self.assertEqual(code, 0)
        checks = [line for line in lines if line.startswith('Check queue: ')]
        self.assertEqual((checks[0], checks[-1]), ('Check queue: {"waiting": 1, "done": 0}', 'Check queue: done'))
        self.assertLess(lines.index(checks[-1]), next(n for n, line in enumerate(lines) if line.startswith('Score queue: ')), 'checked first: the queue scores what it just listed')
        with store.connect(self.db_path) as db:
            listed = {job['title']: (score.load(db).get(job['id']) or {}).get('score') for job in store.digest_jobs(db, only_new=False)}
            self.assertEqual(listed.get('SRE late'), 70, 'listed and scored in the same queue')
        with closing(feeds.database(self.db_path)) as feed_db:
            self.assertEqual(waiting_jobs.count(feed_db, load_search_config()), 0)

    def test_with_nothing_waiting_the_app_is_still_told_the_check_ended(self):
        _, lines = self.run_mode()
        self.assertEqual([line for line in lines if line.startswith('Check queue: ')], ['Check queue: done'])


if __name__ == '__main__':
    unittest.main()

"""Scheduled search and Focus stay clear and complete when Notion cannot be reached."""
import contextlib
import io
import json
import sqlite3
import tempfile
import unittest
import urllib.error
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from src import daily_helpers, daily_search, daily_search_reporting, daily_search_scoring, field_redraft, focus, notion_outage, run_log, store_access
from src.notion import client, cron_report


class NotionOfflineTests(unittest.TestCase):
    def setUp(self):
        notion_outage.reset_process()

    def test_successful_notion_profile_read_replaces_the_private_last_copy(self):
        stores = SimpleNamespace(name='notion', texts=SimpleNamespace(plain=mock.Mock(return_value='Private candidate profile.')))
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(store_access, 'profile_copy_path', return_value=Path(folder) / 'profile-copy.json'), \
                contextlib.redirect_stdout(io.StringIO()) as output:
            self.assertEqual(store_access.profile_source(stores)(), 'Private candidate profile.')
            copy = json.loads(store_access.profile_copy_path().read_text(encoding='utf-8'))
        self.assertEqual(copy['text'], 'Private candidate profile.')
        self.assertRegex(copy['saved_at'], r'^\d{4}-\d{2}-\d{2}T')
        self.assertNotIn('Private candidate profile', output.getvalue())

    def test_search_scores_against_the_last_profile_copy_when_notion_is_unreachable(self):
        offline = urllib.error.URLError('temporary failure')
        stores = SimpleNamespace(name='notion', texts=SimpleNamespace(plain=mock.Mock(side_effect=offline)))
        run = {'warnings': []}
        args = SimpleNamespace(score_max=5, _run_report=run)
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(store_access, 'profile_copy_path', return_value=Path(folder) / 'profile-copy.json'):
            store_access.profile_copy_path().write_text(json.dumps({'text': 'A saved profile used for scoring.', 'saved_at': '2026-11-24T08:00:00+00:00'}), encoding='utf-8')
            with contextlib.redirect_stdout(io.StringIO()):
                profile = daily_helpers.scoring_plan(args, stores)
            self.assertEqual(profile(), 'A saved profile used for scoring.')
        self.assertIn('Profile from the last copy (', run['warnings'][0])
        self.assertIn('Notion could not be reached', run['warnings'][0])
        self.assertIn(f'Warning: {run["warnings"][0]}', cron_report.report_lines({'mode': 'scheduled', 'warnings': run['warnings']}))
        scored_against = []
        args = SimpleNamespace(score_max=5, mode='scheduled')
        stores = SimpleNamespace(name='notion')
        with mock.patch.object(daily_search_scoring, 'to_score', return_value=[{'id': 'job-1'}]), \
                mock.patch.object(daily_search_scoring.score, 'run', side_effect=lambda _db, _jobs, text, *_a, **_k: scored_against.append(text) or 'Scored 1'):
            daily_search_scoring.score_candidates(args, stores, object(), run, profile, frozenset(), frozenset(), None, 0, object())
        self.assertEqual(scored_against, ['A saved profile used for scoring.'])

    def test_search_without_profile_copy_warns_and_returns_no_profile(self):
        stores = SimpleNamespace(name='notion', texts=SimpleNamespace(plain=mock.Mock(side_effect=urllib.error.URLError('offline'))))
        run = {'warnings': []}
        args = SimpleNamespace(score_max=5, _run_report=run)
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(store_access, 'profile_copy_path', return_value=Path(folder) / 'profile-copy.json'), \
                contextlib.redirect_stdout(io.StringIO()) as output:
            profile = daily_helpers.scoring_plan(args, stores)
        self.assertIsNone(profile)
        self.assertEqual(len(output.getvalue().splitlines()), 1)
        self.assertIn('Profile could not be read from Notion', output.getvalue())
        self.assertEqual(len(run['warnings']), 1)

    def test_search_without_profile_copy_exits_cleanly_and_reports_one_line(self):
        stores = SimpleNamespace(name='notion', texts=SimpleNamespace(plain=mock.Mock(side_effect=urllib.error.URLError('offline'))))
        args = SimpleNamespace(mode='more', score_max=5, db=':memory:', only_visits=False, first_jobs=False,
                               seed=1, limit=10, page=1, log_run=False, send=False)
        run = {'warnings': []}
        context = mock.MagicMock()
        context.__enter__.return_value = object()
        scored_with = []
        finished_with = []
        def finish(*values):
            finished_with.append(values[2])
            return 0
        patches = [
            mock.patch.object(daily_search, 'new_cron_run', return_value=run),
            mock.patch.object(daily_search, 'check_budget', return_value=None),
            mock.patch.object(daily_search, 'start_sources'),
            mock.patch.object(daily_search, 'application_stages', return_value=(frozenset(), frozenset(), frozenset(), {})),
            mock.patch.object(daily_search, 'starter_sources', return_value=[]),
            mock.patch.object(daily_search.store, 'connect', return_value=context),
            mock.patch.object(daily_search, 'filter_jobs', return_value=[]),
            mock.patch.object(daily_search, 'backfill_descriptions'),
            mock.patch.object(daily_search, 'score_jobs', side_effect=lambda *values: scored_with.append(values[4])),
            mock.patch.object(daily_search, 'keep_late_apis'),
            mock.patch.object(daily_search, 'keep_late_boards'),
            mock.patch.object(daily_search, 'save_matches', return_value=None),
            mock.patch.object(daily_search, 'scheduled_updates'),
            mock.patch.object(daily_search.digest, 'build_digest', return_value=([], 0, [])),
            mock.patch.object(daily_search.digest, 'page_scope', return_value=None),   # the stub db has no tables; the Next-page scope (#4457) is read here
            mock.patch.object(daily_search, 'leave_early_reads'),
            mock.patch.object(daily_search.resume, 'save'),
            mock.patch.object(daily_search, 'finish_search', side_effect=finish),
        ]
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(store_access, 'profile_copy_path', return_value=Path(folder) / 'profile-copy.json'), \
                contextlib.redirect_stdout(io.StringIO()) as output, contextlib.ExitStack() as stack:
            for patcher in patches:
                stack.enter_context(patcher)
            code = daily_search.search(args, stores)
        self.assertEqual(code, 0)
        self.assertEqual(scored_with, [None])
        self.assertEqual(len(output.getvalue().splitlines()), 1)
        self.assertNotIn('Traceback', output.getvalue())
        self.assertEqual(len(finished_with[0]['warnings']), 1)

    def test_outage_message_is_sent_once_after_a_day_and_resets_when_notion_answers(self):
        sent = []
        first = datetime(2026, 11, 24, 8, tzinfo=timezone.utc)
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(notion_outage, 'state_path', return_value=Path(folder) / 'outage.json'):
            sender = lambda message: sent.append(message) or {'ok': True}
            self.assertFalse(notion_outage.record(True, first, sender))
            self.assertFalse(notion_outage.record(True, first.replace(hour=20), sender))
            self.assertTrue(notion_outage.record(True, first.replace(day=25, hour=8), sender))
            self.assertFalse(notion_outage.record(True, first.replace(day=25, hour=12), sender))
            self.assertEqual(len(sent), 1)
            self.assertIn('Your searches can\'t reach Notion since', sent[0])
            notion_outage.record(False, first.replace(day=25, hour=13), sender)
            self.assertFalse(notion_outage.record(True, first.replace(day=25, hour=14), sender))
            self.assertEqual(len(sent), 1)

    def test_http_client_refusal_is_not_mistaken_for_an_unreachable_notion_service(self):
        error = urllib.error.HTTPError('https://notion.test', 401, 'Unauthorized', {}, None)
        self.assertFalse(notion_outage.is_unreachable(error))

    def test_a_successful_notion_response_ends_the_process_outage_marker(self):
        sent = []
        first = datetime(2026, 11, 24, 8, tzinfo=timezone.utc)
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(notion_outage, 'state_path', return_value=Path(folder) / 'outage.json'):
            sender = lambda message: sent.append(message) or {'ok': True}
            notion_outage.record(True, first, sender)
            notion_outage.reset_process()
            notion_outage.answered()
            self.assertFalse(notion_outage.seen())
            self.assertFalse(notion_outage.record(True, first.replace(day=25, hour=14), sender))
            self.assertEqual(sent, [])

    def test_notion_client_marks_a_real_transport_failure(self):
        def offline(_request, timeout):
            raise urllib.error.URLError('temporary failure')
        with self.assertRaises(urllib.error.URLError):
            client.Tracker('test', 'db', opener=offline, sleep=lambda _seconds: None)._request('GET', 'pages/profile')
        self.assertTrue(notion_outage.seen())

    def test_non_notion_network_failure_does_not_start_the_notion_outage_streak(self):
        error = urllib.error.URLError('site lookup failed')
        with mock.patch.object(field_redraft, 'refresh', side_effect=error), contextlib.redirect_stderr(io.StringIO()):
            self.assertFalse(field_redraft.refresh_quietly())
        self.assertFalse(notion_outage.seen())

    def test_a_5xx_answer_is_said_apart_from_no_answer(self):
        # Why (30 Dec 2026): the app holds back a run whose only trouble is no answer, so an HTTP failure must not read like one.
        refused = urllib.error.HTTPError('https://api.notion.com/v1/pages', 503, 'unavailable', None, None)
        self.assertEqual(notion_outage.said(urllib.error.URLError('offline')), 'Notion could not be reached')
        self.assertEqual(notion_outage.said(refused), 'Notion could not be reached (HTTP 503)')
        notion_outage.mark(refused)
        self.assertEqual(notion_outage.said(), 'Notion could not be reached (HTTP 503)')
        stores = SimpleNamespace(name='notion', matches=SimpleNamespace(sync=mock.Mock(side_effect=refused)))
        run = {'warnings': []}
        with mock.patch.object(daily_search, 'for_job_matches', return_value=[]), \
                mock.patch.object(daily_search.store, 'digest_jobs', return_value=[]), \
                mock.patch.object(daily_search.source_yield, 'run'), mock.patch.object(daily_search.step_yield, 'run'):
            daily_search.save_matches(SimpleNamespace(mode='scheduled', auto_kit_max=0), stores, object(), run, {}, frozenset(), frozenset(), 'start')
        self.assertEqual(run['warnings'], ['Job Matches sync skipped: Notion could not be reached (HTTP 503)'])

    def test_job_matches_write_failure_is_a_warning_and_does_not_stop_the_search(self):
        stores = SimpleNamespace(name='notion', matches=SimpleNamespace(sync=mock.Mock(side_effect=urllib.error.URLError('offline'))))
        args = SimpleNamespace(mode='scheduled', auto_kit_max=0)
        run = {'warnings': []}
        with mock.patch.object(daily_search, 'for_job_matches', return_value=[]), \
                mock.patch.object(daily_search.store, 'digest_jobs', return_value=[]), \
                mock.patch.object(daily_search.source_yield, 'run'), mock.patch.object(daily_search.step_yield, 'run'):
            self.assertEqual(daily_search.save_matches(args, stores, object(), run, {}, frozenset(), frozenset(), 'start'), set())
        self.assertEqual(len(run['warnings']), 1)
        self.assertEqual(cron_report.status({'warnings': run['warnings']}), 'Warnings')

    def test_non_transport_job_matches_errors_warn_and_leave_search_running(self):
        args = SimpleNamespace(mode='scheduled', auto_kit_max=0)
        for prepare_error, sync_error, expected in (
            (sqlite3.OperationalError(), None, 'Job Matches preparation skipped: OperationalError'),
            (None, ValueError(), 'Job Matches sync skipped: ValueError'),
        ):
            with self.subTest(warning=expected):
                sync = mock.Mock(side_effect=sync_error)
                stores = SimpleNamespace(name='notion', matches=SimpleNamespace(sync=sync))
                run = {'warnings': []}
                with mock.patch.object(daily_search, 'for_job_matches', return_value=[], side_effect=prepare_error), \
                        mock.patch.object(daily_search.store, 'digest_jobs', return_value=[]), \
                        mock.patch.object(daily_search.source_yield, 'run') as source_yield, \
                        mock.patch.object(daily_search.step_yield, 'run'):
                    daily_search.save_matches(args, stores, object(), run, {}, frozenset(), frozenset(), 'start')
                source_yield.assert_called_once()
                self.assertEqual(sync.call_count, int(prepare_error is None))
                self.assertEqual(run['warnings'], [expected])
                self.assertFalse(notion_outage.seen())

    def test_scheduled_ledger_write_failure_becomes_a_run_warning(self):
        stores = SimpleNamespace(name='notion')
        run = {'warnings': []}
        args = SimpleNamespace(mode='scheduled')
        with mock.patch.object(daily_search_reporting.ledger_store, 'sync', side_effect=urllib.error.URLError('offline')), \
                mock.patch.object(daily_search_reporting.ledger_store, 'close_gone', return_value=('No postings taken down', [])), \
                mock.patch.object(daily_search_reporting.interviews, 'sweep', return_value='No interviews to update'):
            daily_search_reporting.scheduled_updates(args, stores, run, set(), datetime)
        self.assertIn('ledger sync skipped', run['warnings'][0])
        self.assertEqual(cron_report.status({'warnings': run['warnings']}), 'Warnings')

    def test_run_history_write_failure_is_recorded_and_does_not_raise(self):
        stores = SimpleNamespace(name='notion', cron_runs=SimpleNamespace(
            begin=mock.Mock(side_effect=urllib.error.URLError('offline')),
            put=mock.Mock(side_effect=urllib.error.URLError('offline'))))
        run = {'mode': 'scheduled', 'started_at': '2026-11-24T08:00:00+00:00', 'warnings': []}
        with mock.patch.object(run_log, 'capture'), mock.patch.object(run_log, '_install'), mock.patch.object(run_log, 'one_log'), \
                mock.patch.object(run_log.run_result, 'publish'):
            self.assertIsNone(run_log.begin(stores, run))
            self.assertIsNone(run_log.log_run(stores, run))
        self.assertTrue(any('Run history' in warning for warning in run['warnings']))

    def test_focus_reminder_reports_unreachable_notion_and_exits_cleanly(self):
        offline = urllib.error.URLError('temporary failure')
        with mock.patch('src.stores.open_stores', return_value=SimpleNamespace(name='notion')), mock.patch.object(focus, 'load', side_effect=offline), \
                contextlib.redirect_stdout(io.StringIO()) as output:
            result = focus.main(['remind', '--send'])
        self.assertEqual(result, 0)
        self.assertEqual(len(output.getvalue().splitlines()), 1)
        self.assertIn('Warning: Focus could not read Notion', output.getvalue())


if __name__ == '__main__':
    unittest.main()

"""Scheduled search and Focus stay clear and complete when Notion cannot be reached."""
import contextlib
import io
import json
import tempfile
import unittest
import urllib.error
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from src import daily_helpers, daily_search, daily_search_reporting, daily_search_scoring, focus, notion_outage, run_log, store_access
from src.notion import cron_report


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
        args = SimpleNamespace(score_max=5)
        run = {'warnings': []}
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(store_access, 'profile_copy_path', return_value=Path(folder) / 'profile-copy.json'):
            store_access.profile_copy_path().write_text(json.dumps({'text': 'A saved profile used for scoring.', 'saved_at': '2026-11-24T08:00:00+00:00'}), encoding='utf-8')
            with contextlib.redirect_stdout(io.StringIO()):
                profile = daily_helpers.scoring_plan(args, stores, run)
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
        args = SimpleNamespace(score_max=5)
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(store_access, 'profile_copy_path', return_value=Path(folder) / 'profile-copy.json'), \
                contextlib.redirect_stdout(io.StringIO()) as output:
            profile = daily_helpers.scoring_plan(args, stores, run)
        self.assertIsNone(profile)
        self.assertEqual(len(output.getvalue().splitlines()), 1)
        self.assertIn('Profile could not be read from Notion', output.getvalue())
        self.assertEqual(len(run['warnings']), 1)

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
            notion_outage.mark(urllib.error.URLError('offline'))
            notion_outage.answered()
            self.assertFalse(notion_outage.seen())
            self.assertFalse(notion_outage.record(True, first.replace(day=25, hour=14), sender))
            self.assertEqual(sent, [])

    def test_job_matches_write_failure_is_a_warning_and_does_not_stop_the_search(self):
        stores = SimpleNamespace(name='notion', matches=SimpleNamespace(sync=mock.Mock(side_effect=urllib.error.URLError('offline'))))
        args = SimpleNamespace(mode='scheduled', auto_kit_max=0)
        run = {'warnings': []}
        with mock.patch.object(daily_search, 'for_job_matches', return_value=[]), \
                mock.patch.object(daily_search.store, 'digest_jobs', return_value=[]), \
                mock.patch.object(daily_search.source_yield, 'run'), mock.patch.object(daily_search.step_yield, 'run'):
            self.assertEqual(daily_search.save_matches(args, stores, object(), run, {}, frozenset(), frozenset(), 'start'), set())
        self.assertTrue(notion_outage.seen())
        self.assertEqual(len(run['warnings']), 1)
        self.assertEqual(cron_report.status({'warnings': run['warnings']}), 'Warnings')

    def test_scheduled_ledger_write_failure_becomes_a_run_warning(self):
        stores = SimpleNamespace(name='notion')
        run = {'warnings': []}
        args = SimpleNamespace(mode='scheduled')
        with mock.patch.object(daily_search_reporting.ledger_store, 'sync', side_effect=urllib.error.URLError('offline')), \
                mock.patch.object(daily_search_reporting.ledger_store, 'close_gone', return_value=('No postings taken down', [])), \
                mock.patch.object(daily_search_reporting.interviews, 'sweep', return_value='No interviews to update'):
            daily_search_reporting.scheduled_updates(args, stores, run, set(), datetime)
        self.assertIn('ledger sync skipped', run['warnings'][0])
        self.assertTrue(notion_outage.seen())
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
        self.assertTrue(notion_outage.seen())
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

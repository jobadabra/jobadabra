"""Guard: data — a run on our server makes the day's report from the account's rows and saves it back once, under one id a day or week (src/hosted_database.py)."""
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

from src import hosted_database
from src.ai import insights
from tests.unit.ai.test_insights import WEEKLY, FakeClient, patched

RECORDS = {
    'applications': {'app-account-1': (1, {'url': 'https://x.test/1', 'title': 'SRE', 'company': 'Acme', 'stage': 'Screening', 'applied_on': '2026-12-20'})},
    'events': {'event-1': (2, {'app_id': 'app-account-1', 'kind': 'Screening', 'at': '2026-12-22T10:00:00+00:00'})},
}


class HostedReportTests(unittest.TestCase):
    def test_the_report_is_made_from_the_accounts_rows_and_goes_back_under_the_weeks_id(self):
        made = tempfile.TemporaryDirectory()
        self.addCleanup(made.cleanup)
        folder = Path(made.name)
        before = hosted_database.take_records(folder, RECORDS)
        stores = hosted_database._open(folder)
        self.addCleanup(stores.matches.db.close)
        self.assertEqual(stores.events.list()[0]['app_id'], stores.applications.list()[0]['id'])
        with patched():
            said = insights.run(None, stores, now=datetime(2027, 1, 4, 5, 0, tzinfo=timezone.utc), client=FakeClient(WEEKLY))
        self.assertIn('Weekly report', said)
        ops = [op for op in hosted_database.record_ops(folder, before, RECORDS) if op['table'] == 'insights']
        self.assertIn(('insight-week-2027-01', 'Weekly report'), [(op['id'], op['set']['category']) for op in ops])

    def test_a_save_numbers_its_parts_and_its_commit_says_how_many(self):
        sent = []
        with mock.patch.object(hosted_database, 'OPS', 1):
            hosted_database._save('https://x/api/store/run', 'token', [{'opId': 'a'}, {'opId': 'b'}], lambda url, token, body: sent.append(body))
        self.assertEqual([(b['part'], b.get('parts'), b.get('commit')) for b in sent], [(1, None, None), (2, 2, True)])


if __name__ == '__main__':
    unittest.main()

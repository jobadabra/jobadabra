"""One "sent" rule and one 7-day window: the weekly report and the funnel read the shared fixture the app's own test reads."""
import json
import unittest
from datetime import date, datetime, timezone
from pathlib import Path

from src import sent
from src.ai import insights_data
from src.stores import memory

FIXTURE = json.loads((Path(__file__).resolve().parents[2] / 'fixtures' / 'sent-records.json').read_text(encoding='utf-8'))


class SentRule(unittest.TestCase):
    def test_the_rule_and_the_week_give_the_fixture_answers(self):
        first, last = sent.week(date.fromisoformat(FIXTURE['today']))
        self.assertEqual((first, last), ('2026-12-15', '2026-12-21'))
        for record in FIXTURE['records']:
            was = sent.is_sent(record['stage'], record['origin'] == 'Inbound', record['applied_on'])
            self.assertEqual(was, record['sent'], record['id'])
            self.assertEqual(was and first <= record['applied_on'] <= last, record['week'], record['id'])

    def test_the_report_counts_exactly_the_fixture(self):
        stores = memory.open_store()
        for record in FIXTURE['records']:
            stores.applications.create({'url': f"https://jobs.example.com/{record['id']}", 'title': record['id'], 'company': 'Co',
                                        'origin': record['origin'], 'applied_on': record['applied_on']}, record['stage'])
        stats = insights_data.application_stats(stores, datetime(2026, 12, 21, 12, tzinfo=timezone.utc))
        self.assertEqual(stats['applications'], sum(r['sent'] for r in FIXTURE['records']))
        self.assertEqual(stats['applied_last_7_days'], sum(r['week'] for r in FIXTURE['records']))
        self.assertEqual(stats['period'], {'from': '2026-12-15', 'to': '2026-12-21'})

    def test_an_older_report_names_the_eight_days_it_counted(self):
        self.assertEqual(sent.covered('2026-12-21', None), ('2026-12-14', '2026-12-21'))
        self.assertEqual(sent.covered('2026-12-21', {'period': {'from': '2026-12-15', 'to': '2026-12-21'}}), ('2026-12-15', '2026-12-21'))


if __name__ == '__main__':
    unittest.main()

"""The events the daily upkeep writes for itself have one id on the Mac and on our server, so both running on one day leave one event.
Guard: data — a second event of one silence, on every run of either side."""
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from src import ledger_store
from src.ai import interviews
from src.stores import memory, sqlite

NOW = datetime(2026, 10, 1, 12, tzinfo=timezone.utc)
URL = 'https://jobs.example.test/role/1'


def side(open_store):
    """One computer's copy of the same account: an application that has been silent since August."""
    stores = open_store()
    stores.app_id = stores.applications.put({'url': URL, 'title': 'Role', 'company': 'Example', 'stage': 'Applied', 'applied_on': '2026-08-01'})['id']
    return stores


def sqlite_store():
    folder = Path(tempfile.mkdtemp())
    return sqlite.open_store({'JOBADABRA_DATA_DIR': str(folder / 'data'), 'JOBADABRA_CONFIG_DIR': str(folder / 'config')})


class UpkeepEventIds(unittest.TestCase):
    def ids(self, stores):
        return {e['kind']: e['id'] for e in stores.events.list()}

    def test_two_sides_and_two_days_give_the_same_ids(self):
        mac, server = side(sqlite_store), side(sqlite_store)
        ledger_store.sync(mac, now=NOW)
        ledger_store.sync(server, now=NOW + timedelta(days=3))   # the other side runs later: the id is the day the silence ran out, not the run's day
        self.assertEqual(self.ids(mac), self.ids(server))
        self.assertEqual(sorted(self.ids(mac)), ['Applied', 'No response'])
        self.assertEqual(self.ids(mac)['No response'], ledger_store.upkeep_event_id({'url': URL}, 'No response', '2026-08-31'))

    def test_events_already_there_without_such_an_id_get_no_second_one(self):
        for open_store in (sqlite_store, memory.open_store):
            stores = side(open_store)
            stores.events.add(stores.app_id, 'Applied', '2026-08-01')   # as every event written so far: the store's own id
            ledger_store.sync(stores, now=NOW)
            ledger_store.sync(stores, now=NOW + timedelta(days=1))
            self.assertEqual(sorted(e['kind'] for e in stores.events.list()), ['Applied', 'No response'])

    def test_an_id_already_written_adds_nothing_even_after_it_was_taken_off_the_timeline(self):
        for open_store in (sqlite_store, memory.open_store):
            stores = side(open_store)
            stores.events.add(stores.app_id, 'Applied', '2026-08-01', id='fixed1')
            stores.events.add(stores.app_id, 'Applied', '2026-09-01', id='fixed1')
            self.assertEqual([e['at'] for e in stores.events.list()], ['2026-08-01'])
        stores = side(sqlite_store)
        stores.events.add(stores.app_id, 'Applied', '2026-08-01', id='fixed1')
        stores.events.archive(stores.app_id, 'Applied')
        stores.events.add(stores.app_id, 'Applied', '2026-08-01', id='fixed1')
        self.assertEqual(stores.events.list(), [])

    def test_the_interview_sweep_gives_one_id_on_both_sides(self):
        found = []
        for days in (0, 2):
            stores = side(sqlite_store)
            stores.applications.update(stores.app_id, {'stage': 'Interview scheduled', 'next_interview': '2026-09-10T10:00:00+00:00'})
            stores.interviews.save(None, {'app_id': stores.app_id, 'at': '2026-09-10T10:00:00+00:00'})
            interviews.sweep(now=NOW + timedelta(days=days), stores=stores)
            found += [(e['kind'], e['id']) for e in stores.events.list()]
        self.assertEqual(len(found), 2)
        self.assertEqual(found[0], found[1])

    def test_the_day_is_the_accounts_own(self):
        for zone, day in (('Pacific/Auckland', '2026-09-02'), ('America/Lima', '2026-09-01')):
            with mock.patch.dict('os.environ', {'JOBADABRA_TZ': zone}):
                self.assertEqual(ledger_store.day_of('2026-09-01T18:00:00+00:00'), day)

    def test_a_date_nobody_can_read_stops_nothing_and_still_gives_one_line(self):
        with mock.patch.dict('os.environ', {'JOBADABRA_TZ': 'America/New_York'}):   # west of UTC, the earliest time cannot be moved into the zone
            self.assertEqual(ledger_store.day_of('soon'), '')
            self.assertEqual(ledger_store.day_of(''), '')
            stores = sqlite_store()
            stores.applications.put({'url': URL, 'stage': 'Applied', 'applied_on': 'soon', 'updated_at': 'soon'})
            ledger_store.sync(stores, now=NOW)
            ledger_store.sync(stores, now=NOW)
            self.assertEqual([e['kind'] for e in stores.events.list()], ['Applied'])

    def test_a_silence_whose_last_event_has_no_readable_time_counts_from_the_day_applied(self):
        stores = side(sqlite_store)
        stores.events.add(stores.app_id, 'Applied', 'soon')
        ledger_store.sync(stores, now=NOW)
        self.assertEqual(self.ids(stores)['No response'], ledger_store.upkeep_event_id({'url': URL}, 'No response', '2026-08-31'))

    def test_an_interview_with_no_time_gets_no_id_made_of_the_run_day(self):
        lines = []
        for day in (NOW, NOW + timedelta(days=2)):
            stores = side(sqlite_store)
            app = stores.applications.update(stores.app_id, {'stage': 'Interview scheduled'})
            interviews.advance(stores, app, now=day, source='Auto rule')
            lines.append(next(e['id'] for e in stores.events.list()))
        self.assertNotEqual(lines[0], ledger_store.upkeep_event_id({'url': URL}, 'Screening', NOW.date().isoformat()))
        self.assertNotIn(ledger_store.upkeep_event_id({'url': URL}, 'Interviewing', NOW.date().isoformat()), lines)


if __name__ == '__main__':
    unittest.main()

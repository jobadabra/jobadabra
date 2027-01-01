"""A site that tells the central scout to slow down is read on, one request at a time at its pace, instead of losing the rest of its feeds. No network: a fake host and clock."""
import io
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

from src import scout, scout_lanes, store as job_store
from src.sources import host_pace

JOB = [{'id': '1', 'title': 'Engineer', 'location': 'Zurich', 'url': 'u', 'date_posted': '2099-01-01', 'description': '', 'remote': False, 'salary': ''}]
BUSY = 'https://api.busy-jobs.example/'
OTHER = 'https://api.calm-jobs.example/'


class Answer:
    status = 200


class ScoutLanesTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.db = job_store.connect(self.folder / 'j.sqlite').__enter__()
        self.db.executescript(scout.TABLES)
        self.now, self.sent, self.refusals, self.retry_after = 1000.0, [], 0, '30'
        for name, value in (('clock', lambda: self.now), ('sleep', self.pause), ('FILE', self.folder / 'pace.json')):
            patch = mock.patch.object(host_pace, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        host_pace.reset()
        self.addCleanup(host_pace.reset)
        self.busy = [{'company': f'Co {i}', 'ats': 'greenhouse', 'slug': f'busy{i}'} for i in range(40)]   # fictional
        self.other = [{'company': f'Other {i}', 'ats': 'lever', 'slug': f'other{i}'} for i in range(5)]

    def pause(self, seconds):
        self.now += seconds

    def opener(self, request, timeout=15):
        url = request.full_url
        self.sent.append((self.now, url))
        if url.startswith(BUSY) and self.refusals:
            self.refusals -= 1
            raise urllib.error.HTTPError(url, 429, 'slow down', {'Retry-After': self.retry_after} if self.retry_after else {}, None)
        return Answer()

    def fetch(self, system, slug):
        host_pace.open(urllib.request.Request((BUSY if system == 'greenhouse' else OTHER) + slug), opener=self.opener)
        return list(JOB)

    def run_pass(self, feeds, seconds=3600, workers=4):
        out = io.StringIO()
        deadline = None if seconds is None else time.monotonic() + seconds
        with redirect_stdout(out):
            kept, failed = scout.build_index(self.db, feeds, self.fetch, today='2026-12-02', workers=workers, carry=True, deadline=deadline)
        return kept, failed, out.getvalue()

    def to_busy(self):
        return [at for at, url in self.sent if url.startswith(BUSY)]

    def test_our_own_queue_past_10_seconds_turns_no_feed_away(self):
        """The clock stands still, so every worker asks at once, as 24 workers do: 3 slots fit in 10 s at a 5 s gap, the rest wait in the lane."""
        host_pace.FILE.write_text('{"busy-jobs.example": {"gap": 5, "calm": 0, "ok": 0, "at": 999}}')
        with mock.patch.object(host_pace, 'sleep', lambda seconds: None):
            kept, failed, log = self.run_pass(self.busy + self.other, workers=20)
        self.assertEqual((len(kept), failed), (45, []))
        self.assertIn('busy-jobs.example 37; 0, 0', log)

    def test_a_site_that_asks_for_more_than_10_seconds_is_left_for_the_run(self):
        self.refusals, self.retry_after = 1, '30'
        _, failed, log = self.run_pass(self.busy, workers=1)
        self.assertEqual((len(self.to_busy()), len(failed)), (1, 40))
        self.assertLess(self.now, 1000 + host_pace.MAX_WAIT)
        self.assertIn('busy-jobs.example 0; 40, 0 (site left for this run)', log)

    def test_a_site_left_before_it_had_a_lane_is_still_named(self):
        self.refusals, self.retry_after = host_pace.RETRIES + 1, '0'   # the first feed uses every try, then the site answers again
        _, _, log = self.run_pass(self.busy[:1], workers=1)
        self.assertIn('busy-jobs.example 0; 1, 0 (site left for this run)', log)   # the feed that used the tries

    def test_a_site_that_keeps_refusing_gets_the_3_tries_and_no_more(self):
        self.refusals, self.retry_after = 10_000, '0'
        kept, failed, log = self.run_pass(self.busy + self.other, workers=1)
        self.assertEqual(len(kept), 5)   # the others are read
        self.assertEqual(len(self.to_busy()), host_pace.RETRIES + 2)   # the first feed's tries and the pool's next feed, as before lanes; the lane adds none
        self.assertEqual(len(failed), 40)
        self.assertGreaterEqual(sum(1 for f in failed if f.get('unasked')), 30)   # still due next run
        self.assertIn('never asked', log)

    def test_no_wait_on_the_site_is_longer_than_10_seconds(self):
        host_pace.FILE.write_text('{"busy-jobs.example": {"gap": 16, "calm": 0, "ok": 0, "at": 999}}')
        with host_pace.patient(self.now + 600, scout_lanes.FLOOR), self.assertRaises(host_pace.Busy):
            host_pace.turn(BUSY + 'a')
        self.assertEqual(self.now, 1000)

    def test_a_lane_never_asks_more_than_once_a_second_however_small_the_learned_gap(self):
        host_pace.FILE.write_text('{"busy-jobs.example": {"gap": 0.3, "calm": 0, "ok": 0, "at": 999}}')
        with host_pace.patient(self.now + 60, scout_lanes.FLOOR):
            for i in range(5):
                host_pace.turn(BUSY + str(i))
        self.assertEqual(self.now, 1000 + 4 * scout_lanes.FLOOR)

    def test_a_queue_past_the_runs_end_is_not_waited_in(self):
        host_pace.FILE.write_text('{"busy-jobs.example": {"gap": 5, "calm": 0, "ok": 0, "at": 999}}')
        with host_pace.patient(self.now + 3):
            host_pace.turn(BUSY + 'a')
            with self.assertRaises(host_pace.Busy):
                host_pace.turn(BUSY + 'b')

    def test_a_slowed_feed_stays_listed_however_old_its_last_read(self):
        from src import scout_carry
        scout_carry.ensure(self.db)
        self.db.execute('INSERT INTO feed_entries (ats, slug, entry, verified_at) VALUES (?, ?, ?, ?)', ('greenhouse', 'busy0', '{"jobs": 3}', '2026-01-01'))
        with redirect_stdout(io.StringIO()):
            slowed = scout_carry.unread(self.db, [], [{'ats': 'greenhouse', 'slug': 'busy0', 'busy': True}], '2026-12-02')
            gone = scout_carry.unread(self.db, [], [{'ats': 'greenhouse', 'slug': 'busy0', 'error': 'HTTPError: HTTP Error 404'}], '2026-12-02')
        self.assertEqual((slowed, gone), ([{'jobs': 3}], []))

    def test_a_run_with_no_end_has_no_lane(self):
        self.refusals, self.retry_after = 1, '30'
        _, failed, log = self.run_pass(self.busy, seconds=None, workers=1)
        self.assertEqual((len(self.to_busy()), len(failed)), (1, 40))
        self.assertNotIn('one feed at a time', log)


if __name__ == '__main__':
    unittest.main()

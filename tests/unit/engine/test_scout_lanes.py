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

    def test_one_429_costs_a_wait_not_the_rest_of_the_site(self):
        self.refusals = 1
        kept, failed, _ = self.run_pass(self.busy + self.other, workers=1)   # one worker: nothing else is under way when the 429 comes
        self.assertEqual((len(kept), failed), (45, []))
        after = self.to_busy()[1:]
        self.assertGreaterEqual(min(after) - self.to_busy()[0], 30)   # Retry-After is waited out
        self.assertEqual(len(self.to_busy()), 41)

    def test_retry_after_0_drops_nothing_when_many_workers_ask_at_once(self):
        self.refusals, self.retry_after = 1, '0'
        kept, failed, _ = self.run_pass(self.busy, workers=20)
        self.assertEqual((len(kept), failed), (40, []))

    def test_a_lane_never_asks_more_than_once_a_second_however_small_the_learned_gap(self):
        host_pace.FILE.write_text('{"busy-jobs.example": {"gap": 0.3, "calm": 0, "ok": 0, "at": 999}}')
        with host_pace.patient(self.now + 60, scout_lanes.FLOOR):
            for i in range(5):
                host_pace.turn(BUSY + str(i))
        self.assertEqual(self.now, 1000 + 4 * scout_lanes.FLOOR)

    def test_a_site_that_always_refuses_is_left_after_a_few_feeds(self):
        self.refusals, self.retry_after = 10_000, '0'
        kept, failed, log = self.run_pass(self.busy + self.other, workers=1)
        self.assertEqual(len(kept), 5)   # the others are read
        self.assertLessEqual(len(self.to_busy()), (scout_lanes.GIVE_UP + 1) * (host_pace.RETRIES + 1))
        self.assertEqual(len(failed), 40)
        self.assertGreaterEqual(sum(1 for f in failed if f.get('unasked')), 30)   # still due next run
        self.assertIn('never asked', log)

    def test_a_wait_past_the_runs_end_is_not_waited(self):
        self.refusals, self.retry_after = 1, '600'
        _, failed, _ = self.run_pass(self.busy, seconds=60, workers=1)
        self.assertEqual(len(self.to_busy()), 1)
        self.assertEqual(len(failed), 40)
        self.assertLess(self.now, 1000 + 60)

    def test_a_run_with_no_end_waits_on_nobody(self):
        self.refusals, self.retry_after = 1, '30'
        _, failed, _ = self.run_pass(self.busy, seconds=None, workers=1)
        self.assertEqual((len(self.to_busy()), len(failed)), (1, 40))

    def test_the_central_run_keeps_its_pace_in_the_folder_the_runner_saves(self):
        with mock.patch.object(host_pace, 'FILE', None), mock.patch.object(scout_lanes, 'DATA', self.folder):
            with scout_lanes.remembered(True):
                self.assertEqual(host_pace.FILE, self.folder / 'cache' / 'host_pace.json')
            self.assertIsNone(host_pace.FILE)
            with scout_lanes.remembered(False):
                self.assertIsNone(host_pace.FILE)

    def test_a_large_kept_gap_does_not_start_the_next_central_run_that_slowly(self):
        (self.folder / 'cache').mkdir()
        (self.folder / 'cache' / 'host_pace.json').write_text('{"busy-jobs.example": {"gap": 120, "calm": 0, "ok": 0, "at": 999}}')
        with mock.patch.object(host_pace, 'FILE', None), mock.patch.object(scout_lanes, 'DATA', self.folder), scout_lanes.remembered(True):
            host_pace.turn(BUSY + 'a')
            host_pace.turn(BUSY + 'b')
        self.assertEqual(self.now, 1000 + scout_lanes.KEPT_MAX)


if __name__ == '__main__':
    unittest.main()

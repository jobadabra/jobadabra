"""A feed the scout sent no request for, because its site had asked us to slow down, is not a feed it tried. No network: a fake opener and clock."""
import io
import tempfile
import unittest
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

from src import scout, scout_carry, store as job_store
from src.ai import slots
from src.sources import host_pace

JOB = [{'id': '1', 'title': 'Engineer', 'location': 'Zurich', 'url': 'u', 'date_posted': '2099-01-01', 'description': '', 'remote': False, 'salary': ''}]
BUSY = 'https://api.busy-jobs.example/'
OTHER = 'https://api.calm-jobs.example/'


class Answer:
    status = 200


class UnaskedFeedsTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.db = job_store.connect(Path(folder.name) / 'j.sqlite').__enter__()
        self.db.executescript(scout.TABLES)
        self.now, self.slept, self.requests, self.slow = 1000.0, [], [], False
        for name, value in (('clock', lambda: self.now), ('sleep', self.slept.append), ('FILE', Path(folder.name) / 'pace.json')):
            patch = mock.patch.object(host_pace, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        host_pace.reset()
        self.addCleanup(host_pace.reset)
        self.busy = [{'company': f'Co {i}', 'ats': 'greenhouse', 'slug': f'busy{i}'} for i in range(10)]   # fictional
        self.other = [{'company': f'Other {i}', 'ats': 'lever', 'slug': f'other{i}'} for i in range(5)]

    def opener(self, request, timeout=15):
        self.requests.append(request.full_url)
        if self.slow and request.full_url.startswith(BUSY):
            raise urllib.error.HTTPError(request.full_url, 429, 'slow down', {'Retry-After': '600'}, None)
        if request.full_url.endswith('refused'):
            raise urllib.error.HTTPError(request.full_url, 403, 'no', {}, None)
        return Answer()

    def fetch(self, system, slug):
        host_pace.open(urllib.request.Request((BUSY if system == 'greenhouse' else OTHER) + slug), opener=self.opener)
        return list(JOB)

    def run_on(self, day, feeds):
        self.requests, out = [], io.StringIO()
        host_pace.reset()   # each central run is a new process
        self.now += 6 * 3600   # hours apart, so the site's pause is over
        with redirect_stdout(out):
            kept, _ = scout.build_index(self.db, feeds, self.fetch, today=day, workers=1, carry=True)
        return kept, out.getvalue()

    def tried_on(self, day):
        return sorted(row[0] for row in self.db.execute('SELECT slug FROM feed_health WHERE last_try = ?', (day,)))

    def test_one_slow_down_marks_the_feed_asked_and_not_the_nine_never_asked(self):
        self.run_on('2026-12-01', self.busy)
        self.slow = True
        kept, log = self.run_on('2026-12-02', self.busy)
        self.assertEqual(len(self.requests), 1)
        self.assertEqual(len(self.tried_on('2026-12-02')), 1)
        self.assertEqual(len(kept), 10)   # all carried, as before
        self.assertIn('1 asked and refused, 9 never asked', log)
        asked = self.tried_on('2026-12-02')[0]
        order = [slug for (_, slug), _ in scout_carry.order(self.db, [((f['ats'], f['slug']), f) for f in self.busy], '2026-12-03')]
        self.assertEqual(order[-1], asked)   # the nine come first

    def test_a_site_busy_for_days_neither_holds_the_others_back_nor_costs_a_wait(self):
        feeds = self.busy + self.other
        self.run_on('2026-12-01', feeds)
        self.slow, self.slept[:] = True, []
        for day in ('2026-12-02', '2026-12-03', '2026-12-04'):
            self.run_on(day, feeds)
            self.assertEqual(len([url for url in self.requests if url.startswith(OTHER)]), 5, day)
            self.assertEqual(len(self.requests), 6, day)   # one question to the busy site a run
            self.assertEqual(len([slug for slug in self.tried_on(day) if slug.startswith('busy')]), 1, day)
        self.assertEqual(sum(self.slept), 0)
        self.assertEqual(len({row[0] for row in self.db.execute("SELECT slug FROM feed_health WHERE fails > 0")}), 3)   # a different one each run

    def test_the_log_says_what_each_job_system_was_sent_and_answered_and_names_no_address(self):
        feeds = self.busy + self.other
        self.slow = True
        _, log = self.run_on('2026-12-01', feeds)
        line = next(line for line in log.splitlines() if line.startswith('Scout requests by job system'))
        self.assertIn('lever 5, 5', line)
        self.assertIn('greenhouse 1, 0 (slow: 429, 600)', line)
        self.assertNotIn('jobs.example', line)
        self.assertNotIn('busy0', line)

    def test_pages_a_reader_opens_in_its_own_threads_count_for_its_job_system(self):
        def one(url):
            try:
                host_pace.open(urllib.request.Request(url), opener=self.opener)
            except OSError:
                pass

        def fetch(system, slug):   # as the Umantis and careers-page readers do: the list, then each job's page in a pool
            with ThreadPoolExecutor(max_workers=2) as pool:
                list(pool.map(slots.carry(one), [OTHER + 'page1', OTHER + 'page2']))
            return list(JOB)

        self.fetch, carry = fetch, slots.carry
        _, log = self.run_on('2026-12-01', self.other[:1])
        self.assertIn('lever 2, 2', log)
        self.assertIs(slots.carry, carry)   # put back after the run

    def test_a_feed_that_was_asked_and_refused_counts_as_tried(self):
        feeds = [{'company': 'Shut', 'ats': 'lever', 'slug': 'refused'}]
        _, log = self.run_on('2026-12-01', feeds)
        self.assertEqual(self.tried_on('2026-12-01'), ['refused'])
        self.assertNotIn('never asked', log)


if __name__ == '__main__':
    unittest.main()

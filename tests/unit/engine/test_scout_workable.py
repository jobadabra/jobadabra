"""The central scout's count of Workable's XML feed, on a small made-up feed: no request leaves this file.
Guard: release — a second request a day (their limit is one an hour, the yes was for one a day), or a failed read that ends the publish."""
import contextlib
import gzip
import io
import sqlite3
import time
import unittest
import urllib.error

from src import scout_workable

JOB = '<job><title><![CDATA[Role {0}]]></title><url><![CDATA[https://example.test/j/{0}]]></url><company><![CDATA[{1}]]></company></job>'
FEEDS = [{'ats': 'workable', 'company': 'Example Labs'}, {'ats': 'workable', 'company': 'Missing Co'}, {'ats': 'greenhouse', 'company': 'Other Ltd'}]


def feed(*companies):
    jobs = ''.join(JOB.format(number, name) for number, name in enumerate(companies))
    return f'<?xml version="1.0" encoding="utf-8"?><source><publisher>Workable</publisher>{jobs}</source>'.encode()


class WorkableFeed(unittest.TestCase):
    def setUp(self):
        self.db, self.asked, self.lines = sqlite3.connect(':memory:'), [], []
        self.addCleanup(self.db.close)
        self.body = gzip.compress(feed('EXAMPLE-LABS', 'Example Labs', 'Other Ltd', ''))

    def read(self, day='2027-01-02', body=None, left=600, feeds=FEEDS):
        def opened(request, timeout):
            self.asked.append(request)
            if isinstance(body, Exception):
                raise body
            return contextlib.closing(io.BytesIO(self.body if body is None else body))
        scout_workable.run(self.db, feeds, time.monotonic() + left, today=day, opened=opened, out=self.lines.append)
        return self.lines[-1] if self.lines else ''

    def test_it_counts_our_employers_by_name_whatever_the_case_and_punctuation(self):
        line = self.read()
        self.assertIn('4 jobs from 2 employer names', line)
        self.assertIn('1 of our 2 Workable employers are named in it, with 2 jobs', line)
        headers = dict(self.asked[0].header_items())
        self.assertEqual((self.asked[0].full_url, headers['Accept-encoding']), (scout_workable.URL, 'gzip'))
        self.assertTrue(headers['User-agent'].startswith('Jobadabra/'))

    def test_a_feed_sent_unpacked_is_counted_too(self):
        self.assertIn('4 jobs from', self.read(body=gzip.decompress(self.body)))

    def test_one_request_a_day(self):
        self.read()
        self.read()
        self.assertEqual(len(self.asked), 1)
        self.read(day='2027-01-03')
        self.assertEqual(len(self.asked), 2)

    def test_a_refusal_or_a_cut_feed_is_logged_and_not_asked_again_that_day(self):
        refused = urllib.error.HTTPError(scout_workable.URL, 429, 'Too Many Requests', {}, None)
        self.assertIn('not read: HTTPError: HTTP Error 429', self.read(body=refused))
        self.read()
        self.assertEqual(len(self.asked), 1)
        self.assertIn('not read:', self.read(day='2027-01-03', body=self.body[:40]))

    def test_too_little_of_the_job_left_asks_nothing_and_leaves_the_day_for_a_later_run(self):
        self.assertIn('not read', self.read(left=30))
        self.assertEqual(self.asked, [])
        self.read()
        self.assertEqual(len(self.asked), 1)

    def test_a_read_shorter_than_the_peeked_bytes_gives_just_those(self):
        head = scout_workable._Head(io.BytesIO(b'abcdef'))
        self.assertEqual([head.read(0), head.read(1), head.read(1), head.read(2), head.read()], [b'', b'a', b'b', b'cd', b'ef'])

    def test_a_trial_run_never_asks(self):
        scout_workable.run(self.db, FEEDS, time.monotonic() + 600, trial=True, opened=lambda *a, **k: self.fail('asked'), out=self.lines.append)
        self.assertEqual(self.lines, [])

    def test_a_feed_past_the_size_limit_is_dropped(self):
        with self.assertRaisesRegex(ValueError, 'more than'):
            scout_workable.count(io.BytesIO(self.body), set(), time.monotonic() + 60, limit=100)


if __name__ == '__main__':
    unittest.main()

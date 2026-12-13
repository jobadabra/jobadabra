"""A scheduled search's extra two minutes (src/sources/read_ahead.py; owner, 14 Dec 2026: "Yes, scheduled +2 min", no extra AI): it reads the sites the
search left, keeps their answers, and the next search takes them without a request. Fake sites; nothing is asked of a model."""
import io
import sqlite3
import tempfile
import threading
import time
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

from src import time_budget
from src.sources import ats, feed_facts, feeds, late_reads, read_ahead, read_budget, site_turns

TABLE = 'CREATE TABLE feed_jobs (board TEXT, id TEXT, fingerprint TEXT, first_seen TEXT, last_seen TEXT, PRIMARY KEY(board, id))'


def job(slug):
    return {'id': slug, 'title': 'Site Reliability Engineer', 'location': 'Zurich, Switzerland', 'url': f'https://x.test/{slug}', 'date_posted': '', 'description': 'd', 'remote': False, 'salary': ''}


def site(slug, kind='lever'):
    return {'company': slug.upper(), 'ats': kind, 'slug': slug}


class ReadAhead(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        for patch in (mock.patch('src.paths.DATA', Path(tmp.name)), mock.patch.object(feeds, 'could_be_in_places', return_value=True)):
            patch.start()
            self.addCleanup(patch.stop)
        self.addCleanup(time_budget.start, 0)
        self.db = sqlite3.connect(':memory:')
        self.db.execute(TABLE)
        self.read, self.lock = [], threading.Lock()

    def fetcher(self, source):
        with self.lock:
            self.read.append(source['slug'])
        if source['slug'].startswith('down'):
            raise OSError('down')
        return [job(source['slug'])]

    def ahead(self, seconds=30, fetcher=None):
        with redirect_stdout(io.StringIO()) as out:
            count = read_ahead.run(self.db, seconds, fetcher=fetcher or self.fetcher)
        self.log = out.getvalue()
        return count

    def leave(self, *sources):
        with redirect_stdout(io.StringIO()):
            read_budget.keep_left(list(sources), 1, len(sources) + 1)

    def test_the_next_search_takes_what_was_read_ahead_and_asks_no_site_twice(self):
        sources = [site('a'), site('b')]
        self.leave(*sources)
        self.assertEqual(self.ahead(), 2)
        self.assertEqual(sorted(self.read), ['a', 'b'])
        time_budget.start(180)
        with redirect_stdout(io.StringIO()):
            report = feeds.scan(sources, self.db, fetcher=self.fetcher, details={})
        self.assertEqual(sorted(self.read), ['a', 'b'], 'the search asked neither site again')
        self.assertEqual(len(report['sources']), 2)
        self.assertEqual(sorted(j['id'] for j in report['jobs']), ['a', 'b'], 'their jobs are in the search as any other')

    def test_careers_pages_and_browser_pages_are_left_to_the_search(self):
        self.leave(site('page', 'careers'), site('seen', 'visit'), site('a'))
        self.assertEqual(self.ahead(), 1)
        self.assertEqual(self.read, ['a'])

    def test_a_site_that_fails_keeps_no_answer_and_goes_to_the_back(self):
        self.leave(site('down1'), site('a'))
        self.assertEqual(self.ahead(), 1)
        self.assertFalse(late_reads.has('employer', 'lever:down1'))
        self.assertEqual(set(site_turns.load(self.db)), {'lever:down1', 'lever:a'})

    def test_a_site_still_open_at_the_end_is_not_waited_for(self):
        gate = threading.Event()
        self.addCleanup(gate.set)
        self.leave(site('slow'), site('a'))

        def fetcher(source):
            if source['slug'] == 'slow':
                gate.wait(20)   # hang guard
            return self.fetcher(source)
        began = time.monotonic()
        self.assertEqual(self.ahead(seconds=0.5, fetcher=fetcher), 1)
        self.assertLess(time.monotonic() - began, 10)
        self.assertIn('lever:slow', site_turns.load(self.db), 'it had its turn')

    def test_no_site_starts_once_the_time_is_used(self):
        self.leave(site('a'))
        self.assertEqual(self.ahead(seconds=0), 0)
        self.assertEqual(self.read, [])

    def test_an_unchanged_list_is_taken_as_unchanged_only_while_it_was_judged_for_this_search(self):
        def unchanged(source):
            raise ats.Unchanged('304')
        self.leave(site('a'))
        self.ahead(fetcher=unchanged)
        kept = late_reads.take('employer', 'lever:a')
        self.assertEqual(kept, {'same': True})
        for judged, asked in ((True, []), (False, ['a'])):
            with self.subTest(judged=judged):
                self.read.clear()
                late_reads.keep('employer', 'lever:a', kept)
                facts = {'lever:a': {'read_at': '2026-12-01T00:00:00+00:00', 'judged': judged, 'etag': 'W/"1"', 'ids': '', 'jobs': 0}}
                from src.sources import feed_scan
                feed_scan.read_site(site('a'), facts, self.fetcher, {})
                self.assertEqual(self.read, asked)

    def test_the_text_of_a_job_outside_the_places_is_not_kept(self):
        self.leave(site('a'))
        with mock.patch.object(feeds, 'could_be_in_places', return_value=False):
            self.ahead()
        self.assertEqual(late_reads.take('employer', 'lever:a')['jobs'][0]['description'], '')

    def test_the_command_asks_no_ai(self):
        """The owner's condition: no extra AI. Every model call of a site's reader goes through these two, and the command turns both off."""
        from src.sources import careers
        with mock.patch.object(careers, 'READER', 'auto'), mock.patch.object(careers, 'CHOOSER', 'auto'), mock.patch.object(read_ahead, 'run') as run, \
                mock.patch.object(feeds, 'database', return_value=self.db), mock.patch.object(read_ahead.run_exit, 'until'):
            run.side_effect = lambda *a: self.assertEqual((careers.READER, careers.CHOOSER), (None, None))
            self.assertEqual(read_ahead.main(['--budget', '1']), 0)
        run.assert_called_once()


if __name__ == '__main__':
    unittest.main()

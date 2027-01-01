"""The cloud search's state stays under the size our server keeps, and a refused save does not hide what the search said. No network."""
import io
import os
import sqlite3
import tarfile
import tempfile
import unittest
import urllib.error
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock

from src import hosted_run, hosted_state, run_reason, store
from src.sources import describe

STOPPED = 'stopped after 13 min, its time limit; last stage: matches saved at 700 s'
REFUSED = urllib.error.HTTPError('https://site.example', 413, 'Payload Too Large', {}, None)


def names(blob):
    with tarfile.open(fileobj=io.BytesIO(blob), mode='r:gz') as tar:
        return sorted(member.name for member in tar.getmembers() if member.isfile())


def job(db, n, state, status=None, notes=None, text=None):
    db.execute('INSERT INTO jobs (canonical_key, source_id, company_id, title, url, first_seen_at, last_seen_at, state, notes, description) VALUES (?, 1, 1, ?, ?, ?, ?, ?, ?, ?)',
               (f'k{n}', f'Job {n}', f'https://a/{n}', '2026-01-01', '2026-01-01', state, notes, text or os.urandom(4000).hex()))
    if status:
        db.execute('INSERT INTO applications (job_id, status, updated_at) VALUES ((SELECT id FROM jobs WHERE canonical_key = ?), ?, ?)', (f'k{n}', status, '2026-01-01'))


def unpacked(blob, into):
    with tarfile.open(fileobj=io.BytesIO(blob), mode='r:gz') as tar:
        tar.extractall(into, filter='data')


class PackTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.folder = Path(self.temp.name)
        for name, size in (('employer_index.json', 60000), ('cache/notion-tables/a.json', 60000), ('reports/r.txt', 10)):
            path = self.folder / 'data' / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(os.urandom(size))   # random: gzip cannot shrink it
        db = store.connect(self.folder / 'data' / 'jobs.sqlite')
        for number, (state, status, notes) in enumerate([('expired', None, None), ('unmatched', 'dismissed', None), ('expired', 'applied', None),
                                                          ('expired', None, 'imported'), ('open', None, None)]):
            job(db, number, state, status, notes)
        db.commit()
        db.close()

    def tearDown(self):
        self.temp.cleanup()

    def texts(self, blob):
        with tempfile.TemporaryDirectory() as temp:
            unpacked(blob, temp)
            with closing(sqlite3.connect(Path(temp) / 'data' / 'jobs.sqlite')) as db:
                return [(key, text is not None) for key, text in db.execute('SELECT canonical_key, description FROM jobs ORDER BY id')]

    def test_everything_but_the_reports_goes_while_it_is_small(self):
        blob = hosted_state.pack(self.folder, limit=10**7, target=10**7)
        self.assertIn('data/employer_index.json', names(blob))
        self.assertNotIn('data/reports/r.txt', names(blob))
        self.assertTrue(all(kept for _, kept in self.texts(blob)))

    def test_over_the_target_only_what_comes_again_for_free_is_left_out(self):
        blob = hosted_state.pack(self.folder, limit=10**7, target=1000)
        self.assertEqual(names(blob), ['data/jobs.sqlite'])
        # every row stays (seen marks); text goes only from closed jobs nobody acted on
        self.assertEqual(self.texts(blob), [('k0', False), ('k1', False), ('k2', True), ('k3', True), ('k4', True)])
        with closing(sqlite3.connect(self.folder / 'data' / 'jobs.sqlite')) as db:   # the run's own file is not touched: only the copy sent
            self.assertEqual(db.execute('SELECT COUNT(*) FROM jobs WHERE description IS NULL').fetchone()[0], 0)

    def test_a_trimmed_job_that_opens_again_is_read_again_however_old_it_is(self):
        blob = hosted_state.pack(self.folder, limit=10**7, target=1000)
        with tempfile.TemporaryDirectory() as temp:
            unpacked(blob, temp)
            with closing(sqlite3.connect(Path(temp) / 'data' / 'jobs.sqlite')) as db:
                db.execute("UPDATE jobs SET state='open' WHERE canonical_key='k0'")
                asked = []
                describe.backfill(db, fetcher=lambda url: asked.append(url) or 'the posting', now=datetime(2027, 1, 1, tzinfo=timezone.utc))
        self.assertIn('https://a/0', asked)
        # once read, it is an ordinary job again: it is not asked for outside the 14 days
        self.assertEqual(self.flag(blob), (1, None))

    def flag(self, blob):
        with tempfile.TemporaryDirectory() as temp:
            unpacked(blob, temp)
            with closing(sqlite3.connect(Path(temp) / 'data' / 'jobs.sqlite')) as db:
                db.execute("UPDATE jobs SET state='open' WHERE canonical_key='k0'")
                before = db.execute("SELECT text_trimmed FROM jobs WHERE canonical_key='k0'").fetchone()[0]
                describe.backfill(db, fetcher=lambda url: 'the posting', now=datetime(2027, 1, 1, tzinfo=timezone.utc))
                return before, db.execute("SELECT text_trimmed FROM jobs WHERE canonical_key='k0'").fetchone()[0]

    def test_still_over_the_limit_nothing_is_sent_and_the_sizes_are_said(self):
        with mock.patch('builtins.print') as said, self.assertRaisesRegex(hosted_state.TooLarge, 'over the'):
            hosted_state.pack(self.folder, limit=100, target=100)
        self.assertIn('jobs.sqlite: jobs', ' '.join(str(call) for call in said.call_args_list))


class RefusedSaveTest(unittest.TestCase):
    def posted(self, search, matches):
        calls = []
        with tempfile.TemporaryDirectory() as temp, mock.patch.object(hosted_run, '_call', lambda url, token, method='GET', data=None: calls.append(data) or b'{}'), \
                mock.patch.object(hosted_run, 'pull_state'), mock.patch.object(hosted_run, 'pull_config', return_value=True), \
                mock.patch.object(hosted_run, 'read_matches', side_effect=[[], matches]), mock.patch.object(hosted_run, 'postings_or_none', return_value={}), \
                mock.patch.object(hosted_run, 'read_mail'), mock.patch.object(hosted_run, 'push_state', side_effect=REFUSED), \
                mock.patch.object(run_reason, 'watched', return_value=search):
            return hosted_run.run('https://site.example', 'HR1.x', Path(temp))

    def test_a_stopped_search_still_says_it_was_stopped(self):
        body = self.posted((-9, STOPPED), [])
        self.assertEqual(body['status'], 'failed')
        self.assertTrue(body['error'].startswith('stopped after'), body['error'])
        self.assertIn('state not saved', body['error'])

    def test_a_good_search_whose_state_is_not_saved_says_so_and_hands_over_its_jobs(self):
        body = self.posted((0, ''), [{'url': 'https://a/2', 'title': 'New', 'fit': 7}])
        self.assertEqual((body['status'], len(body['matches'])), ('failed', 1))   # the site keeps a reason only for a failed run
        self.assertTrue(body['error'].startswith('state not saved'), body['error'])


if __name__ == '__main__':
    unittest.main()

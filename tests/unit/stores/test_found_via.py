"""A146 (owner, 22 Dec 2026: "We should track it down. The job was discovered by our search algoritm. But we should add a way to track it down exactly how did we get/reach that job"):
a job keeps the public name of the board or feed that FIRST found it, from the jobs file to the store's match and the Notion "Found via" column. Jobs found before stay empty, never guessed."""
import tempfile
import unittest
from pathlib import Path

from src import store
from src.notion import matches as job_matches
from src.stores import matches_sync, notion_matches
from tests.store_contract import scored


class FoundViaTests(unittest.TestCase):
    def jobs(self):
        return store.connect(Path(tempfile.mkdtemp()) / 'jobs.db')

    def job(self, db, source, kind='job board', url='https://jobs.example/role/1'):
        job_id, _ = store.upsert_job(db, {'url': url, 'title': f'SRE {url[-1]}', 'company': f'Acme {url[-1]}', 'location': 'Berlin; Germany'}, source, source_kind=kind)
        return db.execute('SELECT found_via FROM jobs WHERE id=?', (job_id,)).fetchone()['found_via']

    def test_the_first_source_is_kept_when_a_second_one_finds_the_job_too(self):
        db = self.jobs()
        self.assertEqual(self.job(db, 'Example Board'), 'Example Board')
        self.assertEqual(self.job(db, 'Other Feed'), 'Example Board', 'seen again by another source: the first one stays')

    def test_only_a_public_name_is_kept(self):
        db = self.jobs()
        self.assertEqual(self.job(db, 'Hand-added', kind='you', url='https://jobs.example/role/2'), 'added by hand')
        self.assertEqual(self.job(db, 'Board https://x.example/s?q=nurse+zurich', url='https://jobs.example/role/3'), '', 'a URL or a query string is never kept')
        self.assertEqual(self.job(db, 'Board q=nurse', url='https://jobs.example/role/4'), '')

    def test_a_job_found_before_stays_empty(self):
        db = self.jobs()
        store.upsert_job(db, {'url': 'https://jobs.example/role/9', 'title': 'SRE 9', 'company': 'Acme 9'}, 'Old Board')
        db.execute("UPDATE jobs SET found_via=NULL WHERE url='https://jobs.example/role/9'")
        store.upsert_job(db, {'url': 'https://jobs.example/role/9', 'title': 'SRE 9', 'company': 'Acme 9'}, 'New Board')
        self.assertFalse(db.execute("SELECT found_via FROM jobs WHERE url='https://jobs.example/role/9'").fetchone()['found_via'], 'never guessed')

    def test_it_reaches_the_match_and_the_notion_column(self):
        job = {**scored('https://jobs.example/role/1', 70), 'found_via': 'Example Board'}
        self.assertEqual(matches_sync.record(job, 'Open')['found_via'], 'Example Board')
        self.assertEqual(job_matches.properties(job, 'Open')['Found via']['rich_text'][0]['text']['content'], 'Example Board')
        self.assertIn('found_via', [c[0] for c in notion_matches.COLUMNS])
        empty = {**scored('https://jobs.example/role/2', 70), 'found_via': ''}
        self.assertNotIn('found_via', matches_sync.record(empty, 'Open'), 'an unknown source writes nothing, so a known one is never cleared')
        self.assertNotIn('Found via', job_matches.properties(empty, 'Open'))

    def test_a_match_found_closed_is_reopened_only_when_the_job_is_seen_again(self):
        from src.stores import memory
        url = 'https://jobs.example/role/3'
        stores = memory.open_store()
        job = {**scored(url, 70), 'last_seen_at': '2026-10-01T08:00:00+00:00'}
        matches_sync.sync(stores.matches, [job])
        stores.matches.set_status(url, 'Closed')   # its board no longer lists it (src/ledger_store.py close_gone)
        matches_sync.sync(stores.matches, [job])   # still in the job file, not seen since
        self.assertEqual(stores.matches.get(url)['status'], 'Closed')
        matches_sync.sync(stores.matches, [job], applied_urls={url})   # applied to all the same: that is said
        self.assertEqual(stores.matches.get(url)['status'], 'Applied')
        stores.matches.set_status(url, 'Closed')
        matches_sync.sync(stores.matches, [{**job, 'last_seen_at': '2999-01-01T00:00:00+00:00'}])
        self.assertEqual(stores.matches.get(url)['status'], 'Open')


if __name__ == '__main__':
    unittest.main()

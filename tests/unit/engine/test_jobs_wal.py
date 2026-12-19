"""The jobs file (data/jobs.sqlite) runs in WAL mode: a read never waits behind another connection's write, and a copy of the data folder is one complete file.
Why (19 Dec 2026, run_18565982e843e94a; 14 Dec, run_e7866acb): the owner's cloud search died on "database is locked" at src/sources/feeds.py record, a plain read that
waited its 30 s behind another connection's write; in SQLite's default journal a write past the page cache locks out every reader until it commits."""
import io
import sqlite3
import tarfile
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from src import hosted_run, jobs_file, store
from src.sources import feeds



class JobsFileWal(unittest.TestCase):
    def setUp(self):
        self.data = Path(tempfile.mkdtemp()) / 'data'
        self.path = self.data / 'jobs.sqlite'

    def test_a_feed_read_does_not_wait_behind_the_searchs_large_open_write(self):
        search = store.connect(self.path)
        feed_db = feeds.database(self.path)
        feed_db.execute('PRAGMA busy_timeout = 1000')   # the test's own short wait: today's failure shows in a second, not 30
        search.execute('CREATE TABLE IF NOT EXISTS filler (body TEXT)')
        search.commit()
        for _ in range(3000):   # past SQLite's page cache: in the old journal this takes the file's exclusive lock until it commits
            search.execute('INSERT INTO filler (body) VALUES (?)', ('x' * 2000,))
        started = time.monotonic()   # the read feeds.record starts with (src/sources/feeds.py), the line the cloud search died on; its write still waits for the writer
        self.assertIsNone(feed_db.execute('SELECT fingerprint FROM feed_jobs WHERE board=? AND id=?', ('example.test', '1')).fetchone())
        self.assertLess(time.monotonic() - started, 0.5)
        self.assertEqual(search.execute('PRAGMA journal_mode').fetchone()[0], 'wal')
        search.rollback()
        search.close()
        feed_db.close()

    def test_every_opener_waits_thirty_seconds_for_another_writer(self):
        for db in (store.connect(self.path), feeds.database(self.path)):
            self.assertEqual(db.execute('PRAGMA busy_timeout').fetchone()[0], 30000)
            db.close()


class StateCopies(unittest.TestCase):
    """Guard: data — the cloud run's state is the person's only copy of its jobs: a copy without its -wal loses rows, an old -wal replayed corrupts it."""
    def setUp(self):
        self.folder = Path(tempfile.mkdtemp())
        self.data = self.folder / 'data'

    def test_the_pushed_state_is_one_complete_file_with_no_wal_beside_it(self):
        db = store.connect(self.data / 'jobs.sqlite')
        db.execute('CREATE TABLE kept (n INTEGER)')
        db.execute('INSERT INTO kept VALUES (7)')
        db.commit()   # committed into the -wal; the connection stays open, as a process that has not closed it yet
        self.assertTrue((self.data / 'jobs.sqlite-wal').exists())
        sent = {}
        with mock.patch.object(hosted_run, '_call', side_effect=lambda url, token, method='GET', data=None: sent.setdefault('tar', data)):
            hosted_run.push_state('https://site.test', 'HR1.r.t', self.folder)
        db.close()
        out = Path(tempfile.mkdtemp())
        with tarfile.open(fileobj=io.BytesIO(sent['tar']), mode='r:gz') as tar:
            names = tar.getnames()
            tar.extractall(out, filter='data')
        self.assertFalse([name for name in names if name.endswith(('-wal', '-shm'))], names)
        self.assertEqual(sqlite3.connect(out / 'data' / 'jobs.sqlite').execute('SELECT n FROM kept').fetchall(), [(7,)])

    def test_a_pulled_state_drops_an_old_log_left_beside_it(self):
        self.data.mkdir(parents=True)
        for name in ('jobs.sqlite-wal', 'jobs.sqlite-shm', 'tracker.sqlite-wal'):
            (self.data / name).write_bytes(b'old log')
        state = io.BytesIO()
        with tarfile.open(fileobj=state, mode='w:gz') as tar:
            info = tarfile.TarInfo('data/jobs.sqlite'); info.size = 1; tar.addfile(info, io.BytesIO(b'x'))
        with mock.patch.object(hosted_run, '_call', return_value=state.getvalue()):
            self.assertTrue(hosted_run.pull_state('https://site.test', 'HR1.r.t', self.folder))
        self.assertEqual(sorted(path.name for path in self.data.iterdir()), ['jobs.sqlite'])

    def test_a_file_that_is_not_a_database_is_packed_as_it_is(self):
        self.data.mkdir(parents=True)
        (self.data / 'jobs.sqlite').write_text('x')
        jobs_file.checkpoint(self.data)
        self.assertEqual((self.data / 'jobs.sqlite').read_text(), 'x')


if __name__ == '__main__':
    unittest.main()

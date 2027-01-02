"""The tracker's layout upgrade when several processes open it at once, and a database an earlier version left stuck. Made-up rows."""
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src.stores import sqlite

ROOT = Path(__file__).resolve().parents[3]
LATEST = len(sqlite.MIGRATIONS)
OPEN = 'import sys; from src.stores import sqlite; sqlite.connect(sys.argv[1]).close()'


class LayoutTests(unittest.TestCase):
    def setUp(self):
        self.folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.folder, True)
        self.path = self.folder / 'tracker.sqlite'

    def at(self, version, path=None):
        """A database as the app of that layout left it, with one row in each table a later step touches."""
        db = sqlite3.connect(path or self.path)
        for step in sqlite.MIGRATIONS[:version]:
            db.executescript(step)
        db.execute(f'PRAGMA user_version = {version}')
        if version:
            db.execute("INSERT INTO insights (id, day, category, data) VALUES ('i1', '2026-10-01', 'daily', '{}')")
            db.execute("INSERT INTO files (app_id, name) VALUES ('a1', 'cv.pdf')")
        if version >= 3:
            db.execute("UPDATE files SET original = 'My CV.pdf'")
        db.commit()
        db.close()

    def check(self, original=None):
        db = sqlite.connect(self.path)
        self.addCleanup(db.close)
        self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0], LATEST)
        self.assertEqual([row['id'] for row in db.execute('SELECT id FROM insights')], ['i1'])
        self.assertEqual([(row['name'], row['original']) for row in db.execute('SELECT name, original FROM files')], [('cv.pdf', original or '')])

    def test_an_older_database_moves_up_with_its_rows(self):
        for version in (1, 2):
            with self.subTest(version=version):
                self.path.unlink(missing_ok=True)
                self.at(version)
                self.check()

    def test_a_process_that_read_an_old_version_runs_nothing_and_never_lowers_it(self):
        for stale in range(LATEST):
            with self.subTest(stale=stale):
                self.path.unlink(missing_ok=True)
                self.at(stale)
                sqlite.connect(self.path).close()   # the other process has finished
                real, reads = sqlite._version, []
                def stale_first(db):
                    reads.append(1)
                    return stale if len(reads) == 1 else real(db)
                with mock.patch.object(sqlite, '_version', stale_first):
                    db = sqlite.connect(self.path)
                self.assertEqual(real(db), LATEST)
                db.close()
                sqlite.connect(self.path).close()   # and the next open still works

    def test_a_database_left_at_2_with_the_new_column_there_is_healed_with_nothing_lost(self):
        self.at(3)
        db = sqlite3.connect(self.path)
        db.execute('PRAGMA user_version = 2')
        db.commit()
        db.close()
        self.check(original='My CV.pdf')

    def test_processes_opening_a_new_or_older_file_at_once_all_succeed(self):
        for round_, version in enumerate((0, 1, 0, 1, 0, 1)):
            path = self.folder / f'together-{round_}.sqlite'
            if version:
                self.at(version, path)
            running = [subprocess.Popen([sys.executable, '-c', OPEN, str(path)], cwd=ROOT, stderr=subprocess.PIPE, text=True) for _ in range(4)]
            errors = [process.communicate()[1] for process in running]
            self.assertEqual([process.returncode for process in running], [0] * 4, errors)
            db = sqlite3.connect(path)
            self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0], LATEST)
            db.close()


if __name__ == '__main__':
    unittest.main()

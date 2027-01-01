"""Guard: data. The postings' texts for a move (src/stores/move_account.py postings) on a job database that is not filled: never a stop."""
import sqlite3
import tempfile
import unittest
from pathlib import Path

from src.stores import move_account


class PostingsTests(unittest.TestCase):
    def test_no_file_an_empty_file_and_a_database_with_no_jobs_table_give_no_texts(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'jobs.sqlite'
            self.assertEqual(move_account.postings(path), {})
            path.touch()
            self.assertEqual(move_account.postings(path), {})
            with sqlite3.connect(path) as db:
                db.execute('CREATE TABLE something_else (a)')
            self.assertEqual(move_account.postings(path), {})

    def test_a_damaged_file_still_stops_the_move(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'jobs.sqlite'
            path.write_bytes(b'not a database, whatever its name says' * 200)
            with self.assertRaises(sqlite3.DatabaseError):
                move_account.postings(path)


if __name__ == '__main__':
    unittest.main()

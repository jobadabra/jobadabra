"""The local database keeps one id of its own (src/stores/sqlite_id.py): the same after a copy of the file, another for a new database."""
import shutil
import tempfile
import unittest
from pathlib import Path

from src.stores import __main__ as cli
from src.stores import sqlite


class LocalDatabaseId(unittest.TestCase):
    def read(self, folder):
        stores = sqlite.open_store({'JOBADABRA_DATA_DIR': str(folder)})
        try:
            return cli.server_copy(stores)['store']
        finally:
            stores.applications.db.close()

    def test_a_copy_keeps_the_id_and_a_new_database_gets_another(self):
        with tempfile.TemporaryDirectory() as temp:
            first, copied, new = (Path(temp) / name for name in ('first', 'copied', 'new'))
            made = self.read(first)
            self.assertRegex(made, r'^sqlite:[0-9a-f]{32}$')
            self.assertEqual(self.read(first), made)
            shutil.copytree(first, copied)   # a backup, or an import that brings the database
            self.assertEqual(self.read(copied), made)
            self.assertNotEqual(self.read(new), made)


if __name__ == '__main__':
    unittest.main()

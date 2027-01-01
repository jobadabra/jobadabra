"""A file deleted on another computer while this one was signed out must still be called deleted once this one reads the account again."""
import unittest

from src.stores import __main__ as bridge, server
from tests.unit.stores.test_store_server import folder
from tests.unit.stores.test_store_server_files import Site


class OneRowSite(Site):
    """As the real account (web shared/store/account-store.js changes): one row a record, so a deleted one comes as its tombstone only."""

    def sync(self, ops, since, store):
        got = super().sync(ops, since, store)
        latest = {change['id']: change for change in self.changes}
        return {**got, 'changes': sorted((c for c in latest.values() if c['rev'] > since), key=lambda c: c['rev'])}


class DeletedWhileSignedOutTests(unittest.TestCase):
    def test_a_deletion_made_while_signed_out_is_learned_at_the_next_sign_in(self):
        site = OneRowSite()
        here = server.open_store(folder(self), site)
        there = server.open_store(folder(self), site)
        there.files.put('', 'cv.pdf', b'made up')
        here.sync.refresh()
        here.sync.forget()   # signed out
        there.files.delete('', 'cv.pdf')
        here.sync.refresh()   # signed in again
        self.assertEqual(bridge.call(here, 'files', 'gone', {'names': ['cv.pdf', 'never-there.pdf']}), ['cv.pdf'])


if __name__ == '__main__':
    unittest.main()

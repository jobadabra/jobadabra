"""Guard: data and privacy — a signed-out computer drops its copy of the account, keeps what it had not sent, and sends it only to the same account
(src/stores/server.py Sync.forget). A stand-in site, made-up data."""
import unittest

from src.stores import server
from tests.unit.stores.test_store_server import folder
from tests.unit.stores.test_store_server_files import Site

URL = 'https://example.com/jobs/1'


class SignedOutTests(unittest.TestCase):
    def setUp(self):
        self.env, self.site = {**folder(self), 'JOBADABRA_ACCOUNT_ID': 'acc_one'}, Site()
        self.stores = server.open_store(self.env, self.site)
        self.stores.matches.upsert({'url': URL, 'title': 'Made up', 'status': 'New'})
        self.stores.texts.set('profile', '# Made up')
        self.stores.sync.refresh()
        self.sent = len(self.site.ops)
        self.site.refuse = ConnectionError('offline')
        self.stores.matches.set_status(URL, 'Dismissed')
        self.stores.settings.set('search', {'roles': ['made up']})
        self.site.refuse = server.SignedOut('signed out')
        self.stores.sync.refresh()

    def test_the_copy_goes_and_the_unsent_changes_stay(self):
        self.assertTrue(self.stores.sync.signed_out)
        self.assertEqual((self.stores.matches.list(), self.stores.texts.get('profile'), self.stores.settings.get('search')), ([], '', None))
        self.assertEqual(self.stores.sync.flush(), 2)
        self.assertEqual(self.stores.sync.flush(), 2)   # again: nothing more is lost or made up

    def test_the_same_account_signing_in_again_gets_them_and_its_data_back(self):
        self.site.refuse = None
        again = server.open_store(self.env, self.site)
        self.assertTrue(again.sync.refresh())
        new = self.site.ops[self.sent:]
        self.assertEqual(sorted(op['table'] for op in new), ['matches', 'settings'])
        self.assertEqual(new[[op['table'] for op in new].index('matches')]['set']['status'], 'Dismissed')
        self.assertEqual((again.matches.get(URL)['status'], again.texts.get('profile')), ('Dismissed', '# Made up'))

    def test_another_account_never_sees_or_sends_them(self):
        other = Site()
        theirs = server.open_store({**self.env, 'JOBADABRA_ACCOUNT_ID': 'acc_two'}, other)
        self.assertTrue(theirs.sync.refresh())
        self.assertEqual((other.ops, theirs.matches.list(), theirs.sync.flush()), ([], [], 0))

    def test_a_site_that_is_only_busy_signs_nothing_out(self):
        self.site.refuse = None
        again = server.open_store(self.env, self.site)
        again.sync.refresh()
        self.site.refuse = OSError('the account answered 503')
        again.sync.refresh()
        self.assertFalse(again.sync.signed_out)
        self.assertEqual(len(again.matches.list()), 1)


if __name__ == '__main__':
    unittest.main()

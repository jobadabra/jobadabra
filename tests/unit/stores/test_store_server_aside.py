"""Guard: data — a change the account refuses is kept and named (job and what changed), goes again when asked, and is dropped only when asked and only
while the account can say what the row is."""
import unittest

from src.stores import server
from tests.unit.stores.test_store_server import Site, folder

JOB = {'title': 'Made up', 'company': 'Nowhere', 'url': 'https://example.com/made-up', 'stage': 'Saved'}


class RefusedTests(unittest.TestCase):
    def setUp(self):
        self.site = Site()
        self.mac = server.open_store(folder(self), site=self.site)
        self.app = self.mac.applications.put(dict(JOB))['id']
        self.take = self.site.sync
        self.site.sync = self.refusing
        self.mac.applications.update(self.app, {'stage': 'Applied'})
        self.site.sync = self.take

    def refusing(self, ops, since, store):
        got = self.take([], since, store)
        return {**got, 'results': [{'opId': op['opId'], 'status': 'invalid'} for op in ops]}

    def test_it_is_named_by_job_and_what_changed_and_counted_as_ours(self):
        (one,) = self.mac.sync.refused()
        self.assertEqual((one['job'], one['table'], 'stage' in one['fields'], one['ours']), ('Made up · Nowhere', 'applications', True, 'invalid'))
        self.assertEqual(self.mac.sync.state()['refused'], 1)

    def test_try_again_sends_it(self):
        self.assertTrue(self.mac.sync.retry(self.mac.sync.refused()[0]['id']))
        self.assertEqual((self.site.data('applications', self.app)['stage'], self.mac.sync.state()['refused']), ('Applied', 0))

    def test_drop_brings_back_what_the_account_holds_and_offline_drops_nothing(self):
        seq = self.mac.sync.refused()[0]['id']
        self.site.offline = True
        self.assertFalse(self.mac.sync.drop(seq))
        self.assertEqual(self.mac.sync.state()['refused'], 1)
        self.site.offline = False
        self.assertTrue(self.mac.sync.drop(seq))
        self.assertEqual((self.mac.applications.by_id(self.app)['stage'], self.mac.sync.state()['refused'], self.mac.sync.state()['waiting']), ('Saved', 0, 0))

    def test_a_newer_value_on_the_account_wins_with_no_row(self):
        self.mac.sync.drop(self.mac.sync.refused()[0]['id'])
        self.site.sync = lambda ops, since, store: {**self.take([], since, store), 'results': [{'opId': op['opId'], 'status': 'refused', 'why': 'newer'} for op in ops]}
        self.mac.applications.update(self.app, {'stage': 'Interview'})
        self.site.sync = self.take
        self.mac.sync.refresh()
        self.assertEqual((self.mac.applications.by_id(self.app)['stage'], self.mac.sync.state()['refused']), ('Saved', 0))

    def test_a_text_the_account_kept_its_own_of_is_saved_here_and_theirs_shows(self):
        self.mac.sync.drop(self.mac.sync.refused()[0]['id'])
        self.site.sync = lambda ops, since, store: {**self.take([], since, store), 'results': [{'opId': op['opId'], 'status': 'ok', 'rev': 99, 'kept': ['notes']} for op in ops]}
        self.mac.applications.update(self.app, {'notes': 'mine, made up'})
        self.site.sync = self.take
        self.mac.sync.refresh()
        self.assertFalse(self.mac.applications.by_id(self.app)['notes'])
        self.assertIn('mine, made up', ''.join(path.read_text() for path in self.mac.sync.folder.glob('newer-*.json')))

    def test_a_smaller_edit_after_a_refusal_is_a_change_of_what_the_account_holds(self):
        self.mac.applications.update(self.app, {'stage': 'Rejected'})
        self.assertEqual(self.site.heard[-1]['was']['stage'], 'Saved')
        self.assertEqual(self.mac.sync.state()['refused'], 0)   # it got through: nothing left to ask about


if __name__ == '__main__':
    unittest.main()

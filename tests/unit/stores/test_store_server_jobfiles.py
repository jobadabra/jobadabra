"""Guard: data — a file attached to a job while the account is the home reaches it (at once, or when there is a connection again), another computer gets
its bytes, and an account that is not on the server says so and loses nothing."""
import unittest

from src.stores import server
from tests.unit.stores.test_store_server import Site, folder

JOB = {'title': 'Made up', 'url': 'https://example.com/made-up', 'stage': 'Saved'}


class JobFilesTests(unittest.TestCase):
    def setUp(self):
        self.site, self.env = Site(), folder(self)
        self.mac = server.open_store(self.env, site=self.site)
        self.app = self.mac.applications.put(dict(JOB))['id']

    def other(self):
        stores = server.open_store(folder(self), site=self.site)
        stores.sync.refresh()
        return stores

    def test_attached_here_it_is_read_whole_on_another_computer(self):
        self.mac.applications.attach(self.app, 'cv.pdf', b'made up', 'application/pdf')
        self.assertEqual(self.other().applications.files(self.app), [('cv.pdf', b'made up', 'application/pdf')])

    def test_two_names_kept_as_one_name_reach_the_account_as_two_files(self):
        for name, body in (('report?final.pdf', b'the first'), ('report-final.pdf', b'the second')):
            self.mac.applications.attach(self.app, name, body, 'application/pdf')
        self.mac.sync.refresh()
        self.assertEqual(sorted(body for _, body, _ in self.other().applications.files(self.app)), [b'the first', b'the second'])

    def test_offline_it_waits_and_goes_with_the_next_connection(self):
        self.site.offline = True
        self.mac.applications.attach(self.app, 'cv.pdf', b'made up', 'application/pdf')
        self.assertEqual((self.mac.sync.state()['waiting'], self.mac.applications.files(self.app)[0][1]), (1, b'made up'))
        with self.assertRaises(server.NotSettled):
            self.mac.sync.settle()
        self.site.offline = False
        self.mac.sync.refresh()
        self.assertEqual(self.mac.sync.state()['waiting'], 0)
        self.assertEqual(len(self.other().applications.files(self.app)), 1)

    def test_the_same_bytes_are_not_sent_twice(self):
        self.mac.applications.attach(self.app, 'cv.pdf', b'made up', 'application/pdf')
        self.mac.sync.refresh()
        sent, put = [], self.site.put_file
        self.site.put_file = lambda *a: sent.append(a) or put(*a)
        self.mac.applications.attach(self.app, 'cv.pdf', b'made up', 'application/pdf')
        self.assertEqual(sent, [])

    def test_a_file_attached_anew_while_the_old_one_is_on_its_way_is_sent_too(self):
        put = self.site.put_file

        def attached_meanwhile(app, name, data, *rest):
            put(app, name, data, *rest)
            if data == b'the first':
                (self.mac.sync.stores.applications._folder(app) / name).write_bytes(b'the second')   # another engine's attach
        self.site.put_file = attached_meanwhile
        self.mac.applications.attach(self.app, 'cv.pdf', b'the first', 'application/pdf')
        self.mac.sync.refresh()
        self.assertEqual(self.mac.sync.state()['waiting'], 0)
        self.assertEqual(self.other().applications.files(self.app)[0][1], b'the second')

    def test_an_account_that_is_not_on_the_server_is_said_and_the_change_waits(self):
        def gone(*args):
            raise server.NotHere('not here')
        sync, self.site.sync = self.site.sync, gone
        self.mac.applications.update(self.app, {'stage': 'Applied'})
        self.assertFalse(self.mac.sync.refresh())
        self.assertEqual((self.mac.sync.state()['not_here'], self.mac.sync.state()['waiting']), (True, 1))
        self.assertTrue(server.open_store(self.env, site=self.site).sync.state()['not_here'])   # said in one run, asked about in the next
        self.site.sync = sync
        self.mac.sync.refresh()
        self.assertEqual((self.mac.sync.state()['not_here'], self.mac.sync.state()['waiting']), (False, 0))


if __name__ == '__main__':
    unittest.main()

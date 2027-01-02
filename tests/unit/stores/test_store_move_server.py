"""Moving home to the account's database (src/stores/move.py into src/stores/server.py) on a made-up site: complete only by what the account itself answers."""
import unittest
import urllib.error
from unittest import mock

from src.stores import memory, move, server, site_http, sqlite
from tests.unit.stores.test_store_move import URL, everything, fill
from tests.unit.stores.test_store_server import Site, folder, own_jobs_db


class MoveToTheAccountTests(unittest.TestCase):
    def setUp(self):
        self.site, self.home = Site(), memory.open_store({})
        self.app = fill(self.home)
        self.calls, sync = [], self.site.sync
        self.site.sync = lambda ops, since, store: self.calls.append(len(ops)) or sync(ops, since, store)
        self.env = folder(self)
        own_jobs_db(self)

    def account(self):
        return server.open_store(self.env, site=self.site)

    def test_everything_is_on_the_account_and_few_calls_took_it_there(self):
        for n in range(300):
            self.home.matches.upsert({'url': f'{URL}/m{n}', 'title': 'SRE'})
        target = self.account()
        done = move.move(self.home, target)
        self.assertEqual((done['ok'], done['counts']['matches']), (True, 301))
        self.assertLess(len([size for size in self.calls if size]), 15)
        fresh = server.open_store(folder(self), site=self.site)   # another computer of the account
        fresh.sync.refresh()
        for entity in move.ENTITIES:
            if entity != 'texts':
                self.assertEqual(len(move._rows(fresh, entity)), done['counts'][entity], entity)
        self.assertEqual(fresh.texts.get('profile'), self.home.texts.get('profile'))
        self.assertEqual(fresh.applications.sections(self.app), self.home.applications.sections(self.app))

    def test_jobs_without_a_link_stay_apart_and_take_their_link_later(self):
        rows = [self.home.applications.put({'title': f'By hand {n}', 'stage': 'Saved'}) for n in range(2)]
        target = self.account()
        self.assertTrue(move.move(self.home, target)['ok'])
        keys = [op['urlKey'] for op in self.site.heard if op['table'] == 'applications' and not op['set'].get('url')]
        self.assertEqual(sorted(keys), sorted(f'no-link:{row["id"]}' for row in rows))
        target.applications.update(rows[0]['id'], {'url': f'{URL}/later'})
        self.assertEqual((self.site.heard[-1]['id'], self.site.heard[-1]['urlKey']), (rows[0]['id'], f'{URL}/later'))

    def test_no_connection_on_the_way_is_never_complete_and_the_next_try_ends_it(self):
        target, calls = self.account(), []
        sync = self.site.sync

        def drops(ops, since, store):
            calls.append(1)
            if len(calls) > 4:
                raise ConnectionError('no internet')
            return sync(ops, since, store)
        with mock.patch.object(self.site, 'sync', drops), self.assertRaises((server.NotSettled, OSError)):
            move.move(self.home, target)
        again = move.move(self.home, self.account(), begun=True)
        self.assertTrue(again['ok'])
        self.assertEqual(self.site.data('applications', self.app)['url'], URL)

    def test_what_the_account_lost_is_seen_though_this_computer_has_it(self):
        target = self.account()
        real, lost = self.site.put, []

        def put(table, record, data):
            if table == 'events' and not lost:
                lost.append(record)
                data = {**data, 'note': 'cut'}   # taken with an ok, kept otherwise
            return real(table, record, data)
        with mock.patch.object(self.site, 'put', put):
            self.assertTrue(move.move(self.home, target)['ok'])
        self.assertTrue(lost)
        self.assertNotEqual(self.site.data('events', lost[0])['note'], 'cut')


class FromThisComputerTests(unittest.TestCase):
    """A person who never used Notion: the home is the app's own files on this computer."""

    def test_the_local_home_arrives_whole_and_is_not_touched(self):
        own, site, env = folder(self), Site(), folder(self)
        own_jobs_db(self)
        home = sqlite.open_store(own)
        self.addCleanup(home.applications.db.close)
        app = fill(home)
        before = everything(home)
        done = move.move(home, server.open_store(env, site=site))
        self.assertEqual((done['ok'], done['counts']['applications'], done['counts']['matches']), (True, 2, 1))
        fresh = server.open_store(folder(self), site=site)
        fresh.sync.refresh()
        self.assertEqual(fresh.applications.sections(app), home.applications.sections(app))
        self.assertEqual(fresh.texts.get('profile'), home.texts.get('profile'))
        self.assertEqual(everything(home), before)


class NamedStopTests(unittest.TestCase):
    def test_no_line_and_too_many_requests_are_said_and_anything_else_raises(self):
        def raising(error):
            def run():
                raise error
            return run
        limited = urllib.error.HTTPError('u', 429, 'slow down', {}, None)
        for error, why in ((site_http.NoLine('x'), 'offline'), (urllib.error.URLError('x'), 'offline'), (site_http.TooMany(5), 'busy'), (limited, 'busy')):
            self.assertEqual(move._named(raising(error)), {'ok': False, 'why': why}, type(error).__name__)
        with self.assertRaises(site_http.NoLine):   # a move to this computer answers as before
            move._named(raising(site_http.NoLine('x')), False)
        for error in (urllib.error.HTTPError('u', 500, 'x', {}, None), site_http.Away('503'), ValueError()):
            with self.assertRaises(type(error)):
                move._named(raising(error))


if __name__ == '__main__':
    unittest.main()

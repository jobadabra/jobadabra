"""Guard: data. The one check before the switch (src/stores/move.py `check`): Notion read once, what it brought over confirmed from the account alone, and never
called equal when the account lost or changed it. Made-up data and a made-up account."""
import unittest
from unittest import mock

from src.stores import memory, move, server
from tests.unit.stores.test_store_move import URL, fill
from tests.unit.stores.test_store_server import Site, folder, own_jobs_db


class OneCheckTests(unittest.TestCase):
    def setUp(self):
        self.site, self.home = Site(), memory.open_store({})
        self.app = fill(self.home)
        self.env = folder(self)
        own_jobs_db(self)
        self.readings, real = [], move.Reading.__init__

        def reading(found, *args, **how):
            self.readings.append(1)
            real(found, *args, **how)
        patched = mock.patch.object(move.Reading, '__init__', reading)
        patched.start()
        self.addCleanup(patched.stop)

    def account(self):
        return server.open_store(self.env, site=self.site)

    def copied(self):
        """The copy in the open: one reading, no comparing round after it."""
        move.move(self.home, self.account(), rounds=1)
        self.readings.clear()

    def check(self):
        return move.move(self.home, self.account(), begun=True, check=True)

    def held(self, site=None):
        fresh = server.open_store(folder(self), site=site or self.site)
        fresh.sync.refresh()
        return {entity: move.prints(fresh, entity) for entity in move.ENTITIES}

    def wanted(self):
        """What a full move of the source as it is now puts on an account (on its way a job or a found job is rewritten, so the source's own rows are no yardstick)."""
        site, before = Site(), len(self.readings)
        move.move(self.home, server.open_store(folder(self), site=site))
        del self.readings[before:]
        return self.held(site)

    def test_a_change_during_the_copy_arrives_with_one_check(self):
        self.copied()
        self.home.events.add(self.app, 'Rejected', '2027-01-02', source='Gmail', source_id='new')
        self.home.applications.set_section(self.app, 'Notes', 'written meanwhile')
        self.home.texts.set('answers', 'changed meanwhile')
        done = self.check()
        self.assertTrue(done['ok'], done)
        self.assertEqual(len(self.readings), 1, 'Notion is read once in the pause')
        self.assertEqual(self.held(), self.wanted())

    def test_nothing_changed_is_one_reading_and_no_confirmation(self):
        self.copied()
        asked, sync = [], self.site.sync
        self.site.sync = lambda ops, since, store: asked.append(since) or sync(ops, since, store)
        self.assertTrue(self.check()['ok'])
        self.assertEqual((len(self.readings), asked.count(0)), (1, 1), asked)

    def lose(self, table, times):
        """The account answers ok and keeps something else, the first `times` writes of `table`."""
        real, lost = self.site.put, []

        def put(named, record, data):
            if named == table and data and len(lost) < times:
                lost.append(record)
                data = {**data, **{'markdown' if named == 'sections' else 'note': 'cut'}}
            return real(named, record, data)
        patched = mock.patch.object(self.site, 'put', put)
        patched.start()
        self.addCleanup(patched.stop)
        return lost

    def brought_over_though_lost_once(self, table, change):
        self.copied()
        change()
        lost = self.lose(table, 1)
        done = self.check()
        self.assertTrue(done['ok'] and lost, done)
        self.assertEqual(len(self.readings), 1)
        self.assertEqual(self.held(), self.wanted())

    def test_a_record_stored_wrongly_is_sent_once_more_without_reading_notion_again(self):
        self.brought_over_though_lost_once('events', lambda: self.home.events.add(self.app, 'Rejected', '2027-01-02', source='Gmail', source_id='new'))

    def test_a_jobs_section_stored_wrongly_is_sent_once_more_from_what_was_read(self):
        self.brought_over_though_lost_once('sections', lambda: self.home.applications.set_section(self.app, 'Notes', 'written meanwhile'))

    def test_a_write_the_account_keeps_getting_wrong_is_never_called_equal(self):
        self.copied()
        self.home.events.add(self.app, 'Rejected', '2027-01-02', source='Gmail', source_id='new')
        lost = self.lose('events', 99)
        done = self.check()
        self.assertEqual((done['ok'], done['why'], len(self.readings)), (False, 'differs', 1), done)
        self.assertGreaterEqual(len(lost), 2, 'sent, then once more')

    def test_something_the_account_drops_between_the_check_and_its_confirmation_is_never_called_equal(self):
        """What the check did not bring over was not kept from its reading: with it gone, the move stops rather than read Notion a second time."""
        self.copied()
        self.home.events.add(self.app, 'Rejected', '2027-01-02', source='Gmail', source_id='new')
        section = next(key for key in self.site.rows if key[0] == 'sections')
        real, gone = self.site.put, []

        def put(table, record, data):
            rev = real(table, record, data)
            if table == 'events' and not gone:
                gone.append(real(*section, None))
            return rev
        with mock.patch.object(self.site, 'put', put):
            done = self.check()
        self.assertEqual((done['ok'], done['why'], len(self.readings)), (False, 'differs', 1), done)

    def test_a_file_stored_cut_short_is_confirmed_too(self):
        self.copied()
        self.home.applications.attach(self.app, 'offer.pdf', b'made-up offer', 'application/pdf')
        real, cut = self.site.put_file, []

        def put(app, name, data, store):
            short = name == 'offer.pdf' and not cut
            cut.append(name) if short else None
            real(app, name, data[:3] if short else data, store)
        with mock.patch.object(self.site, 'put_file', put):
            done = self.check()
        self.assertTrue(done['ok'] and cut, done)
        self.assertEqual(self.site.bytes[f'{self.app}:offer.pdf'], b'made-up offer')
        self.assertEqual(len(self.readings), 1)


if __name__ == '__main__':
    unittest.main()

"""Guard: data. The account reached or not at every call of a move, both ways (src/stores/move.py, move_account.py apart and level): made-up data, a made-up account."""
import contextlib
import hashlib
import sqlite3
import unittest
from pathlib import Path
from unittest import mock

from src.stores import base, memory, move, move_account, server, sqlite
from tests.unit.stores.test_store_move import fill
from tests.unit.stores.test_store_server import Site, folder, own_jobs_db

CALLS = ('sync', 'put_file', 'get_file', 'delete_file')


class Cut(Site):
    """`at`: which call (from 0) has no answer; `after`: the work was done there all the same. `for_good`: none after it either. `first`: run just before that call."""
    at, after, for_good, calls, first = None, False, False, 0, None

    def _through(self, name, *args):
        mine, self.calls = self.calls, self.calls + 1
        if self.at is None or (mine < self.at if self.for_good else mine != self.at):
            return getattr(super(), name)(*args)
        if mine == self.at and self.first:
            self.first()
        if self.after and mine == self.at:
            getattr(super(), name)(*args)
        raise ConnectionError('no answer')


for _name in CALLS:
    setattr(Cut, _name, lambda self, *args, _name=_name: Cut._through(self, _name, *args))


def told(stores):
    """All a person has in a store, comparable. A match without the field only the account holds (base.ACCOUNT_MATCH_FIELDS): the way back drops it on purpose."""
    matches = sorted(tuple(sorted((k, v or '') for k, v in row.items() if k not in ('id', *base.ACCOUNT_MATCH_FIELDS))) for row in stores.matches.list())
    return {**{entity: move.prints(stores, entity) for entity in move.ENTITIES if entity != 'matches'}, 'matches': matches}


class CutTests(unittest.TestCase):
    def setUp(self):
        own_jobs_db(self)
        self.home = memory.open_store({})
        self.app = fill(self.home)
        self.home.applications.attach(self.app, 'offer.pdf', b'made-up offer', 'application/pdf')

    def moved(self):
        site, env = Cut(), folder(self)
        account = server.open_store(env, site=site)
        self.assertTrue(move.move(self.home, account)['ok'])
        return site, env, account

    def test_two_files_whose_names_clean_to_the_same_one_survive_there_and_back_under_their_stored_names(self):
        """Why (1 Jan 2027, #5558 and #5620): a file is kept under a name every system can write, and the second of two gets "(2)"."""
        self.home = sqlite.open_store(folder(self))
        jobs = self.home.applications
        app = jobs.create({'url': 'https://jobs.example.test/names', 'title': 'SRE', 'company': 'Made up'}, 'Saved')['id']
        jobs.attach(app, 'report?final.pdf', b'first', 'application/pdf')
        jobs.attach(app, 'report-final.pdf', b'second', 'application/pdf')
        jobs.append_entry(app, 'Notes', 'Both', 'See report-final.pdf and report-final (2).pdf.')
        both = {'report-final.pdf': b'first', 'report-final (2).pdf': b'second'}
        held = lambda stores: ({name: data for name, data, _ in stores.applications.files(app)}, stores.applications.section(app, 'Notes'))
        before = held(self.home)
        self.assertEqual(before[0], both)
        _, _, account = self.moved()
        self.assertEqual(held(account), before)
        back = sqlite.open_store(folder(self))
        self.assertTrue(move.move(account, back)['ok'])
        self.assertEqual(held(back), before)

    def attempt(self, *args, **more):
        try:
            return move.move(*args, **more)['ok']
        except (OSError, server.NotSettled):
            return False

    def test_the_way_back_cut_at_any_call_empties_nothing_here_and_ends_at_the_next_try(self):
        site, env, live = self.moved()
        whole, start = told(live), site.calls
        self.assertTrue(move.move(live, sqlite.open_store(folder(self)))['ok'])
        calls = site.calls - start
        self.assertGreater(calls, 3)
        for at in range(calls):
            for for_good in (False, True):
                with self.subTest(at=at, for_good=for_good):
                    target = sqlite.open_store(folder(self))
                    site.calls, site.at, site.for_good = 0, at, for_good
                    done = self.attempt(live, target)
                    site.at = None
                    self.assertEqual(told(live), whole, 'the copy the app shows')
                    if done:
                        self.assertEqual(told(target), whole)
                    self.assertTrue(move.move(live, target, begun=True)['ok'])
                    self.assertEqual(told(target), whole)
                    self.assertFalse((live.sync.folder / 'read-for-a-move').exists())

    def test_what_is_written_during_the_way_back_is_neither_lost_nor_left_out(self):
        site, env, live = self.moved()
        site.calls = 0
        self.assertTrue(move.move(live, sqlite.open_store(folder(self)))['ok'])
        calls = site.calls
        for at in range(calls):
            with self.subTest(at=at):
                window = server.open_store(env, site=Site.__new__(Site))   # the app's own engine run, in the same folder
                window.sync.site = server._Unreached()
                words = f'# Written at {at}\n'
                target = sqlite.open_store(folder(self))
                site.calls, site.at, site.for_good, site.first = 0, at, True, lambda: window.texts.set('profile', words)
                self.attempt(live, target)
                site.at = site.first = None
                self.assertEqual(live.texts.get('profile'), words)
                self.assertTrue(move.move(live, target, begun=True)['ok'])
                self.assertEqual(target.texts.get('profile'), words)
                self.assertEqual(site.data('texts', 'profile')['markdown'], words)

    def test_the_way_there_cut_at_any_call_is_never_called_whole_and_ends_at_the_next_try(self):
        site, _, account = self.moved()
        calls, whole = site.calls, told(account)
        for at in range(calls):
            for after in (False, True):
                with self.subTest(at=at, after=after):
                    site, env = Cut(), folder(self)
                    site.at, site.after = at, after
                    done = self.attempt(self.home, server.open_store(env, site=site))
                    site.at = None
                    fresh = server.open_store(folder(self), site=site)   # what the account holds, read by another computer
                    if done:
                        fresh.sync.refresh()
                        fresh.applications.files(self.app)
                        self.assertEqual(told(fresh), whole)
                    self.assertTrue(move.move(self.home, server.open_store(env, site=site), begun=True)['ok'])
                    again = server.open_store(folder(self), site=site)
                    again.sync.refresh()
                    again.applications.files(self.app)
                    self.assertEqual(told(again), whole)

    def test_a_copy_the_account_never_confirmed_is_emptied_by_no_sign_out_and_no_data_begun_anew(self):
        for said in (server.SignedOut, server.StoreChanged):
            with self.subTest(said=said.__name__):
                site, env, live = self.moved()
                (live.sync.folder / 'move-not-confirmed').write_text('')
                whole = told(live)
                with mock.patch.object(site, 'sync', side_effect=said('made up')):
                    self.assertFalse(live.sync.refresh())
                    live.texts.set('profile', '# Later\n')
                self.assertEqual({**told(live), 'texts': {**whole['texts']}}, whole)
                self.assertEqual(live.texts.get('profile'), '# Later\n')

    def test_this_computers_copy_alone_becomes_the_home_with_what_was_never_sent(self):
        site, env, live = self.moved()
        site.offline = True
        live.texts.set('profile', '# Never sent\n')
        live.applications.update(self.app, {'title': 'Never sent'})
        calls, target = site.calls, sqlite.open_store(folder(self))
        done = move.move(move_account.cache_only({**env, 'JOBADABRA_DEVICE_TOKEN': 'made-up'}), target)
        self.assertEqual((done['ok'], site.calls), (True, calls))
        self.assertEqual(told(target), told(live))

    def test_a_sent_job_gone_from_the_source_stays_on_the_account_and_is_named(self):
        site, _, account = self.moved()
        gone = self.home.applications.create({'url': 'https://jobs.example.com/sent', 'title': 'Sent one', 'company': 'Acme'}, 'Applied')['id']
        self.assertTrue(move.move(self.home, account, begun=True)['ok'])
        real = site._one
        site._one = lambda op: {'opId': op['opId'], 'status': 'refused', 'why': 'sent'} if op.get('delete') and op['table'] == 'applications' else real(op)
        self.home.applications.delete(gone)
        done = move.move(self.home, account, begun=True)
        self.assertTrue(done['ok'])
        self.assertTrue(any('Sent one' in str(each) for each in done['left']))
        self.assertTrue(account.applications.by_id(gone))


class AnEmptyCopy(unittest.TestCase):
    def test_the_home_is_the_move_s_account_s_copy_so_an_emptied_list_passes_and_another_account_s_does_not(self):
        nothing, data = {'ok': True, 'counts': {'applications': 0, 'matches': 0}}, Path(folder(self)['JOBADABRA_DATA_DIR'])
        old = data / 'tracker.sqlite'
        kept = data / 'account' / hashlib.sha256(b'theirs').hexdigest()[:16] / 'tracker.sqlite'
        kept.parent.mkdir(parents=True)
        for place, rows in ((old, 1), (kept, 0)):
            with contextlib.closing(sqlite3.connect(place)) as db, db:
                db.execute('CREATE TABLE applications (id TEXT)')
                db.executemany('INSERT INTO applications VALUES (?)', [('a',)] * rows)
        self.assertEqual(move_account.instead_of_a_home(nothing, data, 'theirs'), nothing, 'their list is empty there and here: an old database does not block')
        with contextlib.closing(sqlite3.connect(kept)) as db, db:
            db.execute("INSERT INTO applications VALUES ('a')")
        self.assertEqual(move_account.instead_of_a_home(nothing, data, 'theirs'), {'ok': False, 'why': 'empty'})

    def test_an_empty_copy_never_stands_in_for_a_home_that_has_jobs(self):
        nothing, some = {'ok': True, 'counts': {'applications': 0, 'matches': 0}}, {'ok': True, 'counts': {'applications': 1, 'matches': 0}}
        for place in ('tracker.sqlite', 'account/one/tracker.sqlite'):
            data = Path(folder(self)['JOBADABRA_DATA_DIR'])
            self.assertEqual(move_account.instead_of_a_home(nothing, data), nothing, 'a new person has nothing to lose')
            (data / place).parent.mkdir(parents=True, exist_ok=True)
            with contextlib.closing(sqlite3.connect(data / place)) as db, db:
                db.execute('CREATE TABLE applications (id TEXT)')
            self.assertEqual(move_account.instead_of_a_home(nothing, data), nothing)
            with contextlib.closing(sqlite3.connect(data / place)) as db, db:
                db.execute("INSERT INTO applications VALUES ('a')")
            self.assertEqual(move_account.instead_of_a_home(nothing, data), {'ok': False, 'why': 'empty'}, place)
            self.assertEqual(move_account.instead_of_a_home(some, data), some)
            (data / place).write_bytes(b'not a database at all' * 200)
            self.assertEqual(move_account.instead_of_a_home(nothing, data)['ok'], False, 'unread is not empty')


if __name__ == '__main__':
    unittest.main()

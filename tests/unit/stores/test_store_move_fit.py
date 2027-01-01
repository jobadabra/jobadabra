"""Guard: data. What the account would give back otherwise, or refuse, still moves and compares equal (src/stores/move_fit.py): made-up data, a made-up account."""
import unittest
from unittest import mock

from src.stores import memory, move, move_fit, server, sqlite
from tests.unit.stores.test_store_move import fill
from tests.unit.stores.test_store_server import Site, folder


class MoveFitTests(unittest.TestCase):
    def setUp(self):
        self.site, self.home = Site(), memory.open_store({})
        self.app = fill(self.home)
        self.env = folder(self)

    def account(self, env=None):
        return server.open_store(env or self.env, site=self.site)

    def test_a_whole_number_written_with_its_point_compares_equal_to_the_one_the_account_gives_back(self):
        self.home.insights.save('2027-01-02', 'Skills', 'made up', 'b', {'sample_size': 12.0, 'cost': 0.5})
        real = self.site.sync

        def javascript(ops, *rest):   # the account writes 12.0 as 12
            return real(move_fit.exact(ops), *rest)
        with mock.patch.object(self.site, 'sync', javascript):
            self.assertEqual(move.move(self.home, self.account()).get('differs'), None)
        self.assertEqual(move_fit.exact({'a': [12.0, 0.5, '12.0', 1e300]}), {'a': [12, 0.5, '12.0', 1e300]})

    def test_windows_line_ends_in_the_profile_move(self):
        self.home.texts.set('profile', 'a\r\nb\rc\n')
        self.assertEqual(move.move(self.home, self.account()).get('differs'), None)
        self.assertEqual(self.account().texts.get('profile'), 'a\nb\nc\n')

    def test_dates_the_account_would_refuse_keep_their_day_and_instant(self):
        day, moment = move_fit._day, move_fit._moment
        self.assertEqual(day('2027-01-02T23:30:00.000+01:00'), '2027-01-02')
        self.assertEqual(moment('2027-01-02'), '2027-01-02T00:00')
        self.assertEqual(moment('2027-01-02T10:00:00.123456+00:00'), '2027-01-02T10:00:00.123456Z')
        self.assertEqual(moment('2027-01-02T10:00:00.123456+01:00'), '2027-01-02T10:00:00.123+01:00')
        self.assertEqual((day('soon'), moment('soon')), (None, None))
        left = []
        row = move_fit.fitted('cron_runs', {'kind': 'find', 'started_at': 'last Tuesday'}, lambda where, what: left.append((where, what)))
        self.assertEqual((row['started_at'], left), ('', [('cron_runs · find', ['started_at: last Tuesday'])]))

    def test_a_move_an_older_version_left_half_done_ends_with_this_one(self):
        made = self.home.insights.save('2027-01-02', 'Skills', 'made up', 'b')
        self.home.insights.rows[made['id']]['day'] = '2027-01-02T10:00:00+00:00'   # as a store that keeps the time would hand it over
        account, real = self.account(), self.site.sync

        def refuses(ops, *rest):
            got = real([op for op in ops if 'T' not in str(op.get('set', {}).get('day', ''))], *rest)
            got['results'] += [{'opId': op['opId'], 'status': 'invalid'} for op in ops if 'T' in str(op.get('set', {}).get('day', ''))]
            return got
        with mock.patch.object(self.site, 'sync', refuses), mock.patch.object(move_fit, 'fitted', lambda entity, row, leave: row):
            with self.assertRaises(server.NotSettled):
                move.move(self.home, account)
        with mock.patch.object(self.site, 'sync', refuses):
            self.assertTrue(move.move(self.home, account, begun=True)['ok'])
        back = sqlite.open_store(folder(self))
        self.assertTrue(move.move(self.account(), back)['ok'])
        self.assertIn('2027-01-02', [row['day'] for row in back.insights.list()])

    def refused_for(self, which):
        """The move's answer when the account says only "invalid" to the ops `which` picks, as the site does."""
        real = self.site.sync

        def refuses(ops, *rest):
            bad = [op for op in ops if which(op)]
            got = real([op for op in ops if op not in bad], *rest)
            got['results'] += [{'opId': op['opId'], 'status': 'invalid'} for op in bad]
            return got
        with mock.patch.object(self.site, 'sync', refuses):
            return move._named(lambda: move.move(self.home, self.account()))['records']

    def name(self):
        job = self.home.applications.by_id(self.app)
        return f"{job['company']} · {job['title']}"

    def test_a_record_refused_for_its_word_is_named_with_it(self):
        self.home.applications.update(self.app, {'stage': 'Call (2nd)'})
        records = self.refused_for(lambda op: op.get('set', {}).get('stage') == 'Call (2nd)')
        self.assertIn({'table': 'applications', 'record': self.name(), 'field': 'stage', 'word': 'Call (2nd)', 'long': False}, records)

    def test_a_record_refused_for_its_size_is_not_blamed_on_its_word(self):
        self.home.applications.update(self.app, {'stage': 'Applied', 'notes': 'y' * 1_100_000})
        records = self.refused_for(lambda op: len(str(op.get('set', {}).get('notes', ''))) > 1_000_000)
        self.assertIn({'table': 'applications', 'record': self.name(), 'field': '', 'word': '', 'long': True}, records)

    def test_a_record_refused_for_a_reason_unknown_here_is_only_named(self):
        self.home.applications.update(self.app, {'stage': 'Applied'})
        records = self.refused_for(lambda op: op['table'] == 'applications')
        self.assertIn({'table': 'applications', 'record': self.name(), 'field': '', 'word': '', 'long': False}, records)

    def test_a_jobs_file_too_big_is_named_with_its_job(self):
        self.home.applications.attach(self.app, 'call.webm', b'x' * 10_000_001, 'video/webm')
        job = self.home.applications.by_id(self.app)
        done = move.move(self.home, self.account())
        self.assertEqual((done['why'], done['files']), ('too big', [f"{job['company']} · {job['title']}: call.webm"]))


if __name__ == '__main__':
    unittest.main()

"""Guard: data. What a move does besides when one side is the account (src/stores/move_account.py, move_own.py job files): made-up data, a made-up account."""
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src.stores import memory, move, move_account, move_own, server, sqlite
from tests.unit.stores.test_store_move import URL, fill
from tests.unit.stores.test_store_server import Site, folder


class MoveAccountTests(unittest.TestCase):
    def setUp(self):
        self.site, self.home = Site(), memory.open_store({})
        self.app = fill(self.home)
        made = tempfile.TemporaryDirectory()
        self.addCleanup(made.cleanup)
        self.jobs = Path(made.name) / 'jobs.sqlite'
        self.env = folder(self)

    def account(self, env=None):
        return server.open_store(env or self.env, site=self.site)

    def know(self, url, text):
        with sqlite3.connect(self.jobs) as db:
            db.execute('CREATE TABLE IF NOT EXISTS jobs (url TEXT, description TEXT)')
            db.execute('INSERT INTO jobs VALUES (?, ?)', (url, text))
        db.close()

    def move(self, target, **more):
        return move.move(self.home, target, jobs_db=self.jobs, **more)

    def test_a_postings_text_goes_along_and_is_dropped_on_the_way_back(self):
        self.home.matches.upsert({'url': f'{URL}/known', 'title': 'SRE'})
        self.know(f'{URL}/known', 'x' * 13000)
        account = self.account()
        self.assertTrue(self.move(account)['ok'])
        self.assertEqual(len(account.matches.get(f'{URL}/known')['posting_text']), 12000)
        back = sqlite.open_store(folder(self))
        self.assertTrue(move.move(account, back)['ok'])
        self.assertNotIn('posting_text', back.matches.get(f'{URL}/known'))

    def test_every_stretch_of_a_move_into_the_account_is_told(self):
        """2 Jan 2027, the owner's move: the window stood still, then jumped back."""
        self.home.matches.upsert({'url': f'{URL}/known', 'title': 'SRE'})
        self.home.applications.attach(self.app, 'offer.pdf', b'made-up offer', 'application/pdf')
        told = []
        self.assertTrue(self.move(self.account(), report=lambda entity, done, total, **how: told.append((entity, done, total, how)))['ok'])
        first = [each for each in told if not each[3].get('again')]
        self.assertEqual(first[0][:3], ('account', 0, 0))
        sent = [(done, total) for entity, done, total, how in first if entity == 'matches' and how.get('sending')]
        self.assertTrue(sent and sent[-1][0] == sent[-1][1] > 0, sent)
        job_files = [(done, total, how.get('reading')) for entity, done, total, how in first if entity == 'job_files']
        self.assertEqual(job_files[0], (0, 0, True))
        self.assertEqual({how['again'] for _, _, _, how in told if how.get('again')}, {2})
        self.assertIn(('account', 0, 0, {'reading': True, 'again': 2}), told)

    def test_the_printed_line_says_the_round_and_what_is_being_done(self):
        with mock.patch('builtins.print') as said:
            move._print_step('matches', 200, 400, sending=True, again=3)
            move._print_step('cvs', 1, 5, reading=True)
        self.assertEqual([call.args[0] for call in said.call_args_list], ['again 3 sending matches 200/400', 'reading cvs 1/5'])

    def test_without_job_data_nothing_is_made_and_the_move_is_whole(self):
        self.assertTrue(self.move(self.account())['ok'])
        self.assertFalse(self.jobs.exists())

    def test_a_jobs_file_the_account_cut_short_is_sent_again_and_never_called_whole_before(self):
        self.home.applications.attach(self.app, 'offer.pdf', b'made-up offer', 'application/pdf')
        real, cut = self.site.put_file, []

        def put(app, name, data, store):
            short = name == 'offer.pdf' and not cut
            cut.append(name) if short else None
            real(app, name, data[:3] if short else data, store)
        told = []
        with mock.patch.object(self.site, 'put_file', put):
            done = self.move(self.account(), report=lambda entity, done, total, **how: told.append((entity, done, total, how.get('reading'))))
        self.assertIn(('job_files', 1, 1, None), told)   # the one sent again is counted as its own part, not as `files` over again
        self.assertTrue(done['ok'] and cut)
        self.assertEqual(self.site.bytes[f'{self.app}:offer.pdf'], b'made-up offer')
        self.assertEqual(done['held']['files'], len(self.site.bytes))

    def test_a_file_gone_from_notion_while_it_moved_is_gone_from_the_account_too(self):
        self.home.applications.attach(self.app, 'offer.pdf', b'made-up offer', 'application/pdf')
        self.assertTrue(self.move(self.account())['ok'])
        files = self.home.applications.files
        with mock.patch.object(self.home.applications, 'files', lambda app_id: [each for each in files(app_id) if each[0] != 'offer.pdf']):
            self.assertTrue(self.move(self.account(), begun=True)['ok'])
        self.assertNotIn(f'{self.app}:offer.pdf', self.site.bytes)

    def test_the_way_back_on_another_computer_brings_the_jobs_files(self):
        self.home.applications.attach(self.app, 'offer.pdf', b'made-up offer', 'application/pdf')
        self.assertTrue(self.move(self.account())['ok'])
        back = sqlite.open_store(folder(self))
        self.assertTrue(move.move(self.account(folder(self)), back)['ok'])
        self.assertIn(('offer.pdf', b'made-up offer', 'application/pdf'), back.applications.files(self.app))

    def test_files_whose_names_differ_only_as_a_disk_cannot_tell_all_arrive_and_keep_their_names(self):
        long = 'x' * 130
        held = [(name, body, 'application/pdf') for name, body in (('Resume.pdf', b'one'), ('resume.pdf', b'two'), ('caf\u00e9.pdf', b'three'),
                                                                   ('cafe\u0301.pdf', b'four'), (f'{long}a.pdf', b'five'), (f'{long}b.pdf', b'six'))]
        with mock.patch.object(self.home.applications, 'files', lambda app_id: held if app_id == self.app else []):
            self.assertEqual(self.move(self.account()).get('differs'), None)
            names = sorted(name for name, _, _ in self.account().applications.files(self.app))
            self.assertTrue(self.move(self.account(), begun=True)['ok'])   # a second reading gives the same names
        self.assertEqual(sorted(name for name, _, _ in self.account().applications.files(self.app)), names)
        back = sqlite.open_store(folder(self))
        self.assertTrue(move.move(self.account(), back)['ok'])
        self.assertEqual(sorted((name, body) for name, body, _ in back.applications.files(self.app)), sorted((name, body) for name, body, _ in self.account().applications.files(self.app)))
        self.assertEqual(sorted(body for _, body, _ in back.applications.files(self.app)), sorted(body for _, body, _ in held))

    def test_a_heading_with_nothing_under_it_moves_and_reaches_another_computer(self):
        self.home.applications.set_section(self.app, 'Empty', '')
        self.assertTrue(self.move(self.account())['ok'])
        other = self.account(folder(self))
        other.sync.reload()
        self.assertEqual(other.applications.sections(self.app)['Empty'], '')
        back = sqlite.open_store(folder(self))
        self.assertTrue(move.move(other, back)['ok'])
        self.assertEqual(back.applications.sections(self.app)['Empty'], '')
    def test_a_job_deleted_after_the_move_stops_no_way_back_though_the_account_still_holds_its_file(self):
        self.home.applications.attach(self.app, 'offer.pdf', b'made-up offer', 'application/pdf')
        account = self.account()
        self.assertTrue(self.move(account)['ok'])
        account.applications.delete(self.app)
        self.assertEqual(account.sync.flush(), 0)
        back = sqlite.open_store(folder(self))
        self.assertTrue(move.move(self.account(folder(self)), back)['ok'])
        self.assertNotIn(self.app, [row['id'] for row in back.applications.list()])

    def test_a_change_the_account_refused_stops_no_way_back_and_is_kept_in_a_file(self):
        account = self.account()
        self.assertTrue(self.move(account)['ok'])
        account.sync.db.execute('INSERT INTO sync_aside (op, answer) VALUES (?, ?)', ('{"set": {"note": "made up"}}', '{}'))
        account.sync.db.commit()
        done = move.move(account, sqlite.open_store(folder(self)))
        self.assertTrue(done['ok'])
        self.assertIn({'where': 'account', 'what': 'changes it had refused: 1'}, done['left'])
        self.assertIn('made up', next(account.sync.folder.glob('refused-*.json')).read_text())

    def test_a_change_refused_in_an_earlier_try_stops_no_later_one(self):
        account = self.account()
        real = self.site._one
        with mock.patch.object(self.site, '_one', lambda op: {'opId': op['opId'], 'status': 'invalid'} if op['table'] == 'events' else real(op)), self.assertRaises(server.NotSettled):
            self.move(account)
        self.assertTrue(self.move(self.account(), begun=True)['ok'])
        self.assertTrue(any(table == 'events' for table, _ in self.site.rows))

    def test_an_empty_settings_row_keeps_no_move_from_ending(self):
        own = move_own.Own(self.jobs.parent, [], {'preferences': {}, 'permit_questions': {'permit': []}})
        self.assertTrue(self.move(self.account(), own=own)['ok'])
        self.assertEqual(self.site.data('settings', 'permit_questions'), {'permit': []})

    def test_a_private_answer_goes_too_and_is_whole_after_the_way_back(self):
        self.home.texts.set('answers', '- **Do you have a disability?** made-up answer\n')
        account = self.account()
        self.assertTrue(self.move(account)['ok'])
        self.assertIn('made-up answer', self.site.data('texts', 'answers')['markdown'])
        back = sqlite.open_store(folder(self))
        self.assertTrue(move.move(account, back)['ok'])
        self.assertEqual(back.texts.get('answers'), '- **Do you have a disability?** made-up answer\n')

    def test_a_file_from_a_notion_page_is_kept_whole_or_not_at_all(self):
        root = self.jobs.parent
        with mock.patch('os.replace', side_effect=OSError('ended')), self.assertRaises(OSError):
            move_own.Own(root, []).add([('cv.pdf', b'made-up cv', 'application/pdf')])
        self.assertEqual(list((root / move_own.FROM_NOTION).iterdir()), [])

    def test_a_recorded_call_over_the_limit_goes_in_pieces_and_a_second_run_sends_nothing(self):
        root = self.jobs.parent
        (root / 'call.pcm').write_bytes(b'0123456789' * 2 + b'ab')
        own = lambda: move_own.Own(root, ['call.pcm'])
        account = self.account()
        with mock.patch.object(move_own, 'LARGEST', 10):
            self.assertTrue(self.move(account, own=own())['ok'])
            held = {each['name']: each['sha256'] for each in account.files.list('')}
            self.assertEqual(own().copy(account), 0)
        names = [f'call.pcm.piece-00{n}-of-003' for n in (1, 2, 3)]
        self.assertEqual(move_own.whole(held), {'call.pcm': names})
        self.assertEqual(move_own.whole(names[:2] + ['cv.pdf']), {'cv.pdf': ['cv.pdf']})
        self.assertEqual(b''.join(account.files.get('', name) for name in names), b'0123456789' * 2 + b'ab')

    def test_the_counts_are_the_accounts(self):
        self.home.texts.set('answers', '- **Do you have a disability?** Yes, made-up\n- **Notice period?** 2 weeks\nI have a made-up illness: since 2010\n')
        account = self.account()
        done = self.move(account)
        live = {}
        for (table, _), row in self.site.rows.items():
            live[table] = live.get(table, 0) + (row['data'] is not None)
        self.assertEqual({table: n for table, n in done['held'].items() if n}, {table: n for table, n in live.items() if n})


if __name__ == '__main__':
    unittest.main()

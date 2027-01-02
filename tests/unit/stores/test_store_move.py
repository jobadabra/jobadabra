"""Moving the person's home (src/stores/move.py) between two stores on this Mac: complete only after everything was compared, and never half."""
import contextlib
import io
import json
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from src.stores import base, move, move_doubles, sqlite

URL = 'https://jobs.example.com/sre-1'


def fill(s):
    """One of everything, as the app writes it. -> the job's id."""
    s.texts.set('profile', '# Me')
    s.texts.set('answers', '- Salary: 100')
    app = s.applications.create({'url': URL, 'title': 'SRE', 'company': 'Acme', 'fit': 81}, 'Applied')
    s.applications.set_section(app['id'], base.KIT_SECTION, '## Letter\n\n```json\n{"version": 1}\n```')
    s.applications.attach(app['id'], 'cv.pdf', b'%PDF', 'application/pdf')
    s.applications.create({'url': 'https://jobs.example.com/2', 'title': 'Two'}, 'Saved')
    s.events.add(app['id'], 'Applied', '2026-09-01', source='app')
    s.interviews.save(None, {'app_id': app['id'], 'title': 'First call', 'transcript': 'A: hi', 'review': '## Good'})
    s.matches.upsert({'url': URL, 'title': 'SRE', 'fit': 81, 'status': 'Saved'})
    for day in ('2026-09-01', '2026-09-02'):
        s.insights.save(day, 'daily', f'Tip {day}', 'Apply earlier')
    s.employers.add({'name': 'Acme'})
    s.employers.add({'name': 'Gone', 'active': False})
    s.agent_runs.add({'url': URL, 'ats': 'workday', 'outcome': 'filled', 'transcript': 'typed'})
    for name in ('first', 'second'):
        run = s.cron_runs.begin('search', 'mac', {'title': name})
        s.cron_runs.finish(run['id'], 'Done', summary='3 new jobs', report='# Report')
    return app['id']


def everything(s):
    return {entity: move.prints(s, entity) for entity in move.ENTITIES}


class MoveTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.old, self.new = (self.store(name) for name in ('old', 'new'))
        self.app = fill(self.old)

    def store(self, name):
        stores = sqlite.open_store({'JOBADABRA_DATA_DIR': str(self.root / name)})
        self.addCleanup(stores.applications.db.close)
        return stores

    def test_everything_arrives_under_its_own_id_and_in_its_order(self):
        before = everything(self.old)
        done = move.move(self.old, self.new)
        self.assertEqual(done, {'ok': True, 'counts': {'texts': 2, 'applications': 2, 'matches': 1, 'events': 1, 'interviews': 1, 'insights': 2, 'employers': 2,
                                                       'agent_runs': 1, 'cron_runs': 2}, 'joined': [], 'left': []})
        for entity in move.ENTITIES[1:]:
            self.assertEqual(move._rows(self.new, entity), move._rows(self.old, entity), entity)
        self.assertEqual(self.new.applications.files(self.app), [('cv.pdf', b'%PDF', 'application/pdf')])
        self.assertEqual(self.new.applications.sections(self.app), self.old.applications.sections(self.app))
        self.assertEqual(self.new.texts.get('profile'), '# Me')
        self.assertEqual(everything(self.old), before, 'the old home is as it was')

    def test_and_back_again_is_the_same(self):
        move.move(self.old, self.new)
        self.new.applications.set_stage({'url': URL}, 'Interview')
        third = self.store('third')
        self.assertTrue(move.move(self.new, third)['ok'])
        self.assertEqual(everything(third), everything(self.new))

    def test_a_store_that_holds_something_is_never_written_into(self):
        self.new.employers.add({'name': 'Theirs'})
        before = everything(self.new)
        self.assertEqual(move.move(self.old, self.new), {'ok': False, 'why': 'not empty'})
        self.assertEqual(everything(self.new), before)

    def test_what_the_person_changes_while_it_runs_is_moved_too(self):
        real, late = self.new.events.place, []

        def place(record):   # the jobs are over already when the person goes on working
            if not late:
                late.append(1)
                self.old.applications.set_stage({'url': URL}, 'Interview')
                self.old.applications.set_section(self.app, 'Prep', 'New')
                self.old.applications.attach(self.app, 'cv.pdf', b'%PDF-2', 'application/pdf')
                self.old.applications.delete(self.old.applications.get('https://jobs.example.com/2')['id'])
                self.old.texts.set('profile', '# Me, later')
            return real(record)
        with mock.patch.object(self.new.events, 'place', place):
            self.assertTrue(move.move(self.old, self.new)['ok'])
        self.assertEqual(everything(self.new), everything(self.old))
        self.assertEqual([a['stage'] for a in self.new.applications.list()], ['Interview'])

    def test_a_store_that_loses_something_is_never_called_complete(self):
        for table, method in (('interviews', 'place'), ('applications', 'attach'), ('applications', 'set_section')):
            target = self.store(f'loses-{method}')
            with self.subTest(method=method), mock.patch.object(getattr(target, table), method, lambda *_: None):
                done = move.move(self.old, target)
            self.assertEqual((done['ok'], done['why'], list(done['differs'])), (False, 'differs', [table]))

    def test_two_files_of_one_name_are_both_kept(self):
        files = self.old.applications.files
        twice = lambda app_id: [*files(app_id), ('cv.pdf', b'another', 'application/pdf')] if app_id == self.app else files(app_id)
        with mock.patch.object(self.old.applications, 'files', twice):
            self.assertTrue(move.move(self.old, self.new)['ok'])
        self.assertEqual({name: data for name, data, _ in self.new.applications.files(self.app)}, {'cv.pdf': b'%PDF', 'cv (2).pdf': b'another'})

    def test_the_same_file_there_twice_is_one_file(self):
        files = self.old.applications.files
        with mock.patch.object(self.old.applications, 'files', lambda app_id: files(app_id) * 2):
            self.assertTrue(move.move(self.old, self.new)['ok'])
        self.assertEqual(len(self.new.applications.files(self.app)), 1)

    def test_a_store_with_a_cache_is_read_from_the_account_before_every_comparison(self):
        asked = []
        self.new.sync = SimpleNamespace(stores=self.new, together=contextlib.nullcontext, reload=lambda: asked.append(len(self.new.applications.list())))
        with mock.patch.multiple(move, _files=lambda *_: 0), mock.patch.multiple(move.move_account, sent_ones=lambda _: set(), counts=lambda _: {}, postings=lambda _: None, put_refused_aside=lambda _: 0):
            self.assertTrue(move.move(self.old, self.new)['ok'])
        self.assertEqual(asked, [0, 2], 'before the copy, and again before the comparison that says complete')
        third = self.store('third')
        third.sync = SimpleNamespace(together=contextlib.nullcontext, reload=mock.Mock(side_effect=ConnectionError('something still waits')))
        with mock.patch.multiple(move.move_account, sent_ones=lambda _: set(), put_refused_aside=lambda _: 0), self.assertRaises(ConnectionError):
            move.move(self.old, third)

    def test_a_record_that_was_listed_and_cannot_be_read_stops_the_move(self):
        with mock.patch.object(type(self.old.interviews), 'whole', lambda _self, _id: None, create=True), self.assertRaises(LookupError):
            move.move(self.old, self.new)


class DoubleTests(unittest.TestCase):
    """Two rows of one thing (move_doubles.py): Notion allows them, a store here does not."""
    def row(self, **values):
        return base.record(base.APPLICATION_FIELDS, values)

    def test_the_furthest_stage_and_the_earliest_sent_win_and_nothing_written_is_lost(self):
        sent = self.row(id='a', url=URL, title='SRE', stage='Applied', applied_on='2026-09-05', notes='Sent by hand', updated_at='2026-10-02')
        talks = self.row(id='b', url=f'{URL}/?utm_source=mail', stage='Interviewing', applied_on='2026-09-09', notes='Ask for Ana', company='Acme', updated_at='2026-10-01')
        saved = self.row(id='c', url='https://jobs.example.com/2', stage='Saved')
        rows, made_of, joined = move_doubles.jobs([sent, talks, saved])
        self.assertEqual([r['id'] for r in rows], ['b', 'c'])
        one = rows[0]
        self.assertEqual((one['stage'], one['applied_on'], one['title'], one['company'], one['notes']), ('Interviewing', '2026-09-05', 'SRE', 'Acme', 'Ask for Ana\n\nSent by hand'))
        self.assertEqual((made_of['b'], joined), (['b', 'a'], [{'title': 'SRE', 'company': 'Acme', 'rows': 2}]))

    def test_every_stage_the_workspace_offers_has_its_place(self):
        offered = json.loads((Path(__file__).resolve().parents[3] / 'config/notion_schema.json').read_text())['databases']['NOTION_APPLICATIONS_DB']['columns']['Stage']['options']
        self.assertEqual({o if isinstance(o, str) else o['name'] for o in offered} - set(move_doubles.STAGES), set())

    def test_sections_and_files_of_both_are_kept(self):
        sections, files = move_doubles.parts([({'Kit': 'one', 'Same': 'x'}, [('cv.pdf', b'1', 'p')]), ({'Kit': 'two', 'Same': 'x', 'Prep': 'y'}, [('cv.pdf', b'2', 'p'), ('cv.pdf', b'1', 'p')])])
        self.assertEqual(sections, {'Kit': 'one', 'Same': 'x', 'Kit (2)': 'two', 'Prep': 'y'})
        self.assertEqual(files, [('cv.pdf', b'1', 'p'), ('cv (2).pdf', b'2', 'p')])


class CommandTests(unittest.TestCase):
    """The command: cut off and started again, and the person's own texts never written over."""
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.mine = self.root / 'profile.md'
        env = mock.patch.dict(os.environ, {'JOBADABRA_DATA_DIR': str(self.root / 'old'), 'JOBADABRA_PROFILE_FILE': str(self.mine)})
        env.start()
        self.addCleanup(env.stop)
        names = mock.patch.dict('src.stores.ADAPTERS', {'server': 'src.stores.sqlite'})   # a stand-in until the store exists
        names.start()
        self.addCleanup(names.stop)
        seeded = sqlite.open_store()
        self.addCleanup(seeded.applications.db.close)
        fill(seeded)

    def run_it(self, folder='new'):
        said = io.StringIO()
        with contextlib.redirect_stdout(said):
            code = move.main(['--from', 'server', '--to', 'sqlite', '--folder', str(self.root / folder)])
        return code, json.loads(said.getvalue().strip().split('\n')[-1])

    def test_cut_off_halfway_it_switches_nothing_and_goes_on_the_next_time(self):
        with mock.patch.object(sqlite.Events, 'place', side_effect=ConnectionError('gone')), self.assertRaises(ConnectionError):
            self.run_it()
        code, done = self.run_it()
        self.assertEqual((code, done['ok'], done['counts']['applications']), (0, True, 2))

    def test_the_moved_texts_lie_in_the_new_folder_and_the_persons_file_stays(self):
        self.run_it()
        self.assertEqual((self.root / 'new/texts/profile.md').read_text(), '# Me')
        self.mine.write_text('# Mine')
        self.assertEqual(self.run_it()[0], 0)
        self.assertEqual(self.mine.read_text(), '# Mine')

    def test_a_folder_in_use_is_refused(self):
        sqlite.open_store({'JOBADABRA_DATA_DIR': str(self.root / 'used')}).employers.add({'name': 'Theirs'})
        self.assertEqual(self.run_it('used'), (3, {'ok': False, 'why': 'not empty'}))
        self.assertEqual(self.run_it('used')[0], 3, 'the refusal left no marker')


if __name__ == '__main__':
    unittest.main()

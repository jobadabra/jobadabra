"""Moving home from Notion to this Mac (src/stores/move.py), from the Notion stand-in with made-up data: what is on the pages comes too, and Notion is only read."""
import threading
import http.client
import io
import json
import shutil
import unittest
import urllib.request
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import mock

from src.stores import base, move, move_known, move_own, notion_page, sqlite
from tests import notion_stand_in
from tests.unit.stores import test_store_notion   # the module: its tests are its own
from tests.unit.stores.test_store_move import URL, fill


@unittest.skipUnless(shutil.which('node'), 'node runs the Notion stand-in')
class MoveFromNotionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        notion_stand_in.start(cls)

    @classmethod
    def tearDownClass(cls):
        notion_stand_in.stop(cls)

    def setUp(self):
        self.notion = test_store_notion.NotionStoreTests.make(self)   # a fresh workspace built from config/notion_schema.json
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.mac = sqlite.open_store({'JOBADABRA_DATA_DIR': folder.name})
        self.addCleanup(self.mac.applications.db.close)

    def move(self, **how):
        asked, real = [], self.tracker._request

        def request(method, path, *rest, **options):
            asked.append((method, path))
            return real(method, path, *rest, **options)
        with mock.patch.object(self.tracker, '_request', request):
            done = move.move(self.notion, self.mac, **how)
        self.pages_read = {p.split('/')[1] for _, p in asked if p.startswith('blocks/')}
        self.assertEqual([(m, p) for m, p in asked if m != 'GET' and not p.endswith('/query')], [], 'Notion is only read')
        return done

    def test_everything_arrives_with_what_is_on_the_pages(self):
        app = fill(self.notion)
        job = self.notion.applications
        job.set_section(app, base.JOB_ANSWERS_SECTION, '- Why us? — Because')
        job.set_section(app, 'Background Apply', json.dumps({'log': 'x' * 5000}))
        job.append_entry(app, base.LOGGED, '📥 29 Sep 2026', '> Free Monday?', [('image.png', b'PNG', 'image/png')])
        job.attach(app, 'CV: SRE | Acme?.pdf', b'%PDF' * 2000, 'application/pdf')
        job.create({'url': 'https://mail.google.com/mail/u/0/#all/abc', 'title': 'A lead', 'company': 'B'}, 'Recruiter lead')
        self.notion.events.add('', 'Rejected', '2026-10-03', source='Gmail', source_id='m9', needs_you=True, changes={'fields': {}, 'subject': 'Which?'})
        done = self.move()
        self.assertEqual((done['ok'], done['counts']['applications'], done['counts']['events']), (True, 3, 2))
        self.assertEqual(self.mac.applications.get(URL), job.get(URL))
        self.assertEqual(self.mac.applications.sections(app), job.sections(app))
        self.assertEqual({name: len(data) for name, data, _kind in self.mac.applications.files(app)}, {'cv.pdf': 4, 'image.png': 3, 'CV- SRE - Acme-.pdf': 8000})
        self.assertEqual(self.mac.events.list(app_id=app), self.notion.events.list(app_id=app))
        # What Notion's lists leave out.
        self.assertEqual([(i['transcript'], i['review']) for i in self.mac.interviews.list()], [('A: hi', '## Good')])
        self.assertEqual([i['body'] for i in self.mac.insights.list()], ['Apply earlier'] * 2)
        self.assertEqual([r['report'] for r in self.mac.cron_runs.list()], ['# Report'] * 2)
        self.assertEqual(self.mac.agent_runs.list()[0]['transcript'], 'typed')

    def test_a_part_is_named_when_its_reading_starts_and_counted_while_it_runs(self):
        """The owner's first real move (2 Jan 2027): "Applications: 213 of 213" stood still for minutes while the next list was read."""
        fill(self.notion)
        told = []
        self.assertTrue(self.move(report=lambda entity, done, total, reading=False, again=False: told.append((entity, done, total, reading, again)))['ok'])
        first = [step for step in told if not step[4]]
        order = [*move.ENTITIES[1:], 'texts', 'cvs', 'files']
        self.assertEqual(list(dict.fromkeys(step[0] for step in first)), order)
        for entity in order:
            mine = [step for step in first if step[0] == entity]
            self.assertEqual(mine[0], (entity, 0, 0, True, False), 'named before the first request')
            read = [(bool(total), done) for _, done, total, reading, _ in mine if reading]
            self.assertEqual(read, sorted(set(read)), 'the count never goes back')
        count = len(self.notion.matches.list())
        self.assertIn(('matches', count, 0, True, False), first)   # as the rows arrive
        self.assertIn(('matches', count, count, True, False), first)   # as their own pages are read
        self.assertIn(('matches', count, count, False, False), first)   # as they are written
        self.assertEqual({step[0] for step in told if step[4]}, set(order), 'the comparison tells its parts too, marked as again')
        self.assertNotIn('on_rows', vars(self.notion.applications.tracker))

    def write(self, page_id, *blocks):
        self.tracker.append_blocks(page_id, list(blocks))

    def test_what_the_person_wrote_themselves_comes_too(self):
        job = self.notion.applications.create({'url': URL, 'title': 'SRE', 'company': 'Acme'}, 'Saved')
        text = lambda said: [{'type': 'text', 'text': {'content': said}}]
        block = lambda kind, said, **more: {'type': kind, kind: {'rich_text': text(said), **more}}
        self.write(job['id'], block('paragraph', 'My own note'), {'type': 'bookmark', 'bookmark': {'url': 'https://example.com/team', 'caption': text('Their team')}},
                   {'type': 'equation', 'equation': {'expression': 'e=mc2'}}, block('heading_2', 'Pay'), block('paragraph', 'First'),
                   {'type': 'embed', 'embed': {'url': 'https://example.com/map'}}, block('heading_2', 'Pay'), block('paragraph', 'Second'),
                   {'type': 'child_page', 'child_page': {'title': 'My page inside'}})
        self.write(self.inner(job['id']), block('paragraph', 'Kept deep inside'))
        self.write(self.env['NOTION_PROFILE_PAGE_ID'], block('paragraph', 'About me'), {'type': 'bookmark', 'bookmark': {'url': 'https://example.com/me'}})
        done = self.move()
        self.assertEqual(self.mac.applications.sections(job['id']), {
            'Pay': 'First\n\n[https://example.com/map](https://example.com/map)', 'Pay (2)': 'Second',
            'Notes from Notion': 'My own note\n\n[https://example.com/team](https://example.com/team)\n\nTheir team\n\ne=mc2\n\n### My page inside\n\nKept deep inside'})
        self.assertEqual(self.mac.texts.get('profile'), 'About me\n\n[https://example.com/me](https://example.com/me)')
        self.assertEqual((done['ok'], done['left']), (True, []))

    @mock.patch.object(notion_page, 'SKIP_UNTOUCHED', True)
    def test_a_found_job_nobody_touched_is_not_asked_for_and_one_typed_on_is(self):
        untouched, typed = (self.notion.matches.upsert({'url': f'{URL}/{n}', 'title': 'SRE', 'company': 'Acme'})['id'] for n in (1, 2))
        self.write(typed, {'type': 'paragraph', 'paragraph': {'rich_text': [{'type': 'text', 'text': {'content': 'Ask about on-call'}}]}})
        self.assertTrue(self.move()['ok'])
        self.assertEqual({untouched, typed} & self.pages_read, {typed})
        self.assertIn('Ask about on-call', self.mac.texts.get('profile'))

    def inner(self, page_id):
        return next(b['id'] for b in self.tracker._children(page_id) if b['type'] == 'child_page')

    def test_a_block_nobody_thought_of_comes_as_a_note(self):
        job = self.notion.applications.create({'url': URL, 'title': 'SRE'}, 'Saved')
        self.write(job['id'], {'type': 'paragraph', 'paragraph': {'rich_text': [{'type': 'text', 'text': {'content': 'Carried'}}]}})
        with mock.patch.object(notion_page.Page, 'markdown', lambda _self, _blocks: ''):
            self.assertTrue(self.move()['ok'])
        self.assertEqual(self.mac.applications.section(job['id'], 'Notes from Notion'), 'Carried')

    def test_double_rows_become_one_and_what_pointed_at_them_follows(self):
        notion = self.notion
        sent = notion.applications.put({'url': URL, 'title': 'SRE', 'stage': 'Applied', 'applied_on': '2026-09-05'})
        talks = notion.applications.put({'url': f'{URL}/?utm_source=mail', 'title': 'SRE', 'company': 'Acme', 'stage': 'Interviewing', 'applied_on': '2026-09-09'})
        for row, said in ((sent, 'one'), (talks, 'two')):
            notion.applications.set_section(row['id'], base.KIT_SECTION, said)
            notion.applications.attach(row['id'], 'cv.pdf', said.encode(), 'application/pdf')
            notion.events.add(row['id'], 'Applied', '2026-09-05', source_id=said)
        for name in ('Acme', 'ACME'):
            notion.employers.put({'name': name, 'active': True})
        for _row in range(2):   # added in Notion by hand, without a link
            notion.applications.put({'title': 'By hand', 'stage': 'Saved'})
        done = self.move()
        self.assertEqual((done['ok'], done['joined']), (True, [{'title': 'SRE', 'company': 'Acme', 'rows': 2}]))
        one = self.mac.applications.get(URL)
        self.assertEqual((one['id'], one['stage'], one['applied_on']), (talks['id'], 'Interviewing', '2026-09-05'))
        self.assertEqual(self.mac.applications.sections(one['id']), {base.KIT_SECTION: 'two', f'{base.KIT_SECTION} (2)': 'one'})
        self.assertEqual({name: data for name, data, _ in self.mac.applications.files(one['id'])}, {'cv.pdf': b'two', 'cv (2).pdf': b'one'})
        self.assertEqual(len(self.mac.events.list(app_id=one['id'])), 2)
        self.assertEqual(len(self.mac.employers.list()), 1)
        self.assertEqual(len([a for a in self.mac.applications.list() if a['title'] == 'By hand' and not a['url']]), 2)

    def test_a_file_too_big_stops_it_and_the_next_try_reads_only_what_changed(self):
        kept = []
        app = fill(self.notion)
        with mock.patch.object(move, '_files', side_effect=move_own.TooBig(['huge.pdf'])):
            self.assertEqual(self.move(keep=kept.append), {'ok': False, 'why': 'too big', 'files': ['huge.pdf']})
        self.assertIn(app, self.pages_read)
        with mock.patch.object(move_known, 'MARGIN_S', -3600):
            self.assertTrue(self.move(begun=True, before=json.loads(json.dumps(kept[-1].now)))['ok'])
        self.assertNotIn(app, self.pages_read)

    def test_a_reading_stopped_half_way_is_not_paid_for_again(self):
        """2 Jan 2027: the app stopped the owner's move 27 minutes in, and nothing read was kept: only a whole reading was."""
        app = fill(self.notion)
        with TemporaryDirectory() as folder, mock.patch.object(move_known, 'PART_EVERY_S', 0), mock.patch.object(move_known, 'MARGIN_S', -3600):
            kept = Path(folder) / move.READ
            with mock.patch.object(move, '_files', side_effect=KeyboardInterrupt), mock.patch.object(self.notion.cron_runs, 'list', side_effect=KeyboardInterrupt):
                with self.assertRaises(KeyboardInterrupt):
                    self.move(part=lambda found: move_known.save(kept, found))
            before = move_known.load(kept)
            self.assertIn(app, before)
            self.assertTrue(self.move(begun=True, before=before)['ok'])
        self.assertNotIn(app, self.pages_read)
        self.assertEqual([r['report'] for r in self.mac.cron_runs.list()], ['# Report'] * 2)

    def test_a_stop_between_a_rows_text_and_what_else_is_on_its_page_keeps_neither(self):
        """A row saved with its text only would be reused, though what is read next may say its page must always be read again."""
        run = self.fill({'type': 'paragraph', 'paragraph': {'rich_text': [{'type': 'text', 'text': {'content': 'Salary left'}}]}})
        parts = []
        with mock.patch.object(move_known, 'PART_EVERY_S', 0), mock.patch.object(move_known, 'MARGIN_S', -3600):
            with mock.patch.object(notion_page.TypedByHand, 'left', side_effect=KeyboardInterrupt), self.assertRaises(KeyboardInterrupt):
                self.move(part=lambda found: parts.append(dict(found)))
            self.assertNotIn(run, [row_id for found in parts for row_id in found])
            parts.clear()
            self.assertTrue(self.move(part=lambda found: parts.append(dict(found)))['ok'])
        self.assertTrue(any(run in found for found in parts))
        self.assertEqual([e for found in parts for e in found.values() if 'row' in e and 'left' not in e], [])

    def test_pages_asked_several_at_once_are_kept_as_when_asked_one_by_one(self):
        said = lambda text: {'type': 'paragraph', 'paragraph': {'rich_text': [{'type': 'text', 'text': {'content': text}}]}}
        runs = [self.fill(said(f'Left {n}'), url=f'{URL}?fill={n}') for n in range(12)]
        kept, threads, real = [], set(), notion_page.TypedByHand.left

        def left(typed, row):
            threads.add(threading.get_ident())
            return real(typed, row)
        with mock.patch.object(notion_page.TypedByHand, 'left', left), mock.patch.object(move_known, 'MARGIN_S', -3600):
            done = self.move(keep=kept.append)
            self.assertNotIn(threading.get_ident(), threads)
            with mock.patch.object(type(self.notion), 'at_once', 1):
                again = self.move(keep=kept.append, begun=True)
        self.assertTrue(done['ok'] and again['ok'], (done, again))
        self.assertEqual([done[key] for key in ('counts', 'left', 'joined')], [again[key] for key in ('counts', 'left', 'joined')])
        self.assertEqual({run: kept[0].now[run] | {'at': 0} for run in runs}, {run: kept[-1].now[run] | {'at': 0} for run in runs})

    def test_each_records_page_is_asked_once_and_the_count_moves_while_it_is(self):
        """2 Jan 2027, the owner's move: 782 fill runs were read twice, and the window stood at "782 of 782" through the second time."""
        said = lambda text: {'type': 'paragraph', 'paragraph': {'rich_text': [{'type': 'text', 'text': {'content': text}}]}}
        records = [self.fill(said(f'Left {n}'), url=f'{URL}?fill={n}') for n in range(3)]
        cron = self.notion.cron_runs.begin('Daily search', 'this Mac')['id']
        self.write(cron, said('Two boards did not answer'))
        talk = self.notion.interviews.save('', {'title': 'Call', 'transcript': 'Hello', 'review': '## Went well\n\nCalm'})['id']
        records += [cron, talk, self.notion.insights.add({'title': 'Reply rate', 'body': 'Half of them'})['id']]
        asked, real = [], self.tracker._request

        def request(method, path, *rest, **options):
            asked.append(path)
            return real(method, path, *rest, **options)
        told = []
        with mock.patch.object(self.tracker, '_request', request), mock.patch.object(move_known, 'MARGIN_S', -3600):
            done = move.move(self.notion, self.mac, report=lambda entity, now, total, **how: told.append((entity, now, total, len(asked))))
        self.assertTrue(done['ok'], done)
        pages = [path for path in asked if path.startswith('blocks/') and path.split('/')[1] in records]
        self.assertEqual(sorted(pages), sorted(set(pages)))
        self.assertEqual({path.split('/')[1] for path in pages}, set(records))
        last = next(at for entity, now, total, at in told if (entity, now, total) == ('agent_runs', 3, 3))   # the part is counted to its end
        self.assertEqual([path for path in asked[last:] if path.startswith('blocks/') and path.split('/')[1] in records[:3]], [])

    def test_a_copy_asked_for_two_rounds_stops_there_though_the_source_keeps_changing(self):
        """The copy in the open: the comparison in the pause reads everything again, so a third and fourth reading only cost time."""
        readings, real = [], move.Reading.__init__

        def reading(found, *args, **how):
            readings.append(1)
            self.notion.cron_runs.begin('Mail check', 'this Mac')   # the app's own runs go on meanwhile
            real(found, *args, **how)
        with mock.patch.object(move.Reading, '__init__', reading):
            done = move.move(self.notion, self.mac, rounds=2)
        self.assertEqual((done['ok'], done['why'], len(readings)), (False, 'differs', 2))

    def test_the_last_comparison_reads_only_the_pages_changed_since_and_misses_nothing(self):
        kept = []
        app = fill(self.notion)
        quiet = self.notion.applications.create({'url': f'{URL}/2', 'title': 'Quiet'}, 'Saved')['id']
        event, match = self.notion.events.list()[0]['id'], self.notion.matches.list()[0]['id']
        for page in (event, match):   # changed since it was made: a page only this app wrote once is never asked for
            self.tracker._request('PATCH', f'pages/{page}', {'properties': {}})
        self.assertTrue(self.move(keep=kept.append)['ok'])
        self.assertLessEqual({app, quiet, event, match}, self.pages_read)
        before = json.loads(json.dumps(kept[-1].now))
        whole = {entity: move.prints(self.mac, entity) for entity in move.ENTITIES}
        # Edited a moment ago: not trusted, every page is read again.
        self.assertTrue(self.move(begun=True, before=before)['ok'])
        self.assertLessEqual({app, quiet, event, match}, self.pages_read)
        with mock.patch.object(move_known, 'MARGIN_S', -3600):
            self.assertTrue(self.move(begun=True, before=before)['ok'])
            self.assertFalse({app, quiet, event, match} & self.pages_read)
            self.assertEqual({entity: move.prints(self.mac, entity) for entity in move.ENTITIES}, whole)
            self.notion.applications.set_section(app, 'Pay', 'Changed since')
            self.write(event, {'type': 'paragraph', 'paragraph': {'rich_text': [{'type': 'text', 'text': {'content': 'Typed since'}}]}})
            for page in (app, event):   # Notion stamps a page when a block on it changes; the stand-in only when a column does
                before[page]['stamp'] = '2026-01-01T00:00:00.000Z'
            done = self.move(begun=True, before=before)
        self.assertEqual((done['ok'], self.mac.applications.section(app, 'Pay')), (True, 'Changed since'))
        self.assertIn('Typed since', self.mac.texts.get('profile'))
        self.assertFalse({quiet, match} & self.pages_read)
        # A deleted row has no new edit to see: the lists, read anew each time, no longer hold it. A time Notion does not say clearly: the page is read.
        for page in (quiet, match):
            self.tracker._request('PATCH', f'pages/{page}', {'archived': True})
        before[app]['stamp'] = before[event]['stamp'] = 'unclear'
        with mock.patch.object(move_known, 'MARGIN_S', -3600), mock.patch.object(self.notion, 'stamps', lambda _entity: {app: 'unclear', event: 'unclear'}):
            done = self.move(begun=True, before=before)
        self.assertEqual((done['ok'], self.mac.applications.by_id(quiet), self.mac.matches.list()), (True, None, []))
        self.assertEqual({name: count for name, count in done['counts'].items() if name != 'texts'},
                         {name: len(move._rows(self.notion, name)) for name in move.ENTITIES if name != 'texts'})
        self.assertLessEqual({app, event}, self.pages_read)

    def fill(self, *blocks, **values):
        """A form fill as one before the Data column was: its row, and its record on its page only."""
        run = self.notion.agent_runs.add({'url': URL, 'ats': 'Greenhouse', 'outcome': 'Ready', **values})
        self.write(run['id'], *blocks)
        return run['id']

    def test_a_fill_kept_only_on_its_page_comes_with_its_field_table(self):
        said = lambda text: [{'type': 'text', 'text': {'content': text}}]
        head = lambda text: {'type': 'heading_3', 'heading_3': {'rich_text': said(text)}}
        cells = lambda *values: {'type': 'table_row', 'table_row': {'cells': [said(value) for value in values]}}
        table = {'type': 'table', 'table': {'table_width': 5, 'has_column_header': True, 'children': [
            cells('Field', 'Required', 'Answer from', 'Result', 'Why / note'), cells('Notice period', 'yes', 'Your details', '✅ filled', '')]}}
        left = {'type': 'bulleted_list_item', 'bulleted_list_item': {'rich_text': said('Attach the certificate')}}
        run = self.fill(head('Field by field'), table, head('Left for you'), left)
        words = self.fill({'type': 'paragraph', 'paragraph': {'rich_text': said('Filled it all but the salary')}},
                          {'type': 'image', 'image': {'type': 'external', 'external': {'url': 'https://example.com/shot.png'}}}, url=URL + '?2')
        done = self.move()
        self.assertTrue(done['ok'], done)
        data = self.mac.agent_runs.get(run)['fields']['data']
        self.assertEqual(([(f['label'], f['outcome']) for f in data['fields']], data['left_for_you']), ([('Notice period', 'filled')], ['Attach the certificate']))
        self.assertEqual(self.mac.agent_runs.get(words)['fields']['data']['page_text'], 'Filled it all but the salary')
        named = [each['what'] for each in done['left'] if each['where'] == 'agent_runs']
        self.assertTrue(any('could not be read' in what for what in named), named)
        self.assertTrue(any('1 pictures or files stay' in what for what in named), named)

    def test_a_tailored_cv_that_only_notion_holds_comes_to_the_job_and_none_is_passed_over(self):
        from src.notion.client import job_code
        jobs = [self.notion.applications.create({'url': f'{URL}?cv={n}', 'company': f'Acme{n}', 'title': 'SRE'}, 'Applied')['id'] for n in range(4)]
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root = Path(folder.name)
        here, there, broken, twin = (job_code(f'{URL}?cv={n}') for n in range(4))
        (root / 'cv/tailored').mkdir(parents=True)
        (root / f'cv/tailored/{here}.pdf').write_bytes(b'%PDF both')
        (root / f'cv/tailored/{here}.json').write_text('{}')
        column = {jobs[0]: [('CV.pdf', 'https://files/both')], jobs[1]: [('CV.pdf', 'https://files/only')], jobs[2]: [('CV.pdf', 'https://files/broken')],
                  jobs[3]: [('CV.pdf', 'https://files/both')]}   # the same file as the job that already has it here
        bodies = {'https://files/both': b'%PDF both', 'https://files/only': b'%PDF only in Notion'}

        real, fetched = urllib.request.urlopen, []

        def open_(url, *rest, **options):
            if not str(url).startswith('https://files/'):
                return real(url, *rest, **options)
            fetched.append(url)
            if url == 'https://files/broken':
                raise http.client.IncompleteRead(b'%PDF ha')   # cut short: no OSError
            if url not in bodies:
                raise OSError('404')
            return io.BytesIO(bodies[url])
        own = move_own.Own(root, [f'cv/tailored/{here}.pdf'])
        with mock.patch.object(type(self.notion.applications), 'tailored', lambda table, app_id, fresh=False: column.get(app_id, [])), \
                mock.patch('urllib.request.urlopen', open_), mock.patch.object(move_own.Own, 'copy', lambda *a: 0), \
                mock.patch('src.stores.move_known.MARGIN_S', float('-inf')):   # these pages are seconds old: else each is read again anyway
            told = []
            done = self.move(own=own, report=lambda entity, now, total, **how: told.append((entity, now, total)))
        self.assertTrue(done['ok'], done)
        self.assertIn(('cvs', 4, 4), told)
        self.assertEqual((root / f'cv/tailored/{there}.pdf').read_bytes(), b'%PDF only in Notion')
        self.assertEqual(json.loads((root / f'cv/tailored/{there}.json').read_text())['job']['company'], 'Acme1')
        self.assertIn(f'cv/tailored/{there}.pdf', own.files)
        self.assertEqual((root / f'cv/tailored/{twin}.pdf').read_bytes(), b'%PDF both')
        self.assertEqual((fetched.count('https://files/only'), fetched.count('https://files/both')), (1, 2))   # the round inside the pause fetched nothing again
        move_own._put(root / 'x.pdf', b'whole')
        self.assertEqual(list(root.rglob('*.private-tmp')), [])
        self.assertEqual(sorted(p.name for p in (root / 'cv/tailored').iterdir()), sorted([f'{here}.pdf', f'{here}.json', f'{there}.pdf', f'{there}.json', f'{twin}.pdf', f'{twin}.json']))
        self.assertEqual([(e['kind'], e['what'].split(' · ')[0]) for e in done['left'] if e['where'] == 'applications'], [('cv_not_fetched', 'Acme2')])

    def test_what_stayed_behind_is_still_named_when_the_last_round_has_everything_from_memory(self):
        from src.notion.client import job_code
        job = self.notion.applications.create({'url': URL + '?two', 'company': 'Acme', 'title': 'SRE'}, 'Applied')['id']
        run = self.notion.agent_runs.add({'url': URL, 'ats': 'Greenhouse', 'outcome': 'Ready'})['id']
        self.write(run, {'type': 'image', 'image': {'type': 'external', 'external': {'url': 'https://example.com/shot.png'}}},
                   {'type': 'paragraph', 'paragraph': {'rich_text': [{'type': 'text', 'text': {'content': 'Salary left'}}]}})
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        root, code = Path(folder.name), job_code(URL + '?two')
        (root / 'cv/tailored').mkdir(parents=True)
        for ext, body in (('pdf', b'%PDF here'), ('json', b'{}')):
            (root / f'cv/tailored/{code}.{ext}').write_bytes(body)
        column = {job: [('CV.pdf', 'https://files/other'), ('no.pdf', 'file:///etc/hosts')]}
        real = urllib.request.urlopen

        def open_(url, *rest, **options):
            if str(url).startswith('file:'):
                raise AssertionError('a file on this computer was opened')
            return io.BytesIO(b'%PDF from the other computer') if url == 'https://files/other' else real(url, *rest, **options)
        table, kept = type(self.notion.applications), {}
        with mock.patch.object(table, 'tailored', lambda _, app_id, fresh=False: column.get(app_id, [])), mock.patch('urllib.request.urlopen', open_), \
                mock.patch.object(move_own.Own, 'copy', lambda *a: 0), mock.patch.object(move_known, 'MARGIN_S', -3600):
            own = move_own.Own(root, [f'cv/tailored/{code}.pdf', f'cv/tailored/{code}.json'])
            first = self.move(own=own, keep=lambda known: kept.update(known.now))
            check = self.move(own=move_own.Own(root, own.files), before=kept, begun=True)
        for done in (first, check):
            self.assertTrue(done['ok'], done)
            self.assertEqual(sorted(e['kind'] for e in done['left'] if 'kind' in e), ['cv_not_fetched', 'cv_version', 'page_files', 'page_text'], done['left'])

    def test_a_reading_remembered_by_another_build_is_read_again(self):
        said = lambda text: {'type': 'paragraph', 'paragraph': {'rich_text': [{'type': 'text', 'text': {'content': text}}]}}
        run = self.fill(said('Salary left'))
        cron = self.notion.cron_runs.begin('Daily search', 'this Mac')['id']
        self.write(cron, said('Two boards did not answer'))
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        file, kept = Path(folder.name) / 'read.json', []
        with mock.patch.object(move_known, 'MARGIN_S', -3600):
            self.assertTrue(self.move(keep=kept.append)['ok'])
            move_known.save(file, kept[-1])
            self.assertIn(run, move_known.load(file))
            # as an earlier build left it: no version, a fill with no 'row', a search run's report without its paragraphs
            old = kept[-1].now[cron]
            file.write_text(json.dumps({run: {k: v for k, v in kept[-1].now[run].items() if k != 'row'}, cron: {**old, 'row': {**old['row'], 'report': ''}}}))
            done = self.move(before=move_known.load(file), begun=True)
        self.assertTrue(done['ok'], done)
        self.assertEqual(self.mac.agent_runs.get(run)['fields']['data']['page_text'], 'Salary left')
        self.assertEqual(self.mac.cron_runs.get(cron)['report'], 'Two boards did not answer')

    def test_a_remembered_job_that_no_longer_matches_its_page_differs_once_not_for_good(self):
        job = self.notion.applications.create({'url': URL, 'title': 'SRE', 'company': 'Acme'}, 'Saved')
        self.notion.applications.set_section(job['id'], 'Notes', 'old')
        kept = {}
        with mock.patch.object(move_known, 'MARGIN_S', -3600):
            self.assertTrue(self.move(keep=lambda known: kept.update(known.now))['ok'])
            for found in kept.values():   # remembered otherwise than the page is, its edit time the same
                if 'parts' in found:
                    found['parts'] = 'of another reading'
            self.assertTrue(self.move(before=kept, begun=True)['ok'])

    def test_an_edit_below_a_page_is_seen_though_the_page_keeps_its_time(self):
        job = self.notion.applications.create({'url': URL, 'title': 'SRE', 'company': 'Acme'}, 'Saved')
        text = lambda said: {'type': 'paragraph', 'paragraph': {'rich_text': [{'type': 'text', 'text': {'content': said}}]}}
        self.write(job['id'], {'type': 'child_page', 'child_page': {'title': 'My page inside'}})
        child = self.inner(job['id'])
        self.write(child, text('old words'))
        real = self.tracker._request
        frozen = real('GET', f"pages/{job['id']}")['last_edited_time']

        def still(*args, **kwargs):   # the job page's own last edit never moves, wherever it is told
            answer = real(*args, **kwargs)
            for page in [answer, *(answer.get('results') or [] if isinstance(answer, dict) else [])]:
                if isinstance(page, dict) and page.get('id') == job['id'] and 'last_edited_time' in page:
                    page['last_edited_time'] = frozen
            return answer

        kept = {}
        with mock.patch.object(self.tracker, '_request', still), mock.patch.object(move_known, 'MARGIN_S', -3600):
            self.assertTrue(self.move(keep=lambda known: kept.update(known.now))['ok'])
            self.write(child, text('added below'))
            self.assertTrue(self.move(before=kept, begun=True)['ok'])
        self.assertIn('added below', str(self.mac.applications.sections(job['id'])))

    def test_a_synced_copy_edited_elsewhere_is_seen_though_the_page_keeps_its_time(self):
        job = self.notion.applications.create({'url': URL, 'title': 'SRE', 'company': 'Acme'}, 'Saved')
        text = lambda said: {'type': 'paragraph', 'paragraph': {'rich_text': [{'type': 'text', 'text': {'content': said}}]}}
        self.write(job['id'], {'type': 'synced_block', 'synced_block': {'synced_from': {'block_id': 'an-original-on-another-page'}}})
        copy = next(b['id'] for b in self.tracker._children(job['id']) if b['type'] == 'synced_block')
        self.write(copy, text('old words'))   # Notion hands out the original's blocks under the copy
        real = self.tracker._request
        frozen = real('GET', f"pages/{job['id']}")['last_edited_time']

        def still(*args, **kwargs):   # an edit of the original does not move this page's own last edit
            answer = real(*args, **kwargs)
            for page in [answer, *(answer.get('results') or [] if isinstance(answer, dict) else [])]:
                if isinstance(page, dict) and page.get('id') == job['id'] and 'last_edited_time' in page:
                    page['last_edited_time'] = frozen
            return answer

        kept = {}
        with mock.patch.object(self.tracker, '_request', still), mock.patch.object(move_known, 'MARGIN_S', -3600):
            self.assertTrue(self.move(keep=lambda known: kept.update(known.now) or self.assertIn(job['id'], known.below()))['ok'])
            self.write(copy, text('added at the original'))
            self.assertTrue(self.move(before=kept, begun=True)['ok'])
        self.assertIn('added at the original', str(self.mac.applications.sections(job['id'])))

    def test_a_job_without_a_link_stays_the_same_row_when_the_link_comes(self):
        made = self.notion.applications.put({'title': 'By hand', 'stage': 'Saved'})
        self.assertTrue(self.move()['ok'])
        self.assertEqual(self.mac.applications.by_id(made['id'])['url'], '')
        self.mac.applications.update(made['id'], {'url': URL})
        self.assertEqual((self.mac.applications.get(URL)['id'], len(self.mac.applications.list())), (made['id'], 1))

    def test_what_a_person_typed_on_any_other_page_comes_too_and_what_the_app_wrote_does_not(self):
        fill(self.notion)
        rows = {'events': 'event', 'matches': 'found', 'employers': 'employer', 'insights': 'insight', 'agent_runs': 'session', 'cron_runs': 'run'}
        text = lambda said, who: {'type': 'paragraph', 'last_edited_by': {'object': 'user', 'id': who}, 'paragraph': {'rich_text': [{'type': 'text', 'text': {'content': said}}]}}
        added = {getattr(self.notion, entity).list()[0]['id']: [text(f'Mine on {said}', 'person'), text('Robot words', 'app')] for entity, said in rows.items()}
        children, real = self.tracker._children, self.tracker._request
        self.enterContext(mock.patch.object(self.tracker, '_children', lambda page_id: children(page_id) + added.get(page_id, [])))
        self.enterContext(mock.patch.object(self.tracker, '_request', lambda method, path, *rest, **more: {'type': {'app': 'bot'}.get(path[6:], 'person')} if path.startswith('users/') else real(method, path, *rest, **more)))
        done = self.move()
        told = self.mac.texts.get('profile')
        self.assertTrue(done['ok'])
        for entity, said in rows.items():
            if entity in ('insights', 'cron_runs'):   # its page is its text: it came along
                self.assertIn(f'Mine on {said}', json.dumps(getattr(self.mac, entity).list()))
            else:
                self.assertIn(f'Mine on {said}', told)
        self.assertNotIn('Robot', told)

    def test_an_event_title_the_person_wrote_comes_as_a_note_and_one_the_app_built_does_not(self):
        fill(self.notion)
        events = self.tracker.query_database(self.notion.events.database_id)
        self.tracker._request('PATCH', f'pages/{events[0]["id"]}', {'properties': {'Event': {'title': [{'type': 'text', 'text': {'content': 'Applied, called Ana first'}}]}}})
        built = ''.join(part['plain_text'] for part in events[1]['properties']['Event']['title']) if len(events) > 1 else None
        self.assertTrue(self.move()['ok'])
        profile = self.mac.texts.get('profile')
        self.assertIn('Event: Applied, called Ana first', profile)
        if built:
            self.assertNotIn(built, profile)

    def test_a_move_with_a_notion_database_missing_or_twice_stops_before_anything_is_read(self):
        fill(self.notion)
        for wrong in ('', self.notion.applications.database_id):
            with mock.patch.object(self.notion.events, 'database_id', wrong):
                self.assertEqual(self.move(), {'ok': False, 'why': 'notion ids'})

    def test_a_column_the_person_added_comes_as_a_note(self):
        self.tracker._request('PATCH', f"databases/{self.env['NOTION_APPLICATIONS_DB']}", {'properties': {'My mood': {'rich_text': {}}}})
        job = self.notion.applications.create({'url': URL, 'title': 'SRE'}, 'Saved')
        self.tracker._request('PATCH', f"pages/{job['id']}", {'properties': {'My mood': {'rich_text': [{'type': 'text', 'text': {'content': 'good'}}]}}})
        self.assertTrue(self.move()['ok'])
        self.assertEqual(self.mac.applications.section(job['id'], 'Notes from Notion'), 'My mood: good')


if __name__ == '__main__':
    unittest.main()

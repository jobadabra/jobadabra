"""Guard: data. A record the app keeps in a job's section (base.RECORD_SECTIONS) comes back character for character from every store.
Without it a saved background run is unreadable on Notion, and an application stands still for good (21 Dec 2026). The Notion half runs the real adapter against the stand-in."""
import json
import shutil
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

from src.stores import base, notion_records, sqlite
from src.stores.notion_blocks import PART, PARTS, record_blocks, to_blocks, to_record
from tests import notion_stand_in
from tests.unit.stores import test_store_notion as notion_tests   # the module: its own tests are not run twice

RUN = 'Background Apply'
JOB = {'title': 'Site Reliability Engineer', 'company': 'Fictional Cloud', 'url': 'https://jobs.example.test/1'}
TEXTS = {
    'a list of times': {'version': 1, 'reopens': [1797839204778, 1797839304778]},
    'an empty list': {'version': 1, 'reopens': []},
    'a list of words': {'version': 1, 'held': ['unread_draft', 'file_open']},
    'characters Markdown reads': {'a': '\\ [x](y) *z* **b** `c` _d_ ~e~ | f | # g', 'b': 'C:\\new\\table "quoted" \\"', 'c': '- [ ] one\n1. two\n> three\n```json\n{}\n```'},
    'other languages': {'de': 'Größe [m²]', 'ro': 'Șef de echipă', 'ja': '日本語［括弧］「引用」', 'ar': 'مرحبا [بك]', 'emoji': '🎤 [👩‍💻]'},
    'more than one block': {'answers': ['[é*] \\ ' * 40] * (PART * PARTS // 200)},
}


def as_text(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))   # as the app's JSON.stringify writes it


class CodecTests(unittest.TestCase):
    def test_every_character_comes_back(self):
        for name, value in TEXTS.items():
            with self.subTest(name):
                text = as_text(value)
                self.assertEqual(to_record(record_blocks(text)), text)
        self.assertGreater(len(record_blocks(as_text(TEXTS['more than one block']))), 1)

    def test_blocks_stay_within_notions_limits(self):
        for block in record_blocks(as_text(TEXTS['more than one block'])):
            parts = block['paragraph']['rich_text']
            self.assertLessEqual(len(parts), PARTS)
            self.assertTrue(all(len(part['text']['content']) <= PART for part in parts))

    def test_a_run_written_as_markdown_before_the_fix_is_read(self):
        """What Notion holds today for a reopened run: nothing has to be repaired."""
        for name in ('a list of times', 'an empty list', 'a list of words'):
            with self.subTest(name):
                self.assertEqual(json.loads(to_record(to_blocks(as_text(TEXTS[name])))), TEXTS[name])


class SqliteRecordTests(unittest.TestCase):
    def test_every_character_comes_back(self):
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder, ignore_errors=True)
        check(self, sqlite.open_store({'JOBADABRA_DATA_DIR': str(folder)}))


@unittest.skipUnless(shutil.which('node'), 'node runs the Notion stand-in')
class NotionRecordTests(unittest.TestCase):
    make = notion_tests.NotionStoreTests.make

    @classmethod
    def setUpClass(cls):
        notion_stand_in.start(cls)

    @classmethod
    def tearDownClass(cls):
        notion_stand_in.stop(cls)

    def test_every_character_comes_back(self):
        check(self, self.make())

    def test_an_answer_for_one_job_reaches_the_form_as_it_was_given(self):
        store = self.make()
        row = store.applications.create(JOB, 'Saved')
        text = '- Share or folder? [path] — C:\\new\\share [team] *read only* `ro`\n- Notice period — 3 months'
        store.applications.set_section(row['id'], base.JOB_ANSWERS_SECTION, text)
        self.assertEqual(store.applications.section(row['id'], base.JOB_ANSWERS_SECTION), text)

    def test_a_saved_run_is_replaced_in_one_request_so_no_read_finds_it_gone(self):
        store = self.make()
        row = store.applications.create(JOB, 'Saved')
        store.applications.set_section(row['id'], RUN, as_text({'state': 'queued'}))
        asked, send = [], store.applications.tracker._request
        with mock.patch.object(store.applications.tracker, '_request', side_effect=lambda method, *rest: (asked.append(method), send(method, *rest))[1]):
            store.applications.set_section(row['id'], RUN, as_text({'state': 'filling', 'reopens': [1]}))
        self.assertEqual([method for method in asked if method != 'GET'], ['PATCH'])
        self.assertEqual(store.applications.section(row['id'], RUN), as_text({'state': 'filling', 'reopens': [1]}))

    def test_a_persons_text_cut_short_while_replaced_is_not_lost(self):
        store = self.make()
        row = store.applications.create(JOB, 'Saved')
        store.applications.set_section(row['id'], 'Interview prep', 'what was prepared')
        send = store.applications.tracker._request

        def stopped_at_the_append(method, path, *rest):
            if method == 'PATCH' and path.endswith('/children'):
                raise OSError('ended')
            return send(method, path, *rest)
        with mock.patch.object(store.applications.tracker, '_request', side_effect=stopped_at_the_append), self.assertRaises(OSError):
            store.applications.set_section(row['id'], 'Interview prep', 'prepared anew')
        self.assertEqual(store.applications.section(row['id'], 'Interview prep'), 'what was prepared')
        store.applications.set_section(row['id'], 'Interview prep', 'prepared anew')
        self.assertEqual(store.applications.section(row['id'], 'Interview prep'), 'prepared anew')

    def test_a_plain_headings_text_cut_short_before_the_old_goes_reads_the_new_one_last(self):
        # A page written before the stores has its blocks after a plain heading; a kit is read from the last ```json fence.
        store = self.make()
        row = store.applications.create(JOB, 'Saved')
        store.applications.set_section(row['id'], '🎤 Interview prep', '```json\n{"n":1}\n```')
        send = store.applications.tracker._request

        def stopped_at_the_delete(method, path, *rest):
            if method == 'DELETE':
                raise OSError('ended')
            return send(method, path, *rest)
        with mock.patch.object(store.applications.tracker, '_request', side_effect=stopped_at_the_delete), self.assertRaises(OSError):
            store.applications.set_section(row['id'], '🎤 Interview prep', '```json\n{"n":2}\n```')
        self.assertEqual(base.kit_from(store.applications.section(row['id'], '🎤 Interview prep')), {'n': 2})

    def test_a_section_written_before_the_fix_is_read_and_people_text_is_untouched(self):
        store = self.make()
        row = store.applications.create(JOB, 'Saved')
        store.applications.set_section(row['id'], RUN, '{}')
        heading, body = next((h, b) for title, h, b in store.applications._sections(row['id']) if title == RUN)
        for block in store.applications._children(heading['id']) if body is None else body:
            store.applications.tracker._request('DELETE', f"blocks/{block['id']}")
        text = as_text(TEXTS['a list of times'])
        store.applications._append(heading['id'], to_blocks(text))   # as every version up to 0.9.79 wrote it
        self.assertEqual(store.applications.section(row['id'], RUN), text)
        store.applications.set_section(row['id'], 'Kit', 'A **bold** word and a \\[bracket\\]')
        self.assertEqual(store.applications.section(row['id'], 'Kit'), 'A **bold** word and a \\[bracket\\]')


@unittest.skipUnless(shutil.which('node'), 'node runs the Notion stand-in')
class RememberedWayTests(unittest.TestCase):
    """A139: a saved run is read and replaced in two requests; what it says is always Notion's."""
    make = notion_tests.NotionStoreTests.make

    @classmethod
    def setUpClass(cls):
        notion_stand_in.start(cls)

    @classmethod
    def tearDownClass(cls):
        notion_stand_in.stop(cls)

    def setUp(self):
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder, ignore_errors=True)
        self.now = 1_000_000.0
        for patched in (mock.patch.object(notion_records, 'FOLDER', folder), mock.patch.object(notion_records.time, 'time', lambda: self.now)):
            patched.start()
            self.addCleanup(patched.stop)
        self.store = self.make()
        self.apps, self.id = self.store.applications, self.store.applications.create(JOB, 'Saved')['id']
        self.apps.set_section(self.id, RUN, '{"n":1}')
        self.apps.section(self.id, RUN)

    def asked(self, work):
        asked, send = [], self.apps.tracker._request
        with mock.patch.object(self.apps.tracker, '_request', side_effect=lambda method, *rest: (asked.append(method), send(method, *rest))[1]):
            answer = work()
        return answer, asked

    def block(self):
        return notion_records.way(self.id, RUN)[1]

    def test_a_read_and_a_write_take_two_requests_each(self):
        self.assertEqual(self.asked(lambda: self.apps.section(self.id, RUN)), ('{"n":1}', ['GET', 'GET']))
        self.assertEqual(self.asked(lambda: self.apps.set_section(self.id, RUN, '{"n":2}')), (None, ['GET', 'PATCH']))
        self.assertEqual(self.apps.section(self.id, RUN), '{"n":2}')

    def test_what_another_computer_wrote_is_read_at_once(self):
        self.apps.tracker._request('PATCH', f'blocks/{self.block()}', {'paragraph': record_blocks('{"cancelled":true}')[0]['paragraph']})
        self.assertEqual(self.apps.section(self.id, RUN), '{"cancelled":true}')

    def test_a_block_made_anew_elsewhere_is_never_answered_by_the_deleted_one(self):
        old = self.block()
        self.apps.tracker._request('DELETE', f'blocks/{old}')
        heading = next(heading for title, heading, _ in self.apps._sections(self.id) if title == RUN)
        self.apps._append(heading['id'], record_blocks('{"n":3}'))
        self.assertEqual(self.apps.section(self.id, RUN), '{"n":3}')
        self.assertNotEqual(self.block(), old)
        self.apps.tracker._request('DELETE', f'blocks/{self.block()}')
        self.apps.set_section(self.id, RUN, '{"n":4}')
        self.assertEqual(self.apps.section(self.id, RUN), '{"n":4}')

    def test_a_section_deleted_around_its_text_is_no_run_any_more(self):
        """Notion does not say whether it also marks the blocks inside a deleted section, so the section itself is asked."""
        heading = next(heading for title, heading, _ in self.apps._sections(self.id) if title == RUN)
        self.apps.tracker._request('DELETE', f"blocks/{heading['id']}")
        self.assertIsNone(self.apps.section(self.id, RUN))
        self.apps.set_section(self.id, RUN, '{"n":6}')
        self.apps.section(self.id, RUN)
        heading = next(heading for title, heading, _ in self.apps._sections(self.id) if title == RUN)
        self.apps.tracker._request('DELETE', f"blocks/{heading['id']}")
        self.apps.set_section(self.id, RUN, '{"n":7}')
        self.assertIn(RUN, [title for title, _, _ in self.apps._sections(self.id)], 'written where it is seen, not into the deleted section')
        self.assertEqual(self.apps.section(self.id, RUN), '{"n":7}')

    def test_a_deleted_block_is_noticed_whether_notion_marks_it_or_refuses_it(self):
        send = self.apps.tracker._request
        for name, gone in {'marked': {'type': 'paragraph', 'archived': True}, 'in the trash': {'type': 'paragraph', 'in_trash': True},
                           'refused': urllib.error.HTTPError('u', 404, 'gone', {}, None), 'not editable': urllib.error.HTTPError('u', 400, 'archived', {}, None)}.items():
            with self.subTest(name):
                self.apps.section(self.id, RUN)
                way = f'blocks/{self.block()}'
                answers = iter([gone])

                def request(method, path, body=None):
                    first = next(answers, None) if path == way else None
                    if isinstance(first, Exception):
                        raise first
                    return first or send(method, path, body)
                with mock.patch.object(self.apps.tracker, '_request', side_effect=request):
                    self.assertEqual(self.apps.section(self.id, RUN), '{"n":1}', 'looked up from the page')

    def test_a_failed_read_is_said_and_never_read_as_no_run(self):
        for error in (OSError('offline'), urllib.error.HTTPError('u', 503, 'busy', {}, None)):
            with mock.patch.object(self.apps.tracker, '_request', side_effect=error), self.assertRaises(OSError):
                self.apps.section(self.id, RUN)

    def test_after_ten_minutes_the_page_is_looked_up_again(self):
        self.now += notion_records.WAY_S + 1
        self.assertEqual(self.asked(lambda: self.apps.section(self.id, RUN)), ('{"n":1}', ['GET'] * 3))
        self.assertEqual(self.asked(lambda: self.apps.section(self.id, RUN))[1], ['GET', 'GET'])

    def test_a_deleted_job_has_no_run(self):
        self.apps.delete(self.id)
        self.assertIsNone(self.apps.section(self.id, RUN))

    def test_a_record_of_several_blocks_is_read_whole(self):
        text = as_text(TEXTS['more than one block'])
        for written in (text, '{"n":5}', text):
            self.apps.set_section(self.id, RUN, written)
            self.assertEqual(self.apps.section(self.id, RUN), written)
            self.assertEqual(self.apps.section(self.id, RUN), written)


def check(test, store):
    row = store.applications.create(JOB, 'Saved')
    for name, value in TEXTS.items():
        with test.subTest(name):
            text = as_text(value)
            store.applications.set_section(row['id'], RUN, text)
            test.assertEqual(store.applications.section(row['id'], RUN), text)
            test.assertEqual(store.applications.sections(row['id'])[RUN], text)   # the way a copy to another store reads it (src/stores/copy.py)
    test.assertIn(RUN, base.RECORD_SECTIONS)


if __name__ == '__main__':
    unittest.main()

"""Guard: data. A record the app keeps in a job's section (base.RECORD_SECTIONS) comes back character for character from every store.
Without it a saved background run is unreadable on Notion, and an application stands still for good (21 Dec 2026). The Notion half runs the real adapter against the stand-in."""
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src.stores import base, sqlite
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

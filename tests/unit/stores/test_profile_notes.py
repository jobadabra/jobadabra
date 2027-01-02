"""What a move brings from Notion under "Notes from Notion" stays on the Profile page and is not what the AI reads (src/profile_notes.py).

Guard: data — without it other pages' notes are read as the person's own Profile by every AI step.
"""
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src import paths
from src.profile_notes import headings_under, without_notes
from src.notion.client import Tracker
from src.stores import sqlite

PAGE = '# Profile\n- City: Basel\n\n## Notes from Notion\n\n**Acme**\n\nSalary anchor 150k\n\n### A page inside\n\ntext\n\n## Languages\n- English: C1'


class Notes(unittest.TestCase):
    def test_the_block_is_left_out_up_to_the_next_section(self):
        self.assertEqual(without_notes(PAGE), '# Profile\n- City: Basel\n\n## Languages\n- English: C1')
        self.assertEqual(without_notes('- City: Basel\nNotes from Notion are fine in a sentence'), '- City: Basel\nNotes from Notion are fine in a sentence')
        self.assertEqual(without_notes(''), '')

    def test_a_heading_inside_a_note_cannot_end_the_block(self):
        noted = '\n\n'.join(['## Notes from Notion', headings_under('## Their own title\nsecret\n# And another')])
        self.assertEqual(without_notes(noted), '')

    def test_the_store_gives_the_ai_the_page_without_it_and_keeps_it_for_the_person(self):
        with tempfile.TemporaryDirectory() as folder:
            texts = sqlite.Texts(Path(folder), {})
            texts.set('profile', PAGE)
            texts.set('answers', PAGE)
            self.assertNotIn('150k', texts.plain('profile'))
            self.assertIn('150k', texts.get('profile'))
            self.assertIn('150k', texts.plain('answers'))   # only the Profile gets the block

    def test_the_profile_file_on_this_computer_is_read_the_same_way(self):
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder) / 'profile.md'
            file.write_text(PAGE, encoding='utf-8')
            with mock.patch.dict(os.environ, {'JOBADABRA_PROFILE_FILE': str(file)}):
                self.assertNotIn('150k', paths.local_profile())


    def test_a_notion_page_is_read_for_the_ai_without_it(self):
        client = Tracker.__new__(Tracker)
        client._page_text = lambda page_id: PAGE
        client._paced = lambda: False
        with mock.patch('src.notion.client.PROFILE_PAGE_ID', 'profile-page'):
            self.assertNotIn('150k', client.page_text('profile-page'))
            self.assertIn('150k', client.page_text('another-page'))


if __name__ == '__main__':
    unittest.main()

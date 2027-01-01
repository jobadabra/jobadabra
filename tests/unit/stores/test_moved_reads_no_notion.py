"""After the data moved to our servers, Notion is a copy of that day: a search must not take its settings page over the person's own."""
import os
import unittest
from unittest import mock

from src.notion import search_settings


class Tracker:
    def __init__(self):
        self.read = []

    def page_text(self, page_id):
        self.read.append(page_id)
        return ''


class MovedAccountTests(unittest.TestCase):
    def test_a_search_on_the_account_does_not_read_the_notion_settings_page(self):
        tracker = Tracker()
        with mock.patch.dict(os.environ, {'JOBADABRA_STORE': 'server', 'NOTION_TOKEN': 'made-up'}):
            search_settings.sync(tracker, 'made-up-page')
        self.assertEqual(tracker.read, [])


if __name__ == '__main__':
    unittest.main()

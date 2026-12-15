"""A board the person added is removed from every store by its name (desktop/lib/job-boards-handlers.js remove); other rows stay. Offline: a temporary SQLite file, the memory store, a stand-in Notion client."""
import tempfile
import unittest
from unittest import mock

from src.stores import memory, sqlite
from src.stores.notion_employers import NotionEmployers

BOARD = {'name': 'Harbour Jobs', 'kind': 'Job board', 'origin': 'Your list', 'careers_url': 'https://harbour.example/search?q=nurse'}


class Remove(unittest.TestCase):
    def check(self, employers):
        employers.upsert(BOARD)
        employers.upsert({'name': 'Northwind', 'kind': 'Employer'})
        employers.remove('harbour jobs')
        employers.remove('Nobody of that name')
        self.assertEqual([row['name'] for row in employers.list(active=None)], ['Northwind'])

    def test_sqlite(self):
        with tempfile.TemporaryDirectory() as folder:
            store = sqlite.open_store({'JOBADABRA_DATA_DIR': folder})
            self.addCleanup(store.matches.db.close)
            self.check(store.employers)

    def test_memory(self):
        self.check(memory.open_store().employers)

    def test_notion_goes_to_its_trash(self):
        tracker = mock.Mock()
        page = {'id': 'p1', 'properties': {'Company': {'type': 'title', 'title': [{'plain_text': 'Harbour Jobs'}]}}}
        tracker.query_database.return_value = [page]
        NotionEmployers(tracker, 'db').remove('harbour jobs')
        tracker.trash_page.assert_called_once_with('p1')


if __name__ == '__main__':
    unittest.main()

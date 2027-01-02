import unittest
from datetime import datetime
from types import SimpleNamespace

from src import suggestions_kept


class Settings(dict):
    writes = 0

    def set(self, row, data):
        self.writes += 1
        self[row] = data


class KeptCards(unittest.TestCase):
    def test_the_computers_cards_are_written_once_until_they_change(self):
        entries = [{'kind': 'insight', 'title': 'from the records', 'key': 'row:1', 'actions': []},
                   {'kind': 'tune', 'title': '2 changes your results support', 'detail': 'Skip a word', 'key': 'tune:a', 'actions': [{'label': 'Review'}]}]
        stores = SimpleNamespace(name='server', settings=Settings())
        for hour in (9, 10):
            suggestions_kept.keep(stores, entries, datetime(2027, 1, 4, hour))
        self.assertEqual(stores.settings.writes, 1)
        self.assertEqual(stores.settings['suggestions']['cards'], [{'kind': 'tune', 'title': '2 changes your results support', 'line': 'Skip a word', 'button': 'Review', 'key': 'tune:a'}])


if __name__ == '__main__':
    unittest.main()

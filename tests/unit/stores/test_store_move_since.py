"""What still changes in Notion after a move is counted, and what the move had read is not (src/stores/move_since.py)."""
import types
import unittest

from src.stores import move_since


class MoveSinceTests(unittest.TestCase):
    def test_changed_and_new_pages_count_and_the_moves_own_reading_does_not(self):
        pages = {'applications': {'a': '10:00', 'b': '10:05'}, 'events': {'e': '10:01'}}
        stores = types.SimpleNamespace(stamps=lambda table: pages.get(table, {}))
        before = {'a': '10:00', 'b': '10:05', 'e': '10:01'}
        self.assertEqual(move_since.changed(stores, before), 0)
        pages['texts'] = {'profile page': '10:00'}
        before['profile page'] = '09:00'
        self.assertEqual(move_since.changed(stores, before), 1, 'the Profile edited by hand')
        pages['texts'] = {}
        pages['applications'] = {'a': '11:00', 'b': '10:05', 'new': '11:01'}
        self.assertEqual(move_since.changed(stores, before), 2)

    def test_with_a_page_below_one_nothing_seen_is_not_nothing_changed(self):
        pages = {'applications': {'a': '10:00'}}
        stores = types.SimpleNamespace(stamps=lambda table: pages.get(table, {}))
        before = {'a': '10:00', move_since.BELOW: ['a']}
        self.assertIsNone(move_since.changed(stores, before))
        pages['applications']['a'] = '11:00'
        self.assertEqual(move_since.changed(stores, before), 1, 'what was seen is still told')


if __name__ == '__main__':
    unittest.main()

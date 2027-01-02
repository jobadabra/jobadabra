"""What still changes in Notion after a move is counted, and what the move had read is not (src/stores/move_since.py)."""
import types
import unittest
import urllib.error

from src.stores import move_since, move_known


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


def _says(code):
    return urllib.error.HTTPError('u', code, 'no', {}, None)


class RemovedTests(unittest.TestCase):
    def test_one_missing_page_is_not_access_removed(self):
        """A 404 counts only when the main page is gone to us too: else one deleted page would silence the look."""
        def stores(answer):
            def request(method, path):
                if answer:
                    raise _says(answer)
                return {}
            return types.SimpleNamespace(applications=types.SimpleNamespace(tracker=types.SimpleNamespace(_request=request)))
        self.assertFalse(move_since.removed(_says(404), stores(None), 'main'))
        self.assertTrue(move_since.removed(_says(404), stores(404), 'main'))
        self.assertTrue(move_since.removed(_says(401), stores(None), 'main'))
        self.assertFalse(move_since.removed(_says(404), stores(404), ''))
        self.assertFalse(move_since.removed(_says(500), stores(404), 'main'))


class ReadBeforeTheLookTests(unittest.TestCase):
    def test_an_edit_between_reading_a_persons_own_columns_and_the_look_at_their_table_is_counted_afterwards(self):
        """The columns a person added are read first; edited before the table's times were asked, the new words were neither copied nor ever told."""
        known = move_known.Known(stamps=lambda entity: {'p1': '2027-01-02T10:05:00.000Z', 'p2': '2027-01-02T10:00:00.000Z'})
        known.first['p1'] = '2027-01-02T10:00:00.000Z'   # as own_columns saw it, before the person's edit of 10:05
        known.first['gone'] = '2027-01-02T09:00:00.000Z'
        known.look('matches')
        self.assertEqual(known.stamps, {'p1': '2027-01-02T10:00:00.000Z', 'p2': '2027-01-02T10:00:00.000Z'})


if __name__ == '__main__':
    unittest.main()

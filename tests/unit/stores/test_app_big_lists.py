"""Guard: data — the app's big lists ask for a few fields; a row trimmed of its link would leave a job off the phone or the copy on our servers."""
import unittest

from src.stores.__main__ import call
from src.stores.memory import open_store


class BigLists(unittest.TestCase):
    def test_a_list_and_the_server_copy_carry_only_what_was_asked(self):
        stores = open_store()
        stores.matches.upsert({'url': 'https://jobs.example/1', 'title': 'Nurse', 'posting_text': 'x' * 100})
        self.assertEqual(call(stores, 'matches', 'list', {'fields': ['url', 'title']}), [{'url': 'https://jobs.example/1', 'title': 'Nurse'}])
        copied = call(stores, 'server_copy', 'read', {'fields': []})['matches'][0]
        self.assertEqual(set(copied), {'id', 'url', 'url_key'})


if __name__ == '__main__':
    unittest.main()

"""The server's search on a moved account reads the person's search settings, Profile and boards from their database rows; any other account is searched as before."""
import json
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

from src import hosted_database, hosted_inputs, hosted_run

SEARCH = {'role_keywords': ['nurse']}
ROWS = [{'table': 'texts', 'id': 'profile', 'rev': 3, 'data': {'markdown': '## Experience\nA nurse for five years.'}},
        {'table': 'settings', 'id': 'search', 'rev': 4, 'data': SEARCH},
        {'table': 'settings', 'id': 'boards', 'rev': 5, 'data': {'boards': [{'url': 'https://jobs.example.test/', 'name': 'Example'}]}}]


def account(call=None, **flags):
    return hosted_database.Run('https://site.test', 't', Path(tempfile.mkdtemp()), call=call or (lambda url, token, body: {'changes': ROWS, 'rev': 5, **flags}))


class Inputs(unittest.TestCase):
    def test_only_a_committed_move_counts_as_moved(self):
        self.assertTrue(account(moved=True).moved())
        self.assertFalse(account().moved())
        self.assertFalse(account(moving=True).moved())
        self.assertFalse(account(moving=True, moved=True).moved())

    def test_an_account_without_the_yes_has_not_moved(self):
        refused = mock.Mock(side_effect=urllib.error.HTTPError('u', 403, 'no consent', {}, None))
        self.assertFalse(account(call=refused).moved())

    def test_a_moved_account_gives_its_search_profile_and_boards(self):
        one = account(moved=True)
        one.moved()
        found = hosted_inputs.given(one.records)
        self.assertEqual(found['search'], SEARCH)
        self.assertIn('nurse', found['profile'])
        self.assertEqual(found['boards'][0]['name'], 'Example')

    def test_a_moved_account_without_a_profile_says_so(self):
        with self.assertRaisesRegex(hosted_inputs.NoProfile, 'no Profile'):
            hosted_inputs.given({'settings': {'search': (4, SEARCH)}})

    def test_a_moved_account_is_laid_out_without_asking_for_the_upload(self):
        one = account(moved=True)
        one.moved()
        folder = Path(tempfile.mkdtemp())
        with mock.patch.object(hosted_run, '_call', mock.Mock(side_effect=AssertionError('the upload was read'))):
            self.assertTrue(hosted_run.pull_config('https://site.test', 't', folder, hosted_inputs.given(one.records)))
        self.assertEqual(json.loads((folder / 'config' / 'search.json').read_text()), SEARCH)
        self.assertIn('nurse', (folder / 'config' / 'profile.md').read_text())


if __name__ == '__main__':
    unittest.main()

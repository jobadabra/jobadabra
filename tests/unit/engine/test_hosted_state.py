"""The cloud search's state stays under the size our server keeps, and a refused save does not hide what the search said. No network."""
import io
import os
import tarfile
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

from src import hosted_run, hosted_state, run_reason

STOPPED = 'stopped after 13 min, its time limit; last stage: matches saved at 700 s'
REFUSED = urllib.error.HTTPError('https://site.example', 413, 'Payload Too Large', {}, None)


def names(blob):
    with tarfile.open(fileobj=io.BytesIO(blob), mode='r:gz') as tar:
        return sorted(member.name for member in tar.getmembers() if member.isfile())


class PackTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.folder = Path(self.temp.name)
        for name, size in (('jobs.sqlite', 2000), ('employer_index.json', 60000), ('cache/notion-tables/a.json', 60000), ('reports/r.txt', 10)):
            path = self.folder / 'data' / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(os.urandom(size))   # random: gzip cannot shrink it

    def tearDown(self):
        self.temp.cleanup()

    def test_everything_but_the_reports_goes_while_it_fits(self):
        self.assertEqual(names(hosted_state.pack(self.folder, limit=10**6)), ['data/cache/notion-tables/a.json', 'data/employer_index.json', 'data/jobs.sqlite'])

    def test_over_the_limit_what_can_be_fetched_again_is_left_out(self):
        self.assertEqual(names(hosted_state.pack(self.folder, limit=20000)), ['data/jobs.sqlite'])

    def test_still_over_the_limit_nothing_is_sent_and_the_sizes_are_said(self):
        with mock.patch('builtins.print') as said, self.assertRaisesRegex(hosted_state.TooLarge, 'over the'):
            hosted_state.pack(self.folder, limit=100)
        self.assertIn('jobs.sqlite', ' '.join(str(call) for call in said.call_args_list))


class RefusedSaveTest(unittest.TestCase):
    def posted(self, search, matches):
        calls = []
        with tempfile.TemporaryDirectory() as temp, mock.patch.object(hosted_run, '_call', lambda url, token, method='GET', data=None: calls.append(data) or b'{}'), \
                mock.patch.object(hosted_run, 'pull_state'), mock.patch.object(hosted_run, 'pull_config', return_value=True), \
                mock.patch.object(hosted_run, 'read_matches', side_effect=[[], matches]), mock.patch.object(hosted_run, 'postings_or_none', return_value={}), \
                mock.patch.object(hosted_run, 'read_mail'), mock.patch.object(hosted_run, 'push_state', side_effect=REFUSED), \
                mock.patch.object(run_reason, 'watched', return_value=search):
            return hosted_run.run('https://site.example', 'HR1.x', Path(temp))

    def test_a_stopped_search_still_says_it_was_stopped(self):
        body = self.posted((-9, STOPPED), [])
        self.assertEqual(body['status'], 'failed')
        self.assertTrue(body['error'].startswith('stopped after'), body['error'])
        self.assertIn('state not saved', body['error'])

    def test_a_good_search_still_hands_over_its_jobs(self):
        body = self.posted((0, ''), [{'url': 'https://a/2', 'title': 'New', 'fit': 7}])
        self.assertEqual((body['status'], len(body['matches'])), ('ok', 1))


if __name__ == '__main__':
    unittest.main()

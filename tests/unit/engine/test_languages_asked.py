"""The Jobs list says which languages its postings require (src/desktop_jobs.py languages_asked; owner, 13 Dec 2026: "Languages only, free"), for the missing-fact line.
Guard: data — it comes beside the rows, never in them: a row holds the store's own fields only."""
import sqlite3
import unittest
from unittest import mock

from src import desktop_jobs
from src.ai import try_line


def read(*languages):
    return {'languages': [{'language': name, 'level': level, 'evidence': ''} for name, level in languages]}


class LanguagesAskedTests(unittest.TestCase):
    def test_the_required_ones_of_the_listed_jobs_by_their_link(self):
        rows = [{'url': f'https://x.test/{i}/', 'title': 'Clerk', 'company': 'Example', 'location': 'Bern', 'work_mode': '', 'fit': 90 - i, 'reason': '',
                 'match_status': 'Open', 'first_seen': '2026-12-01'} for i in range(6)]
        cached = [{'id': i, 'url': f'https://x.test/{i}', 'title': 'Clerk', 'company': 'Example'} for i in range(5)]
        facts = {0: read(('German', 'required'), ('French', 'nice_to_have')), 1: read(('English', 'required'), ('Other', 'required')),
                 2: read(('French', 'required'), ('German', 'required')), 3: {}, 5: read(('German', 'required'))}
        with mock.patch.object(desktop_jobs.digest, 'eligible_jobs', return_value=(cached, [])), mock.patch.object(desktop_jobs.score, 'load', return_value={}), \
                mock.patch.object(desktop_jobs.enrich, 'load', return_value=facts):
            result = desktop_jobs.jobs(sqlite3.connect(':memory:'), notion_jobs=rows)
        self.assertEqual(result['languages_asked'], {'https://x.test/0/': ['de'], 'https://x.test/2/': ['fr', 'de']})
        self.assertFalse([row for row in result['jobs'] if 'languages_asked' in row])

    def test_every_language_counted_has_its_word_in_the_monday_line(self):
        self.assertEqual(sorted(desktop_jobs.LANGUAGE_CODES.values()), sorted(try_line.LANGUAGES))


if __name__ == '__main__':
    unittest.main()

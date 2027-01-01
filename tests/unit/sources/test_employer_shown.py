"""The name shown for an employer stored under its board code: only for its own feed's jobs, and the stored name never changes."""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from src import employer_index, employer_shown
from src.sources import ats

FEEDS = [{'company': 'Ably30', 'ats': 'greenhouse', 'slug': 'ably30', 'name': 'Ably (UK)'},
         {'company': 'Acme', 'ats': 'smartrecruiters', 'slug': 'Acme', 'name': 'Acme Labs'},
         {'company': 'Plain', 'ats': 'greenhouse', 'slug': 'plain'}]


def shown(company, url):
    return employer_shown.shown(company, url, employer_shown.names(FEEDS))


class ShownName(unittest.TestCase):
    def test_a_job_of_the_feed_is_shown_under_the_real_name(self):
        self.assertEqual(shown('Ably30', 'https://job-boards.greenhouse.io/ably30/jobs/1'), 'Ably (UK)')
        self.assertEqual(shown('Acme', 'https://jobs.smartrecruiters.com/acme/1'), 'Acme Labs')

    def test_a_job_on_the_employers_own_site_is_known_by_its_code(self):
        self.assertEqual(shown('Ably30', 'https://ably.example/careers?gh_jid=123'), 'Ably (UK)')

    def test_two_feeds_of_one_code_leave_the_stored_name(self):
        two = employer_shown.names(FEEDS + [{'company': 'Ably30', 'ats': 'greenhouse', 'slug': 'ably-30'}])
        self.assertEqual(employer_shown.shown('Ably30', 'https://ably.example/careers?gh_jid=123', two), '')

    def test_another_source_of_the_same_word_keeps_its_name(self):
        self.assertEqual(shown('Acme', 'https://board.example/jobs/9'), '')
        self.assertEqual(shown('Acme', 'https://jobs.lever.co/acme/9'), '')
        self.assertEqual(shown('Ably (UK)', 'https://job-boards.greenhouse.io/ably30/jobs/1'), '')

    def test_rows_keep_the_stored_company(self):
        row = {'company': 'Ably30', 'url': 'https://job-boards.greenhouse.io/ably30/jobs/1'}
        self.assertEqual(employer_shown.mark([row], FEEDS), [{**row, 'company_shown': 'Ably (UK)'}])

    def test_the_published_list_keeps_the_name(self):
        self.assertEqual([f.get('name') for f in employer_index.clean(FEEDS)], ['Ably (UK)', 'Acme Labs', None])

    def test_a_feed_gives_the_name_beside_the_job_and_not_as_its_employer(self):
        data = {'jobs': [{'id': 1, 'title': 'Engineer', 'absolute_url': 'https://example.test/1', 'company_name': 'Ably (UK)'}]}
        with mock.patch.object(ats, '_json', return_value=data):
            job = ats.greenhouse('ably30')[0]
        self.assertEqual((job['employer_name'], job.get('employer')), ('Ably (UK)', None))


if __name__ == '__main__':
    unittest.main()

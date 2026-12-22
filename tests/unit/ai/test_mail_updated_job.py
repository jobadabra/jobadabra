"""A197: a Gmail check with one update names its job, so the app's notice opens it."""
import unittest

from src.ai import mail_lines

ROW = {'url': 'https://jobs.example/acme/1', 'company': 'Acme', 'role': 'Engineer'}


class OnlyUpdatedJob(unittest.TestCase):
    def test_a197_one_update_names_its_job_and_two_name_none(self):
        stats = {}
        mail_lines._short(stats, 'Rejected', ROW)
        self.assertEqual(mail_lines.only_updated_job(stats), ROW['url'])
        mail_lines._short(stats, 'Offer', dict(ROW, url='https://jobs.example/acme/2'))
        self.assertEqual(mail_lines.only_updated_job(stats), '')

    def test_a197_an_update_about_no_job_names_none(self):
        self.assertEqual(mail_lines.only_updated_job({'updates': ['Interview · which job?']}), '')


if __name__ == '__main__':
    unittest.main()

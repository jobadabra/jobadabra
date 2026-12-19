"""Which job an e-mail that names its company may be put on or asked about (src/ai/mail_match.py of_company): only that company's.
Owner's case, 14 Dec 2026: a GetYourGuide rejection asked "Maybe Check Point Software Technologies — Software Engineer"."""
import io
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src import focus
from src.ai import mail
from src.stores import memory
from tests.mail_fakes import NOW, FakeClient, FakeGoogle, email, result

TOLD = 'Thank you for your application. Please check our careers page: the role was closed.'



REPLY = 'Reply received'   # a kind that leaves the person something to do, so Focus still asks which job
class CompanyTests(unittest.TestCase):
    def setUp(self):
        self.s = memory.open_store({})
        self.add('Check Point Software Technologies', 'Software Engineer - Foundations')

    def add(self, company, title, stage='Applied', **more):
        self.s.applications.create({'url': f'https://x.test/{company}-{title}'.replace(' ', '-'), 'title': title, 'company': company, 'applied_on': '2026-09-20', **more}, stage)

    def check(self, picked=-1, role='', company='Tour Guide', kind='Rejected'):
        read = {**result(0, picked, kind, 'The role was closed', company=company), 'role': role}
        sent = []
        with tempfile.TemporaryDirectory() as folder, mock.patch('sys.stderr', new_callable=io.StringIO):
            mail.run(None, FakeGoogle([{**email('m1', 'Your application', sender='Jobs <no-reply@tourguide.test>'), 'body': TOLD}]), client=FakeClient([[read]]), days=2,
                     send=sent.append, calendar=False, now=NOW, state_path=Path(folder) / 's.json', stats={}, stores=self.s)
        return '\n'.join(sent)

    def stage(self, company):
        return [row['stage'] for row in self.s.applications.list() if row['company'] == company]

    def asked(self):
        # Focus asks which job only where the person can still act: a reply, not a rejection (src/focus_state.py NOTHING_TO_DO), so the tests that read the question use a reply.
        return [item for item in focus.build(self.s.applications.list(), self.s.events.list(), now=NOW)['items'] if item['kind'] == 'which_job']

    def test_a_company_sharing_only_a_common_word_is_never_offered(self):
        for picked in (-1, 0):   # 0: the AI picked the other company's job itself
            with self.subTest(picked=picked):
                self.setUp()
                said = self.check(picked, kind=REPLY)
                self.assertNotIn('Check Point', said)
                self.assertIn('No Tour Guide application found', said)
                [item] = self.asked()
                self.assertEqual((item['suggested_url'], item['none_at']), ('', 'Tour Guide'))
                self.assertEqual(self.stage('Check Point Software Technologies'), ['Applied'])

    def test_the_one_job_applied_to_at_that_company_is_matched_without_asking(self):
        self.add('Tour Guide', 'Data Analyst')
        self.assertNotIn('Maybe', self.check())
        self.assertEqual((self.asked(), self.stage('Tour Guide')), ([], ['Rejected']))

    def test_two_jobs_there_are_asked_about_and_only_one_of_them_is_offered(self):
        self.add('Tour Guide', 'Data Analyst')
        self.add('Tour Guide GmbH', 'Cook')
        self.assertIn('Maybe Tour Guide', self.check(kind=REPLY))
        self.assertIn('Tour', self.asked()[0]['suggested_label'])

    def test_another_role_there_is_asked_about_never_rejected_on_a_guess(self):
        self.add('Tour Guide', 'Data Analyst')
        self.assertIn('Maybe Tour Guide — Data Analyst', self.check(role='Night Nurse'))
        self.assertEqual(self.stage('Tour Guide'), ['Applied'])

    def test_a_job_only_saved_or_already_ended_is_not_matched_by_itself(self):
        self.add('Tour Guide', 'Data Analyst', 'Rejected')
        self.check(kind=REPLY)
        self.assertEqual(len(self.asked()), 1)

    def test_a_question_already_stored_with_another_company_drops_that_guess(self):
        url = self.s.applications.list()[0]['url']
        self.s.events.add('', REPLY, '2026-09-26T10:00:00+02:00', source='Gmail', source_id='old', needs_you=True, note='The role was closed', suggested_job=url,
                          changes={'company': 'Tour Guide', 'from': 'Jobs <no-reply@tourguide.test>'})
        [item] = self.asked()
        self.assertEqual((item['suggested_url'], item['suggested_label'], item['none_at']), ('', '', 'Tour Guide'))


if __name__ == '__main__':
    unittest.main()

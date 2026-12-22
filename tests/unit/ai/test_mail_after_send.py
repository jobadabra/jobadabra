"""Guard: money — the Gmail check the app starts after an application is sent (A182) must cost a known number of Truto calls, and open only mail not seen before."""
import base64
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src.ai import mail
from src.ai.mail_since import Since
from src.sources.gmail_truto import GmailTruto
from tests.mail_fakes import NOW, FakeClient, FakeTracker, app, result

QUIET_CALLS = 4   # the check's own searches (known senders and companies, agencies and invitations, subjects, the inbox); calendar off
WITH_CONTACTS = 5   # one more, your own sent mail, when a tracked job names a recruiter's address
AFTER = 1_800_000_000


def gmail(ids):
    """A GmailTruto over a fake relay that answers `ids` to the first search and one email to every read; -> (reader, the calls made)."""
    calls = []

    def fetch(method, url, headers=None, body=None, **_):
        calls.append(body)
        path, params = body['path'], body['params']
        if 'q' in params:
            return 200, {'result': [{'id': i} for i in ids] if sum('q' in c['params'] for c in calls) == 1 else []}
        message = path.rsplit('/', 1)[-1]
        return 200, {'id': message, 'snippet': 'Thank you for applying', 'payload': {
            'headers': [{'name': 'From', 'value': 'no-reply@greenhouse.io'}, {'name': 'Subject', 'value': 'Thank you for applying to Acme'},
                        {'name': 'Date', 'value': 'Thu, 01 Oct 2026 10:00:00 +0200'}],
            'body': {'data': base64.urlsafe_b64encode(b'Thank you for applying to Acme').decode()}, 'mimeType': 'text/plain'}}

    return GmailTruto('tenant', 'account', fetch=fetch, site='https://site.invalid'), calls


class AfterSendCost(unittest.TestCase):
    def check(self, ids, state_path, contact=''):
        reader, calls = gmail(ids)
        client = FakeClient([[result(i, 0, 'Other', relevant=False) for i in range(len(ids))]])
        with mock.patch('builtins.print'):
            mail.run(FakeTracker([app('p1', 'Acme', 'SRE', contact=contact)]), Since(reader, AFTER), client=client, days=2, calendar=False, now=NOW, state_path=state_path)
        return calls

    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.state = Path(folder.name) / 'mail-state.json'

    def test_a_check_with_no_new_mail_makes_only_its_searches(self):
        calls = self.check([], self.state)
        self.assertLessEqual(len(calls), QUIET_CALLS, [c['params'] for c in calls])
        for call in calls:
            self.assertIn(f'after:{AFTER - 600}', call['params']['q'])
            self.assertNotIn('newer_than', call['params']['q'])

    def test_three_new_mails_cost_one_read_each_and_are_not_read_again(self):
        self.assertEqual(len(self.check(['a', 'b', 'c'], self.state)), QUIET_CALLS + 3)
        self.assertEqual(len(self.check(['a', 'b', 'c'], self.state)), QUIET_CALLS)

    def test_with_a_recruiter_contact_a_quiet_check_searches_your_sent_mail_too(self):
        calls = self.check([], self.state, contact='Ana <ana@agency.example>')
        self.assertEqual(len(calls), WITH_CONTACTS, [c['params'] for c in calls])
        self.assertTrue(all(f'after:{AFTER - 600}' in call['params']['q'] for call in calls))


if __name__ == '__main__':
    unittest.main()

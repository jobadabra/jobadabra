"""Guard: data — without it a recruiter the person dismissed writes again and the message is dropped, or an old one brings them back."""
import unittest
from unittest import mock

from src.ai import mail_inbox
from src.notion.ledger import REPLY
from src.stores import memory

URL = 'https://x.test/lead'


def message(at, sender='Ana Recruiter <ana@agency.example>'):
    return {'id': f'm-{at}', 'from': sender, 'subject': 'Following up', 'date': at, 'body': 'Did you see my note?'}


class DismissedRecruiterTests(unittest.TestCase):
    def setUp(self):
        self.stores = memory.open_store()
        self.stores.applications.create({'title': 'SRE', 'company': '', 'via': 'Agency', 'url': URL, 'contact': 'Ana Recruiter · ana@agency.example'}, 'Recruiter lead')
        row = self.stores.applications.get(URL)
        self.stores.applications.update(row['id'], {'stage': 'Dismissed'})

    def check(self, email):
        said = {0: {'relevant': True, 'application': -1, 'kind': REPLY, 'company': '', 'role': '', 'summary': 'Asks again'}}
        with mock.patch('builtins.print'):
            mail_inbox.handle(self.stores, None, 'm', [], mail_inbox_index(self.stores), {'seen': []}, [email], {}, decided=said)
        return self.stores.applications.get(URL)['stage']

    def test_a_new_message_from_them_brings_the_job_back(self):
        self.assertEqual(self.check(message('2099-01-01T10:00:00+00:00')), 'Recruiter lead')

    def test_a_message_from_before_the_dismissal_does_not(self):
        self.assertEqual(self.check(message('2020-01-01T10:00:00+00:00')), 'Dismissed')

    def test_a_closed_job_keeps_its_stage(self):
        """Closed is what Dismiss writes past the lead stage: bringing it back as a lead would lose where it was."""
        self.stores.applications.update(self.stores.applications.get(URL)['id'], {'stage': 'Closed'})
        self.assertEqual(self.check(message('2099-01-01T10:00:00+00:00')), 'Closed')

    def test_another_sender_does_not(self):
        self.assertEqual(self.check(message('2099-01-01T10:00:00+00:00', 'Bo <bo@other.example>')), 'Dismissed')


def mail_inbox_index(stores):
    from src.ai import mail
    return mail._events_index(stores)


if __name__ == '__main__':
    unittest.main()

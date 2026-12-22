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

    def check(self, email, kind=REPLY):
        said = {0: {'relevant': True, 'application': -1, 'kind': kind, 'company': '', 'role': '', 'summary': 'Asks again'}}
        with mock.patch('builtins.print'):
            self.lines, _ = mail_inbox.handle(self.stores, None, 'm', [], mail_inbox_index(self.stores), {'seen': []}, [email], {}, decided=said)
        return self.stores.applications.get(URL)['stage']

    def test_a_new_message_from_them_brings_the_job_back(self):
        self.assertEqual(self.check(message('2099-01-01T10:00:00+00:00')), 'Recruiter lead')

    def test_a_message_from_before_the_dismissal_does_not(self):
        self.assertEqual(self.check(message('2020-01-01T10:00:00+00:00')), 'Dismissed')

    def test_a_closed_job_keeps_its_stage(self):
        """Closed is what Dismiss writes past the lead stage: bringing it back as a lead would lose where it was."""
        self.stores.applications.update(self.stores.applications.get(URL)['id'], {'stage': 'Closed'})
        self.assertEqual(self.check(message('2099-01-01T10:00:00+00:00')), 'Closed')

    def close(self):
        self.stores.applications.update(self.stores.applications.get(URL)['id'], {'stage': 'Closed'})

    def test_a_reply_on_a_closed_job_is_asked_about(self):
        """A missed message is worse than an unwanted row: a reply that reopens nothing still reaches the person."""
        self.close()
        self.check(message('2099-01-01T10:00:00+00:00'))
        self.assertEqual([item.group for item in self.lines], ['which'])

    def test_an_interview_mail_on_a_closed_job_is_tracked_as_a_new_row(self):
        self.close()
        self.check(message('2099-01-01T10:00:00+00:00'), 'Interview scheduled')
        self.assertEqual(sorted(row['stage'] for row in self.stores.applications.list()), ['Closed', 'Screening'])

    def test_another_sender_does_not(self):
        self.assertEqual(self.check(message('2099-01-01T10:00:00+00:00', 'Bo <bo@other.example>')), 'Dismissed')


def mail_inbox_index(stores):
    from src.ai import mail
    return mail._events_index(stores)


if __name__ == '__main__':
    unittest.main()

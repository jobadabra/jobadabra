"""Jobadabra's own mails are never read as an employer's: every job-mail search leaves the app's domains out (src/ai/mail_config.py OWN_SENDERS).
Why (owner's Telegram, 18 Nov 2026): a test run's "Your application to … was sent" mail came back as "Which job is this for?"."""
import unittest

from src.ai import mail_read, mail_triage


class OwnMailsAreNotJobMails(unittest.TestCase):
    def test_every_job_mail_search_leaves_our_domains_out(self):
        apps = [{'company': 'Example Labs'}]
        searches = {
            'tracked senders and companies': mail_read.query(apps, 3),
            'agencies and invitations': mail_read.extra_query(3),
            'subject words': mail_triage.subject_query(3),
            'the inbox': mail_triage.inbox_query(3),
        }
        for name, search in searches.items():
            with self.subTest(name):
                self.assertIn('-from:jobadabra.top', search)
                self.assertIn('-from:jobpilotto.top', search)
                self.assertNotIn('{-from', search)   # outside the OR group: an exclusion inside { } would be one more "or" term


if __name__ == '__main__':
    unittest.main()

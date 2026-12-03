"""Focus names who an item is about: the company, else the agency, else the job, else "A recruiter" (src/focus.py _who).
Why (owner's Telegram, 2 Dec 2026): two waiting answers both read "A recruiter" although the agency and the job were known."""
from datetime import datetime, timezone
import unittest

from src import focus


NOW = datetime(2026, 11, 7, 12, tzinfo=timezone.utc)


def state(*items):
    return {'today': {'applied': 5, 'target': 5}, 'items': list(items)}


class FocusNamesWho(unittest.TestCase):
    def test_a_waiting_answer_without_company_names_the_agency_then_the_job(self):
        card = str(focus.reminder_card(state({'kind': 'reply', 'company': '', 'via': 'Fictional Agency', 'job': 'Platform Engineer'},
                                             {'kind': 'reply', 'company': '', 'via': '', 'job': 'Site Reliability Lead'}), NOW))
        self.assertIn('Fictional Agency', card)
        self.assertIn('Site Reliability Lead', card)
        self.assertNotIn('A recruiter', card)
        text = focus.reminder(state({'kind': 'reply', 'company': '', 'via': 'Fictional Agency', 'job': 'Platform Engineer'}), NOW)
        self.assertIn('Fictional Agency', text)

    def test_nothing_known_still_says_a_recruiter_and_a_company_wins(self):
        self.assertIn('A recruiter', str(focus.reminder_card(state({'kind': 'reply', 'company': '', 'via': '', 'job': ''}), NOW)))
        card = str(focus.reminder_card(state({'kind': 'reply', 'company': 'Fictional Labs', 'via': 'Fictional Agency', 'job': 'SRE'}), NOW))
        self.assertIn('Fictional Labs', card)
        self.assertNotIn('Fictional Agency', card)

    def test_interview_and_feedback_blocks_never_show_an_empty_name(self):
        card = str(focus.reminder_card(state({'kind': 'prepare', 'priority': 1, 'company': '', 'via': 'Fictional Agency', 'job': 'SRE'},
                                             {'kind': 'feedback', 'company': '', 'via': '', 'job': 'Cloud Engineer'}), NOW))
        self.assertIn('Fictional Agency', card)
        self.assertIn('Cloud Engineer', card)


if __name__ == '__main__':
    unittest.main()

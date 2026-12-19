"""Focus (and so the daily message's "To do today") lists only what the person can act on now: never an acknowledgement, never a past interview. Made-up rows.

Owner's notifications, Dec 2026: "Demo Klinik · Application received — what here can be done that you put in to do?" and "Interview scheduled · Thu, Nov 5, 00:30 …
What can be done for an interview that is in the past? this doesn't make any sense." """
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from src import focus  # noqa: E402
from tests.unit.notion.test_focus import NOW, event, row  # noqa: E402
from tests import zone  # noqa: E402

setUpModule, tearDownModule = zone.pinned()


def unplaced(kind, interview_at='', name='m1'):
    """An e-mail the mail check could not place on a job: on no job, waiting for the person."""
    return {**event('', kind, '2026-09-25T09:00:00+00:00', note='An e-mail', source_id=f'gmail:{name}', source='Gmail'),
            'id': f'e-{name}', 'needs_you': True, 'interview_at': interview_at, 'changes': {'from': 'Sam Roe <sam@mail.test>', 'company': 'Birch Clinic'}}


def kinds(rows, events):
    return [item['kind'] for item in focus.build(rows, events, target=0, now=NOW)['items']]


class Actionable(unittest.TestCase):
    def test_an_acknowledgement_is_never_a_to_do(self):
        self.assertNotIn('which_job', kinds([], [unplaced('Confirmation received')]))

    def test_a_past_invitation_is_never_a_to_do_and_a_coming_one_still_asks(self):
        self.assertNotIn('which_job', kinds([], [unplaced('Interview scheduled', '2026-09-27T22:30:00+00:00')]))
        self.assertIn('which_job', kinds([], [unplaced('Interview scheduled', '2026-09-30T08:30:00+00:00')]))

    def test_a_rejection_is_never_a_to_do(self):
        self.assertNotIn('which_job', kinds([], [unplaced('Rejected')]))

    def test_the_owners_daily_mail_rows_leave_nothing_to_do(self):
        # Owner's daily mail, 19 Dec 2026, its shape with made-up names: under "To do today" an agency's interview whose time had passed, then one
        # company's "Application received" and "Rejected". Only "Did the interview happen?" may stay, for a job the interview is on.
        rows = [unplaced('Interview scheduled', '2026-09-01T13:00:00+00:00', 'p1'), unplaced('Confirmation received', name='p2'), unplaced('Rejected', name='p3')]
        self.assertEqual([kind for kind in kinds([], rows) if kind in ('which_job', 'details')], [])

    def test_a_reply_that_waits_for_the_person_still_asks_which_job(self):
        self.assertIn('which_job', kinds([], [unplaced('Reply received')]))

    def test_a_past_interview_asks_whether_it_happened_not_for_details(self):
        past = row('h1', '', 'Principal SRE', stage='Interview scheduled', interview='2026-09-27T19:00:00+00:00', Via='Rowan Search')
        past['url'] = 'https://mail.google.com/mail/u/0/#all/h1'
        found = kinds([past], [])
        self.assertNotIn('details', found)
        self.assertIn('happened', found)


if __name__ == '__main__':
    unittest.main()

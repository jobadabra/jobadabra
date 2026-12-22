"""Guard: data — without it a Focus row loses the way to tell an application (withdraw) from outreach never applied to (dismiss)."""
import unittest

from tests.unit.notion.test_focus import NOW, event, focus, row, setUpModule, tearDownModule  # noqa: F401


def reply(rows, events):
    """The row that waits on the person's answer."""
    return next(item for item in focus.build(rows, events, now=NOW)['items'] if item['kind'] in ('reply', 'offer'))


class AppliedToTests(unittest.TestCase):
    def test_a_recruiter_who_wrote_first_is_not_an_application(self):
        item = reply([row('p1', 'Northwind', 'SRE', stage='Recruiter lead', applied='')],
                     [event('p1', 'Recruiter lead', '2026-09-27T09:00:00Z', 'Are you open to a role?', 'gmail-1', 'Gmail')])
        self.assertIs(item['applied_to'], False)

    def test_an_applied_on_date_makes_it_an_application(self):
        item = reply([row('p2', 'Northwind', 'SRE', stage='Screening')],
                     [event('p2', 'Offer', '2026-09-27T09:00:00Z', 'We would like to offer you the role', 'gmail-2', 'Gmail')])
        self.assertIs(item['applied_to'], True)

    def test_a_confirmation_email_counts_without_an_applied_on_date(self):
        item = reply([row('p3', 'Northwind', 'SRE', stage='Screening', applied='')],
                     [event('p3', 'Confirmation received', '2026-09-20T09:00:00Z', 'We got your application', 'gmail-3', 'Gmail'),
                      event('p3', 'Offer', '2026-09-27T09:00:00Z', 'We would like to offer you the role', 'gmail-4', 'Gmail')])
        self.assertIs(item['applied_to'], True)


if __name__ == '__main__':
    unittest.main()

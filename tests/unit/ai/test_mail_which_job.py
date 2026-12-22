"""Guard: data — a "we received your application" e-mail must never move a job that was not sent (A189, owner live, 22 Dec 2026: Doctolib's receipt for the sent Observability job
was written on a Staff job still at Kit ready, after the check itself said it was not sure)."""
import json
import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from mail_fakes import NOW, FakeClient, FakeGoogle, FakeTracker, MailCase, app, email, result  # noqa: E402
from src.ai import mail  # noqa: E402

RECEIPT = '2026-09-26T07:12:00+00:00'
SENT = 'https://x.test/obs'   # the job the app sent, a minute before the receipt


def doctolib(sent_stage='Applied', staff_stage='Kit ready'):
    return [app('staff', 'Doctolib', 'Staff Site Reliability Engineer (x/f/m)', stage=staff_stage, applied=''),
            app('obs', 'Doctolib', 'Senior Site Reliability Engineer - Observability (x/f/m)', stage=sent_stage),
            app('dev', 'Doctolib', 'Senior DevOps Engineer (x/f/m)', stage='Kit ready', applied='')]


class WhichJobTests(MailCase):
    def check(self, apps, role='', picked=-1, sent=((SENT, '2026-09-26T07:12:16+00:00'),), says=''):
        tracker = FakeTracker(apps)
        google = FakeGoogle([email('r1', 'Your application to Doctolib', RECEIPT, sender='Doctolib <no-reply@ashbyhq.com>', body=f'Thank you for applying to Doctolib. We received your application. {says}')])
        read = {**result(0, picked, 'Confirmation received'), 'company': 'Doctolib', 'role': role}
        env = {'JOBADABRA_SENT': json.dumps([{'url': url, 'at': at} for url, at in sent])}
        with mock.patch('src.ai.mail_calendar.interview_stats', lambda s: {'topics_answered_weakly': {}}), mock.patch.dict(os.environ, env):
            mail.run(tracker, google, client=FakeClient([[read]]), days=2, send=[].append, calendar=False, now=NOW, state_path=self.state, stats={})
        moved = {page for page, props in tracker.updates if 'Stage' in props}
        asked = [p for p in tracker.created if 'Needs you' in p]
        return moved, asked

    def test_a_shorter_role_name_goes_to_the_job_just_sent_not_the_first_that_contains_it(self):
        for role, picked in (('Site Reliability Engineer', 0), ('Site Reliability Engineer', -1), ('', -1), ('', 0)):
            moved, asked = self.check(doctolib(), role=role, picked=picked)
            self.assertEqual((moved, asked), ({'obs'}, []), (role, picked))
            self.setUp()

    def test_with_no_time_record_the_day_it_was_sent_still_tells(self):
        self.assertEqual(self.check(doctolib(), role='Site Reliability Engineer', picked=0, sent=()), ({'obs'}, []))

    def test_two_sent_together_and_no_role_named_is_asked(self):
        apps = doctolib(staff_stage='Applied')
        moved, asked = self.check(apps, sent=((SENT, '2026-09-26T07:12:16+00:00'), ('https://x.test/staff', '2026-09-26T07:05:00+00:00')))
        self.assertEqual((moved, len(asked)), (set(), 1))

    def test_an_exact_title_picks_between_two_sent_together(self):
        apps = doctolib(staff_stage='Applied')
        moved, _ = self.check(apps, role='Staff Site Reliability Engineer', says='Role: Staff Site Reliability Engineer.', sent=((SENT, '2026-09-26T07:12:16+00:00'), ('https://x.test/staff', '2026-09-26T07:05:00+00:00')))
        self.assertEqual(moved, {'staff'})

    def test_a_job_still_at_kit_ready_is_not_moved_while_another_was_just_sent(self):
        moved, asked = self.check(doctolib(), role='Staff Site Reliability Engineer', picked=0, says='Role: Staff Site Reliability Engineer.')
        self.assertEqual((moved, len(asked)), (set(), 1))

    def test_a_role_the_ai_guessed_but_the_email_does_not_name_is_ignored(self):
        self.assertEqual(self.check(doctolib(), role='Staff Site Reliability Engineer', picked=0), ({'obs'}, []))

    def test_a_receipt_from_before_the_send_is_not_that_sends(self):
        moved, asked = self.check(doctolib(), sent=((SENT, '2026-09-26T09:00:00+00:00'),))
        self.assertEqual((moved, len(asked)), (set(), 1))

    def test_nothing_sent_and_several_roles_fit_is_asked_never_the_first(self):
        apps = doctolib(sent_stage='Kit ready')
        moved, asked = self.check(apps, role='Site Reliability Engineer', picked=0, sent=())
        self.assertEqual((moved, len(asked)), (set(), 1))


if __name__ == '__main__':
    unittest.main()

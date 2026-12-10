"""The Google sign-in asks for Calendar only; Gmail is read with an app password (owner, 8 Dec 2026: "IMAP only (Recommended)").
The Gmail-through-Google code stays behind google_scopes.GMAIL_THROUGH_GOOGLE, off here; its own tests run it on."""
import io
import os
import unittest
from unittest import mock

from src.ai import mail
from src.sources import gmail_route
from src.sources import gmail_imap, google, google_scopes as scopes
from src.sources.gmail_imap import GmailImap

CALENDAR_URL = 'https://www.googleapis.com/auth/calendar.events.readonly'


class SignInAsksForCalendarOnlyTest(unittest.TestCase):
    def test_the_switch_is_off(self):
        self.assertIs(scopes.GMAIL_THROUGH_GOOGLE, False)
        self.assertEqual(scopes.offered(), (scopes.CALENDAR,))

    def test_only_a_test_run_against_the_fake_google_turns_it_on(self):
        fake = {'JOBADABRA_E2E_GOOGLE_BASE_URL': 'http://127.0.0.1:9'}
        with mock.patch.dict('os.environ', fake):
            os.environ.pop('JOBADABRA_E2E', None)
            self.assertEqual(scopes.offered(), (scopes.CALENDAR,))   # the fake's URL alone is not a test run
        with mock.patch.dict('os.environ', {**fake, 'JOBADABRA_E2E': '1'}):
            self.assertEqual(scopes.offered(), (scopes.GMAIL, scopes.CALENDAR))

    def test_connect_and_reconnect_ask_for_calendar_only(self):
        self.assertEqual(scopes.request_scopes(), (CALENDAR_URL,))
        self.assertEqual(scopes.request_scopes((scopes.GMAIL,)), (CALENDAR_URL,))   # an old "Gmail missing" reconnect asks for Calendar

    def test_an_older_gmail_grant_is_not_used_and_not_called_missing(self):
        with mock.patch.dict('os.environ', {'GOOGLE_SCOPES': 'gmail calendar'}):
            parts = scopes.from_env()
        self.assertEqual(parts, (scopes.CALENDAR,))
        self.assertEqual(scopes.status(parts), {'granted': ['calendar'], 'missing': [], 'say': ''})

    def test_a_sign_in_without_calendar_says_calendar_and_never_gmail(self):
        with mock.patch.dict('os.environ', {'GOOGLE_SCOPES': 'gmail'}):
            parts = scopes.from_env()
        self.assertEqual(parts, ())
        self.assertIn('Calendar was not allowed', scopes.say(parts))
        self.assertNotIn('Gmail', scopes.say(parts))


# The app password route is off since Truto (gmail_route.GMAIL_THROUGH_IMAP, owner 10 Dec 2026) but kept with its tests: on here only.
@mock.patch.object(gmail_route, 'GMAIL_THROUGH_IMAP', True)
@mock.patch.object(gmail_route.GmailTruto, 'from_env', classmethod(lambda cls, calendar=None: None))
class GmailIsReadWithTheAppPasswordOnlyTest(unittest.TestCase):
    def reader(self, saved):
        calendar_only = google.Google('id', 'secret', 'refresh', opener=mock.Mock(), scopes=(scopes.CALENDAR,))
        with mock.patch.object(gmail_imap, 'credentials', lambda: saved), mock.patch.dict('os.environ', {'JOBADABRA_DISABLE': ''}):
            return gmail_imap.gmail_reader(calendar_only)

    def test_no_app_password_no_gmail_even_with_a_google_sign_in(self):
        self.assertIsNone(self.reader(None))

    def test_an_app_password_reads_gmail(self):
        self.assertIsInstance(self.reader(('sam@example.com', 'abcdabcdabcdabcd')), GmailImap)

    def test_a_calendar_only_check_reads_the_calendar_and_points_gmail_to_its_card(self):
        client = google.Google('id', 'secret', 'refresh', opener=mock.Mock(), scopes=(scopes.CALENDAR,))
        stats = {}
        with mock.patch.object(mail, 'open_stores'), mock.patch.object(mail, 'load_state', return_value={'notified': []}), \
                mock.patch.object(mail, 'applications', return_value=[]), mock.patch.object(mail, '_events_index', return_value={}), \
                mock.patch.object(mail, 'sent_pass'), mock.patch.object(mail, 'save_state'), \
                mock.patch.object(mail, 'review_rejections', return_value=[]), \
                mock.patch.object(mail, 'mail_pass') as read, \
                mock.patch.object(mail, 'calendar_pass', return_value=(['event line'], [])) as calendar, \
                mock.patch('sys.stdout', io.StringIO()) as out:
            mail.run(None, client, client=object(), stats=stats)
        read.assert_not_called()
        calendar.assert_called_once()
        self.assertNotIn('gaps', stats)   # not "Gmail was not allowed": the sign-in never asked for it
        self.assertIn('Settings → Connections → Gmail', out.getvalue())


@mock.patch.object(gmail_route, 'GMAIL_THROUGH_IMAP', True)   # the kept app password route, on here only
@mock.patch.object(gmail_route.GmailTruto, 'from_env', classmethod(lambda cls, calendar=None: None))
class SignUpCodesAreReadWithTheAppPasswordTest(unittest.TestCase):
    """desktop/lib/account-confirm.js runs `gmail_imap verify`: a mailed sign-up code is read by whoever reads Gmail here."""

    def verify(self, saved):
        calendar_only = google.Google('id', 'secret', 'refresh', opener=mock.Mock(), scopes=(scopes.CALENDAR,))
        out = io.StringIO()
        with mock.patch.object(gmail_imap, 'credentials', lambda: saved), mock.patch.object(google.Google, 'from_env', lambda: calendar_only), \
                mock.patch.object(google, 'wait_for_confirmation', return_value={'code': 'A1B2C3'}) as wait, \
                mock.patch.dict('os.environ', {'JOBADABRA_DISABLE': ''}), mock.patch('sys.stderr', io.StringIO()):
            code = gmail_imap.main(['verify', '--to', 'me@example.com'], stdout=out)
        return code, out.getvalue(), wait

    def test_an_app_password_reads_the_code(self):
        code, out, wait = self.verify(('sam@example.com', 'abcdabcdabcdabcd'))
        self.assertEqual((code, out.strip()), (0, '{"code": "A1B2C3"}'))
        self.assertIsInstance(wait.call_args.args[0], GmailImap)

    def test_a_calendar_only_sign_in_reads_no_mail(self):
        code, _, wait = self.verify(None)
        self.assertEqual(code, 2)
        wait.assert_not_called()

if __name__ == '__main__':
    unittest.main()

"""Gmail read through IMAP with an app password (src/sources/gmail_imap.py), on a fake IMAP server (tests/gmail_imap_fake.py):
never Google, the owner's mailbox or the Keychain. First the id: an email logged through the Gmail API must keep its id."""
import imaplib
import io
import json
import socket
from pathlib import Path
import sys
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from src.sources import gmail_route
from src.sources import gmail_imap, google_scopes
from src.sources.gmail_imap import GmailImap
from tests.gmail_imap_fake import FakeGmail

# X-GM-MSGID from Google's IMAP extensions page (developers.google.com/gmail/imap/imap-extensions); the Gmail API names an email by
# that number in hex, as its 16-character ids show.
DOC_MSGID, DOC_API_ID = 1278455344230334865, '11bdfc5cae0c8191'


def raw(subject='Your application to Acme', sender='Acme Careers <jobs@acme.example>', body='Thank you for applying to Acme.',
        date='Tue, 08 Dec 2026 09:00:00 +0100', extra=b''):
    head = f'From: {sender}\r\nTo: sam@example.com\r\nSubject: {subject}\r\nDate: {date}\r\nMessage-ID: <a@b>\r\n'
    return head.encode() + b'MIME-Version: 1.0\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n' + body.encode() + b'\r\n' + extra


def mail(uid, msgid, **parts):
    labels, flags = parts.pop('labels', ['\\Inbox']), parts.pop('flags', ['\\Seen'])
    return {'uid': uid, 'msgid': msgid, 'raw': parts.pop('raw', None) or raw(**parts), 'labels': labels, 'flags': flags}


class ImapCase(unittest.TestCase):
    def serve(self, messages, **options):
        self.fake = FakeGmail(messages, **options)
        self.addCleanup(self.fake.close)
        reader = GmailImap(self.fake.address, self.fake.password, connect=lambda: imaplib.IMAP4('127.0.0.1', self.fake.port))
        self.addCleanup(reader.close)
        return reader


class IdTests(ImapCase):
    """Built first (owner's plan, 8 Dec 2026): if the id changed, every email already logged would be logged again."""

    def test_the_id_is_x_gm_msgid_in_hex_as_the_gmail_api_names_it(self):
        self.assertEqual(gmail_imap.api_id(DOC_MSGID), DOC_API_ID)
        self.assertEqual(gmail_imap.msgid(DOC_API_ID), DOC_MSGID)
        for api_id in ('18c2f1a9b3d4e5f6', '19a0b1c2d3e4f5a6', 'f00d'):   # API ids: lowercase hex, no 0x, no leading zeros
            self.assertEqual(gmail_imap.api_id(gmail_imap.msgid(api_id)), api_id)

    def test_search_and_message_give_the_api_id(self):
        reader = self.serve([mail(7, DOC_MSGID)])
        self.assertEqual(reader.search('from:acme'), [DOC_API_ID])
        self.assertEqual(reader.message(DOC_API_ID)['id'], DOC_API_ID)
        self.assertEqual(reader.snippet(DOC_API_ID)['id'], DOC_API_ID)

    def test_an_email_logged_through_the_gmail_api_is_not_logged_again(self):
        from tests.mail_fakes import FakeTracker, MailCase, app, event_row
        reader = self.serve([mail(7, DOC_MSGID)])
        tracker = FakeTracker([app('p1', 'Acme', 'SRE')], [event_row('p1', 'Confirmation received', '2026-12-08T09:00:00+01:00', DOC_API_ID)])
        case = MailCase()
        case.setUp()
        self.addCleanup(case.tearDown)
        summary, sent = case.run_mail(tracker, reader, [])   # no AI answers: classifying the email would fail the test
        self.assertTrue(self.fake.queries)   # it did search, and found the email
        self.assertIn('0 new email(s) classified', summary)
        self.assertEqual((tracker.created, sent), ([], []))


INVITE = (b'MIME-Version: 1.0\r\nFrom: =?utf-8?q?Z=C3=BCrich_Talent?= <talent@zh.example>\r\nTo: sam@example.com\r\n'
          b'Subject: =?utf-8?q?Einladung_zum_Gespr=C3=A4ch?=\r\nDate: Mon, 07 Dec 2026 18:00:00 +0100\r\n'
          b'Content-Type: multipart/mixed; boundary=XX\r\n\r\n--XX\r\nContent-Type: text/html; charset=iso-8859-1\r\n\r\n'
          b'<p>Gr\xfc\xdfe Sam,</p><p>wir laden Sie ein.</p>\r\n--XX\r\nContent-Type: text/calendar; method=REQUEST\r\n'
          b'Content-Disposition: attachment; filename=invite.ics\r\nContent-Transfer-Encoding: base64\r\n\r\n'
          + __import__('base64').encodebytes(b'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261210T130000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n')
          + b'--XX--\r\n')


class ReadTests(ImapCase):
    def test_a_message_reads_as_the_gmail_api_gives_it(self):
        reader = self.serve([mail(3, 0x18c2f1a9b3d4e5f6, labels=['\\Sent', '\\Important', 'Job search', 'Jobs (2026)', 'Acme'], flags=[])])
        got = reader.message('18c2f1a9b3d4e5f6')
        self.assertEqual({k: got[k] for k in ('id', 'from', 'to', 'subject', 'date', 'body')}, {
            'id': '18c2f1a9b3d4e5f6', 'from': 'Acme Careers <jobs@acme.example>', 'to': 'sam@example.com',
            'subject': 'Your application to Acme', 'date': '2026-12-08T09:00:00+01:00', 'body': 'Thank you for applying to Acme.'})
        self.assertEqual(got['labels'], ['SENT', 'IMPORTANT', 'Job search', 'Jobs (2026)', 'Acme', 'UNREAD'])   # 'SENT': src/ai/mail_sent.py keeps your own replies

    def test_html_mail_in_any_charset_and_its_invitation(self):
        reader = self.serve([mail(4, 0x19a0b1c2d3e4f5a6, raw=INVITE)])
        got = reader.message('19a0b1c2d3e4f5a6')
        self.assertEqual((got['from'], got['subject']), ('Zürich Talent <talent@zh.example>', 'Einladung zum Gespräch'))
        self.assertIn('Grüße Sam', got['body'])
        self.assertEqual(got['invite_at'], '2026-12-10T13:00:00+00:00')
        self.assertEqual(reader.snippet('19a0b1c2d3e4f5a6')['snippet'], 'Grüße Sam, wir laden Sie ein.')

    def test_a_charset_python_does_not_know_still_reads_the_email(self):   # #4552: it raised LookupError, read as "no such email"
        for uid, charset in ((5, b'"x-unknown"'), (6, b'base64')):   # an unknown name, and a codec that is not a text encoding
            reader = self.serve([mail(uid, 0x1a, raw=raw().replace(b'charset=utf-8', b'charset=' + charset))])
            self.assertEqual(reader.message('1a')['body'], 'Thank you for applying to Acme.', charset)
            self.assertEqual(reader.snippet('1a')['snippet'], 'Thank you for applying to Acme.', charset)

    def test_the_query_reaches_gmail_whole_and_results_come_newest_first(self):
        query = 'newer_than:2d (from:greenhouse.io OR subject:"Bewerbung für Ü") -in:spam'
        reader = self.serve([mail(u, 1000 + u) for u in (1, 2, 3, 4)])
        self.assertEqual(reader.search(query, limit=3), [format(1004, 'x'), format(1003, 'x'), format(1002, 'x')])
        self.assertEqual(self.fake.queries, [query])

    def test_all_mail_is_found_by_its_flag_and_opened_read_only(self):
        reader = self.serve([mail(1, 77)])
        reader.message(reader.search('x')[0])
        self.assertEqual(self.fake.selected, '[Gmail]/Alle Nachrichten')   # German Gmail: the name is translated, the flag is not
        verbs = [c.split()[0] + (' ' + c.split()[1] if c.startswith('UID') else '') for c in self.fake.commands]
        self.assertIn('EXAMINE', verbs)
        self.assertFalse({'SELECT', 'STORE', 'UID STORE', 'APPEND', 'EXPUNGE'} & set(verbs))
        self.assertTrue(all('BODY[]' not in c for c in self.fake.commands))   # BODY.PEEK only: nothing becomes read

    def test_without_an_all_mail_folder_it_says_how_to_show_it(self):
        reader = self.serve([], folders=[(r'\HasNoChildren', 'INBOX')])
        with self.assertRaisesRegex(RuntimeError, 'Show in IMAP'):
            reader.search('x')


class SignInTests(ImapCase):
    def test_a_wrong_app_password_is_refused_without_the_password_anywhere(self):
        self.fake = FakeGmail([])
        self.addCleanup(self.fake.close)
        reader = GmailImap(self.fake.address, 'wrongpasswordxyz', connect=lambda: imaplib.IMAP4('127.0.0.1', self.fake.port))
        with self.assertRaises(gmail_imap.GmailImapRefused) as caught:
            reader.profile()
        self.assertEqual(caught.exception.code, 'AUTHENTICATIONFAILED')
        for said in (str(caught.exception), repr(caught.exception), repr(reader), repr(caught.exception.__cause__)):
            self.assertNotIn('wrongpasswordxyz', said)

    def test_the_profile_signs_in_and_names_the_account(self):
        reader = self.serve([])
        self.assertEqual(reader.profile(), {'emailAddress': 'sam@example.com'})

    def test_the_app_password_is_read_from_the_secret_store(self):
        saved = {'jobadabra.gmail.address': 'sam@example.com', 'jobadabra.gmail.app-password': 'abcd efgh ijkl mnop'}
        with mock.patch.dict('os.environ', {}, clear=False) as env, mock.patch.object(gmail_imap.secret_store, 'get', saved.get):
            env.pop('GMAIL_ADDRESS', None), env.pop('GMAIL_APP_PASSWORD', None)
            self.assertEqual(gmail_imap.credentials(), ('sam@example.com', 'abcdefghijklmnop'))
            saved.pop('jobadabra.gmail.app-password')
            self.assertIsNone(gmail_imap.credentials())


class CheckTests(unittest.TestCase):
    """The app's Test (Settings → Gmail): one sign-in, an answer the app words, the password only on stdin and never in the answer."""

    def run_check(self, password, save=False, **fake):
        server = FakeGmail([], **fake)
        self.addCleanup(server.close)
        with mock.patch.object(gmail_imap, 'GmailImap', lambda *a, connect=None: GmailImap(*a, connect=lambda: imaplib.IMAP4('127.0.0.1', server.port))):
            out = io.StringIO()
            code = gmail_imap.main(['check', *(['--save'] if save else [])], stdin=io.StringIO(json.dumps({'address': ' sam@example.com', 'password': password})), stdout=out)
        return code, json.loads(out.getvalue())

    def test_a_good_app_password_signs_in_and_is_kept_only_with_save(self):
        with mock.patch.object(gmail_imap.secret_store, 'put') as put:
            self.assertEqual(self.run_check('abcd efgh ijkl mnop'), (0, {'ok': True, 'email': 'sam@example.com'}))
            put.assert_not_called()
            self.assertEqual(self.run_check('abcd efgh ijkl mnop', save=True)[0], 0)
        self.assertEqual([c.args for c in put.call_args_list], [('jobadabra.gmail.address', 'sam@example.com'),
                                                                ('jobadabra.gmail.app-password', 'abcdefghijklmnop')])

    def test_a_refused_sign_in_keeps_nothing(self):
        with mock.patch.object(gmail_imap.secret_store, 'put') as put:
            self.assertEqual(self.run_check('wrongpasswordxyz', save=True)[0], 1)
        put.assert_not_called()

    def test_forget_removes_both_items(self):
        with mock.patch.object(gmail_imap.secret_store, 'delete') as delete:
            self.assertEqual(gmail_imap.main(['forget'], stdout=io.StringIO()), 0)
        self.assertEqual([c.args for c in delete.call_args_list], [('jobadabra.gmail.address',), ('jobadabra.gmail.app-password',)])

    def test_a_wrong_app_password_is_the_password_code_without_the_password(self):
        code, answer = self.run_check('wrongpasswordxyz')
        self.assertEqual((code, answer['ok'], answer['code']), (1, False, 'password'))
        self.assertNotIn('wrongpasswordxyz', json.dumps(answer))

    def test_no_all_mail_and_no_network_have_their_own_codes(self):
        self.assertEqual(self.run_check('abcdefghijklmnop', folders=[(r'\HasNoChildren', 'INBOX')])[1]['code'], 'all-mail')
        lookup = socket.gaierror(8, 'nodename nor servname provided')
        with mock.patch.object(gmail_imap, 'GmailImap', lambda *a, connect=None: GmailImap(*a, connect=mock.Mock(side_effect=lookup))):
            answer = gmail_imap.check('sam@example.com', 'pw')
        self.assertEqual(answer['code'], 'offline')


# The app password route is off since Truto (gmail_route.GMAIL_THROUGH_IMAP, owner 10 Dec 2026) but kept with its tests: on here only.
@mock.patch.object(gmail_route, 'GMAIL_THROUGH_IMAP', True)
@mock.patch.object(gmail_route.GmailTruto, 'from_env', classmethod(lambda cls, calendar=None: None))
class ChoiceTests(unittest.TestCase):
    """src/ai/mail.py reads Gmail over IMAP when an app password is saved; the Google sign-in keeps working otherwise."""

    def choose(self, imap, google):
        from src.ai import mail
        with mock.patch.object(gmail_imap, 'credentials', lambda: imap), mock.patch.object(mail.Google, 'from_env', lambda: google), \
                mock.patch.dict('os.environ', {'JOBADABRA_DISABLE': ''}):
            return mail.reader()

    @mock.patch.object(gmail_route, 'READ_CALENDAR', True)   # the Calendar route, kept in the code behind its switch (off since 12 Dec 2026)
    def test_an_app_password_reads_gmail_over_imap_and_calendar_through_google(self):
        google = mock.Mock(scopes=(google_scopes.CALENDAR,))   # after PR 3/4: Google sign-in asks for Calendar only
        chosen = self.choose(('sam@example.com', 'pw'), google)
        self.assertIsInstance(chosen, GmailImap)
        self.assertEqual(chosen.scopes, (google_scopes.GMAIL, google_scopes.CALENDAR))
        chosen.events('a', 'b')
        google.events.assert_called_once_with('a', 'b', 'primary')

    def test_with_calendar_off_a_google_sign_in_is_not_read(self):
        # Owner, 12 Dec 2026: "Gmail only (Recommended)": interviews come from the invite emails; a Google sign-in still on this computer is not read.
        google = mock.Mock(scopes=(google_scopes.CALENDAR,))
        chosen = self.choose(('sam@example.com', 'pw'), google)
        self.assertEqual((chosen.scopes, chosen.reads_calendar), ((google_scopes.GMAIL,), False))
        google.events.assert_not_called()

    def test_with_calendar_off_the_google_sign_in_alone_reads_no_calendar(self):
        # Gitar on #4623: no Gmail route connected, so the reader is the bare Google sign-in; the check still reads no calendar.
        from src.ai import mail
        google = mock.Mock(scopes=(google_scopes.CALENDAR,), spec=['scopes', 'events'])
        chosen = self.choose(None, google)
        self.assertIs(chosen, google)
        self.assertFalse(mail.reads_calendar(chosen))
        with mock.patch.object(gmail_route, 'READ_CALENDAR', True):
            self.assertTrue(mail.reads_calendar(chosen), 'switched back on, the sign-in reads it as before')

    def test_an_app_password_alone_reads_gmail_and_no_calendar(self):
        chosen = self.choose(('sam@example.com', 'pw'), None)
        self.assertEqual((chosen.scopes, chosen.reads_calendar), ((google_scopes.GMAIL,), False))
        with self.assertRaises(google_scopes.MissingScope):
            chosen.events('a', 'b')

    def test_without_an_app_password_the_google_sign_in_reads_as_before(self):
        google = object()
        self.assertIs(self.choose(None, google), google)
        self.assertIsNone(self.choose(None, None))

if __name__ == '__main__':
    unittest.main()

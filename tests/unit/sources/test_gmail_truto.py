"""Gmail through Truto (src/sources/gmail_truto.py) on a fake site and a fake Truto: the same search / message / snippet / profile as the
other readers, Gmail's own ids, every read through the site's relay (never a Truto key here), and the route chooser (src/sources/gmail_route.py)."""
import unittest
from unittest import mock

from src.sources import gmail_route, gmail_truto
from src.sources.gmail_truto import GmailTruto, TrutoRefused

SITE = 'https://site.test'
B64 = 'SGVsbG8gQWRhLCBjYW4geW91IGNvbWUgTW9uZGF5Pw'   # "Hello Ada, can you come Monday?"
MAIL = {'id': '18c2a9f0e1d2b3a4', 'threadId': '18c2a9f0e1d2b3a4', 'labelIds': ['INBOX', 'IMPORTANT'], 'snippet': 'Hello Ada, can you come Monday?',
        'internalDate': '1765274400000',
        'payload': {'mimeType': 'text/plain', 'headers': [{'name': 'From', 'value': 'Acme HR <hr@acme.ch>'}, {'name': 'To', 'value': 'ada@x.ch'},
                    {'name': 'Subject', 'value': 'Interview at Acme'}, {'name': 'Date', 'value': 'Tue, 09 Dec 2026 10:00:00 +0000'}],
                    'body': {'data': B64}}}


class FakeRelay:
    """The site's POST /api/gmail/read: Gmail's own API answer, as Truto's proxy hands it back (probed 11 Dec 2026)."""

    def __init__(self, pages=None):
        self.calls, self.pages = [], pages or [[MAIL]]

    def __call__(self, method, url, headers=None, body=None):
        self.calls.append((method, url, headers or {}, body))
        path, params = body['path'], body['params']
        if path == 'profile':
            return 200, {'email': 'ada@x.ch'}
        if path.startswith('messages/'):
            return 200, MAIL
        page = int(params.get('next_cursor', '0'))
        return 200, {'result': self.pages[page], 'next_cursor': str(page + 1) if page + 1 < len(self.pages) else None}


def reader(fake):
    return GmailTruto('t' * 43, 'acc-1', fetch=fake, site=SITE)


class TrutoReader(unittest.TestCase):
    def test_search_passes_the_gmail_query_untouched_and_returns_gmail_ids_across_pages(self):
        fake = FakeRelay(pages=[[{'id': 'a1'}, {'id': 'a2'}], [{'id': 'a3'}]])
        self.assertEqual(reader(fake).search('from:acme newer_than:2d', limit=10), ['a1', 'a2', 'a3'])
        self.assertEqual(fake.calls[0][3]['params'], {'q': 'from:acme newer_than:2d', 'limit': 10})
        self.assertEqual(fake.calls[1][3]['params']['next_cursor'], '1')

    def test_every_read_goes_to_the_sites_relay_with_this_tenant_and_account_and_no_truto_key(self):
        fake = FakeRelay()
        reader(fake).search('x')
        method, url, headers, body = fake.calls[0]
        self.assertEqual((method, url), ('POST', f'{SITE}/api/gmail/read'))
        self.assertEqual((body['tenant'], body['account'], body['path']), ('t' * 43, 'acc-1', 'messages'))
        self.assertNotIn('Authorization', headers)

    def test_snippet_then_message_of_one_email_is_one_call(self):
        fake = FakeRelay()
        found = reader(fake)
        found.snippet(MAIL['id'])
        found.message(MAIL['id'])
        self.assertEqual(len(fake.calls), 1, 'Truto bills per call: one email is fetched once')
        self.assertEqual(fake.calls[0][3]['params'], {'format': 'full'})

    def test_message_has_the_shape_google_message_gives(self):
        found = reader(FakeRelay()).message(MAIL['id'])
        self.assertEqual(found['from'], 'Acme HR <hr@acme.ch>')
        self.assertEqual(found['to'], 'ada@x.ch')
        self.assertEqual(found['date'], '2026-12-09T10:00:00+00:00')
        self.assertEqual(found['labels'], ['INBOX', 'IMPORTANT'])
        self.assertEqual(found['body'], 'Hello Ada, can you come Monday?')

    def test_snippet_has_the_shape_google_snippet_gives(self):
        self.assertEqual(reader(FakeRelay()).snippet(MAIL['id']), {'id': MAIL['id'], 'from': 'Acme HR <hr@acme.ch>', 'subject': 'Interview at Acme', 'snippet': 'Hello Ada, can you come Monday?'})

    def test_profile_names_the_primary_address(self):
        self.assertEqual(reader(FakeRelay()).profile(), {'emailAddress': 'ada@x.ch'})

    def test_a_relay_not_set_up_and_a_gone_connection_say_so(self):
        refuse = lambda *a, **k: (503, {'error': "Connect Gmail isn't set up on this server yet."})  # noqa: E731
        with self.assertRaises(TrutoRefused) as caught:
            reader(refuse).search('x')
        self.assertEqual(caught.exception.code, 'site')
        self.assertEqual(gmail_truto.check(reader(refuse))['code'], 'site')
        gone = lambda *a, **k: (404, {'error': 'This Gmail connection is not on this computer (integrated account gone).'})  # noqa: E731
        self.assertEqual(gmail_truto.check(reader(gone))['code'], 'account')

    def test_repr_never_shows_the_tenant(self):
        self.assertNotIn('t' * 43, repr(reader(FakeRelay())))


class Route(unittest.TestCase):
    def test_truto_stays_off_until_the_probe_proves_its_shapes(self):
        with mock.patch.object(gmail_route.GmailTruto, 'from_env', return_value=object()), \
                mock.patch.object(gmail_route.GmailImap, 'from_env', return_value=None):
            self.assertIsNone(gmail_route.mail_reader(), 'GMAIL_THROUGH_TRUTO is off until the plan\'s probe; 3/4 turns it on')

    @mock.patch.object(gmail_route, 'GMAIL_THROUGH_TRUTO', True)
    def test_truto_first_then_the_app_password_while_its_switch_is_on(self):
        truto, imap = object(), object()
        with mock.patch.object(gmail_route.GmailTruto, 'from_env', return_value=truto), \
                mock.patch.object(gmail_route.GmailImap, 'from_env', return_value=imap):
            self.assertIs(gmail_route.mail_reader(), truto)
        with mock.patch.object(gmail_route.GmailTruto, 'from_env', return_value=None), \
                mock.patch.object(gmail_route.GmailImap, 'from_env', return_value=imap):
            self.assertIs(gmail_route.mail_reader(), imap)
            with mock.patch.object(gmail_route, 'GMAIL_THROUGH_IMAP', False):
                self.assertIsNone(gmail_route.mail_reader(), 'the app password route is kept in the code, off behind its switch')


if __name__ == '__main__':
    unittest.main()

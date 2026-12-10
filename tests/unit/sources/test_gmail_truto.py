"""Gmail through Truto (src/sources/gmail_truto.py) on a fake site and a fake Truto: the same search / message / snippet / profile as the
other readers, Gmail's own ids, a session token from the site (never a Truto key), and the route chooser (src/sources/gmail_route.py)."""
import unittest
from unittest import mock

from src.sources import gmail_route, gmail_truto
from src.sources.gmail_truto import GmailTruto, TrutoRefused

SITE, TRUTO = 'https://site.test', 'https://truto.test'
MAIL = {'id': '18c2a9f0e1d2b3a4', 'subject': 'Interview at Acme', 'from': {'email': 'hr@acme.ch', 'name': 'Acme HR'},
        'to': [{'email': 'ada@x.ch'}], 'cc': [], 'sent_at': '2026-12-09T10:00:00Z',
        'content': {'type': 'html', 'value': '<p>Hello&nbsp;Ada,</p><p>Can you come <b>Monday</b>?</p>'},
        'remote_data': {'snippet': 'Hello Ada, Can you come Monday?', 'labelIds': ['INBOX', 'IMPORTANT']}}


class FakeTruto:
    def __init__(self, pages=None, expire_after=None):
        self.calls, self.pages, self.sessions, self.expire_after = [], pages or [[MAIL]], 0, expire_after

    def __call__(self, method, url, headers=None, body=None):
        self.calls.append((method, url, headers or {}, body))
        if url == f'{SITE}/api/gmail/session':
            self.sessions += 1
            return 200, {'ok': True, 'token': f'st-{self.sessions}', 'expires_in': 900}
        if headers.get('Authorization') == 'Bearer st-1' and self.expire_after is not None and len(self.calls) > self.expire_after:
            return 401, {'message': 'session expired'}
        if '/unified/emails/users' in url:
            return 200, {'result': [{'id': 'u1', 'emails': [{'email': 'other@x.ch'}, {'email': 'ada@x.ch', 'is_primary': True}]}]}
        if '/unified/emails/emails/' in url:
            return 200, MAIL
        page = int(dict(p.split('=') for p in url.split('?')[1].split('&')).get('next_cursor', '0'))
        rows = self.pages[page]
        return 200, {'result': rows, 'next_cursor': str(page + 1) if page + 1 < len(self.pages) else None}


def reader(fake):
    return GmailTruto('t' * 43, 'acc-1', fetch=fake, site=SITE, truto=TRUTO, clock=lambda: 0.0)


class TrutoReader(unittest.TestCase):
    def test_search_passes_the_gmail_query_untouched_and_returns_gmail_ids_across_pages(self):
        fake = FakeTruto(pages=[[{'id': 'a1'}, {'id': 'a2'}], [{'id': 'a3'}]])
        self.assertEqual(reader(fake).search('from:acme newer_than:2d', limit=10), ['a1', 'a2', 'a3'])
        first = fake.calls[1][1]
        self.assertTrue(first.startswith(f'{TRUTO}/unified/emails/emails?integrated_account_id=acc-1'))
        self.assertIn('remote_query%5Bq%5D=from%3Aacme+newer_than%3A2d', first)

    def test_the_session_token_comes_from_the_site_for_this_tenant_and_no_truto_key_is_sent(self):
        fake = FakeTruto()
        reader(fake).search('x')
        self.assertEqual(fake.calls[0][3], {'tenant': 't' * 43})
        self.assertEqual(fake.calls[1][2]['Authorization'], 'Bearer st-1')
        self.assertEqual(fake.sessions, 1)

    def test_an_expired_session_is_renewed_once(self):
        fake = FakeTruto(expire_after=2)
        found = reader(fake)
        found.search('x')
        found.message(MAIL['id'])
        self.assertEqual(fake.sessions, 2)

    def test_message_has_the_shape_google_message_gives(self):
        found = reader(FakeTruto()).message(MAIL['id'])
        self.assertEqual(found['from'], 'Acme HR <hr@acme.ch>')
        self.assertEqual(found['to'], 'ada@x.ch')
        self.assertEqual(found['date'], '2026-12-09T10:00:00Z')
        self.assertEqual(found['labels'], ['INBOX', 'IMPORTANT'])
        self.assertIn('Hello Ada', found['body'])
        self.assertIn('Monday', found['body'])
        self.assertNotIn('<b>', found['body'])

    def test_snippet_prefers_gmails_own(self):
        self.assertEqual(reader(FakeTruto()).snippet(MAIL['id'])['snippet'], 'Hello Ada, Can you come Monday?')

    def test_profile_names_the_primary_address(self):
        self.assertEqual(reader(FakeTruto()).profile(), {'emailAddress': 'ada@x.ch'})

    def test_a_refused_session_says_so(self):
        refuse = lambda *a, **k: (503, {'error': "Connect Gmail isn't set up on this server yet."})  # noqa: E731
        with self.assertRaises(TrutoRefused) as caught:
            reader(refuse).search('x')
        self.assertEqual(caught.exception.code, 'session')
        self.assertEqual(gmail_truto.check(reader(refuse))['code'], 'session')

    def test_repr_never_shows_the_tenant(self):
        self.assertNotIn('t' * 43, repr(reader(FakeTruto())))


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

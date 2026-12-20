"""Gmail through Truto (src/sources/gmail_truto.py) on a fake site and a fake Truto: the same search / message / snippet / profile as the
other readers, Gmail's own ids, every read through the site's relay (never a Truto key here), and the route chooser (src/sources/gmail_route.py)."""
import unittest
import urllib.error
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

    def test_exhausted_gateway_retries_still_report_a_site_failure_outside_the_desktop_check(self):
        fetch = mock.Mock(return_value=(502, {'error': 'gateway lost the response'}))
        with mock.patch('time.sleep'):
            self.assertEqual(gmail_truto.check(reader(fetch))['code'], 'site')
            fetch.side_effect = [(200, {'email': 'example@example.test'}), (502, {}), (502, {})]
            self.assertEqual(gmail_truto.test(reader(fetch))['code'], 'site')
            fetch.side_effect = None
            with self.assertRaises(TrutoRefused) as caught:
                gmail_truto.GmailHosted(SITE, 'run-token', fetch=fetch).search('x')
            self.assertEqual(caught.exception.code, 'site')

    def test_test_reads_the_address_then_the_last_7_days(self):
        # Owner, 12 Dec 2026: "can we have a test button?" Test proves the mail itself is readable: the address, then one page of the last 7 days.
        fake = FakeRelay(pages=[[MAIL, MAIL, MAIL]])
        self.assertEqual(gmail_truto.test(reader(fake)), {'ok': True, 'email': 'ada@x.ch', 'recent': 3, 'more': False})
        self.assertEqual([call[3]['path'] for call in fake.calls], ['profile', 'messages'])
        self.assertEqual(fake.calls[1][3]['params']['q'], 'newer_than:7d')
        self.assertEqual(gmail_truto.test(reader(FakeRelay(pages=[[]])))['recent'], 0)
        full = gmail_truto.test(reader(FakeRelay(pages=[[MAIL] * gmail_truto.PAGE, [MAIL]])))
        self.assertEqual((full['recent'], full['more']), (gmail_truto.PAGE, True), 'mail past one page: the count stops there and says more')
        exact = gmail_truto.test(reader(FakeRelay(pages=[[MAIL] * gmail_truto.PAGE])))
        self.assertEqual((exact['recent'], exact['more']), (gmail_truto.PAGE, False), 'exactly one page: no more')
        gone = lambda *a, **k: (404, {'error': 'integrated account gone'})  # noqa: E731
        self.assertEqual(gmail_truto.test(reader(gone))['code'], 'account')

    def test_repr_never_shows_the_tenant(self):
        self.assertNotIn('t' * 43, repr(reader(FakeRelay())))


class Disconnect(unittest.TestCase):
    def setUp(self):
        self.store = {gmail_truto.KEYCHAIN['tenant']: 't' * 43, gmail_truto.KEYCHAIN['account']: 'acc-1', gmail_truto.KEYCHAIN['email']: 'ada@x.ch'}
        patches = [mock.patch.object(gmail_truto.secret_store, 'get', side_effect=self.store.get),
                   mock.patch.object(gmail_truto.secret_store, 'delete', side_effect=lambda service: self.store.pop(service, None))]
        for patch in patches:
            patch.start()
            self.addCleanup(patch.stop)

    def truto(self, delete_status=204, session_status=200):
        calls = []

        def fetch(method, url, headers=None, body=None):
            calls.append((method, url, headers or {}, body))
            if url.endswith('/api/gmail/session'):
                return session_status, ({'ok': True, 'token': 'st-1'} if session_status == 200 else {'error': 'not set up'})
            return delete_status, {}
        return calls, fetch

    # Guard: privacy — Disconnect must remove the access at Truto (and so Google's grant), not only this Mac's items, or Truto keeps reading.
    def test_disconnect_removes_the_connection_at_truto_with_a_session_token_then_the_items_here(self):
        calls, fetch = self.truto()
        self.assertIs(gmail_truto.forget(fetch), True)   # 'site' and 'refused' are truthy too
        self.assertEqual(calls[0][3], {'tenant': 't' * 43})
        self.assertEqual(calls[1][:2], ('DELETE', 'https://api.truto.one/integrated-account/acc-1'))
        self.assertEqual(calls[1][2]['Authorization'], 'Bearer st-1')
        self.assertEqual(self.store, {})

    def test_an_unreachable_truto_keeps_everything_so_disconnect_never_says_done_while_truto_still_reads(self):
        calls, fetch = self.truto(session_status=503)
        self.assertEqual(gmail_truto.forget(fetch), 'site')
        self.assertEqual(len(self.store), 3)
        calls, fetch = self.truto(delete_status=404)
        self.assertIs(gmail_truto.forget(fetch), True, 'already gone at Truto: the items here go too')

    def test_a_refusal_is_told_apart_from_not_reached(self):
        # 11 Dec 2026: Truto answered 403 "Removing connections is not enabled for this environment's connections widget" and the app said
        # "Truto could not be reached", which hid the cause. A 401/403 is 'refused'; nothing is removed here either.
        calls, fetch = self.truto(delete_status=403)
        self.assertEqual(gmail_truto.forget(fetch), 'refused')
        self.assertEqual(len(self.store), 3)
        calls, fetch = self.truto(session_status=403)
        self.assertEqual(gmail_truto.forget(fetch), 'refused')

    def test_an_offline_computer_is_truto_not_reached_not_a_crash(self):
        def offline(*_args, **_kwargs):
            raise urllib.error.URLError('nodename nor servname provided')
        self.assertEqual(gmail_truto.forget(offline), 'site')
        self.assertEqual(len(self.store), 3)


class AlwaysOn(unittest.TestCase):
    """Always on has no secret store: the person's GitHub repo hands the connection to the engine as GMAIL_TRUTO_* (plan 6/6)."""

    def test_the_connection_comes_from_the_environment_first(self):
        # CI turns mail off (JOBADABRA_DISABLE=mail); this test is about where the connection comes from, so mail is on here.
        with mock.patch.dict(gmail_truto.os.environ, {'GMAIL_TRUTO_TENANT': 'e' * 43, 'GMAIL_TRUTO_ACCOUNT': 'acc-env', 'JOBADABRA_DISABLE': ''}), \
                mock.patch.object(gmail_truto.secret_store, 'get', return_value=None):
            self.assertEqual(gmail_truto.credentials(), ('e' * 43, 'acc-env'))
            self.assertEqual(gmail_truto.GmailTruto.from_env().account, 'acc-env')
        with mock.patch.dict(gmail_truto.os.environ, {'GMAIL_TRUTO_ACCOUNT': 'acc-env'}, clear=False), \
                mock.patch.object(gmail_truto.secret_store, 'get', return_value=None):
            gmail_truto.os.environ.pop('GMAIL_TRUTO_TENANT', None)
            self.assertIsNone(gmail_truto.credentials(), 'an account without its tenant reads nothing')


class Route(unittest.TestCase):
    def test_truto_is_on_and_the_app_password_route_is_off_but_kept(self):
        self.assertTrue(gmail_route.GMAIL_THROUGH_TRUTO)
        self.assertFalse(gmail_route.GMAIL_THROUGH_IMAP, 'owner, 10 Dec 2026: the app password route stays in the code, switched off')
        with mock.patch.object(gmail_route.GmailTruto, 'from_env', return_value=None), \
                mock.patch.object(gmail_route.GmailImap, 'from_env', return_value=object()):
            self.assertIsNone(gmail_route.mail_reader(), 'a kept app password no longer reads mail')

    @mock.patch.object(gmail_route, 'GMAIL_THROUGH_IMAP', True)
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

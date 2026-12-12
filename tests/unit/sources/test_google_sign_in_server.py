"""The loopback server of the Google sign-in takes Google's answer whatever the browser sends first (a Mac tester with a Firefox-based browser, 11 Dec 2026:
the sign-in hung and the app waited). Real sockets on this machine, no browser and no Google."""
import http.client
import socket
import threading
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request
from unittest import mock

from src.sources import google_auth


class SignInServerTest(unittest.TestCase):
    def sign_in(self, browser, google=None, timeout=5):
        """Runs authorize() with `browser(port, state)` in place of the person's browser -> (SignIn, or the words it stopped with; the codes exchanged)."""
        codes, opened = [], []

        def exchange(_id, _secret, code, _redirect, _verifier):
            codes.append(code)
            if google:
                google()
            return {'refresh_token': 'refresh', 'scope': 'https://www.googleapis.com/auth/calendar.events.readonly'}

        def open_browser(url):
            query = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
            port = urllib.parse.urlparse(query['redirect_uri'][0]).port
            opened.append(threading.Thread(target=browser, args=(port, query['state'][0]), daemon=True))
            opened[0].start()

        with mock.patch.object(google_auth, 'exchange', side_effect=exchange), mock.patch('builtins.print'):
            try:
                result = google_auth.authorize('id', 'secret', open_browser=open_browser, timeout=timeout)
            except SystemExit as stopped:
                result = str(stopped)
        opened[0].join(timeout=5)
        return result, codes

    def get(self, port, path):
        try:
            with urllib.request.urlopen(f'http://127.0.0.1:{port}{path}', timeout=3) as answer:
                return answer.status, answer.read().decode()
        except urllib.error.HTTPError as error:
            with error:
                return error.code, ''

    def test_an_empty_connection_opened_first_does_not_block_the_sign_in(self):
        pages = []

        def browser(port, state):
            with socket.create_connection(('127.0.0.1', port)):   # a browser's speculative connection: opened, nothing sent
                pages.append(self.get(port, f'/?state={state}&code=c1'))
        result, codes = self.sign_in(browser)
        self.assertEqual((result.refresh_token, codes), ('refresh', ['c1']))
        self.assertEqual(pages[0][0], 200)

    def test_another_request_first_does_not_use_up_the_sign_in(self):
        answers = []

        def browser(port, state):
            answers.extend([self.get(port, '/favicon.ico')[0], self.get(port, '/?state=someone-else&code=evil')[0], self.get(port, f'/?state={state}&code=c2')[0]])
        result, codes = self.sign_in(browser)
        self.assertEqual((result.refresh_token, codes), ('refresh', ['c2']))   # a code for a state we did not make is never exchanged
        self.assertEqual(answers, [404, 404, 200])

    def test_a_refusal_at_google_ends_the_wait_at_once(self):
        result, codes = self.sign_in(lambda port, state: self.get(port, f'/?state={state}&error=access_denied'))
        self.assertEqual((result, codes), ('Sign-in did not complete: access_denied', []))

    def test_google_failing_in_any_way_ends_the_wait_with_a_page(self):
        for error in (TimeoutError('read'), http.client.IncompleteRead(b''), ValueError('not JSON')):   # Gitar on #4597: a read timeout is not a URLError
            pages = []
            result, _codes = self.sign_in(lambda port, state: pages.append(self.get(port, f'/?state={state}&code=c3')[0]), google=mock.Mock(side_effect=error))
            self.assertEqual((result, pages), (f'Sign-in did not complete: Google did not answer ({type(error).__name__})', [200]))

    def test_an_answer_being_exchanged_at_the_time_limit_is_still_taken(self):
        # Gitar on #4597: the browser said "connected" while the app said "no answer".
        result, _codes = self.sign_in(lambda port, state: self.get(port, f'/?state={state}&code=c4'), google=lambda: time.sleep(0.6), timeout=0.3)
        self.assertEqual(getattr(result, 'refresh_token', result), 'refresh')

    def test_no_answer_stops_at_the_time_limit(self):
        with mock.patch('builtins.print'), self.assertRaisesRegex(SystemExit, 'no answer within 5 minutes'):
            google_auth.authorize('id', 'secret', open_browser=lambda url: None, timeout=0.05)


if __name__ == '__main__':
    unittest.main()

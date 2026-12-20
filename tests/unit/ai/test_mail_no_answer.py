"""A Gmail check whose read gets no answer in time asks once more, then ends as "not checked: Gmail did not answer", never as a crashed run
(Sentry JOB-PILOTTO-APP-5J, 14 Dec 2026: "run_failed · src.ai.mail TimeoutError: The read operation timed out"). Reads only: a Notion write is never sent twice."""
import contextlib
import http.client
import io
import json
import socket
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
import urllib.error
import urllib.request
from unittest import mock

from src import notion_outage, offline, run_result, slow_read
from src.ai import mail, mail_failure
from src.notion.client import Tracker
from src.sources.gmail_truto import GmailTruto
from src.sources.google import Google

SLOW = TimeoutError('The read operation timed out')
SLOW_CONNECT = urllib.error.URLError(socket.timeout('timed out'))
# A connection the server dropped, while the answer was awaited (bare) or while the request was sent (urllib wraps it in a URLError).
DROPPED = (ConnectionResetError(54, 'Connection reset by peer'), http.client.RemoteDisconnected('Remote end closed connection without response'),
           ConnectionAbortedError(10053, 'aborted'), BrokenPipeError(32, 'Broken pipe'), urllib.error.URLError(BrokenPipeError(32, 'Broken pipe')))


class Answer(io.BytesIO):
    """A reply urllib would give; `error` is raised while its body is read, as a stalled TLS read does."""

    def __init__(self, body=None, error=None):
        super().__init__(json.dumps(body or {}).encode())
        self.error = error

    def read(self, *args):
        if self.error:
            raise self.error
        return super().read(*args)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


def server(*replies):
    """An opener that gives `replies` in order; .asked lists each request's (method, url)."""
    left, asked = list(replies), []

    def opener(request, timeout=None):
        asked.append((request.get_method(), request.full_url))
        reply = left.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply
    opener.asked = asked
    return opener


def relay(*replies):
    left, asked = list(replies), []

    def fetch(method, url, headers=None, body=None):
        asked.append(body['path'])
        reply = left.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply
    return GmailTruto('t' * 43, 'acc-1', fetch=fetch, site='https://site.test'), asked


class NoAnswerTest(unittest.TestCase):
    def setUp(self):
        notion_outage.reset_process()
        self.addCleanup(notion_outage.reset_process)
        self.enterContext(mock.patch('time.sleep'))
        for name in ('answered', ):   # the outage clock is a file of this install: never touched by a test
            patcher = mock.patch.object(notion_outage, name, side_effect=notion_outage.reset_process)
            patcher.start()
            self.addCleanup(patcher.stop)

    def test_gmail_through_truto_is_asked_once_more_and_the_second_answer_counts(self):
        for slow in (SLOW, SLOW_CONNECT):
            with self.subTest(slow=repr(slow)):
                gmail, asked = relay(slow, (200, {'result': [{'id': 'a1'}]}))
                self.assertEqual(gmail.search('x'), ['a1'])
                self.assertEqual(asked, ['messages', 'messages'])

    def test_two_silences_are_gmail_did_not_answer_and_there_is_no_third_try(self):
        gmail, asked = relay(SLOW, SLOW, (200, {'result': []}))
        with self.assertRaises(slow_read.NoAnswer) as caught:
            gmail.search('x')
        self.assertEqual((caught.exception.who, len(asked)), ('Gmail', 2))
        self.assertIsInstance(caught.exception, TimeoutError)      # callers that catch either kind of timeout keep working
        self.assertIsInstance(caught.exception, urllib.error.URLError)
        self.assertFalse(offline.is_offline(caught.exception), 'a silent server is not "no internet connection"')

    def test_a_read_whose_connection_was_dropped_is_asked_once_more_by_every_reader(self):
        # Why (15 Dec 2026, after red main on 31931d38): a dropped connection ended the whole check, where a slow answer was asked again.
        for dropped in DROPPED:
            with self.subTest(dropped=repr(dropped)):
                gmail, asked = relay(dropped, (200, {'result': [{'id': 'a1'}]}))
                self.assertEqual((gmail.search('x'), len(asked)), (['a1'], 2))
                gmail, asked = relay(dropped, dropped, (200, {'result': []}))
                with self.assertRaises(slow_read.NoAnswer) as caught:
                    gmail.search('x')
                self.assertEqual((caught.exception.who, len(asked)), ('Gmail', 2))
                opener = server(Answer({'access_token': 'x'}), Answer(error=dropped), Answer({'items': []}))
                self.assertEqual(Google('id', 'secret', 'refresh', opener=opener).get('https://www.googleapis.com/x'), {'items': []})
                notion_outage.reset_process()
                opener = server(dropped, Answer({'ok': True}))
                self.assertEqual(Tracker('t', 'db', opener=opener, sleep=lambda _: None)._request('GET', 'pages/x'), {'ok': True})

    def test_windows_reset_and_gateway_truncation_are_retried_after_a_pause(self):
        reset = OSError(10054, 'connection closed by the remote host')
        reset.winerror = 10054
        for dropped in (urllib.error.URLError(reset), http.client.IncompleteRead(b'{}'), (502, {}), (504, {})):
            with self.subTest(dropped=dropped), mock.patch('time.sleep') as pause:
                gmail, asked = relay(dropped, (200, {'result': [{'id': 'a1'}]}))
                self.assertEqual(gmail.search('x'), ['a1'])
                self.assertEqual(asked, ['messages', 'messages'])
                pause.assert_called_once()
                self.assertGreater(pause.call_args.args[0], 0)

    def test_the_relay_reserves_its_pause_between_two_timed_attempts(self):
        gmail, asked = relay(TimeoutError(), (200, {'result': [{'id': 'a1'}]}))
        # The first request uses its full timeout and the pause advances the same clock.
        times = iter([0, 0, 0, 1, 2])
        with mock.patch('src.sources.gmail_truto.TIMEOUT', 1), mock.patch('time.monotonic', side_effect=times):
            self.assertEqual(gmail.search('x'), ['a1'])
        self.assertEqual(asked, ['messages', 'messages'])

    def test_gmail_does_not_ask_again_when_the_check_cannot_fit_the_pause(self):
        gmail, asked = relay(TimeoutError(), (200, {'result': []}))
        gmail.read_deadline = 10
        with mock.patch('time.monotonic', return_value=9.5), mock.patch('time.sleep') as pause:
            with self.assertRaises(slow_read.NoAnswer):
                gmail.search('x')
        self.assertEqual(asked, ['messages'])
        pause.assert_not_called()

    def test_check_keeps_the_email_read_before_a_later_connection_drop(self):
        from src.ai import mail_inbox
        saved = {'id': 'a1', 'date': '2026-12-20', 'from': '', 'subject': '', 'body': ''}
        google = mock.Mock()
        google.search.side_effect = [['a1', 'a2'], [], [], []]
        google.message.side_effect = [saved, slow_read.NoAnswer('Gmail')]
        stats = {}
        with TemporaryDirectory() as folder, mock.patch.object(mail_inbox, 'classify', return_value={0: {'relevant': False}}):
            state_path = Path(folder) / 'mail.json'
            stores = mock.MagicMock(name='stand-in')
            stores.name = 'sqlite'
            google.scopes = [mail.GMAIL]
            with mock.patch.object(mail, '_events_index', return_value=(set(), {})):
                out = mail.run(None, google, client=object(), stores=stores, calendar=False, state_path=state_path, stats=stats)
            self.assertIn('1 new email(s)', out)
            self.assertEqual(stats['read_deferred'].who, 'Gmail')
            self.assertEqual(mail.load_state(state_path, 'store:sqlite')['seen'], ['a1'])
            self.assertEqual([call.args[0] for call in google.message.call_args_list], ['a1', 'a2'])

    def test_a_notion_write_whose_connection_was_dropped_is_never_sent_again(self):
        for dropped in DROPPED:
            for method, path in (('POST', 'pages'), ('PATCH', 'pages/x'), ('PATCH', 'blocks/x/children'), ('DELETE', 'blocks/x')):
                with self.subTest(dropped=repr(dropped), method=method, path=path):
                    notion_outage.reset_process()
                    opener = server(dropped, Answer({'ok': True}))
                    with self.assertRaises(type(dropped)) as caught:
                        Tracker('t', 'db', opener=opener, sleep=lambda _: None)._request(method, path, {})
                    self.assertEqual(len(opener.asked), 1)
                    self.assertNotIsInstance(caught.exception, slow_read.NoAnswer)

    def test_another_failure_is_not_asked_again(self):
        for error in (ConnectionRefusedError(111, 'refused'), urllib.error.URLError(socket.gaierror(-2, 'Name or service not known'))):
            with self.subTest(error=repr(error)):
                gmail, asked = relay(error)
                with self.assertRaises(type(error)):
                    gmail.search('x')
                self.assertEqual(len(asked), 1)

    def test_the_google_sign_in_refresh_and_read_are_each_asked_once_more(self):
        opener = server(SLOW, Answer({'access_token': 'x'}), Answer(error=SLOW), Answer({'items': []}))
        self.assertEqual(Google('id', 'secret', 'refresh', opener=opener).get('https://www.googleapis.com/x'), {'items': []})
        self.assertEqual([method for method, _ in opener.asked], ['POST', 'POST', 'GET', 'GET'])
        with self.assertRaises(slow_read.NoAnswer) as caught:
            Google('id', 'secret', 'refresh', opener=server(SLOW, SLOW)).get('https://www.googleapis.com/x')
        self.assertEqual(caught.exception.who, 'Google')

    def test_a_notion_read_is_asked_once_more(self):
        for method, path in (('GET', 'pages/x'), ('POST', 'databases/x/query'), ('POST', 'search')):
            with self.subTest(path=path):
                notion_outage.reset_process()
                opener = server(Answer(error=SLOW), Answer({'ok': True}))
                self.assertEqual(Tracker('t', 'db', opener=opener, sleep=lambda _: None)._request(method, path), {'ok': True})
                notion_outage.reset_process()
                opener = server(SLOW, SLOW, Answer({'ok': True}))
                with self.assertRaises(slow_read.NoAnswer) as caught:
                    Tracker('t', 'db', opener=opener, sleep=lambda _: None)._request(method, path)
                self.assertEqual((caught.exception.who, len(opener.asked)), ('Notion', 2))

    def test_a_notion_write_that_got_no_answer_is_never_sent_again(self):
        for method, path in (('POST', 'pages'), ('PATCH', 'pages/x'), ('PATCH', 'blocks/x/children'), ('DELETE', 'blocks/x')):
            with self.subTest(method=method, path=path):
                notion_outage.reset_process()
                opener = server(SLOW, Answer({'ok': True}))
                with self.assertRaises(TimeoutError) as caught:
                    Tracker('t', 'db', opener=opener, sleep=lambda _: None)._request(method, path, {})
                self.assertEqual(len(opener.asked), 1)
                self.assertNotIsInstance(caught.exception, slow_read.NoAnswer, 'a lost write is a failure to look at, not "try later"')

    def test_while_notion_is_already_silent_the_next_read_does_not_wait_twice(self):
        opener = server(SLOW, SLOW, SLOW)
        tracker = Tracker('t', 'db', opener=opener, sleep=lambda _: None)
        for tries in (2, 3):
            with self.assertRaises(slow_read.NoAnswer):
                tracker._request('GET', 'pages/x')
            self.assertEqual(len(opener.asked), tries)

    def test_a_silence_after_the_last_busy_retry_is_an_error_never_an_empty_answer(self):
        busy = [urllib.error.HTTPError('https://n', 429, 'busy', {}, io.BytesIO(b'{}')) for _ in range(Tracker.RETRIES)]
        with self.assertRaises(slow_read.NoAnswer):
            Tracker('t', 'db', opener=server(*busy, SLOW), sleep=lambda _: None)._request('GET', 'pages/x')

    def check(self, error):
        """The tester's scenario: one whole check whose read raises `error` -> (exit code, what it printed, the code the app reads)."""
        out, noted = io.StringIO(), []
        with mock.patch.object(mail, 'reader', return_value=object()), mock.patch.object(mail, 'open_stores', return_value=mock.MagicMock()), \
                mock.patch.object(mail, 'run', side_effect=error), mock.patch.object(run_result, 'note_mail', side_effect=noted.append), \
                contextlib.redirect_stdout(out):
            code = mail.main(['--dry-run'])
        return code, out.getvalue(), noted

    def test_the_check_ends_normally_and_says_who_did_not_answer(self):
        for who, cause in (('Gmail', 'silent-gmail'), ('Notion', 'silent-notion'), ('Google', 'silent-google')):
            with self.subTest(who=who):
                code, said, noted = self.check(slow_read.NoAnswer(who))
                self.assertEqual((code, noted), (0, [cause]))
                self.assertRegex(said, rf'(?m)^Mail check skipped: {who} did not answer; it tries again at the next check$')
                self.assertEqual(mail_failure.failure_warning(slow_read.NoAnswer(who)), f'not checked: {who} did not answer; it runs again later')

    def test_any_other_timeout_is_still_a_failed_run(self):
        with self.assertRaises(TimeoutError):
            self.check(TimeoutError('the AI took too long'))


if __name__ == '__main__':
    unittest.main()

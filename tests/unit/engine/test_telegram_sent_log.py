"""The engine's Telegram messages land in the app's telegram-sent.log (src/telegram.py log_sent; format: desktop/lib/sent-log.js)."""
import io
import json
import os
import tempfile
import unittest
from unittest import mock

from src import telegram


class _Answer(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


class SentLogTest(unittest.TestCase):
    def setUp(self):
        self.file = os.path.join(tempfile.mkdtemp(), 'telegram-sent.log')
        patcher = mock.patch.dict(os.environ, {'JOBADABRA_SENT_LOG': self.file})
        patcher.start()
        self.addCleanup(patcher.stop)
        for name in ('queue', 'wants_telegram'):
            stub = mock.patch.object(telegram.notify, name, return_value=True)
            stub.start()
            self.addCleanup(stub.stop)

    def fields(self):
        with open(self.file, encoding='utf-8') as handle:
            return [line.rstrip('\n').split('\t') for line in handle]

    def test_a_sent_message_is_one_line_with_its_text(self):
        answer = _Answer(json.dumps({'ok': True, 'result': {}}).encode())
        with mock.patch.object(telegram.urllib.request, 'urlopen', return_value=answer):
            telegram.send('<b>Your focus</b>\nCall the recruiter', 'token', 42)
        [line] = self.fields()
        self.assertEqual(line[1:], ['engine', 'sendMessage', 'ok', 'Your focus ⏎ Call the recruiter'])

    def test_no_network_is_logged_as_failed_and_still_raised(self):
        with mock.patch.object(telegram.urllib.request, 'urlopen', side_effect=OSError('nodename nor servname provided')):
            with self.assertRaises(OSError):
                telegram.send('hello', 'token', 42)
        self.assertEqual(self.fields()[0][3], 'failed: OSError')

    def test_a_refusal_keeps_telegrams_reason(self):
        body = io.BytesIO(json.dumps({'ok': False, 'description': 'Forbidden: bot was blocked by the user'}).encode())
        refusal = telegram.urllib.error.HTTPError('https://api.telegram.org', 403, 'Forbidden', {}, body)
        with mock.patch.object(telegram.urllib.request, 'urlopen', side_effect=refusal):
            with self.assertRaises(telegram.urllib.error.HTTPError):
                telegram.send('hello', 'token', 42)
        self.assertEqual(self.fields()[0][3], 'failed: Forbidden: bot was blocked by the user')

    def test_nothing_is_written_without_the_apps_path(self):
        os.environ.pop('JOBADABRA_SENT_LOG')
        telegram.log_sent('hello', 'ok')
        self.assertFalse(os.path.exists(self.file))


if __name__ == '__main__':
    unittest.main()

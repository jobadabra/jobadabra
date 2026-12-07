"""Interviews commands on a computer with no connection: one plain JSON answer marked offline, never a Python traceback.
Why (owner, 3 Dec 2026, a screenshot of Interviews): "urllib.error.URLError: <urlopen error [Errno 8] nodename nor servname provided,
or not known>" was the page's message, because src/ai/interviews.py main caught only ValueError and the app showed the traceback's last line.
"""
import contextlib
import io
import json
import socket
import unittest
import urllib.error
from unittest import mock

from src.ai import interviews

DNS_FAILED = urllib.error.URLError(socket.gaierror(8, 'nodename nor servname provided, or not known'))


def run(argv, raising):
    out = io.StringIO()
    with mock.patch.object(interviews, 'open_for_commands', return_value=(object(), None)), \
            mock.patch.object(interviews, 'listing', side_effect=raising), contextlib.redirect_stdout(out):
        code = interviews.main(argv)
    return code, json.loads(out.getvalue().strip().splitlines()[-1])


class OfflineTests(unittest.TestCase):
    def test_a_list_with_no_connection_answers_offline_in_one_json_line(self):
        code, answer = run(['list'], DNS_FAILED)
        self.assertEqual(code, 1)
        self.assertEqual((answer['ok'], answer['offline']), (False, True))
        self.assertNotIn('URLError', answer['error'])
        self.assertNotIn('Errno', answer['error'])

    def test_the_calendar_read_answers_offline_too(self):
        code, answer = run(['calendar'], DNS_FAILED)
        self.assertEqual((code, answer['offline']), (1, True))

    def test_any_other_error_is_still_raised_not_called_offline(self):
        with self.assertRaises(KeyError):
            run(['list'], KeyError('id'))


if __name__ == '__main__':
    unittest.main()

"""What a finished employer check says (src/scout.py tell), each way it can end. Why (14 Dec 2026, Sentry JOB-PILOTTO-APP-5M): the branch that sends to Telegram
used `disabled`, a name only another function imported, so every check with something to send ended in a NameError and sent nothing."""
import contextlib
import io
import unittest
from types import SimpleNamespace
from unittest import mock

from src import scout


class TellTests(unittest.TestCase):
    def told(self, send, worth, off=False):
        with mock.patch.dict('os.environ', {'JOBADABRA_DISABLE': 'telegram' if off else ''}), mock.patch.object(scout.telegram, 'deliver') as sent, \
                mock.patch.object(scout.telegram, 'credentials', return_value=('token', 'chat')), mock.patch.object(scout.telegram, 'to_app') as shown, \
                contextlib.redirect_stdout(io.StringIO()):
            scout.tell(SimpleNamespace(in_search=False, send=send), 'Two new employers', worth, [])
        return [call.args for call in sent.call_args_list], [call.args for call in shown.call_args_list]

    def test_a_check_worth_telling_is_sent_to_telegram(self):
        self.assertEqual(self.told(send=True, worth=True), ([('Two new employers', 'token', 'chat')], []))

    def test_with_telegram_off_or_nothing_to_tell_the_app_shows_it(self):
        for case in ({'send': True, 'worth': True, 'off': True}, {'send': True, 'worth': False}, {'send': False, 'worth': True}):
            with self.subTest(case):
                self.assertEqual(self.told(**case), ([], [('Two new employers',)]))


if __name__ == '__main__':
    unittest.main()

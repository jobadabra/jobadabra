"""A Gmail check whose AI answers cannot be used ends as "not checked: the AI's answers could not be used", never as a crashed run, and marks no email seen
(Sentry JOBADABRA-APP-6H, 16 Dec 2026: "run_failed · src.ai.mail: Traceback", a CLI that "gave no valid JSON answer for this step (twice)")."""
import contextlib
import io
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src import run_result
from src.ai import mail, mail_failure
from src.ai.providers.cli_base import CliUnusable

# The recorded shape of APP-6H's last line (providers/cli_base.py complete), with the step's names left out.
UNUSABLE = CliUnusable('Antigravity gave no valid JSON answer for this step (twice): $.kind')


class UnusableAnswerTest(unittest.TestCase):
    def check(self, error):
        """One whole check whose run raises `error` -> (exit code, what it printed, the code the app reads)."""
        out, noted = io.StringIO(), []
        with mock.patch.object(mail, 'reader', return_value=object()), mock.patch.object(mail, 'open_stores', return_value=mock.MagicMock()), \
                mock.patch.object(mail, 'run', side_effect=error), mock.patch.object(run_result, 'note_mail', side_effect=noted.append), \
                contextlib.redirect_stdout(out):
            code = mail.main(['--dry-run'])
        return code, out.getvalue(), noted

    def test_the_check_ends_normally_and_says_why(self):
        code, said, noted = self.check(UNUSABLE)
        self.assertEqual((code, noted), (0, ['unusable']))
        self.assertRegex(said, r"(?m)^Mail check skipped: the AI's answers could not be used; the emails stay unread and the next check reads them$")
        self.assertNotIn('Traceback', said)
        self.assertEqual(mail_failure.failure_warning(UNUSABLE), "not checked: the AI's answers could not be used; it runs again later")

    def test_no_email_is_marked_seen(self):
        # The state file is written only after both passes; an unusable answer in the mail pass leaves it as it was, so the next check reads them again.
        with tempfile.TemporaryDirectory() as folder:
            state = Path(folder) / 'mail-state.json'
            stores = mock.MagicMock()
            with mock.patch.object(mail, 'mail_pass', side_effect=UNUSABLE), mock.patch.object(mail, 'applications', return_value=[]), \
                    mock.patch.object(mail, '_events_index', return_value={}), mock.patch.object(mail, '_allowed', return_value=True), \
                    contextlib.redirect_stdout(io.StringIO()):
                with self.assertRaises(CliUnusable):
                    mail.run(None, object(), client=object(), calendar=False, state_path=state, stores=stores)
            self.assertFalse(state.exists())

    def test_any_other_error_is_still_a_failed_run(self):
        with self.assertRaises(ValueError):
            self.check(ValueError('a bug of ours'))


if __name__ == '__main__':
    unittest.main()

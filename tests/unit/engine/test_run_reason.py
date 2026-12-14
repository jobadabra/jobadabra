"""Why a cloud search failed (src/run_reason.py): the line that ended it is found, masked and posted with the run's one result; the engine's own log still reaches the container's."""
import contextlib
import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src import hosted_run, run_reason

# What run_e7866acb (13 Dec 2026) printed last, in its order; the job words are made up.
CRASH = ['Titles: asking Claude about 2 job title(s)', 'Traceback (most recent call last):', '  File "/engine/src/sources/feeds.py", line 368, in record',
         '    db.execute("""INSERT INTO feed_jobs VALUES (?, ?, ?, ?, ?)', 'sqlite3.OperationalError: database is locked',
         'Warning: The AI could not judge 24 items this time; they wait for the next run']


class RunReason(unittest.TestCase):
    def test_the_exception_that_closed_the_crash_is_the_reason_not_the_warning_after_it(self):
        self.assertEqual(run_reason.reason_of(CRASH, 1), 'sqlite3.OperationalError: database is locked')

    def test_a_run_with_no_crash_gives_its_exit_code_and_never_an_ordinary_line(self):
        self.assertEqual(run_reason.reason_of(['New job: Night Nurse | Acme', 'page 2 not read (HTTPError)'], 3), 'exit 3, no error line')

    def test_private_words_are_masked(self):
        said = run_reason.masked('ValueError: "Night Nurse at Acme" a@example.com https://jobs.example/1 HR1.run_1.abc /Users/ann/x sk-ant-x1')
        self.assertTrue(said.startswith('ValueError: '), said)
        for word in ('Nurse', 'Acme', 'example', 'HR1', 'ann', 'sk-ant'):
            self.assertNotIn(word, said)
        self.assertLessEqual(len(run_reason.masked('X' * 900)), 200)

    def test_the_engines_output_is_passed_on_as_it_comes_and_its_crash_is_the_reason(self):
        log = io.StringIO()
        with contextlib.redirect_stdout(log):
            code, reason = run_reason.watched([sys.executable, '-c', 'print("step one"); raise ValueError("told")'], None, 60)
        self.assertEqual((code, reason), (1, 'ValueError: told'))
        self.assertIn('step one\n', log.getvalue())
        self.assertIn('Traceback', log.getvalue())

    def test_a_run_past_its_time_is_stopped_and_says_so(self):
        with contextlib.redirect_stdout(io.StringIO()):
            code, reason = run_reason.watched([sys.executable, '-c', 'import time; time.sleep(600)'], None, 0.01)
        self.assertNotEqual(code, 0)
        self.assertIn('stopped after', reason)


class PostedReason(unittest.TestCase):
    def posted(self, **patches):
        """The result body a run posts, with the site's calls and the store reads stood in for."""
        calls = []
        stand = {'pull_state': mock.Mock(), 'pull_config': mock.Mock(return_value=True), 'read_matches': mock.Mock(return_value=[]), 'push_state': mock.Mock(), 'read_postings': mock.Mock(return_value={}),
                 '_call': lambda *args: calls.append(args), **patches}
        with mock.patch.multiple(hosted_run, **stand):
            body = hosted_run.run('https://s.test', 'HR1.r.t', Path(tempfile.mkdtemp()))
        self.assertEqual(len(calls), 1)
        return body

    def test_a_failed_search_posts_its_reason_and_a_good_one_posts_none(self):
        with mock.patch.object(run_reason, 'watched', return_value=(1, 'sqlite3.OperationalError: database is locked')):
            self.assertEqual(self.posted(), {'status': 'failed', 'matches': [], 'error': 'sqlite3.OperationalError: database is locked'})
        with mock.patch.object(run_reason, 'watched', return_value=(0, '')):
            self.assertEqual(self.posted(), {'status': 'ok', 'matches': []})

    def test_a_profile_that_cannot_be_read_ends_the_run_with_its_reason(self):
        calls = []
        with mock.patch.multiple(hosted_run, pull_state=mock.Mock(side_effect=ValueError('not a tar')), _call=lambda *args: calls.append(args)), self.assertRaises(ValueError):
            hosted_run.run('https://s.test', 'HR1.r.t', Path(tempfile.mkdtemp()))
        self.assertEqual(json.loads(calls[0][3]), {'status': 'failed', 'matches': [], 'error': 'ValueError: not a tar'})

    def test_no_pushed_search_and_a_failed_store_read_say_so(self):
        self.assertIn('no search settings', self.posted(pull_config=mock.Mock(return_value=False))['error'])
        crash = subprocess.CalledProcessError(1, ['python', '-c', 'a long program'], stderr='\n'.join(CRASH[1:5]))
        self.assertEqual(self.posted(read_matches=mock.Mock(side_effect=crash))['error'], 'sqlite3.OperationalError: database is locked')


if __name__ == '__main__':
    unittest.main()

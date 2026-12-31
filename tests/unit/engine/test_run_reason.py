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
from src.daily_helpers import NO_PROFILE, none_scored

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
        self.assertTrue(run_reason.late(reason))

    def test_a_stopped_run_names_the_last_stage_it_reached_and_nothing_else_it_printed(self):
        # Why (23 Dec 2026, A228): the 22 Dec run was killed at its limit and its reason named no step, so the cause had to be read from other logs.
        said = 'print("Timing: +3 s search started (load 1.0 on 4 cores)"); print("Timing: +210 s reading done, scoring what is left"); print("New job: Nurse | Acme"); import time; time.sleep(600)'
        with contextlib.redirect_stdout(io.StringIO()):
            _, reason = run_reason.watched([sys.executable, '-u', '-c', said], None, 2)
        self.assertTrue(reason.endswith('; last stage: reading done, scoring what is left at 210 s'), reason)
        self.assertNotIn('Acme', reason)

    def test_a_search_that_ended_well_but_scored_nothing_says_why(self):
        for said in (NO_PROFILE, none_scored(3, {})[0], 'scoring skipped: ValueError'):
            with contextlib.redirect_stdout(io.StringIO()):
                done = run_reason.watched([sys.executable, '-c', f'print("Warning: " + {said!r}); print("x\\n" * 900)'], None, 60)   # said long before the end
            self.assertEqual(done, (0, said))

    def test_a_search_with_nothing_to_score_gives_no_reason(self):
        with contextlib.redirect_stdout(io.StringIO()):
            done = run_reason.watched([sys.executable, '-c', 'print("0 job(s) to score"); print("Warning: 2 job(s) not scored, they wait")'], None, 60)
        self.assertEqual(done, (0, ''))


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

    def test_a_search_that_added_jobs_and_scored_none_is_failed_and_keeps_what_it_found(self):
        kept = mock.Mock()
        with mock.patch.object(run_reason, 'watched', return_value=(0, '3 job(s) waiting, none scored this run')):
            self.assertEqual(self.posted(push_state=kept), {'status': 'failed', 'matches': [], 'error': '3 job(s) waiting, none scored this run'})
        kept.assert_called_once()   # the jobs it added are there for the next search to score

    def test_a_search_with_matches_to_give_stays_ok(self):
        new = {'url': 'https://a/2', 'title': 'New', 'fit': 7}
        with mock.patch.object(run_reason, 'watched', return_value=(0, '3 job(s) waiting, none scored this run')):
            body = self.posted(read_matches=mock.Mock(side_effect=[[], [new]]))
        self.assertEqual((body['status'], len(body['matches']), 'error' in body), ('ok', 1, False))

    def test_a_run_stopped_at_its_limit_still_hands_over_the_jobs_it_saved(self):
        new, kept = {'url': 'https://a/2', 'title': 'New', 'fit': 7}, mock.Mock()
        with mock.patch.object(run_reason, 'watched', return_value=(-9, 'stopped after 13 min, its time limit; last stage: matches saved at 700 s')):
            body = self.posted(read_matches=mock.Mock(side_effect=[[], [new]]), push_state=kept)
        self.assertEqual((body['status'], len(body['matches']), body['error'].startswith('stopped after')), ('failed', 1, True))
        kept.assert_called_once()   # the next search does not read them again

    def test_a_stopped_run_hands_over_at_once_without_the_gmail_pass(self):
        # Why (Claude review on #5262): the pass may take 5 min, and the runner gives up 1 min after the search was stopped. The next run reads the mail.
        mail = mock.Mock()
        with mock.patch.object(run_reason, 'watched', return_value=(-9, 'stopped after 13 min, its time limit')):
            self.posted(read_mail=mail)
        mail.assert_not_called()
        with mock.patch.object(run_reason, 'watched', return_value=(0, '')):
            self.posted(read_mail=mail)
        mail.assert_called_once()

    def test_the_search_is_stopped_before_the_runner_gives_up_on_it(self):
        watched = mock.Mock(return_value=(0, ''))
        with mock.patch.object(run_reason, 'watched', watched):
            self.posted()
        limit = watched.call_args.args[2]
        self.assertTrue(60 <= limit <= 13 * 60, limit)   # the runner Worker waits 14 min from before this process got the run

    def ran_with(self, profile):
        """A run whose person's Profile is this text. -> (what was posted, the search's stand-in)."""
        calls, search = [], mock.Mock(return_value=1)
        given = {'/state': b'', '/config': json.dumps({'search': {'role_keywords': ['nurse']}, 'profile': profile}).encode()}
        def site(url, token, method='GET', data=None):
            if method == 'GET':
                return given['/' + url.rsplit('/', 1)[1]]
            calls.append((method, json.loads(data)))
        with mock.patch.multiple(hosted_run, pull_state=mock.Mock(), _call=site, read_matches=mock.Mock(return_value=[]), read_mail=mock.Mock()):
            hosted_run.run('https://s.test', 'HR1.r.t', Path(tempfile.mkdtemp()), search=search)
        return calls, search

    def test_a_profile_that_cannot_be_scored_fails_before_the_search_starts(self):
        # The app leaves sensitive lines out of what it sends (desktop/lib/profile-screen.js): all of them can be, or all but the headings.
        for profile in (' ', '# Alex\n\n## Memberships\n', '# Alex\n## Health\n- \n'):
            with self.subTest(profile=profile):
                calls, search = self.ran_with(profile)
                self.assertEqual(calls, [('POST', {'status': 'failed', 'matches': [], 'error': 'no profile was sent for this person, so no job could be scored'})])
                search.assert_not_called()

    def test_a_shortened_profile_is_still_searched_with(self):
        self.ran_with('# Alex\n## Memberships\n- Hiking club\n')[1].assert_called_once()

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

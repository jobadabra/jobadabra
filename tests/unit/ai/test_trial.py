"""Always on and the free trial (src/trial.py): after the wall a run starts no new work and says so; Pro continues; tracking modes go on; the AI goes through the install's lane."""
import io
import json
import os
import sys
import unittest
from types import SimpleNamespace
from unittest import mock

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..')))

from src import daily, trial  # noqa: E402
from src.ai import kit  # noqa: E402
from src.ai.providers import anthropic_api  # noqa: E402

ENV = {'JOBADABRA_TRIAL_KEY': 'JPF1.install-0001.tok', 'JOBADABRA_FIRST_RUN': '2026-08-01T00:00:00Z', 'GITHUB_ACTIONS': ''}   # this computer, also when CI runs the test


def site(body, asked=None):
    def urlopen(request, timeout=0):
        if asked is not None:
            asked.append((request.full_url, dict(request.header_items())))
        if isinstance(body, Exception):
            raise body
        return io.BytesIO(json.dumps(body).encode())
    return urlopen


class TrialTests(unittest.TestCase):
    def test_applications_counted_from_applied_on(self):
        stages = {'a': 'Applied', 'b': 'Screening', 'c': 'Rejected', 'd': 'Saved', 'e': 'Kit ready', 'f': 'Dismissed'}
        self.assertEqual(trial.applied_count(stages), 3)

    def test_asks_the_website_with_the_install_key_and_the_count(self):
        asked = []
        trial.status(20, urlopen=site({'ok': True, 'ended': True}, asked), env=ENV)
        url, headers = asked[0]
        self.assertIn('/api/trial/status?applied=20&first=2026-08-01T00%3A00%3A00Z', url)
        self.assertEqual(headers['X-api-key'], ENV['JOBADABRA_TRIAL_KEY'])

    def test_new_work_modes_pause_after_the_wall_and_tracking_modes_do_not(self):
        over = site({'ok': True, 'ended': True, 'pro': False})
        for mode in ('scheduled', 'run', 'today', 'kits', 'prepare'):
            self.assertTrue(trial.paused(mode, {}, urlopen=over, env=ENV), mode)
        for mode in ('apply', 'add', 'more', 'interview', 'insight', 'weekly', 'import'):
            self.assertIsNone(trial.paused(mode, {}, urlopen=over, env=ENV), mode)

    def test_pro_inside_the_trial_no_key_or_a_site_outage_never_pause(self):
        self.assertIsNone(trial.paused('scheduled', {}, urlopen=site({'ok': True, 'ended': False, 'pro': True}), env=ENV))
        self.assertIsNone(trial.paused('scheduled', {}, urlopen=site({'ok': True, 'ended': True}), env={}))           # no install key: not asked
        self.assertIsNone(trial.paused('scheduled', {}, urlopen=site(OSError('down')), env=ENV))                      # site down: runs on
        self.assertIsNone(trial.paused('scheduled', {}, urlopen=site({'ok': False, 'error': 'unauthorized'}), env=ENV))

    def test_the_license_key_is_sent_so_a_founder_key_lifts_the_wall(self):
        asked = []
        trial.status(0, urlopen=site({'ok': True}, asked), env={**ENV, 'JOBADABRA_LICENSE_KEY': 'JP1.a.b'})
        self.assertEqual(asked[0][1]['X-jp-license'], 'JP1.a.b')


class DailyRunTests(unittest.TestCase):
    def run_main(self, argv, answer):
        with mock.patch.dict(os.environ, ENV), mock.patch.object(sys, 'argv', ['daily', *argv]), \
                mock.patch.object(daily, 'open_run', return_value=object()), \
                mock.patch('src.daily_helpers.url_stages', return_value={}), \
                mock.patch.object(trial, 'status', return_value=answer), \
                mock.patch.object(daily, 'search') as search, mock.patch.object(daily, 'kits_mode') as kits, \
                mock.patch.object(daily, 'apply_mode') as apply, mock.patch.object(daily.run_log, 'auto_begin'), \
                mock.patch.object(daily, 'apply_switches'), mock.patch('src.telegram.send') as send, \
                mock.patch('src.telegram.credentials', return_value=('t', 'c')), mock.patch('builtins.print') as shown:
            daily.main()
        return search, kits, apply, send, shown

    def test_after_the_wall_a_scheduled_run_searches_nothing_and_sends_the_line(self):
        search, kits, _apply, send, _ = self.run_main(['--mode', 'scheduled', '--send'], {'ok': True, 'ended': True, 'notify': True})
        search.assert_not_called()
        self.assertEqual(send.call_args.args, ('Free trial over: this search did not run on this computer. Get Pro to continue.', 't', 'c'))
        _s, _k, _a, send, _ = self.run_main(['--mode', 'scheduled', '--send'], {'ok': True, 'ended': True, 'notify': False})
        send.assert_not_called()   # the website already had it today

    def test_after_the_wall_kits_pause_but_marking_applied_goes_on(self):
        _s, kits, apply, send, _ = self.run_main(['--mode', 'kits'], {'ok': True, 'ended': True})
        kits.assert_not_called()
        send.assert_not_called()   # no --send: only the run's log says it
        _s, _k, apply, _send, _ = self.run_main(['--mode', 'apply', '--job', 'x'], {'ok': True, 'ended': True})
        apply.assert_called_once()

    def test_a_pro_install_continues(self):
        search, *_ = self.run_main(['--mode', 'scheduled'], {'ok': True, 'ended': False, 'pro': True})
        search.assert_called_once()


class _Rows:
    def __init__(self, rows=()):
        self.rows = list(rows)

    def list(self, *args, **kwargs):
        return self.rows

    def put(self, record):
        self.rows.append(record)
        return {**record, 'id': 'r1'}


class _Stores:
    def __init__(self):
        self.cron_runs = _Rows()
        self.applications = _Rows([{'url': 'https://jobs.test/1', 'title': 'SRE', 'company': 'Acme'}])
        self.matches = _Rows()

    def link_or_ref(self, table, row_id):
        return f'store:{table}/{row_id}'


class SkippedRunTests(unittest.TestCase):
    """23 Dec 2026: a skipped run ended with 0 and no row, so the app said "done" and "Application prepared". Words: the owner's, 23 Dec 2026."""

    def skip(self, mode, env=None, **args):
        stores, shown = _Stores(), []
        run = SimpleNamespace(mode=mode, send=False, log_run=True, propose=False, job=None, **args)
        with mock.patch.dict(os.environ, {**ENV, **(env or {})}), mock.patch.object(trial, 'status', return_value={'ended': True}), \
                mock.patch('src.daily_helpers.url_stages', return_value={}), mock.patch('builtins.print', side_effect=lambda *a, **k: shown.append(a[0])):
            paused = trial.pause_run(run, stores)
            code = trial.stopped_code()
        return paused, code, shown, stores.cron_runs.rows

    def check(self, mode, words, **args):
        paused, code, shown, rows = self.skip(mode, **args)
        self.assertTrue(paused)
        self.assertEqual(code, kit.JOB_STOPPED)   # never 0: the app reads 0 as done
        self.assertIn(f'⚠️ {words}', shown)
        self.assertEqual([(row['status'], row['summary'], row['result']) for row in rows], [('Not run', words, words)])
        self.assertIn('Cronjob run logged: store:cron_runs/r1', shown)

    def test_a_search(self):
        for mode in ('scheduled', 'run', 'today'):
            self.check(mode, 'Free trial over: this search did not run on this computer. Get Pro to continue.')

    def test_an_application_kit_names_its_job(self):
        stores = _Stores()
        self.assertEqual(trial.job_name('https://jobs.test/1', stores), 'SRE at Acme')
        self.assertEqual(trial.job_name('nope', stores), 'this job')
        run = SimpleNamespace(mode='prepare', send=False, log_run=True, propose=False, job='https://jobs.test/1')
        with mock.patch.dict(os.environ, ENV), mock.patch.object(trial, 'status', return_value={'ended': True}), \
                mock.patch('src.daily_helpers.url_stages', return_value={}), mock.patch('builtins.print'):
            self.assertTrue(trial.pause_run(run, stores))
        self.assertEqual(stores.cron_runs.rows[0]['summary'], 'Free trial over: the application for SRE at Acme was not prepared. Get Pro to continue.')

    def test_scoring_and_re_score(self):
        for mode in ('rescore', 'score'):
            self.check(mode, 'Free trial over: jobs were not scored on this computer. Get Pro to continue.')

    def test_more_employers(self):
        self.check('scout', 'Free trial over: no new employers were checked on this computer. Get Pro to continue.')

    def test_on_the_persons_own_github_the_words_say_so_and_the_job_stays_green(self):
        paused, code, shown, rows = self.skip('scheduled', env={'GITHUB_ACTIONS': 'true', 'GITHUB_RUN_ID': '7'})
        self.assertTrue(paused)
        self.assertEqual(code, 0)   # a red run would tell them it failed
        self.assertIn('⚠️ Free trial over: this search did not run on GitHub. Get Pro to continue.', shown)
        self.assertEqual(rows[0]['where'], 'github')


import importlib.util  # noqa: E402


@unittest.skipUnless(importlib.util.find_spec('anthropic'), 'the anthropic SDK is not installed here')
class AiLaneTests(unittest.TestCase):
    def test_the_sdk_follows_the_repo_variable_to_free_ai_and_stays_default_without_it(self):
        with mock.patch.dict(os.environ, {'ANTHROPIC_API_KEY': 'JPF1.i.t', 'JOBADABRA_AI_BASE_URL': 'https://www.jobadabra.top/api/ai'}):
            self.assertEqual(str(anthropic_api.sdk('score').base_url).rstrip('/'), 'https://www.jobadabra.top/api/ai')
        env = {k: v for k, v in os.environ.items() if k not in ('JOBADABRA_AI_BASE_URL', 'ANTHROPIC_BASE_URL')}
        with mock.patch.dict(os.environ, {**env, 'ANTHROPIC_API_KEY': 'k'}, clear=True):
            self.assertIn('api.anthropic.com', str(anthropic_api.sdk('score').base_url))


if __name__ == '__main__':
    unittest.main()

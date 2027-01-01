"""A new-employer check that takes long says which step held it, without naming the employer. No network: a fake clock."""
import io
import unittest
from contextlib import redirect_stdout
from unittest import mock

from src import scout, scout_run, scout_slow_checks

JOB = [{'id': '1', 'title': 'Engineer', 'location': 'Zurich', 'url': 'u', 'date_posted': '2099-01-01', 'description': '', 'remote': False, 'salary': ''}]


class SlowChecksTest(unittest.TestCase):
    def setUp(self):
        self.now = 0.0
        patch = mock.patch.object(scout_slow_checks, 'clock', lambda: self.now)
        patch.start()
        self.addCleanup(patch.stop)
        scout_slow_checks.reset()
        self.addCleanup(scout_slow_checks.reset)

    def takes(self, seconds, result=None):
        def call(*args, **kwargs):
            self.now += seconds
            return result
        return call

    def run_it(self, body):
        out = io.StringIO()
        with redirect_stdout(out):
            body()
        return out.getvalue().splitlines()

    def test_a_check_of_the_scout_over_a_minute_names_its_steps_and_no_employer(self):
        check, _, _ = scout_run.make_checks(scout, lambda: 1, self.takes(90, JOB), set(), None, None)
        candidate = {'name': 'Fictional Widgets', 'key': 'fictionalwidgets', 'ats': 'lever', 'slug': 'fictional', 'tier': 'Standard', 'status': 'pending'}
        lines = self.run_it(lambda: check(candidate))
        slow = [line for line in lines if 'new-employer check' in line]
        self.assertEqual(slow, ['Scout: a new-employer check took 90 s: probe lever 90 s'])

    def test_a_quick_check_says_nothing(self):
        def body():
            with scout_slow_checks.check():
                scout_slow_checks.step('careers page', self.takes(59))('x')
        self.assertEqual(self.run_it(body), [])

    def test_a_check_still_running_at_the_end_says_the_step_it_is_in_and_only_once(self):
        def body():
            with scout_slow_checks.check():
                scout_slow_checks.step(lambda system: f'probe {system}', self.takes(5))('lever')

                def hangs(url):
                    self.now += 300
                    scout_slow_checks.report_open()
                scout_slow_checks.step('careers page', hangs)('https://fictional.example')
        self.assertEqual(self.run_it(body), ['Scout: a new-employer check is still running after 305 s, in careers page for 300 s; before: probe lever 5 s'])

    def test_a_missing_step_stays_missing(self):
        self.assertIsNone(scout_slow_checks.step('web search', None))


if __name__ == '__main__':
    unittest.main()

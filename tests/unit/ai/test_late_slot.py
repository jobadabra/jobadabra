"""A job whose AI call waited for a slot past the search's time is left for the next search, never counted as a failed call (Sentry JOBADABRA-APP-6J).
The error comes from the real engine path (providers/cli_base.py): the clock ends while the call waits."""
import contextlib
import io
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))

from src import daily_helpers, time_budget
from src.daily_helpers import to_score
from src.ai import enrich, score
from src.ai.providers import cli_base
from src import store as job_store


class _EndsTheClock:
    """A slot that comes free only after the run's time is over."""
    def __enter__(self):
        time_budget.start(180, now=time.monotonic() - 180 + time_budget.tail())   # over from this moment, not before the call was asked

    def __exit__(self, *exc):
        time_budget.start(180)
        return False


class _Engine(cli_base.CliAdapter):
    tool = 'Antigravity'
    _slots = _EndsTheClock()


class _Client:
    def __init__(self):
        self.messages = self

    def create(self, **params):
        _Engine(binary='agy').call(['agy'], 'prompt', '.')


class LateForASlot(unittest.TestCase):
    def tearDown(self):
        time_budget.start(0)

    def run_step(self, step):
        with tempfile.TemporaryDirectory() as tmp, mock.patch('src.paths.DATA', Path(tmp)), job_store.connect(Path(tmp) / 'jobs.sqlite') as db:
            job_store.import_watch_report(db, {'jobs': [{'company': 'Example', 'id': str(i), 'title': f'SRE {i}', 'location': 'Zurich',
                                                         'url': f'https://x.test/{i}', 'description': 'Kubernetes and Terraform.'} for i in range(3)]})
            time_budget.start(180)
            out, stats = io.StringIO(), {}
            with contextlib.redirect_stdout(out):
                step(db, stats)
            return out.getvalue(), stats

    def check(self, out, stats):
        self.assertNotIn('Skipped job', out)
        self.assertNotIn('Warning', out)
        self.assertEqual((stats['failed'], stats['late']), (0, 3))
        self.assertIn('3 job(s) left for the next one', out)
        self.assertEqual(daily_helpers.left_out(stats, 'read by AI'), [])

    def test_reading_the_jobs(self):
        self.check(*self.run_step(lambda db, stats: enrich.run(db, 'claude-haiku-4-5', 50, client=_Client(), workers=3, stats=stats)))

    def test_scoring_the_jobs(self):
        profile = 'Senior site reliability engineer. Kubernetes, Terraform, Python, on-call and incident work for ten years in Zurich.'
        with mock.patch.object(score, 'unfilled', lambda _: False):
            self.check(*self.run_step(lambda db, stats: score.run(db, to_score(db, frozenset()), profile, 'claude-haiku-4-5', 50, client=_Client(), workers=3, stats=stats)))


if __name__ == '__main__':
    unittest.main()

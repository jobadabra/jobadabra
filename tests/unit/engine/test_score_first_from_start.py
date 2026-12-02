"""A timed search that scores plans for scoring's real stop from its first second (26 Oct 2026, a proof on a copy of the owner's data:
score_first was switched on only when scoring began, so the title floor ran to 120 s and scoring had 3 s left: 3 jobs scored)."""
import tempfile
import time
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from src import daily_helpers, time_budget

SEARCH = Path(__file__).resolve().parents[3] / 'src' / 'daily_search.py'


class ScoreFirstFromTheStart(unittest.TestCase):
    def setUp(self):
        self.addCleanup(time_budget.start, 0)
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        patch = mock.patch('src.paths.DATA', Path(folder.name))   # its paces: the default ones, not a stray step_pace.json
        patch.start()
        self.addCleanup(patch.stop)

    def plan(self, score_max=60, profile=lambda: 'SRE in Zurich', budget=180):
        time_budget.start(budget)
        with mock.patch.object(daily_helpers, 'profile_source', return_value=profile):
            return daily_helpers.scoring_plan(SimpleNamespace(score_max=score_max), stores=None)

    def test_a_timed_search_with_a_profile_scores_first_from_the_start(self):
        self.assertIsNotNone(self.plan())
        self.assertTrue(time_budget.SCORE_FIRST)
        time_budget.start(180, now=time.monotonic() - 125)
        time_budget.score_first()
        from src import run_counts
        run_counts.reset()   # Why (#2218): an earlier test in the shard that scored https://x.test/1 left it scored, so nothing "waited"
        self.addCleanup(run_counts.reset)
        run_counts.matched([{'url': f'https://x.test/{n}'} for n in range(20)])   # jobs that need the time: the floor's titles wait (with room, one batch: test_first_press_order.py)
        self.assertEqual(time_budget.local_titles(10), 0, "past 120 s the title floor leaves scoring what it needs (stop 165 s, SCORING 45 s; the facts' 25 s went in ts, 10 Nov 2026)")

    def test_nothing_to_score_plans_no_score_first(self):
        for kwargs in ({'score_max': 0}, {'profile': None}, {'budget': 0}):
            with self.subTest(kwargs):
                self.plan(**kwargs)
                self.assertFalse(time_budget.SCORE_FIRST)

    def test_the_search_plans_before_it_reads_any_site(self):
        text = SEARCH.read_text()
        self.assertLess(text.index('scoring_plan(args, stores, run)'), text.index('start_boards_first(listed='))   # the boards' lane, the first read (lanes 4a)
        self.assertNotIn('time_budget.score_first()', text, 'decided once, at the start (daily_helpers.scoring_plan)')


if __name__ == '__main__':
    unittest.main()

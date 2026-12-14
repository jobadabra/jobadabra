"""Title sorting ends early enough for the search to list what it sorted (run 49170847465, p10, 14 Dec 2026: sorted until 170 s, stopped at 175 s, nothing listed)."""
import contextlib
import unittest
from types import SimpleNamespace
from unittest import mock

from src import time_budget
from src.ai import title_triage
from src.press import clock


class ListingTime(unittest.TestCase):
    def may_start_at(self, second, forced=0, last_pass=False):
        now = [1000.0]
        with mock.patch.object(clock, 'time', SimpleNamespace(monotonic=lambda: now[0], time=lambda: 0.0)), \
                mock.patch.object(time_budget, 'scored_beside', lambda: True):   # a scorer runs beside the search, as in the app
            time_budget.start(180)
            self.addCleanup(time_budget.start, 0)
            now[0] += second
            with time_budget.to_the_end() if last_pass else contextlib.nullcontext():
                return title_triage._may_start(['nurse'], {'nurse'}, forced)

    def test_a_title_call_starts_before_the_listing_time_and_none_starts_in_it(self):
        self.assertTrue(self.may_start_at(155))
        for forced in (0, 1):   # the floor of your own places' titles (local_titles) does not pass it either
            self.assertFalse(self.may_start_at(180 - 15 - 8 + 1, forced), f'forced={forced}')

    def test_the_last_judging_pass_keeps_its_own_end(self):
        self.assertTrue(self.may_start_at(160, last_pass=True), 'it lists its own jobs as they are judged')


if __name__ == '__main__':
    unittest.main()

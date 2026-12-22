"""Guard: data — without it a slow search cannot be told from a slow computer: the stage lines and the load vanish unnoticed."""
import io
import unittest
from contextlib import redirect_stdout
from unittest import mock

from src.press import stage_times


class StageTimes(unittest.TestCase):
    def said(self, *calls):
        out = io.StringIO()
        with redirect_stdout(out):
            for call in calls:
                call()
        return out.getvalue().splitlines()

    def setUp(self):
        began = mock.patch.object(stage_times, '_began', [None])
        began.start()
        self.addCleanup(began.stop)

    def test_a_stage_says_its_seconds_and_the_load_only_where_asked(self):
        with mock.patch.object(stage_times.time, 'monotonic', side_effect=[100.0, 100.0, 133.4, 160.0]), mock.patch.object(stage_times, 'load', return_value='9.0 on 8 cores'):
            lines = self.said(stage_times.start, lambda: stage_times.mark('setup read'), lambda: stage_times.mark('stopped', with_load=True))
        self.assertEqual(lines, ['Timing: +0 s search started (load 9.0 on 8 cores)', 'Timing: +33 s setup read', 'Timing: +60 s stopped (load 9.0 on 8 cores)'])

    def test_outside_a_search_nothing_is_said(self):
        self.assertEqual(self.said(lambda: stage_times.mark('stopped', with_load=True)), [])

    def test_a_system_without_a_load_figure_says_so(self):
        with mock.patch.object(stage_times.os, 'getloadavg', side_effect=OSError, create=True):
            self.assertEqual(stage_times.load(), 'not measured')


if __name__ == '__main__':
    unittest.main()

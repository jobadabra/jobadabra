"""Telegram repeats only what changed: the Focus card once a day per content (src/focus.py), no employer-finder card for a run that checked nothing (src/scout.py).
Why (owner, 2 Dec 2026): two weeks of the same "Your focus" up to 4 times a day, and a daily "0 checked · 0 new"."""
import tempfile
import unittest
from datetime import datetime
from pathlib import Path
from unittest import mock

from src import focus, scout


class FocusOncePerContent(unittest.TestCase):
    def setUp(self):
        folder = Path(tempfile.mkdtemp())
        patcher = mock.patch.object(focus, '_last_sent_file', return_value=folder / 'focus-last-sent.json')
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_the_same_card_goes_once_a_day(self):
        morning, noon, tomorrow = datetime(2026, 11, 21, 8), datetime(2026, 11, 21, 12), datetime(2026, 11, 22, 8)
        self.assertFalse(focus.already_sent_today('🧭 Your focus · 2 wait', morning))
        focus.remember_sent('🧭 Your focus · 2 wait', morning)
        self.assertTrue(focus.already_sent_today('🧭 Your focus · 2 wait', noon))
        self.assertFalse(focus.already_sent_today('🧭 Your focus · 3 wait', noon), 'a changed card goes at once')
        self.assertFalse(focus.already_sent_today('🧭 Your focus · 2 wait', tomorrow), 'the same card goes again the next day')

    def test_no_file_means_not_sent(self):
        self.assertFalse(focus.already_sent_today('anything'))


class ScoutSilentWhenIdle(unittest.TestCase):
    def test_a_run_that_checked_nothing_is_not_sent(self):
        self.assertFalse(scout.worth_sending({'checked': 0}, []))

    def test_a_run_that_checked_or_found_is_sent(self):
        self.assertTrue(scout.worth_sending({'checked': 5}, []))
        self.assertTrue(scout.worth_sending({'checked': 0}, [({'company': 'X'}, {'status': 'found'})]))


if __name__ == '__main__':
    unittest.main()

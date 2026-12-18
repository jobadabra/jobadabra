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

    def test_remind_retries_a_refused_card_and_never_repeats_a_delivered_one(self):
        state = {'today': {'applied': 0, 'target': 5}, 'items': [{'kind': 'reply', 'company': 'Acme', 'priority': 1}]}
        answers = [None, {'ok': True}]   # Telegram refuses the first send, takes the second
        with mock.patch.object(focus, 'load', return_value=state), mock.patch('src.stores.open_stores'), \
                mock.patch('src.features.disabled', return_value=False), \
                mock.patch.object(focus.telegram, 'credentials', return_value=('token', 42)), \
                mock.patch.object(focus.telegram, 'deliver', side_effect=lambda *_, **__: answers.pop(0) if answers else {'ok': True}) as deliver:
            for _ in range(3):
                focus.main(['remind', '--send'])
        self.assertEqual(deliver.call_count, 2, 'refused once, delivered once, then the same card is not sent again today')

    def test_no_file_means_not_sent(self):
        self.assertFalse(focus.already_sent_today('anything'))


class ScoutSilentWhenIdle(unittest.TestCase):
    def test_a_run_that_checked_nothing_is_not_sent(self):
        self.assertFalse(scout.worth_sending({'checked': 0}, []))

    def test_only_a_run_that_found_a_source_is_sent(self):
        # Owner, 19 Dec 2026 (via coordinator 27): nothing new, nothing sent; "64 checked · 0 new sources" came every day and told nothing.
        self.assertFalse(scout.worth_sending({'checked': 64}, [({'company': 'X'}, {'status': 'none'})]))
        self.assertTrue(scout.worth_sending({'checked': 0}, [({'company': 'X'}, {'status': 'found'})]))


if __name__ == '__main__':
    unittest.main()

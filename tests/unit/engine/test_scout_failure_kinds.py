"""The publish's last lines say how the feeds failed, also when no one error is common enough to call the reader broken (src/scout_index.py published_line)."""
import sqlite3
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from src.scout_index import health, published_line  # noqa: E402


class FailureKindTests(unittest.TestCase):
    def test_each_failing_system_names_its_two_commonest_errors(self):
        errors = ['HTTPError: HTTP Error 404: Not Found'] * 3 + ['TimeoutError: timed out'] * 2 + ['ValueError: odd page']
        line = published_line(100, [{'ats': 'oracle', 'error': e} for e in errors], [{'ats': 'oracle'}] * 100)
        self.assertIn('Scout: oracle did not answer, most often: 3x HTTPError: HTTP Error N: Not Found; 2x TimeoutError: timed out', line)
        self.assertNotIn('looks broken', line)   # 3 of 106: not a broken reader

    def test_each_failing_system_says_how_many_failed_before_and_how_many_are_past_carrying(self):
        db = sqlite3.connect(':memory:')
        feed = lambda slug: {'ats': 'oracle', 'slug': slug, 'error': 'TimeoutError: timed out'}
        health(db, [{'ats': 'oracle', 'slug': 'was-fine', 'jobs': 1}, {'ats': 'oracle', 'slug': 'long-gone', 'jobs': 1}], '2026-12-01')
        health(db, [{'ats': 'oracle', 'slug': 'was-fine', 'jobs': 1}], '2026-12-30')
        health(db, [], '2026-12-30', [feed('long-gone')])
        failed = [feed('was-fine'), feed('long-gone'), feed('new')]
        health(db, [], '2026-12-31', failed)
        self.assertIn('Scout: oracle failed 3: 1 also failed the time they were read before, 1 with no working read for over 7 days',
                      published_line(5, failed, []))


if __name__ == '__main__':
    unittest.main()

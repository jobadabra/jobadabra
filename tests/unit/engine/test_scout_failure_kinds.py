"""The publish's last lines say how the feeds failed, also when no one error is common enough to call the reader broken (src/scout_index.py published_line)."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from src.scout_index import published_line  # noqa: E402


class FailureKindTests(unittest.TestCase):
    def test_each_failing_system_names_its_two_commonest_errors(self):
        errors = ['HTTPError: HTTP Error 404: Not Found'] * 3 + ['TimeoutError: timed out'] * 2 + ['ValueError: odd page']
        line = published_line(100, [{'ats': 'oracle', 'error': e} for e in errors], [{'ats': 'oracle'}] * 100)
        self.assertIn('Scout: oracle did not answer, most often: 3x HTTPError: HTTP Error N: Not Found; 2x TimeoutError: timed out', line)
        self.assertNotIn('looks broken', line)   # 3 of 106: not a broken reader


if __name__ == '__main__':
    unittest.main()

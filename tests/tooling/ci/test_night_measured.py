"""Guard: release — without it a Find jobs night that measured nothing reads as a pass, or starts 18 jobs with no AI left (run 51496538939, 24 Dec 2026)."""
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'tools' / 'persona-search'))
import measured  # noqa: E402

LINES = {'week': {'scheduled': 100}, 'claude': 90}


def health(codex, claude):
    return {'limits': {'usedPercent': codex}, 'lines': {**LINES, 'claudeWeek': {'usedPercent': claude}}}


class NightMeasured(unittest.TestCase):
    def test_starts_unless_both_weeks_are_known_to_be_used_up(self):
        self.assertTrue(measured.none_left(health(100, 90), now=0))
        for one in (health(100, 89), health(99, 90), health(100, None), {}, {'limits': None}):
            self.assertFalse(measured.none_left(one, now=0), one)

    def test_a_night_where_nobody_gave_numbers_says_so(self):
        rows = [{'persona': n, 'seconds': None, 'kind': 'fault', 'found': 0} for n in range(1, 19)]
        self.assertEqual(measured.nothing_measured({'rows': rows}, list(range(1, 19))), 'Nothing measured: 0 of 18 people gave numbers. This night is not a pass.')
        rows[6] = {'persona': 7, 'seconds': 150, 'kind': '', 'found': 3}
        self.assertEqual(measured.nothing_measured({'rows': rows}, list(range(1, 19))), '')
        self.assertIn('0 of 1', measured.nothing_measured({'rows': rows}, [3]))

    def test_the_workflow_asks_both_questions(self):
        workflow = (ROOT / '.github' / 'workflows' / 'search-personas.yml').read_text(encoding='utf-8')
        self.assertIn('measured.py limits', workflow)
        self.assertIn('measured.py verdict result/verdict.json', workflow)


if __name__ == '__main__':
    unittest.main()

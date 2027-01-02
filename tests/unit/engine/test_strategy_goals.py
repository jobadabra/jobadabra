"""The Strategy page shows the setup goals from the Profile (owner, 7 Oct 2026: work mode, salary and languages were only in the setup review)."""
import unittest

from src.desktop import _goals
from src.desktop_strategy import _details, _section


class GoalsTests(unittest.TestCase):
    def test_table_rows_and_lines_as_the_profile_writes_them(self):
        profile = ('## Hard constraints\nConstraint | Value\n**Work mode** | On-site, hybrid or remote\nLanguages I can work in | French (working level), Romanian\n'
                   'Minimum seniority | Junior / entry level\n## Compensation\n- **Minimum acceptable:** CHF 48,000 a year (estimate)\n')
        self.assertEqual(_goals(profile), {'work_mode': 'On-site, hybrid or remote', 'languages': 'French (working level), Romanian',
                                           'seniority': 'Junior / entry level', 'minimum_salary': 'CHF 48,000 a year (estimate)'})

    def test_a_profile_without_them_has_none(self):
        self.assertEqual(_goals('## Strengths\n- Portraits\n'), {})
        self.assertEqual(_goals(''), {})


class MovedProfileTests(unittest.TestCase):
    """A Profile moved from Notion keeps a backslash before its special characters; Strategy reads the words (2 Jan 2027: three languages were dropped for "B2 \\[language\\]")."""

    MOVED = '\n'.join(['## 🗣️ Languages', r'- English: B2 \[language\]', r'- Languages I can work in (note): (working language) · No Dutch.',
                       '## 💶 Availability & compensation', r'- Notice period: 2 months \[duration\]', '## Search preferences', r'- Minimum seniority: senior \+ \[preferred\]',
                       '## Compensation', r'CHF 100000 \[gross\]'])

    def test_the_marks_are_read_as_marks(self):
        details = _details(self.MOVED)
        self.assertEqual(details['languages'][0], {'label': 'English', 'value': 'B2 [language]'})
        self.assertEqual(details['availability'], [{'label': 'Notice period', 'value': '2 months [duration]'}])

    def test_the_goals_and_the_compensation_line_show_no_backslash(self):
        self.assertEqual(_goals(self.MOVED)['seniority'], 'senior + [preferred]')
        self.assertEqual(_section(self.MOVED, 'Compensation'), 'CHF 100000 [gross]')


if __name__ == '__main__':
    unittest.main()

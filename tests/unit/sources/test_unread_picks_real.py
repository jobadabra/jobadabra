"""A site offered to the person is a real employer's (src/ai/employer_names.py): a job board's test ad taken as an employer is never offered.
Why (owner, 15 Dec 2026): "Recommended next step" named "Test int. jc.ai (Please do not apply! Bitte nicht bewerben! Veuillez ne pas postuler!)"."""
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src.ai import decide, employer_names
from src.sources import visits

TEST_AD = 'Test int. jc.ai (Please do not apply! Bitte nicht bewerben! Veuillez ne pas postuler!)'


class UnreadPicksRealTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db = Path(self.tmp.name) / 'jobs.sqlite'
        with sqlite3.connect(self.db) as db:
            db.execute('CREATE TABLE scout_candidates (name TEXT, careers TEXT, website TEXT, origin TEXT, status TEXT, priority INTEGER, checked_at TEXT)')
            db.executemany('INSERT INTO scout_candidates VALUES (?, ?, ?, ?, ?, ?, ?)', [
                ('Studio Lumière', 'https://studio.example/jobs', '', 'jobs.ch employer', 'none', 85, '2026-12-15'),
                (TEST_AD, 'https://one.board.example/', '', 'jobs.ch employer', 'none', 85, '2026-12-15'),
                ('Unjudged AG', 'https://unjudged.example/', '', 'jobs.ch employer', 'none', 75, '2026-12-15')])

    def judged(self, answers):
        def fake(topic, items, choices, task, **kwargs):
            self.assertEqual(topic, employer_names.TOPIC)
            known = {text.lower(): answer for text, answer in answers.items()}   # the AI is asked one spelling of a name
            return {key: known[key] for key in items if key in known}
        return mock.patch.object(decide, 'decide', fake)

    def test_a_test_ad_is_not_offered_and_a_name_not_judged_stays(self):
        with self.judged({'Studio Lumière': 'employer', TEST_AD: 'test'}):
            names = [pick['name'] for pick in visits.unread_picks(self.db)]
        self.assertEqual(names, ['Studio Lumière', 'Unjudged AG'])

    def test_a_test_ad_left_out_makes_room_for_the_next_pick_and_any_case_of_its_name_goes(self):
        with sqlite3.connect(self.db) as db:
            db.execute('INSERT INTO scout_candidates VALUES (?, ?, ?, ?, ?, ?, ?)', (TEST_AD.upper(), 'https://two.board.example/', '', 'jobs.ch employer', 'none', 85, '2026-12-14'))
        with self.judged({TEST_AD: 'test'}):
            names = [pick['name'] for pick in visits.unread_picks(self.db, limit=2)]
        self.assertEqual(names, ['Studio Lumière', 'Unjudged AG'])

    def test_a_row_with_no_name_is_skipped_not_a_crash(self):
        with sqlite3.connect(self.db) as db:
            db.execute('INSERT INTO scout_candidates VALUES (?, ?, ?, ?, ?, ?, ?)', (None, 'https://noname.example/', '', 'jobs.ch employer', 'none', 90, '2026-12-15'))
        with self.judged({TEST_AD: 'test'}):
            self.assertEqual([pick['name'] for pick in visits.unread_picks(self.db)], ['Studio Lumière', 'Unjudged AG'])

    def test_when_most_of_the_first_rows_are_test_ads_the_next_rows_fill_the_list(self):
        ads = [f'Test ad {n} (do not apply)' for n in range(4)]
        with sqlite3.connect(self.db) as db:
            db.executemany('INSERT INTO scout_candidates VALUES (?, ?, ?, ?, ?, ?, ?)', [(ad, f'https://ad{n}.example/', '', 'jobs.ch employer', 'none', 99, '2026-12-15') for n, ad in enumerate(ads)])
        with self.judged({**{ad: 'test' for ad in ads}, TEST_AD: 'test'}):
            self.assertEqual([pick['name'] for pick in visits.unread_picks(self.db, limit=2)], ['Studio Lumière', 'Unjudged AG'])

    def test_without_ai_every_pick_stays_as_before(self):
        with mock.patch.object(decide, 'decide', lambda *a, **k: None):
            self.assertEqual(len(visits.unread_picks(self.db)), 3)


if __name__ == '__main__':
    unittest.main()

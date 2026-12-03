"""An install's scout adds new names only when the shared list is thin for its search (owner, 20 Oct 2026: "Central + Mac only when thin"):
when the downloaded employer list already has scout_cells.FLOOR employers that mostly hire for the search's kind of work in its places, the
install skips general name-finding and still checks its queued names. No network."""
import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src import scout_candidates, scout, scout_core, scout_need, source_yield
from src import store as job_store
from src.scout_cells import FLOOR
from tests.unit.engine.test_budget_tape import contextlib_quiet
from tests.unit.sources.test_scout import SEEDS

DRIVER = {'role_keywords': ['chauffeur', 'fahrer'], 'locations': {'top_tier': ['Nürnberg'], 'country_wide': [], 'abroad': []}}


def index_file(folder, n, kind='logistics', place='Nürnberg'):
    feeds = [{'company': f'Co{i}', 'ats': 'greenhouse', 'slug': f'co{i}', 'places': [place], 'kinds': {kind: 0.8, 'other': 0.2}} for i in range(n)]
    path = Path(folder) / 'employer_index.json'
    path.write_text(json.dumps({'fetched': '2026-10-20T12:00:00+00:00', 'feeds': feeds}))
    return path


def yield_db(hits):
    """A job cache whose last measured run gave `hits` jobs in the person's places (None: no run measured yet)."""
    db = sqlite3.connect(':memory:')
    if hits is not None:
        source_yield.record(db, '2026-10-20T10:00:00', [dict.fromkeys(source_yield.FIELDS, 0) | {'kind': 'employer', 'source': 'Co1', 'in_places': hits}])
    return db


class CoveredTest(unittest.TestCase):
    def covered(self, n, hits=scout_need.MIN_HITS, **kw):
        with tempfile.TemporaryDirectory() as folder, mock.patch('src.sources.feeds.could_be_in_places', lambda job: job['location'] == 'Nürnberg'):
            return scout_need.covered(DRIVER, index_file(folder, n, **kw), db=yield_db(hits))

    def test_a_long_index_list_is_not_cover_when_the_search_itself_found_next_to_nothing(self):
        """The pilot search (26 Oct 2026): 1,000+ office employers filed under its kind, 0 hits, and the scout still found no new names."""
        self.assertIsNone(self.covered(FLOOR * 40, hits=0))
        self.assertIsNone(self.covered(FLOOR * 40, hits=scout_need.MIN_HITS - 1))
        self.assertIsNone(self.covered(FLOOR * 40, hits=None))   # never measured: thin

    def test_enough_employers_of_the_kind_in_the_places_cover_the_search(self):
        self.assertEqual(self.covered(FLOOR), FLOOR)

    def test_too_few_another_kind_or_another_place_leave_it_thin(self):
        self.assertIsNone(self.covered(FLOOR - 1))
        self.assertIsNone(self.covered(FLOOR, kind='software'))
        self.assertIsNone(self.covered(FLOOR, place='Lyon'))

    def test_no_list_or_an_unknown_kind_of_work_means_scout_as_before(self):
        self.assertIsNone(scout_need.covered(DRIVER, Path(tempfile.gettempdir()) / 'no-such-index.json'))
        with tempfile.TemporaryDirectory() as folder:
            self.assertIsNone(scout_need.covered({'role_keywords': []}, index_file(folder, FLOOR)))


class RunTest(unittest.TestCase):
    def run_scout(self, covered, pending=0):
        steps, probed = [], []

        def probe(system, slug):
            probed.append(slug)
            return []
        with tempfile.TemporaryDirectory() as tmp, job_store.connect(Path(tmp) / 'jobs.sqlite') as db, contextlib_quiet(), \
                mock.patch.object(scout_core, 'CENTRAL', False), mock.patch.object(scout_need, 'covered', lambda *a, **k: covered), \
                mock.patch.object(scout, 'harvest', mock.Mock(side_effect=lambda db, seeds, sources=None, *a, **k: steps.append(
                    'LinkedIn employers' if [getattr(each, 'func', None) for each in sources or ()] == [scout_candidates.linkedin_employer_candidates] else 'harvest') or 0)), \
                mock.patch.object(scout, 'ai_ideas', lambda *a: steps.append('ideas')), \
                mock.patch.object(scout.scout_role_search, 'guarded', lambda *a: steps.append('role search')), \
                mock.patch.object(scout, 'load_search_config', lambda: DRIVER):
            scout_core.ensure_tables(db)
            for i in range(pending):
                db.execute("INSERT INTO scout_candidates (key, name, origin, priority, status, added_at) VALUES (?, ?, 'Wikidata: companies', 50, 'pending', '2026-10-20T10:00:00')",
                           (f'waiting{i}', f'Waiting Co {i}'))
            if not pending:
                db.execute("INSERT INTO scout_candidates (key, name, origin, priority, status, added_at) VALUES ('waiting', 'Waiting Co', 'x', 50, 'pending', '2026-10-20T10:00:00')")
            db.execute("INSERT INTO scout_candidates (key, name, origin, priority, status, added_at) VALUES ('own', 'My Own Co', 'x', 50, 'manual', '2026-10-20T10:00:00')")
            if pending:
                db.execute("INSERT INTO scout_candidates (key, name, origin, priority, status, added_at, checked_at, next_check, checked_with) VALUES ('old', 'Old Co', 'x', 50, 'none', '2026-09-20T10:00:00', '2026-10-20T10:00:00', '2026-10-21T10:00:00', ?)", (scout.READERS,))
            db.commit()
            summary, results = scout.run(db, batch=10, seeds=SEEDS, static=[], probe=probe, workers=1)
        return steps, sorted(candidate['name'] for candidate, _ in results), summary

    def test_a_covered_search_does_not_add_names_but_checks_its_waiting_batch(self):
        steps, checked, summary = self.run_scout(covered=FLOOR + 5, pending=3106)
        self.assertEqual(steps, ['LinkedIn employers'])
        self.assertEqual(len(checked), 100, '3,106 waiting employers and a month-old last check still produce a batch')
        self.assertEqual(summary['checked'], 100)
        self.assertTrue(all(name.startswith('Waiting Co ') for name in checked))
        self.assertEqual(summary.get('covered'), FLOOR + 5)

    def test_a_thin_search_scouts_as_before(self):
        steps, checked, summary = self.run_scout(covered=None)
        # Why (owner, 14 Nov 2026, "Scout reads the store (Recommended)"): the employers of saved jobs still on LinkedIn are harvested every run, thin or covered.
        self.assertEqual(steps, ['harvest', 'LinkedIn employers', 'ideas', 'role search'])
        self.assertEqual(checked, ['My Own Co', 'Waiting Co'])
        self.assertNotIn('covered', summary)


if __name__ == '__main__':
    unittest.main()

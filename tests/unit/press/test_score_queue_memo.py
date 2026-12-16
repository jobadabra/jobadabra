"""The scorer's picks keep each job's closeness for the run, and the order is the same as working it out every time (16 Dec 2026, CPU samples of the cloud run
a0378cc4: next_batch ranked ~1,700 waiting jobs again at every pick; job_rank closeness was 18-90% and score.input_hash 10-42% of each minute's samples).
Fixture: tests/fixtures/press/w2-lyon-p9-eures.json (public postings, no company or person)."""
import json
import sqlite3
import unittest
from pathlib import Path
from unittest import mock

from src import job_rank, time_budget
from src.ai import score
from src.sources import feeds  # noqa: F401 -- imported before the search config is patched (it reads the search at import)

FIXTURE = json.loads((Path(__file__).resolve().parents[2] / 'fixtures' / 'press' / 'w2-lyon-p9-eures.json').read_text())
SEARCH = {'locations': {'top_tier': ['Lyon']}, 'role_keywords': ['électricien'], 'level': ['chef'], 'quality_stack_keywords': ['habilitation', 'bt']}
MAP = {'lyon': {'kind': 'city', 'cc': 'FR', 'lat': 45.764, 'lon': 4.8357, 'r_km': 30}}


def jobs():
    return [{'id': n, 'title': title, 'location': location, 'description': f'{title} habilitation BT {n}'}
            for n, (title, location, _right) in enumerate(FIXTURE['jobs'])]


class ScoreQueueMemoTest(unittest.TestCase):
    def setUp(self):
        for patch in (mock.patch('src.paths.load_search_config', return_value=SEARCH),
                      mock.patch('src.sources.feeds.place_of', return_value=None),
                      mock.patch('src.geo.load', return_value=MAP)):
            patch.start()
            self.addCleanup(patch.stop)

    def counted(self):
        real, calls = job_rank.ranker, []

        def ranker(search=None):
            closeness = real(search)
            return lambda job: calls.append(job['id']) or closeness(job)
        return mock.patch.object(job_rank, 'ranker', ranker), calls

    def test_the_order_is_the_same_and_each_job_is_ranked_once_per_run(self):
        plain = [job['id'] for job in time_budget.best_first(jobs())]
        patch, calls = self.counted()
        memo = {}
        with patch:
            first = [job['id'] for job in time_budget.best_first(jobs(), memo)]
            again = [job['id'] for job in time_budget.best_first(jobs(), memo)]
        self.assertEqual((first, again), (plain, plain))
        self.assertEqual(len(calls), len(jobs()), 'the second pick read every closeness from the memo')

    def test_a_changed_text_or_search_wording_is_ranked_again(self):
        memo, changed = {}, jobs()
        time_budget.best_first(jobs(), memo)
        changed[0]['title'] = 'Chef électricien'
        self.assertEqual([j['id'] for j in time_budget.best_first(changed, memo)], [j['id'] for j in time_budget.best_first(changed)])
        with mock.patch('src.paths.load_search_config', return_value=dict(SEARCH, role_keywords=['plombier'])):
            self.assertEqual([j['id'] for j in time_budget.best_first(jobs(), memo)], [j['id'] for j in time_budget.best_first(jobs())])
            self.assertEqual(len(memo), 2, 'one table per search wording')

    def test_the_queue_makes_no_input_hash_for_a_job_with_no_score(self):
        db = sqlite3.connect(':memory:')
        db.row_factory = sqlite3.Row
        with mock.patch.object(score, 'input_hash', side_effect=AssertionError('hashed')), \
                mock.patch('src.ai.title_triage.near', return_value=set()):
            with_memo = [job['id'] for job in score.queue(db, jobs(), 'Profile', scope='new', memo={})]
            without = [job['id'] for job in score.queue(db, jobs(), 'Profile', scope='new')]
        self.assertEqual(with_memo, without)
        self.assertEqual(len(with_memo), len(jobs()))


if __name__ == '__main__':
    unittest.main()

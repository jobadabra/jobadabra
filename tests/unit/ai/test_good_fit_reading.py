"""A search reads the best unread good fits from the press, beside the scorer that takes the jobs waiting for a score, though those would take all its time (30 Dec
2026: 141 of 5,850 open jobs had facts; "Time is up for this refresh: 100 job(s) left", "Enriched 0 of 0"). The real search and enrich.run; fake clock and fake AI;
fictional jobs."""
import contextlib
import io
import threading
import time
import unittest
from argparse import Namespace
from types import SimpleNamespace
from unittest import mock

from src import daily_search, daily_search_scoring, store, time_budget
from src.ai import cost, engine, enrich, good_fits, score
from tests.unit.ai import test_daily_search_phases as phases

FACTS = {'technologies': ['Kubernetes'], 'languages': [], 'seniority': {'value': 'senior'}, 'work_mode': {'value': 'hybrid'},
         'salary': {'stated': False, 'text': ''}, 'role_family': 'sre'}
USAGE = SimpleNamespace(input_tokens=1, output_tokens=1, cache_read_input_tokens=0, cache_creation_input_tokens=0)
PROFILE = 'Fictional SRE in Zurich'


class GoodFitReading(unittest.TestCase):
    def search(self, values, budget=180, limit=100, waiting=60, seconds=100, reading=None, spent=0, scorer_waits=True):
        """One Find jobs run over `waiting` unscored jobs and one scored job per value in `values`; -> (the harness, the scored jobs' ids, the titles read)."""
        run = phases.SearchCharacterization('run_search')
        self.addCleanup(run.doCleanups)
        clock, lock, asked = [1000.0], threading.Lock(), []
        real_read, real_beside, started = enrich.run, reading or good_fits.read_beside, threading.Event()

        def beside(*args):
            wait = real_beside(*args)
            started.set()
            return wait

        def scores(db, candidates, profile, model, maximum, stats, on_scored, only_ids, scope='all'):
            # A real score takes seconds, so the good fits' reading (started right after this scorer) is over long before the search's end; the fake
            # clock must not outrun it: wait for its start, then its end (hang guards only).
            started.wait(30)
            for thread in [t for t in threading.enumerate() if t.name == 'good-fits' and scorer_waits]:
                thread.join(30)
            done = 0
            for job in candidates:
                if only_ids is not None and job['id'] not in only_ids:
                    continue
                if time_budget.over('score'):
                    break
                with lock:
                    clock[0] += seconds   # a slow AI: the jobs the search plans to score take all of its 180 s, as in the owner's logs
                score.save(db, job, model, {'score': 30, 'reason': 'Fixture'}, profile)
                done += 1
            stats.update(done=stats.get('done', 0) + done, pending=stats.get('pending', 0) + done)
            return f'Scored {done}'
        run.score = scores
        run.enrich = lambda db, model, maximum, stats, only_ids=None, **more: real_read(db, model, maximum, stats=stats, only_ids=only_ids, **more)
        run.setUp()

        def extract(client, model, job):
            asked.append(job['title'])
            return FACTS, USAGE
        for patch in (mock.patch('time.monotonic', lambda: clock[0]), mock.patch.object(engine, 'client', return_value=object()),
                      mock.patch.object(enrich, 'extract', side_effect=extract), mock.patch.object(good_fits, 'read_beside', beside)):
            patch.start()
            self.addCleanup(patch.stop)
        run.waiting_jobs(len(values) + waiting)
        ids = []
        for job, value in zip(store.digest_jobs(run.db, limit=1000), values):
            score.save(run.db, job, 'm', {'score': value, 'reason': 'Fixture'}, PROFILE)
            ids.append(job['id'])
        run.jobs = []
        time_budget.start(budget, now=clock[0] - spent)   # spent: seconds of the budget gone before the search
        time_budget.score_first()
        run.args.score_max, run.args.enrich_max = 60, limit
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(daily_search.search(run.args, run.stores), 0)
        run.join_scorer()
        return run, ids, asked

    def test_the_best_unread_good_fits_are_read_though_the_waiting_jobs_take_all_the_time(self):
        values = [61, 62, 95, 90, 63, 85, 80, 70]
        run, ids, _asked = self.search(values)
        self.assertEqual(set(enrich.load(run.db)), {i for i, value in zip(ids, values) if value >= 70}, 'the five best')
        self.assertEqual(run.runs[0]['enrich']['done'], 5)
        self.assertGreaterEqual(len(score.load(run.db)) - len(values), 2, 'scoring kept its time: calls of 100 s to 165 s')
        self.assertLess(len(score.load(run.db)), 40, 'the backlog outlasted the search: the case that starved the reading')

    def test_no_good_fit_waiting_reads_nothing(self):
        run, _ids, asked = self.search([])
        self.assertEqual(asked, [])
        self.assertEqual(enrich.load(run.db), {})

    def test_without_a_time_budget_both_readings_are_counted(self):
        run, _ids, asked = self.search([90, 90, 90], budget=0, limit=10, waiting=20)
        self.assertEqual(len(asked), 10, '3 good fits, then 7 more: one allowance of 10')
        self.assertEqual(len(set(asked)), 10, 'a job is read by one of the two readings, never both')
        self.assertEqual(run.runs[0]['enrich']['done'], 10)

    def test_the_two_readings_share_the_runs_cap(self):
        _run, _ids, asked = self.search([90, 90, 90], budget=0, limit=2, waiting=20)
        self.assertEqual(len(asked), 2)

    def second_reading(self, taken):
        """The titles the second reading asks while the good fits' reading still runs, having said `taken` are its own (None: nothing yet)."""
        run, _ids, asked = self.search([90, 90, 90], budget=0, limit=10, waiting=20, reading=lambda *a: lambda: (None, [], taken))
        self.assertEqual([w for w in run.runs[0]['warnings'] if 'enrichment' in w], [])
        return asked

    def test_a_reading_still_running_keeps_its_jobs_from_the_second_one(self):
        self.assertEqual(len(self.second_reading({1, 2, 3})), 7)

    def test_nothing_else_is_read_while_the_first_has_not_said_its_jobs(self):
        self.assertEqual(self.second_reading(None), [])

    def test_with_the_time_up_the_waiting_jobs_are_counted_however_late_the_good_fits_are_listed(self):
        real = good_fits.unread

        def late(*args):
            time.sleep(0.3)   # the reading's thread is behind: the search reaches its count first (CI, 30 Dec 2026)
            return real(*args)
        with mock.patch.object(good_fits, 'unread', late), mock.patch.object(good_fits, 'GRACE', 30):   # a hang guard, not a pace
            run, _ids, asked = self.search([90, 90, 90], limit=10, waiting=20, spent=181, scorer_waits=False)
        self.assertEqual(asked, [], 'no time: no call')
        self.assertEqual((run.runs[0]['enrich']['late'], run.runs[0]['enrich']['done']), (10, 0), 'the run\'s 10, each said once')

    def assert_paid(self, counts, calls):
        """The run's record holds every call of both readings: the monthly spend (src/ai/budget.py) is summed from it."""
        self.assertEqual((counts['done'], counts['api_calls'], counts['tokens_in'], counts['tokens_out']), (calls,) * 4)
        self.assertAlmostEqual(counts['usd'], calls * cost.usd(enrich.DEFAULT_MODEL, USAGE))
        self.assertGreater(counts['usd'], 0)

    def both_paid(self, budget):
        run, _ids, asked = self.search([90, 90, 90], budget=budget, limit=10, waiting=4, seconds=1)   # time left: both readings read
        self.assertGreater(len(asked), 3, 'both readings read')
        self.assert_paid(run.runs[0]['enrich'], len(asked))

    def test_the_cost_of_both_readings_is_added_up_without_a_batch(self):
        self.both_paid(0)

    def test_the_cost_of_both_readings_is_added_up_with_a_batch(self):
        self.both_paid(180)

    def test_the_good_fits_counted_after_another_reading_add_to_it(self):
        earlier = {'done': 10, 'api_calls': 10, 'tokens_in': 10, 'tokens_out': 10, 'usd': 10 * cost.usd(enrich.DEFAULT_MODEL, USAGE)}
        own = {'done': 1, 'api_calls': 1, 'tokens_in': 1, 'tokens_out': 1, 'usd': cost.usd(enrich.DEFAULT_MODEL, USAGE)}
        run, args = {'warnings': [], 'enrich': dict(earlier)}, Namespace(mode='run', enrich_max=100, score_max=60, db=None)
        with mock.patch.object(good_fits, 'read_beside', lambda *a: lambda: (own, [], {1})):
            daily_search_scoring.read_good_fits(args, run, set(), time_budget)()
        self.assert_paid(run['enrich'], 11)


if __name__ == '__main__':
    unittest.main()

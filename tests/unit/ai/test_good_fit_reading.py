"""A search reads the best unread good fits beside its closing scoring pass, though the jobs waiting for a score would take all its time (30 Dec 2026: 141 of 5,850 open
jobs had facts; "Time is up for this refresh: 100 job(s) left", "Enriched 0 of 0"). Fake clock and fake AI; fictional jobs."""
import contextlib
import io
import tempfile
import threading
import unittest
from argparse import Namespace
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from src import daily_search_scoring, paths, store, time_budget
from src.ai import engine, enrich, score
from src.stores import memory

PROFILE = 'Fictional site reliability engineer in Zurich with ten years of Linux, Kubernetes, Terraform and Python. ' * 3
FACTS = {'technologies': ['Kubernetes'], 'languages': [], 'seniority': {'value': 'senior'}, 'work_mode': {'value': 'hybrid'},
         'salary': {'stated': False, 'text': ''}, 'role_family': 'sre'}
USAGE = SimpleNamespace(input_tokens=1, output_tokens=1, cache_read_input_tokens=0, cache_creation_input_tokens=0)


class GoodFitReading(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.clock, self.lock = [1000.0], threading.Lock()
        for patch in (mock.patch.object(paths, 'DATA', Path(folder.name)), mock.patch('time.monotonic', lambda: self.clock[0]),
                      mock.patch.object(engine, 'client', return_value=object())):
            patch.start()
            self.addCleanup(patch.stop)
        self.db = store.connect(Path(folder.name) / 'jobs.sqlite')
        self.addCleanup(self.db.close)
        store.import_watch_report(self.db, {'jobs': [{'company': 'Example', 'id': str(i), 'title': f'SRE {i}', 'location': 'Zurich',
                                                      'url': f'https://example.test/{i}', 'description': 'A fictional job.'} for i in range(208)]})
        self.addCleanup(time_budget.start, 0)

    def score_one(self, *args):
        if not self.read.wait(5):   # a hang guard: the good fits are read beside this pass, so their reading starts before it ends
            self.read.set()
        with self.lock:
            self.clock[0] += 1   # added per call though five run at once: the search's 165 s of calls end after about 165 of them
        return {'score': 30, 'reason': 'Fixture'}, USAGE

    def search(self, good):
        jobs = store.digest_jobs(self.db, limit=1000)
        for job, value in zip(jobs, good):
            score.save(self.db, job, 'm', {'score': value, 'reason': 'Fixture'}, PROFILE)
        time_budget.start(180)
        time_budget.score_first()
        self.read, asked = threading.Event(), []

        def extract(*args):
            asked.append(args)
            if len(asked) >= 5:
                self.read.set()
            return FACTS, USAGE
        if not good:
            self.read.set()
        run = {'warnings': []}
        args = Namespace(mode='run', score_max=60, enrich_max=100, db=Path(self.db.execute('PRAGMA database_list').fetchone()[2]))
        with mock.patch.object(score, 'score_one', side_effect=self.score_one), mock.patch.object(enrich, 'extract', side_effect=extract), \
                contextlib.redirect_stdout(io.StringIO()):
            daily_search_scoring.score_jobs(args, memory.open_store(), self.db, run, lambda: PROFILE, set(), set(), time_budget)
        return jobs, enrich.load(self.db), run, len(score.load(self.db)) - len(good)

    def test_the_best_unread_good_fits_are_read_though_scoring_takes_all_the_time(self):
        values = [61, 62, 95, 90, 63, 85, 80, 70]
        jobs, facts, run, scored = self.search(values)
        expected = {job['id'] for job, value in zip(jobs, values) if value >= 70}
        self.assertEqual(set(facts), expected, 'the five best, best first')
        self.assertEqual(run['enrich']['done'], 5)
        self.assertGreaterEqual(scored, 150, 'scoring kept its whole time: 165 s of calls at 1 s each')
        self.assertGreater(run['waiting'], 0, 'the backlog of jobs to score outlasted the search: the case that starved the reading')

    def test_no_good_fit_waiting_reads_nothing(self):
        _jobs, facts, _run, scored = self.search([])
        self.assertEqual(facts, {})
        self.assertGreaterEqual(scored, 150)

    def read_twice(self, budget, limit):
        """A small search (8 jobs, the 3 last in reading order good fits); -> (the good fits' titles, the titles asked in order, the run)."""
        self.db.execute('DELETE FROM jobs WHERE CAST(substr(url, 22) AS INTEGER) >= 8')
        self.db.commit()
        good = enrich.pending_jobs(self.db, 100)[-3:]
        for job in good:
            score.save(self.db, job, 'm', {'score': 90, 'reason': 'Fixture'}, PROFILE)
        time_budget.start(budget)
        time_budget.score_first()
        self.read, asked = threading.Event(), []
        self.read.set()

        def extract(client, model, job):
            asked.append(job['title'])
            return FACTS, USAGE
        run = {'warnings': []}
        args = Namespace(mode='run', score_max=60, enrich_max=limit, db=Path(self.db.execute('PRAGMA database_list').fetchone()[2]))
        with mock.patch.object(score, 'score_one', side_effect=self.score_one), mock.patch.object(enrich, 'extract', side_effect=extract), \
                contextlib.redirect_stdout(io.StringIO()):
            daily_search_scoring.score_jobs(args, memory.open_store(), self.db, run, lambda: PROFILE, set(), set(), time_budget)
        return {job['title'] for job in good}, asked, run

    def test_without_a_batch_both_readings_are_counted(self):
        good, asked, run = self.read_twice(0, 3)   # no time budget: the newest 3 are read first, then the 3 good fits
        self.assertEqual(len(asked), 6)
        self.assertLessEqual(good, set(asked))
        self.assertEqual(run['enrich']['done'], 6)

    def test_the_second_reading_leaves_the_good_fits_to_the_first_though_it_still_runs(self):
        still_running = lambda *args: (lambda: (None, []))   # the good fits' thread has their ids and has saved nothing yet
        with mock.patch.object(daily_search_scoring.good_fits, 'read_beside', still_running):
            good, asked, run = self.read_twice(180, 100)
        self.assertEqual(len(asked), 5, 'the other five are read')
        self.assertEqual(set(asked) & good, set(), 'a job is read by one of the two readings, never both')


if __name__ == '__main__':
    unittest.main()

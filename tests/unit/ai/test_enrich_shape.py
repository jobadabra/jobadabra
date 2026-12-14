"""A posting's facts are kept only in the schema's shape. Sentry APP-5E and APP-5F (27-29 Nov 2026, one install on Free AI): a saved `"languages": ["English"]` stopped the
Job Matches sync ("TypeError") and the pool share ("'str' object has no attribute 'get'") of every later search."""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from src import contribute
from src import store as job_store
from src.ai import enrich
from src.stores import matches_sync
from tests.store_contract import AI, scored
from tests.unit.ai.test_enrich import full, seed

PLAIN = full(languages=['English'])


class Answers:
    """Gives each answer in turn, the last one again and again."""
    def __init__(self, *answers):
        self.answers, self.requests, self.messages = list(answers), [], self

    def create(self, **params):
        self.requests.append(params)
        data = self.answers.pop(0) if len(self.answers) > 1 else self.answers[0]
        return SimpleNamespace(stop_reason='end_turn', content=[SimpleNamespace(type='text', text=json.dumps(data))],
                               usage=SimpleNamespace(input_tokens=10, output_tokens=5))


class ShapeTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        opened = job_store.connect(Path(folder.name) / 'jobs.sqlite')
        self.db = opened.__enter__()
        self.addCleanup(opened.__exit__, None, None, None)
        seed(self.db, [{'title': 'Controller'}])
        self.job = enrich.pending_jobs(self.db, 1)[0]

    def test_the_saved_shape_gave_both_errors(self):
        with self.assertRaises(TypeError):
            matches_sync.facts({**scored('https://x.test/0', 70), 'ai': {**AI, 'languages': ['English']}})
        enrich.save(self.db, self.job, 'm', PLAIN)
        self.db.execute('CREATE TABLE IF NOT EXISTS scores (job_id INTEGER PRIMARY KEY, data_json TEXT)')
        self.db.execute('INSERT INTO scores (job_id, data_json) VALUES (?, ?)', (self.job['id'], '{"score": 80}'))
        with mock.patch.object(enrich, 'misshapen', return_value=[]), self.assertRaisesRegex(AttributeError, "'str' object has no attribute 'get'"):
            contribute.outcomes(self.db)
        self.assertEqual([line['strong'] for line in contribute.outcomes(self.db).values()], [1])   # the job still counts, without its facts

    def test_a_plain_word_where_an_object_belongs_is_asked_again_once(self):
        client = Answers(PLAIN, full())
        data, usage = enrich.extract(client, 'm', self.job)
        self.assertEqual(data['languages'], [])
        self.assertEqual((len(client.requests), usage.input_tokens), (2, 20))
        self.assertIn('languages', client.requests[1]['messages'][0]['content'].split('wrong shape')[0][-60:])

    def test_twice_wrong_is_not_saved_and_the_job_stays_for_the_next_search(self):
        for wrong in (PLAIN, full(seniority='senior'), full(salary=None)):
            with self.subTest(wrong=enrich.misshapen(wrong)):
                with mock.patch('builtins.print'):
                    enrich.run(self.db, 'm', 5, client=Answers(wrong))
                self.assertEqual(enrich.load(self.db), {})
                self.assertEqual(len(enrich.pending_jobs(self.db, 5)), 1)

    def test_a_row_saved_before_the_check_is_left_out_and_read_again(self):
        enrich.save(self.db, self.job, 'm', PLAIN)
        self.assertEqual(enrich.load(self.db), {})
        self.assertEqual(len(enrich.pending_jobs(self.db, 5)), 1)
        enrich.save(self.db, self.job, 'm', full(languages=[{'language': 'English', 'level': 'required', 'evidence': ''}]))
        self.assertEqual((len(enrich.load(self.db)), enrich.pending_jobs(self.db, 5)), (1, []))


if __name__ == '__main__':
    unittest.main()

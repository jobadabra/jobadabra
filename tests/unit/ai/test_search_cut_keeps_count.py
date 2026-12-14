"""A search ended from outside still has its result (14 Dec 2026, a Windows user on 0.9.55: every AI step failed, the app ended the search at 2 min 55 s and
its card read "Its result was not saved"). Windows ends a process at once (taskkill /F), so nothing the engine does at its end can be relied on: the counts
must be in last-run.json while the search goes on. Code: src/daily_helpers.py keep_counts, read by desktop/lib/pipeline-tasks.js searchSummary."""
import json
from unittest import mock

from src import daily_helpers, daily_search
from src.sources import boards_ahead
from tests.unit.ai import test_daily_search_phases as phases


class Ended(BaseException):
    """The process is gone here: nothing after this point ran."""


class CutSearchTests(phases.SearchCharacterization):
    # The parent's own tests run in their own file; only its stand-ins are wanted here.
    locals().update({name: None for name in dir(phases.SearchCharacterization) if name.startswith('test_')})

    def saved(self):
        return json.loads((self.root / 'last-run.json').read_text(encoding='utf-8'))

    def cut(self, target, name, side_effect=None):
        """Run the search and end it at this step."""
        with mock.patch.object(target, name, side_effect=side_effect or Ended), self.assertRaises(Ended):
            self.run_search()
        self.assertEqual(self.runs, [], 'the search never reached its own end')
        return self.saved()

    def test_a_search_ended_after_its_import_keeps_the_count_when_every_score_failed(self):
        self.fail_scores = True
        summary = self.cut(daily_search, 'save_matches')
        self.assertEqual((summary['new'], summary['feeds']), (1, 1))
        self.assertEqual(summary['score']['done'], 0)
        self.assertTrue(summary['started_at'])

    def test_a_search_ended_while_it_reads_keeps_the_jobs_already_in_the_list(self):
        def read_then_end(*args, **kwargs):
            self.gather(*args, **kwargs)
            raise Ended
        self.assertEqual(self.cut(boards_ahead, 'scan_beside', read_then_end)['new'], 1)

    def test_a_search_ended_before_any_job_says_none_not_the_last_runs_count(self):
        (self.root / 'last-run.json').write_text('{"started_at": "2026-12-01T00:00:00+00:00", "new": 9}')
        summary = self.cut(boards_ahead, 'scan_beside')
        self.assertEqual(summary['new'], 0)
        self.assertNotIn('2026-12-01', summary['started_at'])

    def test_a_job_landing_after_the_end_does_not_replace_the_runs_own_summary(self):
        run = {'mode': 'run', 'started_at': '2026-12-14T15:00:00+00:00', 'warnings': [], 'new': 4, 'changed': 0, 'feeds': 2}
        daily_helpers.save_run(run)
        daily_helpers.keep_counts(run, {'a': 'new'})
        self.assertEqual((self.saved()['new'], 'seconds' in self.saved()), (4, True))

    def test_a_count_that_cannot_be_written_never_stops_the_search(self):
        with mock.patch.object(daily_helpers, 'write_whole', side_effect=PermissionError('held')):
            daily_helpers.keep_counts({'mode': 'run', 'started_at': 'now', 'warnings': []})

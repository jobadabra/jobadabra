"""One finished search as counts and seconds (src/search_report.py): measured from the run's start, nothing but numbers, a fixed family and a place."""
import json
import sqlite3
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))
from src import role_kinds, search_report  # noqa: E402

FIELDS = {'family', 'country', 'city', 'in_places', 'scored', 'run_scored', 'fit70', 'first_s', 'tenth_s', 'first_fit70_s'}


def jobs_db(rows):
    db = sqlite3.connect(':memory:')
    db.execute("CREATE TABLE jobs (id INTEGER PRIMARY KEY, title TEXT, location TEXT, first_seen_at TEXT, state TEXT)")
    db.execute("CREATE TABLE scores (job_id INTEGER, created_at TEXT, data_json TEXT)")
    for i, (location, seen, score_at, score) in enumerate(rows, 1):
        db.execute('INSERT INTO jobs VALUES (?,?,?,?,?)', (i, f'Title {i}', location, seen, 'open'))
        if score_at:
            db.execute('INSERT INTO scores VALUES (?,?,?)', (i, score_at, json.dumps({'score': score})))
    return db


class OpenInPlacesTests(unittest.TestCase):
    """fb 5/7 (5 Nov 2026): the card "Were you expecting more jobs?" needs how many open jobs the person has in their places NOW, not how many were first seen in this run (a repeat press reads 0 new)."""

    def test_counts_every_open_job_in_places_whenever_it_was_first_seen_and_never_the_closed_or_elsewhere(self):
        db = jobs_db([('Zurich', '2026-09-01T09:00:00Z', None, 0), ('Zurich', '2026-10-18T10:00:05Z', None, 0), ('Mars', '2026-10-18T10:00:06Z', None, 0)])
        db.execute("INSERT INTO jobs VALUES (9, 'Closed', 'Zurich', '2026-10-01T00:00:00Z', 'closed')")
        self.assertEqual(search_report.open_in_places(db, lambda location, title: location == 'Zurich'), 2)

    def test_the_flag_prints_only_that_count_and_leaves_the_report_readers_alone(self):
        import io
        from contextlib import redirect_stdout
        from unittest import mock
        out = io.StringIO()
        with mock.patch.object(search_report, 'reads', side_effect=AssertionError('reads() consumes the extension counters')), redirect_stdout(out):
            self.assertEqual(search_report.main(['--open-count'], opener=lambda: 3), 0)
        self.assertEqual(json.loads(out.getvalue()), {'open_in_places': 3})

    def test_a_missing_or_empty_cache_is_unknown_not_an_error_and_makes_no_file(self):
        import tempfile
        from pathlib import Path
        from unittest import mock
        with tempfile.TemporaryDirectory() as folder:
            gone = Path(folder) / 'jobs.sqlite'
            with mock.patch('src.paths.jobs_db', return_value=gone):
                self.assertIsNone(search_report._count_in_store())
            self.assertFalse(gone.exists(), 'a read creates no empty cache')
            sqlite3.connect(gone).close()   # exists but has no jobs table
            with mock.patch('src.paths.jobs_db', return_value=gone):
                self.assertIsNone(search_report._count_in_store())


class SearchReportTests(unittest.TestCase):
    def test_seconds_run_from_the_start_and_only_jobs_in_places_count(self):
        rows = [('Zurich', f'2026-10-18T10:00:{5 + i:02d}Z', f'2026-10-18T10:00:{20 + i:02d}Z', 80 if i == 3 else 40) for i in range(12)]
        rows += [('Mars', '2026-10-18T10:00:02Z', '2026-10-18T10:00:03Z', 90), ('Zurich', '2026-10-17T09:00:00Z', None, 0)]
        got = search_report.timings(jobs_db(rows), '2026-10-18T10:00:00Z', lambda location, title: location == 'Zurich')
        self.assertEqual(got, {'in_places': 12, 'scored': 12, 'run_scored': 13, 'fit70': 1, 'first_s': 5, 'tenth_s': 14, 'first_fit70_s': 23})

    def test_a_job_found_earlier_and_scored_now_counts_in_run_scored_only(self):
        """14 Dec 2026: a repeat press that scored yesterday's jobs read "0 scored", as one that scored nothing."""
        db = jobs_db([('Zurich', '2026-10-17T09:00:00Z', '2026-10-18T10:01:00Z', 50), ('Zurich', '2026-10-17T09:00:00Z', '2026-10-17T10:00:00Z', 50)])
        got = search_report.timings(db, '2026-10-18T10:00:00Z', lambda location, title: True)
        self.assertEqual((got['in_places'], got['scored'], got['run_scored']), (0, 0, 1))

    def test_the_report_carries_how_the_sources_were_read_when_the_search_counted_them(self):
        from unittest import mock
        fields = {'read_feed_api_sources': 4, 'read_feed_api_jobs': 30}
        with mock.patch('src.read_methods.saved', return_value=fields), mock.patch('src.read_methods.take_extension', return_value=(2, 5)):
            got = search_report.reads('2026-10-18T10:00:00Z')
        self.assertEqual((got['read_feed_api_sources'], got['read_extension_tab_sources'], got['read_extension_tab_jobs']), (4, 2, 5))
        with mock.patch('src.read_methods.saved', return_value={}), mock.patch('src.read_methods.take_extension', return_value=(0, 0)):
            self.assertEqual(search_report.reads('2026-10-18T10:00:00Z'), {}, 'a build or a run with nothing counted sends no read fields')

    def test_a_search_that_found_nothing_has_no_seconds(self):
        got = search_report.timings(jobs_db([]), '2026-10-18T10:00:00Z', lambda *_: True)
        self.assertEqual(got, {'in_places': 0, 'scored': 0, 'run_scored': 0, 'fit70': 0, 'first_s': None, 'tenth_s': None, 'first_fit70_s': None})

    def test_the_record_has_only_listed_fields_and_a_family_from_the_fixed_list(self):
        from unittest import mock
        with mock.patch.object(role_kinds, 'kinds_of', return_value={'barista': 'hospitality', 'cook': 'hospitality', 'x': 'other'}), \
                mock.patch.object(search_report, 'place', return_value=('CH', 'zurich')), mock.patch.object(search_report, 'reads', return_value={}):
            got = search_report.build('2026-10-18T10:00:00Z', jobs_db([]), {'role_keywords': ['barista', 'cook', 'x']}, lambda *_: True)
        self.assertEqual(set(got), FIELDS)
        self.assertIn(got['family'], role_kinds.KINDS)
        self.assertEqual(got['family'], 'hospitality')
        self.assertEqual(search_report.family({'role_keywords': []}), 'other')


if __name__ == '__main__':
    unittest.main()

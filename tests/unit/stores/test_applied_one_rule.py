"""One rule for Applied (owner, 8 Dec 2026: "Fix the data (Recommended)"): the same store rows give the same Applied number on the Jobs
screen and in Focus's funnel. tests/fixtures/applied_count.json holds the rows; this pins what the engine sends the Jobs screen for them
(the window's test counts that, desktop/test/unit/renderer/applied-one-rule.test.js) and the funnel's Applied. Guards
src/stores/rules.py applied_matches, src/notion/funnel.py counts and src/desktop_jobs.py with_kinds."""
import json
import sqlite3
import unittest
from pathlib import Path
from unittest import mock

from src import desktop, focus_state
from src.desktop_store_jobs import store_jobs
from src.notion import funnel
from src.store_access import run_stages
from src.stores import memory

TABLE = json.loads((Path(__file__).resolve().parents[2] / 'fixtures' / 'applied_count.json').read_text())
FIELDS = ('url', 'status', 'stage', 'origin', 'source', 'applied_on', 'kinds')


def fixture_store():
    stores, ids = memory.open_store(), {}
    for row in TABLE['store']['applications']:
        made = stores.applications.create({k: v for k, v in row.items() if k not in ('id', 'stage')}, row['stage'])
        ids[row['id']] = made['id']
    for event in TABLE['store']['events']:
        stores.events.add(ids[event['app_id']], event['kind'], event['at'])
    for match in TABLE['store']['matches']:
        stores.matches.upsert(match)
    return stores


def jobs_rows(stores):
    """What the Jobs screen gets: src/desktop.py _jobs on this store, with the list's own reads mocked out."""
    found = store_jobs(stores)
    found = desktop.with_kinds(found, desktop.origin_events(found, stores.events)) if desktop.needs_kinds(found) else found
    with mock.patch.object(desktop.digest, 'eligible_jobs', return_value=([], [])), mock.patch.object(desktop.score, 'load', return_value={}):
        rows = desktop.jobs(sqlite3.connect(':memory:'), notion_jobs=found)['jobs']
    return sorted(({k: row.get(k, '') if k != 'kinds' else row.get('kinds', []) for k in FIELDS} for row in rows), key=lambda row: row['url'])


class AppliedOneRuleTests(unittest.TestCase):
    def setUp(self):
        self.stores = fixture_store()
        run_stages(self.stores)   # what a search run does first: a match marked Applied gets its application row

    def test_the_jobs_screen_gets_the_rows_the_window_counts(self):
        self.assertEqual(jobs_rows(self.stores), TABLE['jobs'])

    def test_the_funnel_counts_the_same_applied_as_the_jobs_card(self):
        steps = focus_state.funnel(self.stores.applications.list(), self.stores.events.list())['steps']
        self.assertEqual(steps[1]['reached'], TABLE['applied'])
        self.assertGreaterEqual(steps[0]['reached'], steps[1]['reached'])   # Prepared >= Applied
        self.assertEqual(funnel.funnel(funnel.reached(self.stores))[1]['reached'], TABLE['applied'])   # the Pipeline page's copy too

    def test_the_inbound_funnel_is_unchanged(self):
        inbound = focus_state.funnel(self.stores.applications.list(), self.stores.events.list())['inbound']
        self.assertEqual(inbound['contacted'], 3)   # Delta, Epsilon, and Zeta (a recruiter's first contact, read from its events)


class OriginEventsTests(unittest.TestCase):
    def test_only_applications_without_an_origin_that_a_recruiter_reached_read_their_events(self):
        stores = fixture_store()
        found = store_jobs(stores)
        with mock.patch.object(stores.events, 'list', wraps=stores.events.list) as read:
            events = desktop.origin_events(found, stores.events)
        self.assertEqual([call.kwargs for call in read.call_args_list][0], {'kind': 'Recruiter lead'})
        self.assertEqual(len(read.call_args_list), 2)   # the leads, then Zeta's own events: never the whole history
        self.assertEqual(sorted(event['kind'] for event in events), ['Recruiter lead', 'Screening'])


class AppliedMatchesTests(unittest.TestCase):
    def test_a_match_marked_applied_gets_its_application_once_without_a_date(self):
        stores = fixture_store()
        stages = run_stages(stores)
        row = stores.applications.get('https://jobs.test/match-only')
        self.assertEqual((row['stage'], row['applied_on'], row['company'], stages['https://jobs.test/match-only']), ('Applied', '', 'Eta', 'Applied'))
        before = len(stores.applications.list())
        run_stages(stores)
        self.assertEqual(len(stores.applications.list()), before)   # the next run adds nothing

    def test_a_match_whose_application_exists_is_left_alone(self):
        stores = fixture_store()
        stores.matches.upsert({'url': 'https://jobs.test/out-rejected/', 'title': 'SRE', 'company': 'Beta', 'status': 'Applied'})
        stages = run_stages(stores)
        self.assertEqual(stores.applications.get('https://jobs.test/out-rejected')['stage'], 'Rejected')
        self.assertNotIn('https://jobs.test/out-rejected/', stages)

    def test_a_failed_write_keeps_the_stages_as_read(self):
        stores = fixture_store()
        with mock.patch.object(stores.applications, 'set_stage', side_effect=RuntimeError('down')):
            stages = run_stages(stores)
        self.assertNotIn('https://jobs.test/match-only', stages)


if __name__ == '__main__':
    unittest.main()

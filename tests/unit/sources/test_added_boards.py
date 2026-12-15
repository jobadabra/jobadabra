"""The boards a person added (src/sources/added_boards.py) are read at the address they pasted, beside the other boards, and only their name is shared.
Offline: invented boards as fixture pages; no model, no network, a temporary data folder."""
import io
import json
import tempfile
import threading
import unittest
import urllib.error
from contextlib import redirect_stdout
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from src import site_facts_gate, time_budget
from src.ai import board_ideas, slots
from src.sources import added_boards, boards_first, careers, read_budget

_READER = careers.READER
SEARCH = {'jobs_board_search_queries': ['nurse'], 'role_keywords': ['nurse'], 'locations': {'top_tier': ['Leeds'], 'country_wide': [], 'abroad': []}}
PASTED = 'https://harbourjobs.example/search?q=night+nurse&where=leeds&contract=permanent'


def setUpModule():   # no test here reaches a real model through a page read
    careers.READER = None


def tearDownModule():
    careers.READER = _READER


def page(*titles, host='harbourjobs.example', more=''):
    jobs = [{'@context': 'https://schema.org', '@type': 'JobPosting', 'title': title, 'url': f'https://{host}/job/{n}-{title.lower().replace(" ", "-")}',
             'hiringOrganization': {'@type': 'Organization', 'name': 'Example Clinic'},
             'jobLocation': {'@type': 'Place', 'address': {'addressLocality': 'Leeds', 'addressCountry': 'GB'}}} for n, title in enumerate(titles)]
    return f'<html><head><title>Night nurse jobs in Leeds</title>{more}</head><body><script type="application/ld+json">{json.dumps(jobs)}</script></body></html>'


def row(name, url, **more):
    return {'name': name, 'kind': 'Job board', 'origin': 'Your list', 'feed': url, 'careers_url': url, 'added': '2026-12-15', **more}


def stores(*rows):
    return SimpleNamespace(name='memory', matches=None, employers=SimpleNamespace(list=lambda active=True: list(rows)))


def nurses(jobs):
    return [job for job in jobs if 'nurse' in job['title'].lower()]


class Added(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        patch = mock.patch('src.paths.DATA', Path(folder.name))
        patch.start()
        self.addCleanup(patch.stop)
        self.asked = []
        self.addCleanup(time_budget.start, None)

    def read(self, boards, pages, **more):
        def fetch(url):
            self.asked.append(url)
            if isinstance(pages.get(url), Exception):
                raise pages[url]
            return pages[url]
        said = io.StringIO()
        with redirect_stdout(said):
            jobs = added_boards.read(SEARCH, boards, fetch=fetch, judge=nurses, **more)
        return jobs, said.getvalue()


class TheList(Added):
    def test_only_the_persons_own_active_boards_at_most_ten_oldest_first(self):
        mine = [row(f'Board {n}', f'https://b{n}.example/jobs?q=nurse', added=f'2026-12-{n + 1:02}') for n in range(12)]
        others = [{**mine[0], 'name': 'Found', 'origin': 'Find employers'}, {**mine[0], 'name': 'A clinic', 'kind': 'Employer'}, row('Odd', 'http://plain.example/')]
        self.assertEqual([one['name'] for one in added_boards.listed(stores(*others, *reversed(mine)))], [f'Board {n}' for n in range(10)])


class TheStore(Added):
    def test_the_row_the_check_gives_is_saved_and_listed_and_read_from_the_lanes_own_thread(self):
        from src.sources import added_board_check
        from src.stores import beside, sqlite
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        store = sqlite.open_store({'JOBADABRA_DATA_DIR': folder.name})
        self.addCleanup(store.matches.db.close)
        with mock.patch.object(careers, '_address', return_value='ok'), redirect_stdout(io.StringIO()):
            said = added_board_check.check(PASTED, SEARCH, fetch=lambda url: page('Night Nurse'), judge=nurses,
                                           decide=lambda topic, items, answers, words: dict.fromkeys(items, answers[0]))
        store.employers.upsert(said['row'])
        here, out = beside.opener(store), []

        def run():
            with here() as own:
                out.extend(added_boards.listed(own))
        thread = threading.Thread(target=run)
        thread.start()
        thread.join()
        self.assertEqual([one['search_url'] for one in out], [PASTED])


class AlwaysOn(Added):
    def test_the_boards_sent_become_the_runs_rows_and_a_removed_one_goes(self):
        """Always on (src/hosted_run.py _boards): the app's list is the list; the site's URL parser wrote the {role} of a path as %7Brole%7D."""
        from src.stores import memory
        employers = memory.open_store().employers
        employers.upsert(row('Old board', 'https://old.example/jobs'))
        employers.upsert({'name': 'A clinic', 'kind': 'Employer', 'origin': 'Find employers', 'active': True})
        sent = [{'url': 'https://harbour.example/jobs/%7Brole%7D?where=Oslo', 'name': 'Harbour Jobs'}, {'url': 'http://plain.example/', 'name': 'Plain'}, {'url': 'nonsense'}]
        self.assertEqual(added_boards.take(sent, employers), ['https://harbour.example/jobs/{role}?where=Oslo'])
        self.assertEqual(sorted(one['name'] for one in employers.list(active=None)), ['A clinic', 'Harbour Jobs'])
        self.assertEqual([one['search_url'] for one in added_boards.listed(SimpleNamespace(employers=employers))], ['https://harbour.example/jobs/{role}?where=Oslo'])
        added_boards.take(None, employers)   # the person removed their last board: nothing sent
        self.assertEqual([one['name'] for one in employers.list(active=None)], ['A clinic'])


class TheRead(Added):
    def test_the_pasted_address_is_read_as_it_is_even_when_it_gives_no_job_that_fits(self):
        board = added_boards.board('Harbour Jobs', PASTED)
        for _ in range(4):   # a found board is dropped after 3 such reads, and its address swapped: never one the person added
            jobs, _ = self.read([board], {PASTED: page('Crane Driver')})
            self.assertEqual([job['title'] for job in jobs], ['Crane Driver'])
        self.assertEqual(set(self.asked), {PASTED}, 'no other address of the board is asked')
        self.assertEqual(board_ideas.load().get('boards') or {}, {}, "never written into the found boards' memory")

    def test_a_refusal_is_said_kept_and_not_asked_twice_and_the_other_boards_are_read(self):
        wall = 'https://wall.example/jobs'
        handed = []
        jobs, said = self.read([added_boards.board('Wall', wall), added_boards.board('Harbour Jobs', PASTED)],
                               {wall: urllib.error.HTTPError(wall, 403, 'no', {}, None), PASTED: page('Night Nurse')}, on_board=handed.append)
        self.assertEqual([job['title'] for job in jobs], ['Night Nurse'])
        self.assertEqual(self.asked.count(wall), 1)
        self.assertIn('Wall 0 job(s), 0 relevant (refuses automated reading)', said)
        self.assertEqual({note['host']: note['state'] for note in added_boards.kept().values()}, {'wall.example': 'browser', 'harbourjobs.example': 'ok'})
        self.assertEqual([[job['title'] for job in found] for found in handed], [['Night Nurse']])

    def test_a_removed_board_leaves_the_cache(self):
        self.read([added_boards.board('Harbour Jobs', PASTED)], {PASTED: page('Night Nurse')})
        other = 'https://other.example/jobs'
        self.read([added_boards.board('Other', other)], {other: page('Night Nurse', host='other.example')})
        self.assertEqual(list(added_boards.kept()), [other])

    def test_a_board_whose_time_is_up_is_not_asked_again(self):
        clock = {'until': 0}
        with self.assertRaises(TimeoutError):
            added_boards.timed(lambda url: self.fail('asked'), clock)(PASTED)


class TheLane(Added):
    def test_the_boards_lane_reads_them_beside_the_others_and_their_next_page_after(self):
        second = f'{PASTED}&page=2'
        pages = {PASTED: page('Night Nurse', more=f'<link rel="next" href="{second.replace("&", "&amp;")}">'), second: page('Ward Nurse')}
        time_budget.start(180)
        levels, judge = [], lambda jobs: levels.append(slots.level()) or nurses(jobs)
        with mock.patch('src.sources.board_reader.read', return_value=iter(())), mock.patch('src.sources.feeds.triage'), \
                mock.patch('src.sources.board_yield.is_relevant', judge), mock.patch('src.sources.board_yield.placed', list), \
                mock.patch.object(careers, 'get_text', side_effect=lambda url: pages[url]), redirect_stdout(io.StringIO()):
            lane = added_boards.beside(boards_first.Beside(SEARCH), stores(row('Harbour Jobs', PASTED)))
            self.assertTrue(lane.done.wait(10))
        self.assertEqual(lane.urls, {'https://harbourjobs.example/job/0-night-nurse', 'https://harbourjobs.example/job/0-ward-nurse'})
        self.assertIn(slots.FIRST, levels, "its questions do not wait behind the search's other calls")

    def test_a_store_that_does_not_answer_stops_nothing_else(self):
        def down(active=True):
            raise OSError('the store is down')
        broken = SimpleNamespace(name='memory', matches=None, employers=SimpleNamespace(list=down))
        time_budget.start(180)
        with mock.patch('src.sources.board_reader.read', return_value=iter(())), redirect_stdout(io.StringIO()) as said:
            self.assertTrue(added_boards.beside(boards_first.Beside(SEARCH), broken).done.wait(10))
        self.assertIn('job boards first skipped', said.getvalue())


class WhatIsShared(Added):
    def test_its_name_and_the_countries_only_and_only_when_it_gave_jobs_that_fit(self):
        wall = 'https://quiet.example/jobs'
        self.read([added_boards.board('Harbour Jobs', PASTED), added_boards.board('Quiet', wall)], {PASTED: page('Night Nurse'), wall: page('Crane Driver')})
        facts = added_boards.facts(countries=['gb'])
        self.assertEqual(facts, [{'host': 'harbourjobs.example', 'kind': 'board_host', 'board': {'countries': ['gb']}}])
        self.assertEqual(site_facts_gate.shareable(facts), facts)
        self.assertEqual(added_boards.facts(countries=['de', 'gb']), facts, 'only where it gave jobs, not every country searched (#4760)')
        self.assertEqual(added_boards.facts(countries=['de']), [])
        self.assertEqual(site_facts_gate.shareable([{**facts[0], 'url': PASTED}]), [], 'a fact with an address is never sent')

    def test_a_board_others_added_is_read_from_its_home_page(self):
        served = {'board_host': {'harbourjobs.example': {'countries': ['gb']}, 'far.example': {'countries': ['fr']}}}
        with mock.patch('src.sources.visits_jobpages.pool_facts', return_value=served):
            found = board_ideas.served(['United Kingdom'])
        self.assertEqual([(one['host'], one['search_url']) for one in found], [('harbourjobs.example', 'https://harbourjobs.example/')])


if __name__ == '__main__':
    unittest.main()

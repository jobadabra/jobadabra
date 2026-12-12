"""The employer finder's open catalogs (src/scout_candidates.py): Wikidata's companies per country, the week they are kept, and what a
harvest keeps. Split out of test_careers.py (12 Dec 2026, file size), with the test of the query's shape added."""
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src import scout, scout_candidates


class CatalogTests(unittest.TestCase):
    def test_wikidata_companies_are_ranked_by_size(self):
        rows = {'results': {'bindings': [{'label': {'value': 'Big AG'}, 'site': {'value': 'https://big.ch'}, 'employees': {'value': '900.0'}},
                                         {'label': {'value': 'Mid AG'}, 'site': {'value': 'https://mid.ch'}, 'employees': {'value': '45'}}]}}
        with tempfile.TemporaryDirectory() as tmp:
            found = list(scout.wikidata_candidates(get=lambda url, **_: rows, cache=Path(tmp) / 'w.json', countries=['Switzerland']))
        self.assertEqual([(c['name'], c['priority']) for c in found], [('Big AG', 60), ('Mid AG', 50)])
        self.assertIn('"Switzerland"@en', scout.WIKIDATA_QUERY)

    def test_no_wikidata_query_walks_the_class_tree_per_organisation_and_the_staffed_list_is_never_cut_before_it_is_sorted(self):
        """12 Dec 2026: the class walk made the service stop Switzerland's and Germany's query at its 60 s limit in every run. A cut inside the
        staffed list would drop the biggest employers at random."""
        for of in ('Q4830453', 'Q16917'):
            for staffed in (True, False):
                query = scout.wikidata_query('Germany', staffed=staffed, of=of)
                with self.subTest(of=of, staffed=staffed):
                    self.assertNotIn('P31/', query)
                    self.assertEqual(query.count('wdt:P279*'), 1, 'the classes are listed once')
                    self.assertEqual(query.count('LIMIT'), 1 if staffed else 2)
                    self.assertLess(query.index('ORDER BY'), query.rindex('LIMIT'))

    def test_wikidata_looks_in_the_countries_of_your_places(self):
        """8 Oct 2026: a search in Lisbon was seeded with Swiss companies only. Wikidata has a head count for 33 Portuguese companies (live,
        8 Oct 2026), so a thin country also gets the companies without one."""
        import urllib.parse
        asked = []
        def get(url, **_):
            query = urllib.parse.unquote(url.split('query=', 1)[1])
            asked.append(query)
            staffed = 'FILTER(?staff >= 30)' in query
            site = 'https://big.pt' if staffed else 'https://small.pt'
            return {'results': {'bindings': [{'label': {'value': 'Big SA'}, 'site': {'value': 'https://big.pt'}, 'employees': {'value': '900'}}]
                                + ([] if staffed else [{'label': {'value': 'Small Lda'}, 'site': {'value': site}}])}}
        with tempfile.TemporaryDirectory() as tmp:
            found = list(scout.wikidata_candidates(get=get, cache=Path(tmp) / 'w.json', countries=['Portugal']))
            self.assertEqual([(c['name'], c['origin']) for c in found], [('Big SA', 'Wikidata: companies in Portugal'), ('Small Lda', 'Wikidata: companies in Portugal')])
            self.assertTrue(all('"Portugal"@en' in query and 'wd:Q39' not in query for query in asked))
            self.assertEqual(len(asked), 2)
            self.assertEqual(sorted(p.name for p in Path(tmp).iterdir()), ['w-portugal-all.json', 'w-portugal.json'])   # Switzerland's file untouched
            list(scout.wikidata_candidates(get=get, cache=Path(tmp) / 'w.json', countries=['Portugal']))
            self.assertEqual(len(asked), 2, 'kept a week, per country')

    def test_a_big_country_also_gets_its_companies_without_a_head_count(self):
        """18 Oct 2026 (owner): small companies and startups in every country, behind the bigger ones."""
        import urllib.parse
        big = [{'label': {'value': f'Co {i}'}, 'site': {'value': f'https://c{i}.de'}, 'employees': {'value': '50'}} for i in range(250)]
        def get(url, **_):
            staffed = 'FILTER(?staff >= 30)' in urllib.parse.unquote(url)
            return {'results': {'bindings': big if staffed else big[:1] + [{'label': {'value': 'Zauber'}, 'site': {'value': 'https://zauber.tech'}}]}}
        with tempfile.TemporaryDirectory() as tmp:
            found = list(scout.wikidata_candidates(get=get, cache=Path(tmp) / 'w.json', countries=['Germany']))
        self.assertEqual(len(found), 251)
        self.assertEqual((found[-1]['name'], found[-1]['priority']), ('Zauber', 45))

    def test_one_country_down_leaves_the_others_and_no_country_means_switzerland(self):
        rows = {'results': {'bindings': [{'label': {'value': f'Co {i}'}, 'site': {'value': f'https://c{i}.ch'}, 'employees': {'value': '50'}} for i in range(250)]}}
        def get(url, **_):
            if 'Atlantis' in urllib.parse.unquote(url):
                raise TimeoutError('slow')
            return rows
        import urllib.parse
        with tempfile.TemporaryDirectory() as tmp:
            found = list(scout.wikidata_candidates(get=get, cache=Path(tmp) / 'w.json', countries=['Atlantis', 'Switzerland']))
        self.assertEqual(len(found), 250)
        with mock.patch.object(scout_candidates, 'load_search_config', return_value={'locations': {'top_tier': ['Planet X']}}), \
                mock.patch('src.places.load', return_value={}):
            self.assertEqual(scout.search_countries(), ['Switzerland'])

    def test_wikidata_list_is_kept_a_week_and_reused_when_the_service_fails(self):
        from datetime import datetime, timedelta, timezone
        rows = {'results': {'bindings': [{'label': {'value': 'Big AG'}, 'site': {'value': 'https://big.ch'}}]}}
        asked = []
        def get(url, timeout=30):
            asked.append(timeout)
            return rows
        def down(url, timeout=30):
            raise TimeoutError('The read operation timed out')
        start = datetime(2026, 10, 7, tzinfo=timezone.utc)
        with tempfile.TemporaryDirectory() as tmp:
            cache = Path(tmp) / 'cache' / 'w.json'
            self.assertEqual(len(scout.wikidata_rows(get, cache, clock=lambda: start)), 1)
            self.assertGreaterEqual(asked[0], 90)                                    # the service stops a query at 60 s; the rest is its queue
            scout.wikidata_rows(get, cache, clock=lambda: start + timedelta(days=3))
            self.assertEqual(len(asked), 1)                                          # within the week: no second query
            later = lambda: start + timedelta(days=8)
            self.assertEqual(scout.wikidata_rows(down, cache, clock=later), rows['results']['bindings'])   # stale, but better than none
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(TimeoutError):                                    # nothing kept yet: the source is skipped as before
                scout.wikidata_rows(down, Path(tmp) / 'w.json', clock=lambda: start)

    def test_harvest_keeps_the_website_and_upgrades_an_older_table(self):
        db = sqlite3.connect(':memory:')
        db.row_factory = sqlite3.Row
        db.execute('CREATE TABLE scout_candidates (key TEXT PRIMARY KEY, name TEXT NOT NULL, origin TEXT NOT NULL, priority INTEGER NOT NULL, '
                   "tier TEXT NOT NULL DEFAULT 'Standard', ats TEXT, slug TEXT, careers TEXT, status TEXT NOT NULL DEFAULT 'pending', quality INTEGER, "
                   'stats_json TEXT, added_at TEXT NOT NULL, checked_at TEXT, next_check TEXT)')
        db.execute("INSERT INTO scout_candidates (key, name, origin, priority, added_at) VALUES ('acme', 'Acme', 'Hacker News', 60, 'x')")
        scout.harvest(db, {'excluded': []}, [lambda: [dict(name='Acme', origin='SwissDevJobs employer', priority=88, website='https://acme.ch'),
                                                       dict(name='Beta AG', origin='SwissDevJobs employer', priority=88, website='https://beta.ch')]])
        rows = {r['name']: r['website'] for r in db.execute('SELECT name, website FROM scout_candidates')}
        self.assertEqual(rows, {'Acme': 'https://acme.ch', 'Beta AG': 'https://beta.ch'})   # the known name learns its address; the new one is added


if __name__ == '__main__':
    unittest.main()

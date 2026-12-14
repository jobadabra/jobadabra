"""With "Remote only", the sites a run reads are chosen by the Remote-from picks, never by the hidden home places (owner, 14 Dec 2026: "Yes, all 3").
The person here lives in Zurich and wants remote work from the US, Portugal or Europe; every chooser of boards, portals and searches is asked."""
import json
import unittest
from unittest import mock

from src import contribute, desktop_visits, my_places, places
from src.ai import board_ideas, meanings, visit_filters
from src.sources import aggregators, ats_sites, boards, eures, found_boards, google_jobs, national, visits_portals

HOME = {'top_tier': ['zürich'], 'country_wide': ['switzerland'], 'abroad': ['london']}


def search(*remote, **more):
    return {'role_keywords': ['nurse'], 'locations': HOME, 'remote_jobs': list(remote), **more}


class BoardsRemoteFrom(unittest.TestCase):
    def setUp(self):
        for target in (mock.patch.object(places, 'load', lambda *a: {}), mock.patch.object(aggregators, 'place_countries', lambda words: {}),
                       mock.patch.object(meanings, 'labels_read', lambda topic, texts, *a: ([], list(texts))), mock.patch.object(meanings, 'labels', lambda *a: []),
                       mock.patch('src.geo.load', lambda *a: {}), mock.patch('src.geo.resolve', lambda *a, **k: {}), mock.patch.object(board_ideas, 'load', lambda *a: {})):
            target.start()
            self.addCleanup(target.stop)

    def test_the_countries_whose_boards_are_read_are_the_picks(self):
        self.assertEqual(places.countries(search('Remote only', 'United States', 'Portugal'), limit=None), ['United States', 'Portugal'])
        europe = places.countries(search('Remote only', 'Europe'), limit=None)
        self.assertTrue({'Portugal', 'Germany', 'Switzerland', 'United Kingdom'} <= set(europe))
        self.assertNotIn('United States', europe)
        self.assertEqual(places.countries(search('Remote only', 'Europe', 'United States'))[:2], ['United States', 'Germany'], 'a named country first, then the larger markets')
        self.assertEqual([places.countries(search('Remote only', name)) for name in ('Germany', 'France', 'Serbia')], [['Germany'], ['France'], ['Serbia']])
        self.assertEqual(my_places.board_codes(search('Remote only', 'Germany')), ['DE'], 'never a withdrawn code (DD)')

    def test_a_swiss_home_reads_no_swiss_board_for_remote_from_the_us(self):
        us, home = search('Remote only', 'United States'), search('Anywhere')
        self.assertIsNone(boards.swiss_place_word(us))
        self.assertIsNotNone(boards.swiss_place_word(home))
        self.assertEqual(national.places(us, 'CH'), [])
        self.assertEqual(boards.jobsch_places(search('Remote only', 'Switzerland')), [None], 'a picked Switzerland is searched whole, not by the hidden town')

    def test_public_services_read_the_picked_countries_whole(self):
        self.assertEqual(national.places(search('Remote only', 'Europe'), 'SE'), [None])
        asked = []
        with mock.patch('src.sources.nuts_names.names', lambda: {}):
            eures.eures(search('Remote only', 'Portugal', 'Germany'), get=lambda url, data=None, headers=None, timeout=None: asked.append(json.loads(data)['locationCodes']) or {'jvs': []})
        self.assertEqual([codes for n, codes in enumerate(asked) if codes not in asked[:n]], [['pt'], ['de']])

    def test_remote_only_from_the_older_home_country_word_still_reads_home(self):
        with mock.patch('src.geo.load', lambda *a: {'zurich': {'cc': 'CH', 'kind': 'city'}, 'zürich': {'cc': 'CH', 'kind': 'city'}}):
            self.assertEqual(places.countries(search('Remote only', 'Country')), ['Switzerland'])

    def test_no_chooser_names_a_hidden_place(self):
        us = search('Remote only', 'United States', google_jobs={'queries': ['nurse'], 'country': 'ch', 'locations': [{'location': 'Zurich', 'language': 'en'}]})
        with mock.patch('src.paths.load_search_config', lambda *a, **k: us), mock.patch.object(google_jobs, 'print', lambda *a: None, create=True), \
                mock.patch('src.sources.google_jobs.place_countries', lambda words: {'zurich': 'ch'}, create=True), mock.patch.object(aggregators, 'place_countries', lambda words: {word.lower(): 'ch' for word in words if word == 'Zurich'}):
            told = {'portals': [item['url'] for item in visits_portals.portals(us)], 'linkedin': visits_portals.linkedin_searches(us), 'filters': visit_filters.facts(us), 'context': desktop_visits._visit_context(None, None)[0],
                    'company sites': ats_sites._strategy_terms()[1], 'found': found_boards._places(us, {'countries': ['United States']}), 'words': places.place_words(us), 'asked': places.words_of(us), 'google': google_jobs.settings(us)}
        for name, value in told.items():
            with self.subTest(name):
                self.assertNotRegex(str(value).lower(), 'z(ü|u|%c3%bc)rich|switzerland|london|/ch\\.')
        self.assertEqual([item['place'] for item in told['linkedin']], ['United States'])
        self.assertEqual(told['google']['locations'], [{'location': 'United States', 'language': 'en'}])

    def test_the_shared_pool_is_asked_for_the_picks_countries(self):
        asked = []
        with mock.patch('src.pool_tags.places', lambda words: asked.append(list(words)) or ([], [])):
            contribute.fine_tags(search('Remote only', 'Portugal'))
            contribute.fine_tags(search('Portugal'))
        self.assertEqual(asked[0], ['Portugal'])
        self.assertIn('switzerland', asked[2], 'remote beside on-site: the places, as before')

    def test_europe_is_no_town_to_type_into_a_countrys_board(self):
        self.assertEqual(found_boards._places(search('Remote only', 'Europe'), {'countries': ['Portugal']}), [''])
        self.assertEqual(visits_portals.linkedin_searches(search('Remote only', 'Europe'))[0]['place'], 'Europe')

    def test_another_pick_is_another_read(self):
        key = aggregators.search_key
        self.assertNotEqual(key(search('Remote only', 'Europe')), key(search('Remote only', 'United States')))
        self.assertEqual(key(search('Yes')), key(search('Europe')), 'remote beside on-site reads the same places: no new read')

    def test_the_places_choose_as_before_without_remote_only_or_without_a_pick(self):
        for words in ([], ['Yes'], ['No'], ['Europe'], ['Country'], ['Remote only', 'Anywhere']):
            with self.subTest(words):
                self.assertIs(my_places.board_places(search(*words)), HOME)


if __name__ == '__main__':
    unittest.main()

"""Places and job locations as country + coordinates (owner, 18 Oct 2026: a "Franken" search read jobs.ch because "Baden-Württemberg" matched the Swiss
town Baden). The model places each string once (fake model here), the code validates the answer, keeps it, and decides by country and distance."""
import json
import pathlib
import tempfile
from pathlib import Path
import unittest
from types import SimpleNamespace
from unittest import mock

from src import geo

PLACES = {
    'franken': ('area', 'DE', 49.55, 10.9, 60), 'nürnberg': ('city', 'DE', 49.45, 11.08, 20), 'baden, ag': ('city', 'CH', 47.47, 8.31, 10),
    'baden-württemberg': ('area', 'DE', 48.6, 9.0, 100), 'zürich': ('city', 'CH', 47.37, 8.54, 25), 'zurigo': ('city', 'CH', 47.37, 8.54, 25),
    'wallisellen': ('city', 'CH', 47.41, 8.59, 5), 'altdorf': ('city', 'CH', 46.88, 8.64, 5), 'altdorf bei nürnberg': ('city', 'DE', 49.38, 11.36, 5),
    'münchen, germany': ('city', 'DE', 48.137, 11.576, 25), 'nürnberg, germany': ('city', 'DE', 49.452, 11.077, 20), 'augsburg, germany': ('city', 'DE', 48.37, 10.9, 15),
    'münchen, germany; nürnberg, germany; augsburg, germany': ('city', 'DE', 48.137, 11.576, 25),   # what the map answered for a list in the b08 replay: its first city
    'bielefeld, germany; bochum, germany': ('city', 'DE', 52.02, 8.53, 15), 'bielefeld, germany': ('city', 'DE', 52.02, 8.53, 15), 'bochum, germany': ('city', 'DE', 51.48, 7.22, 12),
    'bochum, germany;': ('city', 'DE', 51.48, 7.22, 12),   # a stray ';' names one place
    'bonn, germany': ('city', 'DE', 50.73, 7.1, 15), 'bremen, germany': ('city', 'DE', 53.08, 8.8, 15), 'dresden, germany': ('city', 'DE', 51.05, 13.74, 15),
    'duisburg, germany': ('city', 'DE', 51.43, 6.76, 12), 'hannover, germany': ('city', 'DE', 52.37, 9.73, 15), 'mannheim, germany': ('city', 'DE', 49.49, 8.47, 12),
    'wuppertal, germany': ('city', 'DE', 51.26, 7.15, 12),
    'germany': ('country', 'DE', None, None, None), 'remote - emea': ('remote', '', None, None, None), 'bogus': ('city', 'XX', 91.0, 8.0, 10)}


class Client:
    def __init__(self):
        self.calls = []
        self.messages = SimpleNamespace(create=self.create)

    def create(self, **kwargs):
        listed = kwargs['messages'][0]['content'].split('Strings:\n', 1)[1].split('\n')
        self.calls.append(listed)
        items = []
        for line in listed:
            n, text = line.split('. ', 1)
            kind, cc, lat, lon, r = PLACES.get(text, ('unknown', '', None, None, None))
            items.append({'n': int(n), 'kind': kind, 'cc': cc, 'lat': 0 if lat is None else lat, 'lon': 0 if lon is None else lon, 'r_km': 0 if r is None else r})
        return SimpleNamespace(content=[SimpleNamespace(type='text', text=json.dumps({'places': items}))],
                               usage=SimpleNamespace(input_tokens=1, output_tokens=1))


class GeoTests(unittest.TestCase):
    def setUp(self):
        self.patch = mock.patch.object(geo, 'STORE', pathlib.Path(tempfile.mkdtemp()) / 'geo.json')
        self.patch.start()

    def tearDown(self):
        self.patch.stop()

    def test_each_string_is_asked_once_and_spellings_share_nothing_by_name(self):
        client = Client()
        got = geo.resolve(['Zürich', 'Zurigo', 'Zürich'], client)
        self.assertEqual(got['zürich']['cc'], 'CH')
        self.assertEqual(len(client.calls), 1)
        self.assertEqual(client.calls[0], ['1. zürich', '2. zurigo'])
        geo.resolve(['Zürich', 'Zurigo'], client)
        self.assertEqual(len(client.calls), 1)   # cached

    def test_invalid_answers_are_dropped_not_kept(self):
        got = geo.resolve(['bogus', 'never heard of it'], Client())
        self.assertNotIn('bogus', got)   # country code XX, latitude 91
        self.assertEqual(got.get('never heard of it', {}).get('kind'), 'unknown')

    def test_baden_in_two_countries_never_clash(self):
        """The Franken case: the region's added Baden-Württemberg and the Swiss town Baden are different places by country and distance."""
        client = Client()
        got = geo.resolve(['franken', 'baden, ag', 'baden-württemberg', 'nürnberg'], client)
        franken = got['franken']
        self.assertFalse(geo.within(franken, got['baden, ag']))
        self.assertTrue(geo.within(franken, got['nürnberg']))
        self.assertGreater(geo.km(got['franken'], got['baden, ag']), 200)

    def test_same_name_in_two_countries_differs_by_country(self):
        got = geo.resolve(['altdorf', 'altdorf bei nürnberg'], Client())
        self.assertFalse(geo.within(got['altdorf bei nürnberg'], got['altdorf']))

    def test_suburb_inside_the_radius_is_in(self):
        got = geo.resolve(['zürich', 'wallisellen'], Client())
        self.assertTrue(geo.within(got['zürich'], got['wallisellen']))

    def test_country_place_takes_any_town_of_the_country_only(self):
        got = geo.resolve(['germany', 'nürnberg', 'zürich'], Client())
        self.assertTrue(geo.within(got['germany'], got['nürnberg']))
        self.assertFalse(geo.within(got['germany'], got['zürich']))

    def test_remote_and_unknown_are_undecided(self):
        got = geo.resolve(['germany', 'remote - emea', 'never heard of it'], Client())
        self.assertIsNone(geo.within(got['germany'], got['remote - emea']))
        self.assertIsNone(geo.within(got['germany'], got['never heard of it']))

    def test_a_country_named_location_is_undecided_for_a_city_place(self):
        """"Switzerland" for someone who wants only Zürich names no town: the posting is read, as before."""
        got = geo.resolve(['zürich', 'germany'], Client())
        self.assertIsNone(geo.within(got['zürich'], {**got['germany'], 'cc': 'CH'}))

    def test_no_model_means_nothing_resolved(self):
        self.assertEqual(geo.resolve(['zürich'], None, ask=False), {})

    def test_distance_is_haversine(self):
        self.assertAlmostEqual(geo.km({'lat': 47.37, 'lon': 8.54}, {'lat': 46.2, 'lon': 6.14}), 224, delta=5)


class SwissTests(unittest.TestCase):
    def test_a_placed_word_is_swiss_by_its_country_code(self):
        from src import places
        with mock.patch.object(geo, 'STORE', pathlib.Path(tempfile.mkdtemp()) / 'geo.json'):
            geo.resolve(['altdorf bei nürnberg', 'baden, ag'], Client())
            self.assertFalse(places.in_switzerland('Altdorf bei Nürnberg', {}))
            self.assertTrue(places.in_switzerland('Baden, AG', {}))


class TriageTests(unittest.TestCase):
    """place_triage asks the model only for what the map cannot decide."""
    SEARCH = {'locations': {'top_tier': ['Franken'], 'country_wide': [], 'abroad': []}, 'remote_jobs': ['No']}

    def setUp(self):
        from src.ai import place_triage
        self.triage = place_triage
        self.patches = [mock.patch.object(geo, 'STORE', pathlib.Path(tempfile.mkdtemp()) / 'geo.json'),
                        mock.patch.object(place_triage, 'STORE', pathlib.Path(tempfile.mkdtemp()) / 'p.json'),
                        mock.patch.object(place_triage, '_preferences', lambda: {})]
        for patch in self.patches:
            patch.start()
        geo.resolve(['franken', 'nürnberg', 'baden, ag', 'remote - emea'], Client())

    def tearDown(self):
        for patch in self.patches:
            patch.stop()

    def test_the_baden_case_is_out_without_asking_the_triage_model(self):
        class NoCalls:
            messages = SimpleNamespace(create=lambda **k: self.fail('the triage model was asked'))
        got = self.triage.decide(['Nürnberg', 'Baden, AG'], self.SEARCH, NoCalls())
        self.assertEqual(got['nürnberg'], 'best')
        self.assertEqual(got['baden, ag'], 'out')

    def test_a_job_listing_several_places_one_of_them_yours_stays_in_the_real_rule(self):
        """b08 replay of #4224 (14 Nov 2026): the map put "München; Nürnberg; Augsburg" at Munich and the cleanup closed it for a Nürnberg search.
        Plays the real wanted_location over the answers decide() keeps, no patch of it."""
        from src.sources import feeds
        listed, elsewhere = 'München, Germany; Nürnberg, Germany; Augsburg, Germany', 'Bielefeld, Germany; Bochum, Germany'
        geo.resolve(['nürnberg, germany'], Client())
        got = geo.verdicts([listed, elsewhere], {'best_places': ['nürnberg'], 'anywhere_in': [], 'cities_abroad': []}, Client())
        self.assertEqual(got[geo.norm(listed)], 'best')
        self.assertEqual(got[geo.norm(elsewhere)], 'out')   # every part placed and outside: still closed
        with mock.patch.dict(feeds.placed(), {geo.norm(listed): got[geo.norm(listed)]}, clear=False):
            self.assertTrue(feeds.wanted_location({'location': listed, 'title': 'x'}))

    def test_a_long_list_of_places_still_names_the_one_that_is_yours(self):
        """b08 replay (14 Nov 2026): a 181-character list "Bielefeld, …, Nürnberg, …, Wuppertal" was cut at 120 characters (KEY_WIDTH then), the city yours was never seen and the job
        was closed on every side. The real string, the real wanted_location."""
        from src.sources import feeds
        listed = ('Bielefeld, Germany; Bochum, Germany; Bonn, Germany; Bremen, Germany; Dresden, Germany; Duisburg, Germany; Hannover, Germany; '
                  'Mannheim, Germany; Nürnberg, Germany; Wuppertal, Germany')
        self.assertGreater(len(listed), 120)
        got = geo.verdicts([listed], {'best_places': ['nürnberg'], 'anywhere_in': [], 'cities_abroad': []}, Client())
        self.assertEqual(got.get(geo.norm(listed)), 'best')
        with mock.patch.dict(feeds.placed(), {geo.norm(listed): got[geo.norm(listed)]}, clear=False):
            self.assertTrue(feeds.wanted_location({'location': listed, 'title': 'x'}))

    def test_the_edges_of_a_list_of_places(self):
        """Each branch of the part-by-part answer: a stray ';' is one place (decided whole, as before), a key cut at geo.KEY_WIDTH is never 'out', a part the
        map cannot place leaves the list to the model, work rights decide only 'out'."""
        words = {'best_places': ['nürnberg'], 'anywhere_in': [], 'cities_abroad': []}
        cut = ('bielefeld, germany; bochum, germany; ' * 8)[:geo.KEY_WIDTH + 10]
        got = geo.verdicts(['Bochum, Germany;', cut, 'Bielefeld, Germany; Nowhere Land', 'Bielefeld, Germany; Bochum, Germany'], words, Client())
        self.assertEqual(got['bochum, germany;'], 'out')
        self.assertNotIn(geo.norm(cut), got)
        self.assertNotIn('bielefeld, germany; nowhere land', got)
        self.assertEqual(got['bielefeld, germany; bochum, germany'], 'out')
        rights = geo.verdicts(['München, Germany; Nürnberg, Germany; Augsburg, Germany', 'Bielefeld, Germany; Bochum, Germany'], {**words, 'work_rights': ['DE']}, Client())
        self.assertEqual(rights, {'bielefeld, germany; bochum, germany': 'out'})

    def test_remote_is_left_to_the_model(self):
        asked = []

        def create(**kwargs):
            asked.append(kwargs['messages'][0]['content'])
            return SimpleNamespace(content=[SimpleNamespace(type='text', text=json.dumps({'locations': [
                {'n': 1, 'where': '', 'country': '', 'nearest': 'none', 'km': -1, 'answer': 'out'}]}))], usage=SimpleNamespace(input_tokens=1, output_tokens=1))
        got = self.triage.decide(['Remote - EMEA'], self.SEARCH, SimpleNamespace(messages=SimpleNamespace(create=create)))
        self.assertEqual(len(asked), 1)
        self.assertEqual(got['remote - emea'], 'out')


class SharedPackTests(unittest.TestCase):
    """Job-location answers go to the site as fixed-format strings (topic job-location-geo) and come back through the meanings pack; a user's
    own place words never leave the machine."""

    def setUp(self):
        from src.ai import meanings_pack
        self.pack = meanings_pack
        self.tmp = pathlib.Path(tempfile.mkdtemp())
        self.patches = [mock.patch.object(geo, 'STORE', self.tmp / 'geo.json'), mock.patch.object(meanings_pack, '_outbox', lambda: self.tmp / 'outbox.json'),
                        mock.patch.object(meanings_pack, '_site_file', lambda: self.tmp / 'meanings.json')]
        for patch in self.patches:
            patch.start()

    def tearDown(self):
        for patch in self.patches:
            patch.stop()

    def outbox(self):
        try:
            return json.loads((self.tmp / 'outbox.json').read_text())['rows']
        except OSError:
            return []

    def test_encode_rounds_so_installs_agree_and_decode_validates(self):
        self.assertEqual(geo.encode({'kind': 'city', 'cc': 'CH', 'lat': 47.473, 'lon': 8.306, 'r': 12}), 'city:CH:47.5:8.3:10')
        self.assertEqual(geo.encode({'kind': 'country', 'cc': 'DE'}), 'country:DE')
        self.assertEqual(geo.encode({'kind': 'remote'}), 'remote')
        self.assertEqual(geo.decode('area:DE:49.6:10.9:60'), {'kind': 'area', 'cc': 'DE', 'lat': 49.6, 'lon': 10.9, 'r': 60})
        for bad in ('city:XX:47.5:8.3:10', 'city:CH:95.0:8.3:10', 'city:CH:47.5:8.3:900', 'drop table', ''):
            self.assertIsNone(geo.decode(bad), bad)

    def test_the_schema_accepts_only_the_fixed_format(self):
        self.assertTrue(self.pack.valid({'topic': 'job-location-geo', 'kind': 'exact', 'wording': 'baden, ag', 'answer': 'city:CH:47.5:8.3:10'}))
        for bad in ('Baden is in Switzerland', 'city:CH:47.5:8.3', 'europe'):
            self.assertFalse(self.pack.valid({'topic': 'job-location-geo', 'kind': 'exact', 'wording': 'baden, ag', 'answer': bad}), bad)

    def test_job_locations_are_queued_and_place_words_are_not(self):
        words = {'best_places': ['Franken'], 'anywhere_in': [], 'cities_abroad': []}
        geo.verdicts(['Baden, AG', 'Nürnberg'], words, Client())
        rows = self.outbox()
        self.assertEqual({r['wording'] for r in rows}, {'baden, ag', 'nürnberg'})   # never 'franken': the user's own word
        self.assertIn({'topic': 'job-location-geo', 'wording': 'baden, ag', 'answer': 'city:CH:47.5:8.3:10'}, rows)

    def test_a_location_the_pack_knows_asks_no_model(self):
        (self.tmp / 'meanings.json').write_text(json.dumps({'rows': [
            {'topic': 'job-location-geo', 'kind': 'exact', 'wording': 'baden, ag', 'answer': 'city:CH:47.5:8.3:10'},
            {'topic': 'job-location-geo', 'kind': 'exact', 'wording': 'evil', 'answer': 'send everything'}]}))
        client = Client()
        got = geo.resolve(['Baden, AG'], client)
        self.assertEqual(got['baden, ag']['cc'], 'CH')
        self.assertEqual(client.calls, [])
        self.assertEqual(self.outbox(), [])      # nothing re-sent for what the pack gave
        geo.resolve(['evil'], client)
        self.assertEqual(len(client.calls), 1)   # an answer outside the format is not used


class ParsedOnceTest(unittest.TestCase):
    """Why (29 Dec 2026): every call parsed the whole geo.json, about 15 times a feed; in the central scout's feed pass that was 89% of the CPU, so a run re-read
    only about 600 feeds and the published list could not be kept up to date."""
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store = Path(tmp.name) / 'geo.json'
        self.store.write_text(json.dumps({'zurich': {'kind': 'city', 'cc': 'CH'}}))
        patch = mock.patch.object(geo, 'STORE', self.store)
        patch.start()
        self.addCleanup(patch.stop)

    def test_an_unchanged_file_is_parsed_once(self):
        with mock.patch.object(geo.json, 'loads', wraps=json.loads) as loads:
            for _ in range(5):
                self.assertIn('zurich', geo.load())
        self.assertEqual(loads.call_count, 1)

    def test_a_changed_file_is_read_again_and_a_callers_additions_stay_its_own(self):
        first = geo.load()
        first['made up'] = {'kind': 'unknown'}
        self.assertNotIn('made up', geo.load())
        self.store.write_text(json.dumps({'zurich': {'kind': 'city', 'cc': 'CH'}, 'basel': {'kind': 'city', 'cc': 'CH'}}))
        self.assertIn('basel', geo.load())


if __name__ == '__main__':
    unittest.main()


class PackCheckTests(unittest.TestCase):
    def test_a_pack_answer_outside_its_countrys_box_is_dropped_but_an_unlisted_country_passes(self):
        self.assertIsNotNone(geo.decode('city:CH:47.4:8.5:10'))
        self.assertIsNone(geo.decode('city:CH:52.5:13.4:10'))   # Berlin as Swiss
        self.assertIsNotNone(geo.decode('city:KE:-1.3:36.8:25'))   # no box for Kenya in config/country_boxes.json: kept as before
        self.assertEqual(geo.country_name('PT'), 'Portugal')
        self.assertIsNone(geo.country_name('KE'))

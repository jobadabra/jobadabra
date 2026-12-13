"""A search parses each of the person's place words once and asks the place pattern once per location, however many jobs it checks.
Why (14 Dec 2026, owner's runs of 13 Dec: "39 of 2,283 sites searched"): every job with a vague place parsed all ~100 place words again; the scorer beside the
search did it for the whole list at each pick, so choosing the employers took 62 s of a read that stops at 67 s. Counts, never seconds."""
import re
import unittest
from unittest import mock

from src import places
from src.ai import place_triage
from src.sources import feeds

SEARCH = {'locations': {'top_tier': ['z[uü]rich', 'krak[oó]w'], 'country_wide': ['lisb(on|oa)'], 'abroad': ['m(ü|ue)nchen|munich', r'st\.? ?gallen']},
          'remote_excluded_regions': []}


class PlaceWordsOnce(unittest.TestCase):
    def setUp(self):
        places.forget()
        feeds.mention_of.cache_clear()
        self.addCleanup(places.forget)
        self.addCleanup(feeds.mention_of.cache_clear)

    def test_many_vague_jobs_parse_each_place_word_once(self):
        with mock.patch.object(places, '_spellings', wraps=places._spellings) as parsed:
            for n in range(200):
                place_triage.cannot_hold_places(f'country {n}', SEARCH)
        asked = [call.args[0] for call in parsed.call_args_list]
        self.assertEqual(sorted(asked), sorted(set(asked)), 'a place word was parsed twice')
        self.assertTrue(asked)

    def test_the_words_are_the_same_the_second_time_and_a_caller_cannot_change_them(self):
        first = places.spellings('lisb(on|oa)')
        self.assertEqual(first, ['lisbon', 'lisboa'])
        first.append('gone wrong')
        self.assertEqual(places.spellings('lisb(on|oa)'), ['lisbon', 'lisboa'])

    def test_a_real_pattern_stays_no_name(self):
        self.assertIsNone(places.spellings(r'st\.? ?gallen'))
        self.assertIsNone(places.spellings(r'st\.? ?gallen'))

    def test_a_location_is_matched_once_per_pattern(self):
        one, other = re.compile('zurich', re.I), re.compile('bern', re.I)
        for _ in range(50):
            self.assertTrue(feeds.mentions(one, 'Zürich'))
            self.assertFalse(feeds.mentions(other, 'Zürich'))
        self.assertEqual(feeds.mention_of.cache_info().misses, 2)
        self.assertFalse(feeds.mentions(one, ''))
        self.assertFalse(feeds.mentions(one, None))


if __name__ == '__main__':
    unittest.main()

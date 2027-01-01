"""The place a job page with no job data is given: a place's name as a name, not a word of the text that happens to spell one. Real case, 1 Jan
2027: a Basel posting was listed under "Basel, Switzerland, Nice" because it says "Nice to have"."""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from src.paths import place_regex
from src.sources import careers


def places(*lines, title='Platform Engineer'):
    markup = f'<h1>{title}</h1>' + ''.join(f'<p>{line}</p>' for line in lines)
    with mock.patch.object(careers, '_places', lambda: place_regex(['Basel', 'Switzerland', 'Nice', 'Zurich'])):
        return careers.job_from_page(markup, 'https://example.test/job/1')['location']


class PagePlaces(unittest.TestCase):
    def test_a_word_that_opens_a_sentence_of_ordinary_text_is_no_place(self):
        self.assertEqual(places('You work in Basel.', 'Nice to have: experience with containers'), 'Basel')
        self.assertEqual(places('Requirements • Nice to have a degree', 'Based in Switzerland'), 'Switzerland')
        self.assertEqual(places('- Nice if you know Go'), '')
        self.assertEqual(places('● Nice to have a degree'), '')

    def test_case_is_judged_where_places_are_read(self):
        self.assertEqual(places('NICE TO HAVE', 'A DEGREE. ' * 700, 'and a footnote'), 'Nice')   # all capitals where read: as before

    def test_a_word_written_small_is_no_place(self):
        self.assertEqual(places('We are nice people in Basel'), 'Basel')

    def test_a_place_named_as_one_stays(self):
        self.assertEqual(places('Location: Nice, France'), 'Nice')
        self.assertEqual(places('Nice, France'), 'Nice')
        self.assertEqual(places('Our office is in Nice and we meet weekly'), 'Nice')
        self.assertEqual(places('Nice'), 'Nice')
        self.assertEqual(places('ZURICH', 'We build tools.'), 'Zurich')

    def test_a_page_written_all_small_or_all_capitals_is_read_as_before(self):
        self.assertEqual(places('we hire in basel and zurich', title='platform engineer'), 'Basel, Zurich')


if __name__ == '__main__':
    unittest.main()

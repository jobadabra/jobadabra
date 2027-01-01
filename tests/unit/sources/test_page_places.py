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
    with mock.patch.object(careers, '_places', lambda: place_regex(['Basel', 'Switzerland', 'Nice', 'Zurich', 'Reading', 'Split'])):
        return careers.job_from_page(markup, 'https://example.test/job/1')['location']


class PagePlaces(unittest.TestCase):
    def test_a_name_that_is_also_a_word_is_no_place_where_it_opens_ordinary_text(self):
        self.assertEqual(places('You work in Basel.', 'Nice to have: experience with containers'), 'Basel')
        self.assertEqual(places('Requirements • Nice to have a degree', 'Based in Switzerland'), 'Switzerland')
        for line in ('- Nice if you know Go', '● Nice to have a degree', 'Nice To Have', 'Nice-to-have skills', 'Reading, writing and speaking',
                     'What we ask: Split shifts'):
            self.assertEqual(places(line), '', line)

    def test_any_other_place_counts_where_it_opens_a_sentence(self):
        self.assertEqual(places('Zurich is our office.'), 'Zurich')
        self.assertEqual(places('Our team is small. Basel offers great transport'), 'Basel')

    def test_a_word_written_small_is_no_place(self):
        self.assertEqual(places('We are nice people in Basel'), 'Basel')

    def test_a_place_named_as_one_stays(self):
        for line in ('Location: Nice, France', 'Nice, France', 'Our office is in Nice and we meet weekly', 'Nice', 'Nice | Full-time',
                     'Nice – France', 'Nice - France'):
            self.assertEqual(places(line), 'Nice', line)
        self.assertEqual(places('ZURICH', 'We build tools.'), 'Zurich')

    def test_a_page_written_all_small_or_all_capitals_is_read_as_before(self):
        self.assertEqual(places('we hire in basel and zurich', title='platform engineer'), 'Basel, Zurich')

    def test_a_word_name_counts_after_a_label_that_names_a_place(self):
        for line in ('Location: Nice or remote', 'Standort : Nice und Umgebung', 'Lieu: Nice ou télétravail'):
            self.assertEqual(places(line), 'Nice', line)
        self.assertEqual(places('What we ask: Split shifts'), '')
        self.assertEqual(places('Location:', 'Nice or remote'), 'Nice')
        for markup in ('<h2>Location:</h2><p>Nice or remote</p>', '<p><strong>Location:</strong></p><p>Nice or remote</p>', '<h3>Office</h3><ul><li>Nice or remote</li></ul>'):
            self.assertEqual(places(markup), 'Nice', markup)
        self.assertEqual(places('<h2>What we ask</h2><p>Split shifts</p>'), '')

    def test_case_is_judged_where_places_are_read(self):
        self.assertEqual(places('NICE TO HAVE', 'A DEGREE. ' * 700, 'and a footnote', title='PLATFORM ENGINEER'), 'Nice')   # all capitals where read


if __name__ == '__main__':
    unittest.main()

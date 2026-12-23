"""The kit's permit answers come from the person's table, on the same cases as the form fill's (app-core/test/work-answer.test.js)."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src import paths, work_answer, work_rights

EU = ['DE', 'FR', 'CH']


def table(status, nationality=()):
    return {'nationality': list(nationality), 'rows': [{'codes': EU, 'status': status}, {'codes': ['GB'], 'status': 'no, needs sponsorship'}]}


def ask(asks, countries, searched=False):
    return {'field': 'q', 'asks': asks, 'countries': countries, 'searched': searched, 'yes': 'Yes', 'no': 'No'}


class FromTheTable(unittest.TestCase):
    def test_both_directions_for_every_status(self):
        cases = [('yes, freely', False, True), ('yes, with a permit', True, True), ('yes, with a permit', False, None), ('no, needs sponsorship', True, False), ('', True, None)]
        for status, searched, may in cases:
            self.assertEqual(work_answer.from_table(ask('work_right', ['DE'], searched), table(status)), may, status)
            self.assertEqual(work_answer.from_table(ask('sponsorship', ['DE'], searched), table(status)), None if may is None else not may, status)

    def test_each_job_country_and_what_is_asked(self):
        free = table('yes, freely')
        self.assertFalse(work_answer.from_table(ask('work_right', ['GB']), free))
        self.assertTrue(work_answer.from_table(ask('work_right', ['DE', 'FR']), free))
        self.assertTrue(work_answer.from_table(ask('work_right', ['CA']), table('yes, freely', ['CA'])))
        for read in (ask('work_right', ['DE', 'GB']), ask('work_right', ['CA']), ask('work_right', []), ask('other', ['DE'])):
            self.assertIsNone(work_answer.from_table(read, free), read)
        self.assertIsNone(work_answer.from_table(ask('work_right', ['DE']), None), 'no table')

    def test_citizenship_of_a_listed_country_is_read_from_the_saved_nationality(self):
        french = table('yes, freely', ['FR'])
        self.assertFalse(work_answer.from_table(ask('citizen_of', ['CU', 'IR']), french))
        self.assertTrue(work_answer.from_table(ask('citizen_of', ['FR', 'IR']), french))
        self.assertIsNone(work_answer.from_table(ask('citizen_of', ['FR']), table('yes, freely', ['FR', 'CH'])), 'one listed, one not')
        self.assertIsNone(work_answer.from_table(ask('citizen_of', ['CU']), table('yes, freely')), 'no saved nationality')

    def test_the_kit_answer_is_replaced_and_what_cannot_be_said_is_left(self):
        answers = [{'field': 'q', 'question': 'Sponsorship?', 'answer': 'Ja', 'needs_review': False, 'category': 'knockout'},
                   {'field': 'c', 'question': 'I certify', 'answer': 'Yes', 'needs_review': True, 'category': 'legal'}]
        read = {**ask('sponsorship', ['DE']), 'yes': 'Ja', 'no': 'Nein'}
        left = work_answer.apply(answers, [read, {**ask('work_right', ['DE']), 'field': 'c'}], table('yes, freely'), {'q': ['Ja', 'Nein']})
        self.assertEqual((answers[0]['answer'], answers[0]['needs_review'], answers[1]['answer'], left), ('Nein', False, 'Yes', []))
        left = work_answer.apply(answers, [{**read, 'countries': ['CA']}], table('yes, freely'), {})
        self.assertEqual((answers[0]['answer'], answers[0]['needs_review'], left), ('', True, ['Sponsorship?']))
        which = [{'field': 'q', 'question': 'Which permit?', 'answer': 'Blue Card', 'needs_review': False, 'category': 'knockout'}]
        self.assertEqual(work_answer.apply(which, [{**read, 'asks': 'other'}], table('yes, freely'), {}), [])
        self.assertEqual((which[0]['answer'], which[0]['needs_review']), ('Blue Card', True), 'the draft stays, to check')


class TheTableTheAppWrote(unittest.TestCase):
    def test_read_from_the_rights_file_and_used_by_the_kit(self):
        with tempfile.TemporaryDirectory() as folder, mock.patch.object(paths, 'CONFIG', Path(folder)):
            self.assertIsNone(work_rights.table())
            (Path(folder) / 'work-rights.json').write_text(json.dumps({'work_rights': [], 'table': table('yes, freely')}), encoding='utf-8')
            (Path(folder) / 'search.json').write_text(json.dumps({'locations': {'top_tier': ['Berlin']}}), encoding='utf-8')
            self.assertEqual(work_answer.places_line(), 'Search places: Berlin\n')
            kit = {'answers': [{'field': 'q', 'question': 'Sponsorship?', 'answer': 'Yes', 'needs_review': False, 'category': 'knockout'}], 'check_before_sending': [],
                   'permit_asks': [ask('sponsorship', ['DE'])]}
            work_answer.settle(kit, {})
            self.assertEqual((kit['answers'][0]['answer'], 'permit_asks' in kit), ('No', False))


if __name__ == '__main__':
    unittest.main()

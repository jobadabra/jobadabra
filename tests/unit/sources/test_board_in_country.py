"""A found job board is read only when it can hold a job in the person's countries (owner, 14 Dec 2026: "a board tied to one country is asked only for
places in that country, or for remote when the person accepts remote work in that country"). An invented DevOps engineer in Chisinau: a UK and a
Portuguese board were asked for jobs "in chisinau" (src/sources/board_country.py). Fake reads and a fake AI only."""
import contextlib
import io
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from src.ai import board_ideas
from src.sources import board_country, board_yield, careers, found_boards, visits_jobpages

_READER = careers.READER


def setUpModule():   # no test here reaches a real model through a page read (guard: tests/unit/sources/test_found_boards_ai.py)
    careers.READER = None


def tearDownModule():
    careers.READER = _READER


KNOWN = {'chisinau': ['Moldova'], 'balti': ['Moldova'], 'bucharest': ['Romania'], 'lisbon': ['Portugal']}


def person(*places, remote=('Anywhere',)):
    return {'role_keywords': ['devops engineer'], 'jobs_board_search_queries': ['devops engineer'], 'remote_jobs': list(remote),
            'locations': {'top_tier': list(places or ['chisinau']), 'country_wide': [], 'abroad': []}}


def board(host, *countries, **more):
    return {'name': host, 'host': host, 'search_url': f'https://{host}/jobs?q={{role}}&where={{place}}', 'countries': list(countries), 'kinds': ['software'],
            'source_kind': 'general', **more}


UK, PT, MD = board('jobs.gov.example', 'United Kingdom'), board('emprego.example', 'Portugal'), board('munca.example', 'Moldova')


class InCountry(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        for patch in (mock.patch('src.paths.DATA', Path(tmp.name)), mock.patch('src.places.load', return_value={word: {'countries': names} for word, names in KNOWN.items()}),
                      mock.patch.object(visits_jobpages, 'pool_facts', return_value={}), mock.patch('src.ai.cost.side'), mock.patch('src.geo.load', return_value={}),
                      mock.patch('src.role_kinds.of_search', return_value={'software'}), mock.patch('src.sources.boards.board_queries', return_value=[])):
            patch.start()
            self.addCleanup(patch.stop)
        found_boards._early.clear()

    def read(self, boards, search, fetch=lambda url: '', **options):
        """The addresses asked by one read of these boards, and what it said."""
        asked, said = [], io.StringIO()

        def get(url, *args, **kwargs):
            asked.append(url)
            return fetch(url)
        with contextlib.redirect_stdout(said):
            found_boards.read(search, boards, fetch=get, is_relevant=lambda jobs: [], web=False, **options)
        return asked, said.getvalue()

    def test_a_board_of_another_country_is_never_asked_for_a_place_it_cannot_hold(self):
        asked, said = self.read([UK, PT, MD], person())
        self.assertEqual({url.split('/')[2] for url in asked}, {'munca.example'})
        self.assertIn('jobs.gov.example, emprego.example left out: jobs in other countries only, not Moldova', said)

    def test_boards_of_no_one_country_and_of_several_with_yours_stay(self):
        kept = [board('a.example', 'Europe'), board('b.example', 'Worldwide'), board('c.example'), board('d.example', 'Romania', 'Moldova'), board('e.example', 'Portugal', 'Europe')]
        self.assertEqual(board_country.fitting([*kept, PT], person()), kept)

    def test_nothing_is_left_out_while_a_place_is_not_known(self):
        self.assertEqual(board_country.fitting([UK, MD], person('somewhere')), [UK, MD])

    def test_remote_from_a_country_opens_its_boards_whole_not_for_your_town(self):
        search = person(remote=('Portugal',))
        self.assertEqual(board_country.fitting([UK, PT, MD], search), [PT, MD])
        self.assertEqual((found_boards._places(search, PT), found_boards._places(search, MD)), ([''], ['chisinau']))
        self.assertEqual(board_country.fitting([UK, PT, MD], person(remote=('No', 'Portugal'))), [MD], 'no remote work: the places alone')

    def test_a_board_is_asked_only_for_your_places_in_its_country(self):
        search = person('chisinau', 'balti', 'lisbon')
        self.assertEqual(found_boards._places(search, PT), ['lisbon'], 'the third place, past the first two')
        self.assertEqual(found_boards._places(search, MD), ['chisinau', 'balti'])
        self.assertEqual(found_boards._places(search, board('e.example', 'Europe')), ['chisinau', 'balti'])

    def test_a_foreign_board_of_the_field_takes_no_place_and_brings_no_remembered_one(self):
        def answer(**kw):
            boards = [UK, {**PT, 'source_kind': 'sector'}] if kw['system'][0]['text'] == board_ideas.FIELD_SYSTEM else [MD]
            return SimpleNamespace(stop_reason='end_turn', usage=None, content=[SimpleNamespace(type='text', text=json.dumps({'boards': boards}))])
        with contextlib.redirect_stdout(io.StringIO()):
            found = board_ideas.ideas(person(), SimpleNamespace(messages=SimpleNamespace(create=answer)))
        self.assertEqual([item['host'] for item in found], ['munca.example'])
        paid = {'old.example': {'name': 'old', 'search_url': 'https://old.example/?q={role}', 'countries': ['Portugal'], 'state': 'ok', 'relevant': 4, 'last_read': '2026-12-01T10:00:00+00:00'}}
        board_ideas.save({'boards': paid})
        both = board('both.example', 'Moldova', 'Portugal')
        self.assertIn('old.example', [item['host'] for item in board_yield.remembered([both], paid)], 'the memory alone would bring it back')
        asked, _ = self.read([both], person())
        self.assertNotIn('old.example', {url.split('/')[2] for url in asked})


class SaidToBeYours(InCountry):
    """The AI said "Moldova" of a board at a Portuguese address."""
    def setUp(self):
        super().setUp()
        self.claimed, self.questions = board('emprego.pt', 'Moldova'), []

    def check(self, answer, entry=None, search=None):
        def one(topic, key, text, *rest):
            self.questions.append(key)
            return answer
        with mock.patch.object(careers, 'READER', object()), mock.patch('src.ai.decide.one', one):
            return board_country.elsewhere(self.claimed, {} if entry is None else entry, lambda url: '<title>Empregos em Portugal</title>', search or person())

    def test_its_own_page_decides_once_and_it_then_takes_no_place(self):
        entry = {}
        self.assertEqual(self.check('another country', entry), board_country.ABROAD)
        self.assertEqual(self.check('another country', entry), board_country.ABROAD)
        self.assertEqual(self.questions, ['emprego.pt · Moldova'], 'asked once, for these countries')
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(board_country.fitting([self.claimed, MD], person(), {'emprego.pt': entry}), [MD])
            self.assertEqual(board_country.fitting([self.claimed], person('chisinau', 'bucharest'), {'emprego.pt': entry}), [self.claimed], 'new places: judged again')

    def test_a_board_of_your_country_or_of_several_is_read(self):
        for answer in ('this country', 'several countries or remote'):
            self.assertIsNone(self.check(answer))
        self.assertNotIn('country_unsure', self.claimed)

    def test_no_answer_reads_it_free_and_gives_its_jobs_no_place(self):
        self.assertIsNone(self.check(None))
        self.assertTrue(self.claimed['country_unsure'])
        self.assertEqual(found_boards._own_country(self.claimed), '')
        with mock.patch.object(careers, 'READER', object()), mock.patch.object(careers, '_asked') as reader, contextlib.redirect_stdout(io.StringIO()):
            found_boards.read_board(self.claimed, person(), fetch=lambda url: '<html><body>' + '<p>Vagas de emprego em Portugal</p>' * 200 + '</body></html>')
        reader.assert_not_called()

    def test_unanswered_country_check_stays_unknown_through_the_fallback_readers(self):
        page = '<html><body>' + '<p>Vagas de emprego em Portugal</p>' * 200 + '</body></html>'
        unlocated = {'id': '1', 'title': 'DevOps engineer', 'location': '', 'url': 'https://emprego.pt/job/1'}
        menu = {'title': 'Navigation', 'url': 'https://emprego.pt/menu', 'location': ''}
        def section(markup, url, term, fetch, decide, judge, shape, show, rendered):
            return shape([unlocated]), 'https://emprego.pt/field/'
        with mock.patch.object(careers, 'READER', object()), \
                mock.patch('src.sources.board_check.lists_country', return_value=None), \
                mock.patch.object(found_boards, 'read_board', return_value=([menu], 'ok', None)), \
                mock.patch.object(found_boards.board_forms, 'home', return_value=('https://emprego.pt/', page)), \
                mock.patch.object(found_boards.board_forms, 'home_templates', return_value=[]), \
                mock.patch.object(found_boards.board_sections, 'read', side_effect=section), \
                mock.patch.object(careers, '_asked', return_value=[unlocated]) as reader, \
                contextlib.redirect_stdout(io.StringIO()):
            jobs = found_boards.read(person(), [self.claimed], fetch=lambda url: page,
                                      is_relevant=lambda jobs: [], dead=set(), web=False)
        self.assertEqual([job['location'] for job in jobs], [''], 'an unverified country must not become the fallback location')
        reader.assert_not_called()

    def test_a_board_at_home_or_truly_of_both_countries_is_not_asked_about(self):
        for mine in (board('munca.md', 'Moldova'), board('joburi.ro', 'Romania', 'Moldova'), board('munca.example', 'Moldova')):
            self.claimed = mine
            self.assertIsNone(self.check('another country'))
        self.assertEqual(self.questions, [])

    def test_the_read_says_it_and_gives_its_turn_to_the_next_board(self):
        with mock.patch.object(board_country, 'elsewhere', lambda item, *rest: board_country.ABROAD if item['host'] == 'emprego.pt' else None):
            asked, said = self.read([self.claimed], person(), spare=[MD])
        self.assertIn("emprego.pt lists another country's jobs; reading munca.example in its place", said)
        self.assertEqual({url.split('/')[2] for url in asked}, {'munca.example'})


if __name__ == '__main__':
    unittest.main()

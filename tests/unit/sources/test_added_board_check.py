"""What the check says of a pasted address (src/sources/added_board_check.py): only jobs that match the page count, whatever their number.
Offline: invented boards as fixture pages, a stand-in for the AI's answer; no model, no network."""
import io
import json
import unittest
import urllib.error
from contextlib import redirect_stdout
from unittest import mock

from src.sources import added_board_check, careers, careers_parse

from tests.unit.sources.test_added_boards import PASTED, SEARCH, nurses, page

_READER = careers.READER


def setUpModule():
    careers.READER = None


def tearDownModule():
    careers.READER = _READER


def by_word(topic, items, answers, instructions):   # the AI's stand-in: a nurse's title fits a page that says nurse
    return {key: answers[0] if 'nurse' in text.split('Job: ')[1].lower() else answers[1] for key, text in items.items()}


class Check(unittest.TestCase):
    def setUp(self):
        patch = mock.patch.object(careers, '_address', return_value='ok')
        patch.start()
        self.addCleanup(patch.stop)
        self.asked = []

    def check(self, url, pages, decide=by_word, **more):
        def fetch(address):
            self.asked.append(address)
            answer = pages.get(address, urllib.error.HTTPError(address, 404, 'no', {}, None))
            if isinstance(answer, Exception):
                raise answer
            return answer
        with redirect_stdout(io.StringIO()):
            return added_board_check.check(url, SEARCH, fetch=fetch, decide=decide, judge=more.pop('judge', nurses), **more)

    def test_it_works_says_the_jobs_that_match_and_how_many_fit(self):
        said = self.check(PASTED, {PASTED: page('Night Nurse', 'Ward Nurse', 'Senior Nurse', 'Crane Driver')}, judge=lambda jobs: nurses(jobs)[:2])
        self.assertEqual((said['ok'], said['kind'], said['partly'], said['jobs'], said['fit']), (True, 'board', False, 3, 2))
        self.assertEqual((said['row']['feed'], said['row']['careers_url'], said['row']['kind'], said['row']['origin']), (PASTED, PASTED, 'Job board', 'Your list'))

    def test_a_fragment_filter_is_read_and_kept_on_the_added_row(self):
        url = 'https://harbourjobs.example/#/search?role=nurse'
        home = '<html><form action="/find"><input name="q" placeholder="Job title"></form></html>'
        said = self.check(url, {url: page('Night Nurse'), 'https://harbourjobs.example/': home})
        self.assertTrue(said['ok'])
        self.assertEqual((said['row']['careers_url'], said['row']['feed']), (url, url))
        self.assertEqual(self.asked, [url])

    def test_many_jobs_that_ignore_the_search_are_partly_never_the_raw_number(self):
        said = self.check(PASTED, {PASTED: page('Night Nurse', *(f'Crane Driver {n}' for n in range(30)))})
        self.assertEqual((said['ok'], said['partly'], said['jobs']), (True, True, 1))
        self.assertNotIn('31', json.dumps({key: said[key] for key in said if key != 'row'}))

    def test_no_right_job_and_no_search_to_ask_is_not_offered(self):
        said = self.check(PASTED, {PASTED: page('Crane Driver', 'Porter')})
        self.assertEqual((said['ok'], said['reason']), (False, 'search_lost'))

    def test_no_right_job_but_a_search_of_its_own_is_offered_with_that_search(self):
        form = '<html><head><title>Harbour Jobs</title></head><body><form action="/find" method="get"><input type="text" name="q" placeholder="Job title"></form></body></html>'
        said = self.check(PASTED, {PASTED: page('Crane Driver', 'Porter'), 'https://harbourjobs.example/': form})
        self.assertEqual((said['ok'], said['partly'], said['searched'], said['jobs']), (True, True, True, 0))
        self.assertIn('{role}', said['row']['feed'])

    def test_a_page_titled_by_its_search_is_named_by_its_address(self):
        self.assertEqual(self.check(PASTED, {PASTED: page('Night Nurse')})['name'], 'harbourjobs.example')

    def test_two_right_jobs_are_enough(self):
        said = self.check(PASTED, {PASTED: page('Night Nurse', 'Ward Nurse')})
        self.assertEqual((said['partly'], said['jobs']), (False, 2))

    def test_a_refusal_is_asked_once_and_never_in_a_browser(self):
        said = self.check(PASTED, {PASTED: urllib.error.HTTPError(PASTED, 403, 'no', {}, None)}, show=lambda url: self.fail('a hidden browser was tried'))
        self.assertEqual((said['ok'], said['reason'], said['host']), (False, 'refuses', 'harbourjobs.example'))
        self.assertEqual(self.asked, [PASTED])

    def test_a_dead_address_and_a_page_without_jobs(self):
        self.assertEqual(self.check(PASTED, {})['reason'], 'gone')
        self.assertEqual(self.check(PASTED, {PASTED: f'<html><body><h1>News</h1><p>{"Harbour news of the week, with no job on it. " * 40}</p></body></html>'})['reason'], 'no_jobs')

    def test_the_ai_did_not_answer_is_not_a_verdict(self):
        self.assertEqual(self.check(PASTED, {PASTED: page('Night Nurse')}, decide=lambda *given: None)['reason'], 'later')

    def test_login_sites_private_addresses_and_odd_text_are_refused_before_anything_is_read(self):
        for url, reason in (('https://www.linkedin.com/jobs/search?keywords=nurse', 'login'), ('indeed.com/jobs?q=nurse', 'login'), ('https://me:word@harbourjobs.example/', 'private'),
                            ('https://harbourjobs.example:8443/jobs', 'private'), ('file:///etc/hosts', 'address'), ('nurse jobs in leeds', 'address'), ('', 'address')):
            self.assertEqual(self.check(url, {}), {'ok': False, 'reason': reason}, url)
        with mock.patch.object(careers, '_address', return_value='private'):
            self.assertEqual(self.check('https://printer.home.example/', {})['reason'], 'private')
        self.assertEqual(self.asked, [])

    def test_a_companys_page_on_a_job_system_is_added_as_an_employer(self):
        jobs = [{'title': 'Night Nurse', 'location': 'Leeds', 'url': 'https://jobs.lever.co/example-clinic/1'}, {'title': 'Accountant', 'location': 'Leeds', 'url': 'https://jobs.lever.co/example-clinic/2'}]
        said = self.check('https://jobs.lever.co/example-clinic', {}, listing=lambda system, slug: jobs)
        self.assertEqual((said['kind'], said['jobs'], said['fit'], said['row']['ats'], said['row']['slug'], said['row']['kind']), ('employer', 2, 1, 'lever', 'example-clinic', 'Employer'))

    def test_one_companys_own_page_is_added_as_an_employer_the_search_can_read(self):
        own = 'https://clinic.example/vacancies'
        with mock.patch('src.sources.board_check.kind', return_value=('one employer', '')), mock.patch.object(careers, '_plausible', return_value=True):   # the AI's word on both
            said = self.check(own, {own: page('Night Nurse', 'Porter', host='clinic.example')})
        self.assertEqual((said['kind'], said['jobs'], said['fit'], said['row']['ats']), ('employer', 2, 1, 'careers'))
        self.assertEqual(careers_parse.decode(said['row']['slug']), own)

    def test_a_home_page_is_searched_with_the_persons_words(self):
        home, results = 'https://harbourjobs.example/', 'https://harbourjobs.example/find?q=nurse'
        form = '<html><head><title>Harbour Jobs</title></head><body><form action="/find" method="get"><input type="text" name="q" placeholder="Job title"></form></body></html>'
        said = self.check(home, {home: form, results: page('Night Nurse', 'Ward Nurse')}, decide=lambda *given: self.fail('its own search was asked: the fit tells'))
        self.assertEqual((said['ok'], said['jobs'], said['name']), (True, 2, 'Harbour Jobs'))
        self.assertIn('{role}', said['row']['feed'])
        self.assertEqual(said['row']['careers_url'], home)


if __name__ == '__main__':
    unittest.main()

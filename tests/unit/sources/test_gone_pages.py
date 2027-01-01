"""A match on an employer's own page closes only after its page answered 404 or 410 on two different days (src/gone_pages.py)."""
import tempfile
import unittest
import urllib.error
from contextlib import redirect_stdout
from datetime import date, timedelta
from io import StringIO
from pathlib import Path
from unittest import mock

from src import gone_pages
from src.stores import memory

OWN = 'https://careers.example/jobs/1'


def answering(code):
    def opener(request, timeout=15):
        raise urllib.error.HTTPError(request.full_url, code, 'x', {}, None)
    return opener


class GonePagesTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        patch = mock.patch.object(gone_pages.paths, 'jobs_db', return_value=Path(folder.name) / 'jobs.sqlite')
        patch.start()
        self.addCleanup(patch.stop)
        self.stores = memory.open_store()

    def match(self, url, fit=80):
        self.stores.matches.upsert({'url': url, 'title': 'SRE', 'company': 'Example', 'fit': fit, 'status': 'Open'})

    def run_on(self, day, answers):
        asked = []
        with redirect_stdout(StringIO()):
            closed = gone_pages.close(self.stores, today=date(2026, 12, 1) + timedelta(days=day), ask=lambda url: asked.append(url) or answers)
        return closed, asked

    def test_gone_on_two_different_days_closes_and_nothing_else_does(self):
        self.match(OWN)
        self.assertEqual(self.run_on(0, True), (0, [OWN]))
        self.assertEqual(self.run_on(0, True), (0, []))   # not twice on one day
        self.assertEqual(self.run_on(1, None), (0, [OWN]))   # a timeout keeps the mark
        self.assertEqual(self.stores.matches.get(OWN)['status'], 'Open')
        self.assertEqual(self.run_on(2, True), (1, [OWN]))
        self.assertEqual(self.stores.matches.get(OWN)['status'], 'Closed')

    def test_a_page_served_again_starts_over_and_is_left_alone_for_a_while(self):
        self.match(OWN)
        self.run_on(0, True)
        self.assertEqual(self.run_on(1, False), (0, [OWN]))
        self.assertEqual(self.run_on(2, True), (0, []))
        self.assertEqual(self.run_on(4, True), (0, [OWN]))   # one gone answer again, not two
        self.assertEqual(self.stores.matches.get(OWN)['status'], 'Open')

    def test_only_employers_own_pages_of_untouched_matches_are_asked_best_first_and_capped(self):
        for number in range(gone_pages.PAGES + 3):
            self.match(f'https://careers.example/jobs/{number}', fit=number)
        self.match('https://boards.greenhouse.io/acme/jobs/1', fit=99)
        self.match('https://www.linkedin.com/jobs/view/1', fit=99)
        self.stores.applications.create({'url': f'https://careers.example/jobs/{gone_pages.PAGES + 2}', 'title': 'SRE'}, 'Saved')
        asked = self.run_on(0, False)[1]
        self.assertEqual(asked, [f'https://careers.example/jobs/{number}' for number in range(gone_pages.PAGES + 1, 1, -1)])

    def test_a_site_with_no_clear_answer_is_not_asked_again_in_the_run(self):
        for number in range(3):
            self.match(f'https://careers.example/jobs/{number}', fit=90 - number)
        self.match('https://other.example/jobs/9', fit=10)
        self.assertEqual(self.run_on(0, None)[1], ['https://careers.example/jobs/0', 'https://other.example/jobs/9'])

    def test_a_refusal_keeps_the_whole_site_unasked_for_a_week_across_runs(self):
        for number in range(2):
            self.match(f'https://careers.example/jobs/{number}', fit=90 - number)
        self.assertEqual(self.run_on(0, 'refused')[1], ['https://careers.example/jobs/0'])
        self.assertEqual(self.run_on(3, False)[1], [])
        self.assertTrue(self.run_on(8, False)[1])

    def test_only_404_and_410_say_gone_a_redirect_a_refusal_and_an_outage_say_nothing(self):
        with mock.patch.object(gone_pages.describe, 'keep_refusal') as kept:
            self.assertEqual([gone_pages.answers_gone(OWN, answering(code)) for code in (404, 410, 302, 500, 403)], [True, True, None, None, 'refused'])
        self.assertEqual(kept.call_count, 1)

    def test_a_bot_check_served_as_a_page_counts_as_a_refusal(self):
        def page(body):
            return lambda url, opener=None: f'<html><body><main>{body}</main></body></html>'
        with mock.patch.object(gone_pages.describe, 'keep_refusal') as kept:
            with mock.patch.object(gone_pages.describe, '_get', page('Verify you are human')):
                self.assertEqual(gone_pages.answers_gone(OWN), 'refused')
            with mock.patch.object(gone_pages.describe, '_get', page('Senior SRE. ' * 400 + 'Verify you are human')):
                self.assertFalse(gone_pages.answers_gone(OWN))
        self.assertEqual(kept.call_count, 1)

    def test_the_real_opener_follows_no_redirect(self):
        self.assertIsNone(gone_pages._Stay().redirect_request(None, None, 302, 'x', {}, 'https://careers.example/login'))


if __name__ == '__main__':
    unittest.main()

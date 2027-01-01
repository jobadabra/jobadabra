"""The central scout adds a real name only where the feed's name is its address. No network. Names are fictional."""
import unittest
from unittest import mock

from src import scout_names
from src.sources import ats


class ScoutNamesTest(unittest.TestCase):
    def test_the_systems_name_is_added_only_to_an_address_name(self):
        jobs = [{'employer_name': 'Acme IT Business Systeme'}]
        self.assertEqual(scout_names.of('smartrecruiters', 'AcmeBusiness', 'AcmeBusiness', jobs), {'name': 'Acme IT Business Systeme'})
        self.assertEqual(scout_names.of('smartrecruiters', 'AcmeBusiness', 'Acme Business AG', jobs), {})
        self.assertEqual(scout_names.of('greenhouse', 'acme', 'Acme', [{'employer_name': 'Acme'}]), {})   # the same name
        self.assertEqual(scout_names.of('lever', 'acme30', 'Acme30', [{}]), {})

    def test_a_feed_of_several_employers_has_no_one_name(self):
        jobs = [{'employer_name': 'Acme'}, {'employer_name': 'Acme'}, {'employer_name': 'Beta Works'}]
        self.assertEqual(scout_names.of('smartrecruiters', 'jobhub', 'Jobhub', jobs, 'Acme Labs'), {})

    def test_an_answer_that_is_only_the_address_keeps_the_former_name(self):
        self.assertEqual(scout_names.of('greenhouse', 'acme', 'Acme', [{'employer_name': 'Acme'}], 'Acme Labs'), {'name': 'Acme Labs'})

    def test_a_slow_or_late_personio_page_never_holds_the_feed(self):
        import threading
        never = threading.Event()
        jobs = [{'title': 'x'}]
        self.assertEqual(scout_names.of('personio', 'acme-ag', 'Acme Ag', jobs, None, lambda url: never.wait(5), wait=0.01), {})
        self.assertEqual(scout_names.of('personio', 'acme-ag', 'Acme Ag', jobs, None, self.fail, ask=False), {})
        never.set()

    def test_a_company_that_is_not_an_object_does_not_lose_the_feed(self):
        answer = {'content': [{'id': '1', 'name': 'Engineer', 'company': 'Acme'}], 'totalFound': 1}
        with mock.patch.object(ats, '_json', lambda url: answer):
            self.assertEqual([j.get('employer_name') for j in ats.smartrecruiters('acme')], [None])

    def test_personio_is_asked_once_for_its_page_title(self):
        asked = []

        def page(url):
            asked.append(url)
            return b'<title>Jobs at Acme Link Deutschland GmbH</title>'
        jobs = [{'title': 'x'}]
        self.assertEqual(scout_names.of('personio', 'acme-link-gmbh', 'Acme Link GmbH', jobs, None, page), {'name': 'Acme Link Deutschland GmbH'})
        self.assertEqual(scout_names.of('personio', 'acme-link-gmbh', 'Acme Link GmbH', jobs, 'Acme Link Deutschland GmbH', page), {'name': 'Acme Link Deutschland GmbH'})
        self.assertEqual(len(asked), 1)
        for empty in (b'<title>Jobs bei </title>', b'<title>Welcome</title>'):
            self.assertEqual(scout_names.of('personio', 'acme-ag', 'Acme Ag', jobs, None, lambda url: empty), {})

    def test_the_readers_carry_what_the_system_says(self):
        answer = {'jobs': [{'id': 1, 'title': 'Engineer', 'location': {'name': 'Bern'}, 'absolute_url': 'u', 'content': '', 'company_name': 'Acme (UK)'}]}
        with mock.patch.object(ats, '_json', lambda url: answer):
            self.assertEqual(ats.greenhouse('acme30')[0]['employer_name'], 'Acme (UK)')

    def test_the_log_counts_address_names_by_system(self):
        feeds = [{'ats': 'greenhouse', 'slug': 'acme30', 'company': 'Acme30', 'name': 'Acme (UK)'}, {'ats': 'lever', 'slug': 'beta', 'company': 'Beta'},
                 {'ats': 'lever', 'slug': 'gamma', 'company': 'Gamma Works AG'}]
        self.assertIn('1 of 2 have a real name (greenhouse 1 of 1, lever 0 of 1)', scout_names.line(feeds))



class Umantis(unittest.TestCase):
    def test_a_job_pages_title_gives_the_employers_name(self):
        from src.sources import ats_sites
        listed = '<a href="/Vacancies/12/Description/1" aria-label="Engineer">Engineer</a>'
        page = '<title>Engineer - Kanton Example</title><h1>Engineer</h1>'
        with mock.patch.object(ats, '_get', side_effect=lambda url, *a, **k: (page if '/Description/' in url else listed).encode()):
            jobs = ats_sites.umantis('recruitingapp-1234')
        self.assertEqual([j.get('employer_name') for j in jobs], ['Kanton Example'])


if __name__ == '__main__':
    unittest.main()

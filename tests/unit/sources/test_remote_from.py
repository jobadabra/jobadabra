"""Remote: from where? (owner, 14 Dec 2026: "If I want 'Remote, Europe'.. What should I set?" and "Location should start with Remote: Yes/No"): the mode and
the picks, each posting's own remote scope decides. The word floor and the place AI's question for the same five locations under each choice, remote only,
the older words read as the new choices, and the "needs EU work rights" flag for a home outside the EU. No network."""
import contextlib
import io
import json
import pathlib
import tempfile
import unittest
from types import SimpleNamespace
from unittest import mock

from src import desktop_jobs, digest, geo, my_places, remote_scope
from src.ai import locations, place_triage
from src.paths import place_regex
from src.sources import feed_places, feeds

PLACES = {'top_tier': ['chisinau'], 'country_wide': [], 'abroad': []}
SKIPPED = [r'\busa?\b', 'germany']
MAP = {'chisinau': {'kind': 'city', 'cc': 'MD', 'lat': 47.0, 'lon': 28.8, 'r': 20}}
WHERE = ('Remote, Europe', 'Remote (EMEA)', 'Remote, US', 'Remote', 'Remote, Germany')


def search(*words):
    return {'locations': PLACES, 'remote_jobs': list(words), 'remote_excluded_regions': SKIPPED}


class Client:
    """Answers each question from fixed rows and keeps what it was asked."""
    def __init__(self, places=None, vague=(), jobs=None, visa=()):
        self.places, self.vague, self.jobs, self.visa, self.asked = places or {}, vague, jobs or [], list(visa), []
        self.messages = SimpleNamespace(create=self.create)

    def create(self, **kwargs):
        content, system = kwargs['messages'][0]['content'], kwargs['system'][0]['text']
        self.asked.append((system, content))
        if system == place_triage.VISA_SYSTEM:
            answer = {'visa': self.visa}
        elif system == place_triage.READ_SYSTEM:
            answer = {'jobs': self.jobs}
        else:
            lines = [line.split('. ', 1) for line in content.split('The job locations:\n', 1)[1].split('\n')]
            if system == place_triage.VAGUE_SYSTEM:
                answer = {'vague': [int(n) for n, where in lines if where in self.vague]}
            else:
                answer = {'locations': [{'n': int(n), 'where': '', 'nearest': 'none', 'km': -1, 'answer': self.places.get(where, ('out', ''))[0],
                                         'country': self.places.get(where, ('out', ''))[1]} for n, where in lines]}
        return SimpleNamespace(content=[SimpleNamespace(type='text', text=json.dumps(answer))], usage=SimpleNamespace(input_tokens=1, output_tokens=1))


class RemoteFromWhere(unittest.TestCase):
    def setUp(self):
        folder = pathlib.Path(tempfile.mkdtemp())
        (folder / 'geo.json').write_text(json.dumps(MAP))
        for patch in (mock.patch.object(place_triage, 'STORE', folder / 'p.json'), mock.patch.object(place_triage, 'READ_STORE', folder / 'r.json'),
                      mock.patch.object(geo, 'STORE', folder / 'geo.json'), mock.patch.object(place_triage, '_preferences', lambda: self.rights),
                      mock.patch.object(feeds, 'PLACED', None), mock.patch.object(feeds, 'READ', None), mock.patch('builtins.print')):
            patch.start()
            self.addCleanup(patch.stop)
        self.rights = {}

    def choose(self, *words, placing=False):
        now = search(*words)
        for name, value in {'_SEARCH': now, 'PLACE': my_places.words_regex(now), 'REMOTE_WANTED': feeds.remote_wanted(now),
                            'REMOTE_COUNTRY_ONLY': feeds.remote_country_only(now), 'REMOTE_FROM': my_places.remote_from(now),
                            'REMOTE_ELSEWHERE': place_regex(SKIPPED), 'placing': lambda: placing}.items():
            patch = mock.patch.object(feeds, name, value)
            patch.start()
            self.addCleanup(patch.stop)

    def test_the_words_under_each_choice(self):
        wanted = {'No': (), 'Country': (), 'Moldova': (), 'Europe': ('Remote, Europe', 'Remote (EMEA)', 'Remote, Germany'), 'US': ('Remote, US',), 'Germany': ('Remote, Germany',), 'Yes': ('Remote, Europe', 'Remote (EMEA)', 'Remote')}
        for word, inside in wanted.items():
            self.choose(word)
            for where in WHERE:
                with self.subTest(word=word, where=where):
                    self.assertEqual(feeds.wanted_location({'location': where, 'remote': True}), where in inside)
            self.assertEqual(feeds.wanted_location({'location': 'Remote, Moldova', 'remote': True}), word in ('Country', 'Moldova', 'Europe', 'Yes'), word)
            self.assertTrue(feeds.wanted_location({'location': 'Chisinau'}), 'the places count beside every remote pick')

    def test_more_words_under_europe(self):
        for where in ('Remote - EU', 'Remote (Switzerland)', 'Remote, UK', 'Worldwide', 'Remote (anywhere in the world)', 'Remote - US or Europe', 'Remote, Ukraine'):
            self.assertTrue(remote_scope.says(where, ['Europe']), where)
        for where in ('Remote, LATAM', 'Remote - APAC only', 'Anywhere in the United States', 'Remote, New England', 'Remote, New South Wales', 'Berlin, Germany', ''):
            self.assertFalse(remote_scope.says(where, ['Europe']), where)

    def test_worldwide_counts_for_a_picked_country(self):
        """Owner, 14 Dec 2026: "Yes, count it"."""
        for where, inside in (('Remote, Worldwide', True), ('Worldwide', True), ('Remote (anywhere in the world)', True), ('Remote', False), ('Remote, Europe', False),
                              ('Anywhere in the United States', False), ('Global Remote - LATAM', False)):
            self.assertEqual(remote_scope.says(where, ['Moldova']), inside, where)
        for words in (('Moldova',), ('Remote only', 'Moldova'), ('Country',)):
            self.choose(*words)
            self.assertTrue(feeds.wanted_location({'location': 'Remote, Worldwide', 'remote': True}), words)
        self.assertNotIn('a bare "Worldwide" is "out"', place_triage.SYSTEM)
        for prompt in (place_triage.SYSTEM, place_triage.READ_SYSTEM):
            self.assertIn('worldwide or anywhere counts for every place in remote_from', ' '.join(prompt.split()))

    def test_the_older_country_does_exactly_what_the_card_shows_for_it(self):
        """What the card shows is what the search does: "My country" is drawn as Moldova, so every step reads it as Moldova picked."""
        older, picked = search('Country'), search('Moldova')
        self.assertEqual(remote_scope.choice(older), remote_scope.choice(picked))
        self.assertEqual(place_triage.places_words(older), place_triage.places_words(picked))
        self.assertEqual(locations.block(older), locations.block(picked))
        for where in (*WHERE, 'Remote, Worldwide', 'Remote, Moldova', 'Chisinau', 'Berlin, Germany'):
            said = []
            for words in ('Country', 'Moldova'):
                self.choose(words)
                job = {'title': 'Nurse', 'location': where, 'remote': 'Remote' in where}
                said.append((feeds.wanted_location(job), feeds.could_be_in_places(job)))
            self.assertEqual(said[0], said[1], where)
        self.assertEqual(my_places.remote_mode(search('Remote only', 'Country')), 'remote')
        self.assertEqual(my_places.remote_from(search('Country', 'Germany')), ['Moldova', 'Germany'], 'a pick added beside it is kept')

    def test_with_the_ai_on_a_remote_job_waits_for_its_answer_and_is_asked_about(self):
        self.choose('Europe', placing=True)
        for where in WHERE:
            job = {'title': 'Nurse', 'location': where, 'remote': True}
            self.assertFalse(feeds.wanted_location(job), 'unknown until placed (#3674)')
            self.assertEqual(feeds.awaiting_place(job), where != 'Remote, US', where)

    def test_the_place_ai_is_told_the_choice(self):
        for word, said in (('No', 'no'), ('Country', 'only_from'), ('Europe', 'only_from'), ('Yes', 'yes')):
            words = place_triage.places_words(search(word))
            self.assertEqual(words['remote_jobs'], said)
            self.assertEqual(words.get('remote_from'), {'Europe': ['Europe'], 'Country': ['Moldova']}.get(word))
            self.assertNotIn('only_remote', words, 'a search from before keeps its words, so its kept answers stay')
            self.assertEqual(words['remote_limited_to_regions_they_cannot_work_from'] == [], word in ('Europe', 'Country'), 'the skip list is not read once a place is picked')
        for prompt in (place_triage.SYSTEM, place_triage.READ_SYSTEM, place_triage.VAGUE_SYSTEM):
            self.assertIn('remote_from', prompt)

    def test_the_map_never_closes_a_remote_job_in_another_european_country_under_europe(self):
        (geo.STORE).write_text(json.dumps({**MAP, 'remote, germany': {'kind': 'country', 'cc': 'DE'}, 'berlin, germany': {'kind': 'city', 'cc': 'DE', 'lat': 52.5, 'lon': 13.4, 'r': 30},
                                           'germany': {'kind': 'country', 'cc': 'DE'}, 'canada': {'kind': 'country', 'cc': 'CA'}}))
        asked = ['Remote, Germany', 'Berlin, Germany']
        self.assertEqual(geo.verdicts(asked, place_triage.places_words(search('Yes')), ask=False), {'remote, germany': 'out', 'berlin, germany': 'out'})
        europe = place_triage.places_words(search('Europe'))
        self.assertEqual(geo.verdicts(asked, europe, ask=False), {'berlin, germany': 'out'}, 'an office in Berlin stays outside')
        self.assertFalse(geo.cannot_hold('Germany', europe))
        self.assertTrue(geo.cannot_hold('Canada', europe))

    def test_the_answers_decide_and_a_bare_remote_is_read_from_its_posting(self):
        self.choose('Europe', placing=True)
        client = Client({'remote, europe': ('inside', ''), 'remote (emea)': ('inside', ''), 'remote, germany': ('inside', 'Germany')}, vague=('remote',),
                        jobs=[{'n': 1, 'where': 'EMEA', 'nearest': 'none', 'km': -1, 'answer': 'inside'}, {'n': 2, 'where': '', 'nearest': 'none', 'km': -1, 'answer': 'unclear'}])
        place_triage.decide(WHERE, search('Europe'), client)
        place_triage.vague(WHERE, search('Europe'), client)
        feeds.PLACED = None
        jobs = [{'url': f'https://x.test/{n}', 'title': 'Nurse', 'location': 'Remote', 'description': text} for n, text in enumerate(('Work from any EMEA country.', 'A friendly team.'))]
        self.assertEqual([feeds.place_of(job) for job in jobs], ['vague', 'vague'])
        place_triage.read(jobs, search('Europe'), client)
        feeds.READ = None
        self.assertEqual([feeds.place_of(job) for job in jobs], ['in', 'out'], 'a posting that does not say is not listed')
        self.assertEqual({where: feeds.place_of({'location': where}) for where in WHERE if where != 'Remote'},
                         {'Remote, Europe': 'in', 'Remote (EMEA)': 'in', 'Remote, US': 'out', 'Remote, Germany': 'in'})
        told = next(content for system, content in client.asked if system == place_triage.VAGUE_SYSTEM)
        self.assertIn('"remote_from": ["Europe"]', told)

    def test_a_job_for_people_with_eu_rights_is_flagged_for_a_home_outside_the_eu(self):
        self.choose('Europe', placing=True)
        rows = {'remote, eu': ('inside', 'European Union'), 'remote, europe': ('inside', '')}
        decided = place_triage.decide(['Remote, EU', 'Remote, Europe'], search('Europe'), Client(rows))
        self.assertEqual(decided, {'remote, eu': 'in:eu', 'remote, europe': 'in'}, 'Moldova, no rights given')
        feeds.PLACED = None
        job = {'location': 'Remote, EU', 'title': 'Nurse'}
        self.assertTrue(feed_places.needs_eu_rights(job))
        self.assertFalse(feed_places.needs_eu_rights({'location': 'Remote, Europe'}))
        self.assertTrue(feeds.wanted_location(job), 'listed, flagged')
        self.assertEqual([key for _, key, _ in digest._place_badges(job)], ['job.signal.euRights'])
        self.assertLess(digest.location_points(job), digest.location_points({'location': 'Remote, Europe'}), 'not a plain match')

    def test_the_jobs_list_marks_it_and_an_unreadable_answer_never_empties_the_list(self):
        job = {'location': 'Remote, EU'}
        with mock.patch.object(feeds, '_verdict', return_value='in:eu'):
            self.assertTrue(desktop_jobs.eu_only(job))
        with mock.patch.object(feeds, '_verdict', return_value='in'):
            self.assertFalse(desktop_jobs.eu_only(job))
        with mock.patch.object(feeds, '_verdict', side_effect=ValueError('broken file')), contextlib.redirect_stderr(io.StringIO()):
            self.assertFalse(desktop_jobs.eu_only(job))

    def test_the_rights_in_the_profile_decide_the_flag(self):
        rows = {'remote, eu': ('inside', 'European Union')}
        self.rights = {'work_rights': ['Romania']}
        self.assertEqual(place_triage.decide(['Remote, EU'], search('Europe'), Client(rows)), {'remote, eu': 'in'})
        self.rights = {'work_rights': ['Moldova']}
        self.assertEqual(place_triage.decide(['Remote, EU'], search('Europe'), Client(rows, visa=['European Union'])), {'remote, eu': 'in:eu'})

    def test_a_home_in_the_eu_is_not_flagged(self):
        geo.STORE.write_text(json.dumps({'chisinau': {'kind': 'city', 'cc': 'RO', 'lat': 47.0, 'lon': 28.8, 'r': 20}}))
        self.assertEqual(place_triage.decide(['Remote, EU'], search('Europe'), Client({'remote, eu': ('inside', 'European Union')})), {'remote, eu': 'in'})

    def test_a_posting_that_asks_for_eu_rights_is_flagged_from_its_own_words(self):
        job = {'url': 'https://x.test/1', 'title': 'Nurse', 'location': 'Remote', 'description': 'You must have the right to work in the EU.'}
        found = place_triage.read([job], search('Europe'), Client(jobs=[{'n': 1, 'where': 'European Union', 'nearest': 'none', 'km': -1, 'answer': 'inside'}]))
        self.assertEqual(found[job['url']]['place'], 'in:eu')

    def test_remote_only_counts_no_office_job_even_in_a_hidden_town(self):
        self.choose('Remote only', 'Europe')
        for where, inside in (('Chisinau', False), ('Berlin, Germany', False), ('Remote, Moldova', True), ('Remote, Europe', True), ('Remote, US', False)):
            self.assertEqual(feeds.wanted_location({'location': where}), inside, where)
        words = place_triage.places_words(search('Remote only', 'Europe'))
        self.assertEqual((words['best_places'], words['only_remote'], words['remote_from']), ([], True, ['Europe']))
        berlin = {'kind': 'city', 'cc': 'DE', 'lat': 52.5, 'lon': 13.4, 'r': 30}
        geo.STORE.write_text(json.dumps({**MAP, 'berlin, germany': berlin, 'remote, berlin': berlin}))
        self.assertEqual(geo.verdicts(['Chisinau', 'Berlin, Germany', 'Remote, Berlin', 'Bavaria'], words, ask=False), {'chisinau': 'out', 'berlin, germany': 'out'},
                         'a town is an office; the rest is asked')

    def test_remote_only_from_anywhere(self):
        self.choose('Remote only', 'Yes')
        for where, inside in (('Chisinau', False), ('Remote', True), ('Worldwide', True), ('Remote, USA', False)):
            self.assertEqual(feeds.wanted_location({'location': where, 'remote': where != 'Chisinau'}), inside, where)

    def test_a_country_picked_by_the_person_is_not_flagged(self):
        rows = {'remote, germany': ('inside', 'Germany')}
        self.assertEqual(place_triage.decide(['Remote, Germany'], search('Europe'), Client(rows)), {'remote, germany': 'in:eu'})
        self.assertEqual(place_triage.decide(['Remote, Germany'], search('Germany'), Client(rows)), {'remote, germany': 'in'})

    def test_older_words_are_the_new_choices(self):
        for said, mode, picks in ((['Yes'], 'both', []), ([], 'both', []), (['No'], 'onsite', []), (['Country'], 'both', ['Moldova']), (['Europe'], 'both', ['Europe']),
                                  (['Remote only', 'US', 'Switzerland'], 'remote', ['United States', 'Switzerland']), (['Remote only', 'Yes'], 'remote', []), (['Remote only', 'No'], 'onsite', [])):
            got = remote_scope.choice(search(*said))
            self.assertEqual((got['mode'], got['from']), (mode, picks), said)
            self.assertEqual(got['suggested'], ['Europe'], 'a home in Europe starts from Europe')
        geo.STORE.write_text('{}')
        with mock.patch('src.places.load', lambda: {}):
            self.assertEqual(remote_scope.choice(search('Country'))['from'], ['Country'], 'no country known yet')

    def test_the_score_hears_the_choice_and_older_searches_keep_their_fingerprint(self):
        self.assertIn('Remote jobs only, open to people living in: Europe.', locations.block(search('Remote only', 'Europe')))
        self.assertNotIn('chisinau', locations.block(search('Remote only', 'Europe')))
        self.assertIn('Preferred places: chisinau.', locations.block(search('Europe')))
        self.assertEqual(len({locations.fingerprint(search(word)) for word in ('Yes', 'No', 'Country')}), 1)
        self.assertEqual(len({locations.fingerprint(search(*said)) for said in (['Yes'], ['Europe'], ['Remote only', 'Europe'], ['Remote only'])}), 4)


if __name__ == '__main__':
    unittest.main()

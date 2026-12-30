"""Actiris, the Brussels public employment service, as one of the national services (src/sources/national.py): read at its own job page's undocumented address,
from a recorded answer shape (tests/fixtures/sources/actiris-brussels.json: offers and employers made up). Owner, 30 Dec 2026, asked via AskUserQuestion
(#3835, "Should Find jobs read it?"): "Yes, like Job-Room (Recommended)". No network, no AI."""
import json
import tempfile
import unittest
import urllib.error
import urllib.parse
from pathlib import Path
from unittest import mock

from src.notion.dedupe import normalize_url
from src.sources import host_pace, national
from tests.unit.sources.test_national import Placed, ROOT, search
from tests.unit.sources.test_national_jobroom import Feed as Pages, Response

ACTIRIS = next(service for service in national.SERVICES if service.name == 'Actiris')
RECORDED = json.loads((ROOT / 'tests' / 'fixtures' / 'sources' / 'actiris-brussels.json').read_text())
CARPENTER = {'words': ('Carpenter',), 'boards': ('menuisier',)}


class Feed(Pages):
    def __call__(self, request):
        if not self.pages:
            self.pages = [RECORDED]
        return super().__call__(request)


def body(request):
    return json.loads(request.data)


class ActirisTest(Placed):
    def setUp(self):
        super().setUp()
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.kept = Path(folder.name) / 'actiris_refused.json'
        refused = mock.patch.object(national, '_actiris_refused', return_value=self.kept)
        refused.start()
        self.addCleanup(refused.stop)

    def test_a_brussels_search_asks_the_offers_search_once_per_word_and_lists_the_belgian_offers(self):
        feed = Feed()
        jobs = national.read(ACTIRIS, search('Brussels', **CARPENTER), get=feed)
        self.assertEqual([(r.get_method(), r.full_url) for r in feed.sent], [('POST', 'https://www.actiris.brussels/api/Offer/GetAllOffers')] * 2)
        self.assertEqual([(body(r)['offreFilter']['texte'], body(r)['pageOption']['page'], body(r)['pageOption']['pageSize']) for r in feed.sent],
                         [('menuisier', 1, 100), ('Carpenter', 1, 100)])
        self.assertEqual([(j['title'], j['company'], j['location'], j['date_posted']) for j in jobs], [
            ("Menuisier d'intérieur H/F/X", 'Unknown employer', 'Anderlecht, Brussels, Belgium', '2026-12-28'),
            ('Schrijnwerker', 'Example Wood A', 'Brussels, Belgium', '2026-12-02'),
            ('Menuisier H/F/X', 'Unknown employer', 'Roeselare, Belgium', '2026-12-20'),
            ('Menuisier en atelier H/F/X', 'Unknown employer', '3560, Belgium', '2026-12-20')],
            'an offer abroad or with an odd id is dropped; a Brussels-Region postcode says Brussels, so no AI call is needed to place it')
        self.assertEqual(jobs[0]['url'], 'https://www.actiris.brussels/fr/citoyens/detail-offre-d-emploi/?reference=9000001&type=Hrxml#/9000001')
        self.assertEqual(len({normalize_url(job['url']) for job in jobs}), len(jobs), 'the store keys a job by this: two offers never become one')

    def test_an_employer_or_offer_of_another_shape_never_ends_the_read(self):
        offer = RECORDED['offers'][0]
        rows = ACTIRIS.rows({'total': 4, 'offers': [{**offer, 'employer': 'Example Wood B'}, {**offer, 'employer': ['x']}, 'x', None]})[0]
        self.assertEqual([job['company'] for job in rows], ['Example Wood B', 'Unknown employer'])

    def test_two_places_in_belgium_ask_no_more_than_one(self):
        feed = Feed()
        with mock.patch.object(national, 'places', return_value=[{'lat': 1, 'lon': 1, 'r': 5}, {'lat': 2, 'lon': 2, 'r': 5}]):
            national.read(ACTIRIS, search('Brussels', **CARPENTER), get=feed)
        self.assertEqual(len(feed.sent), 2, 'the search has no place filter: each word is asked once, not once per place')

    def test_a_person_with_no_place_in_belgium_asks_nothing(self):
        feed = Feed()
        self.assertEqual(national.read(ACTIRIS, search('Lyon', **CARPENTER), get=feed), [])
        self.assertEqual(feed.sent, [])

    def test_a_401_or_403_turns_it_off_for_good(self):
        for code in (401, 403):
            with self.subTest(code):
                self.kept.unlink(missing_ok=True)
                refused = urllib.error.HTTPError(national.ACTIRIS_SEARCH, code, 'x', {}, None)
                with mock.patch.object(host_pace, 'open', side_effect=refused) as asked, self.assertRaises(national.Refused):
                    national.read(ACTIRIS, search('Brussels', **CARPENTER))
                asked.assert_called_once()
                self.assertEqual(asked.call_args.kwargs.get('burst'), False, 'a 403 right after a fast burst is not asked again')
                self.assertEqual(json.loads(self.kept.read_text())['status'], code)
        with mock.patch.object(host_pace, 'open', side_effect=AssertionError('asked again')):
            self.assertEqual(national.read(ACTIRIS, search('Brussels', **CARPENTER)), [])

    def test_a_refusal_kept_while_a_request_waits_its_turn_stops_it(self):
        def waited(request, timeout, burst, on_attempt):
            self.kept.write_text('{"status": 403}')   # another search was refused meanwhile
            on_attempt()
            raise AssertionError('asked after the refusal')
        with mock.patch.object(host_pace, 'open', side_effect=waited), self.assertRaises(national.Refused):
            national.read(ACTIRIS, search('Brussels', **CARPENTER))

    def test_an_answer_that_is_no_offer_list_fails_the_read(self):
        with mock.patch.object(host_pace, 'open', return_value=Response({'message': 'no'})), self.assertRaises(ValueError):
            national.read(ACTIRIS, search('Brussels', **CARPENTER))


if __name__ == '__main__':
    unittest.main()

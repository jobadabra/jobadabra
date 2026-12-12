"""The employer finder's lists and AI checks, told to the owner's source alert: worked or failed, never a person's own limit or the run's own clock."""
import sys
import tempfile
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))
from src import contribute, finder_reads, scout, scout_candidates, store  # noqa: E402
from src.ai import decide  # noqa: E402

NOW = datetime(2026, 12, 12, 12, tzinfo=timezone.utc)


def down(*_, **__):
    raise OSError('HTTP Error 504: Gateway Time-out')


class FinderReads(unittest.TestCase):
    def setUp(self):
        finder_reads.begin()
        self.addCleanup(finder_reads.reset)
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.cache = Path(folder.name) / 'wikidata-companies.json'

    def wikidata(self, get, countries):
        return list(scout_candidates.wikidata_candidates(get=get, cache=self.cache, clock=lambda: NOW, countries=countries))

    def harvest(self, sources, until=None):
        with store.connect(':memory:') as db:
            scout.harvest(db, {'excluded': []}, sources, until=until)

    def test_wikidata_failed_everywhere_is_failed_and_one_country_that_answers_is_enough(self):
        self.wikidata(down, ['Germany', 'France'])
        self.assertEqual(finder_reads.shared(), [{'list': 'wikidata', 'failed': True}])
        self.wikidata(lambda *_, **__: {'results': {'bindings': []}}, ['Spain'])
        self.wikidata(down, ['Italy'])
        self.assertEqual(finder_reads.shared(), [{'list': 'wikidata', 'failed': False}])

    def test_a_list_kept_from_before_is_no_read(self):
        self.wikidata(lambda *_, **__: {'results': {'bindings': []}}, ['Spain'])
        finder_reads.begin()
        self.wikidata(down, ['Spain'])
        self.assertEqual(finder_reads.shared(), [])

    def test_a_list_that_fails_is_told_by_its_fixed_word_and_any_other_list_is_not(self):
        self.harvest([scout_candidates.named('hacker news', lambda: down()), scout_candidates.named('whiteboards', lambda: []), scout_candidates.named('board employers', lambda: down()), down])
        self.assertEqual(finder_reads.shared(), [{'list': 'hn', 'failed': True}, {'list': 'whiteboards', 'failed': False}])

    def test_a_read_cut_by_the_finders_own_time_says_nothing(self):
        def late():
            scout_candidates.scout_core._reads_end[0] = time.monotonic()   # its time ended while the list was read
            down()
        self.harvest([scout_candidates.named('hacker news', late)], until=time.monotonic() + 60)
        self.assertEqual(finder_reads.shared(), [])

    def ask(self, error):
        client = mock.Mock()
        client.messages.create.side_effect = error
        self.addCleanup(decide.reset_run)
        decide.reset_run()
        with store.connect(':memory:') as db:
            decide.decide('finder-test', {'a': 'a page'}, ['yes', 'no'], 'Is it?', client=client, db=db)

    def test_the_ai_checks_that_fail_are_told_but_not_a_persons_own_limit(self):
        self.ask(RuntimeError('bad gateway'))
        self.assertEqual(finder_reads.shared(), [{'list': 'ai', 'failed': True}])
        finder_reads.begin()
        with mock.patch.object(decide, '_is_limit', lambda error: True):
            self.ask(RuntimeError('limit reached'))
        self.assertEqual(finder_reads.shared(), [])

    def test_a_persons_refused_key_and_a_search_that_is_not_the_finder_say_nothing(self):
        with mock.patch.object(decide.cost, 'refused_key', lambda error: True):
            self.ask(RuntimeError('HTTP 401'))
        self.assertEqual(finder_reads.shared(), [])
        finder_reads.reset()
        self.ask(RuntimeError('bad gateway'))
        self.assertEqual(finder_reads.shared(), [], "the search's own AI calls are not the finder's")

    def test_the_finders_whole_time_up_ends_its_ai_checks_too(self):
        finder_reads.begin(0.5)
        self.ask(RuntimeError('timed out'))
        self.assertEqual(finder_reads.shared(), [])

    def test_the_pool_gets_the_words_once_a_day_and_at_once_when_one_changes(self):
        finder_reads.note('wikidata', False)
        body = contribute.payload([], {'sources': []}, install='abc-12345678', search={'role_keywords': [], 'locations': {}})
        self.assertEqual(body['finder'], [{'list': 'wikidata', 'failed': True}])
        with store.connect(':memory:') as db:
            first, marks = contribute.only_changed(db, body, NOW)
            self.assertEqual(first['finder'], body['finder'])
            contribute.mark_sent(db, marks, NOW)
            self.assertNotIn('finder', contribute.only_changed(db, body, NOW + timedelta(hours=1))[0])
            back = {**body, 'finder': [{'list': 'wikidata', 'failed': False}]}
            self.assertEqual(contribute.only_changed(db, back, NOW + timedelta(hours=1))[0]['finder'], back['finder'])
            self.assertIn('finder', contribute.only_changed(db, body, NOW + timedelta(hours=21))[0])


if __name__ == '__main__':
    unittest.main()

"""A feed whose kept read is too old to be carried is asked before the others, a bounded number of one job system's a run (src/scout_carry.py `order`). No network.
Own file: test_scout_carry.py is a proof file of the press ledger (L26), so a new case lives here."""
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src import scout, scout_carry, store as job_store


class FellOutFirstTest(unittest.TestCase):
    TODAY, OLDER, OLD, RECENT = '2026-12-20', '2026-12-01', '2026-12-05', '2026-12-18'

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = job_store.connect(Path(tmp.name) / 'j.sqlite').__enter__()
        self.db.executescript(scout.TABLES)

    def feed(self, slug, read=None, asked=None, system='lever', fails=0, mix=True):
        if read:
            entry = {'ats': system, 'slug': slug, 'checked': '2026-12-19', 'fresh': {'jobs': 1}}   # its mix is judged, unless mix=False
            scout_carry.keep(self.db, [{**entry, **({'kinds': {'software': 1.0}} if mix else {})}], read)
        if asked:
            scout_carry.ensure_health(self.db)
            self.db.execute('INSERT INTO feed_health (ats, slug, first_checked, last_try, fails) VALUES (?, ?, ?, ?, ?)', (system, slug, self.OLDER, asked, fails))
        return ((system, slug), {})

    def order(self, items):
        return [slug for (_, slug), _ in scout_carry.order(self.db, items, self.TODAY)]

    def test_the_oldest_kept_read_goes_first_though_it_was_asked_more_lately_than_others(self):
        items = [self.feed('recent', self.RECENT), self.feed('old', self.OLD, asked='2026-12-19', fails=3),
                 self.feed('older', self.OLDER, asked='2026-12-19', fails=3)]
        self.assertEqual(self.order(items), ['older', 'old', 'recent'])

    def test_only_so_many_of_one_job_system_go_first(self):
        items = [self.feed('recent', self.RECENT)] + [self.feed(f'g{i}', f'2026-12-0{i}', asked='2026-12-19', system='greenhouse') for i in (1, 2, 3)]
        items.append(self.feed('l1', self.OLD, asked='2026-12-19'))
        with mock.patch.object(scout_carry, 'STALE_FIRST', 2):
            self.assertEqual(self.order(items), ['g1', 'g2', 'l1', 'recent', 'g3'])

    def test_a_feed_that_never_answered_does_not_jump_ahead(self):
        items = [self.feed('recent', self.RECENT), self.feed('silent', asked='2026-12-19', fails=9)]
        self.assertEqual(self.order(items), ['recent', 'silent'])

    def test_a_stale_feed_already_asked_today_is_not_asked_first_again(self):
        items = [self.feed('recent', self.RECENT), self.feed('old', self.OLD, asked=self.TODAY, fails=1)]
        self.assertEqual(self.order(items), ['recent', 'old'])

    def test_a_feed_with_no_mix_still_comes_before_it(self):
        items = [self.feed('old', self.OLD), self.feed('nomix', self.RECENT, mix=False)]
        self.assertEqual(self.order(items), ['nomix', 'old'])


if __name__ == '__main__':
    unittest.main()

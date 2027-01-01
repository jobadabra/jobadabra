"""The log's line about unread feeds says how many of those unread for over CARRY_DAYS failed several times in a row (src/scout_carry.py `unread_line`). No network.
Own file: test_scout_carry.py is a proof file of the press ledger (L26), so a new case lives here."""
import tempfile
import unittest
from pathlib import Path

from src import scout, scout_carry, store as job_store


class UnreadFailsTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = job_store.connect(Path(tmp.name) / 'j.sqlite').__enter__()
        self.db.executescript(scout.TABLES)
        scout_carry.ensure_health(self.db)

    def feed(self, slug, read, fails):
        scout_carry.keep(self.db, [{'ats': 'lever', 'slug': slug, 'jobs': 1}], read)
        self.db.execute('INSERT INTO feed_health (ats, slug, first_checked, fails) VALUES (?, ?, ?, ?)', ('lever', slug, read, fails))
        return ('lever', slug)

    def test_only_the_old_reads_that_failed_five_times_or_more_are_counted(self):
        left = [self.feed('dead', '2026-10-01', 5), self.feed('slowed', '2026-10-02', 4), self.feed('quiet', '2026-10-03', 0), self.feed('recent', '2026-10-19', 9)]
        line = scout_carry.unread_line(self.db, left, '2026-10-20')
        self.assertIn('over 7 days: 3 feeds with 3 jobs (lever 3), of them 1 failed 5+ times', line)


if __name__ == '__main__':
    unittest.main()

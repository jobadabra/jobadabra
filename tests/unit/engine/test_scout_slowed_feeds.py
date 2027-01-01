"""A feed whose job system told the central scout to slow down stays listed with its last read, however old (src/scout_carry.py unread)."""
import contextlib
import io
import tempfile
import unittest
from pathlib import Path

from src import scout, store as job_store
from src.sources import host_pace


def job():
    return [{'id': '1', 'title': 'Engineer', 'location': 'Zurich', 'url': 'u', 'date_posted': '2099-01-01', 'description': '', 'remote': False, 'salary': ''}]


class SlowedFeedTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = job_store.connect(Path(self.tmp.name) / 'j.sqlite').__enter__()
        self.db.executescript(scout.TABLES)
        self.starter = [{'company': f'Co {i}', 'ats': 'lever', 'slug': f'co{i}'} for i in range(3)]   # fictional

    def tearDown(self):
        self.tmp.cleanup()

    def test_a_feed_told_to_slow_down_stays_and_a_gone_one_leaves(self):
        # 31 Dec 2026: the site refused a publish of 10183 feeds over 11907. A run that reads the rate-limited job systems first gets 'slow down' from
        # them, and those feeds were dropped although read within the week.
        def fetch(system, slug):
            if slug == 'co0':
                raise host_pace.Busy('https://jobs.lever.co/co0', 0)
            if slug == 'co1':
                raise OSError('HTTP Error 404: Not Found')
            return job()
        with contextlib.redirect_stdout(io.StringIO()):
            scout.build_index(self.db, self.starter, lambda s, slug: job(), today='2026-10-20', carry=True)
            feeds, failed = scout.build_index(self.db, self.starter, fetch, today='2026-10-21', carry=True)
            late, _ = scout.build_index(self.db, self.starter[:1], fetch, today='2026-11-20', carry=True)
        self.assertEqual({(f['slug'], f['checked']) for f in feeds}, {('co0', '2026-10-20'), ('co2', '2026-10-21')})   # gone (404) is not carried
        self.assertEqual({f['slug'] for f in failed}, {'co0', 'co1'})   # still counted as not answering
        self.assertEqual({(f['slug'], f['checked']) for f in late}, {('co0', '2026-10-20')})   # a month of slow-downs is still no answer: it stays, dated


if __name__ == '__main__':
    unittest.main()

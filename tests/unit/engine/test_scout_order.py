"""The central scout reads the feeds that still have no mix first (src/scout_carry.py `order`). No network. Own file: test_scout_carry.py is a proof file of the press ledger (L26), so a new case lives here."""
import io
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

from src import scout, scout_carry, store as job_store

OLD = '2026-01-01'   # a read from before role_kinds.SINCE


class OrderByNeedTest(unittest.TestCase):
    """Why (sk 1/4): the AI's calls a run are few, so the feeds that still have no mix are read first, not the ones read longest ago."""
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = job_store.connect(Path(tmp.name) / 'j.sqlite').__enter__()
        self.db.executescript(scout.TABLES)

    def keep(self, slug, day, jobs=3, **mix):
        scout_carry.keep(self.db, [{'ats': 'lever', 'slug': slug, 'checked': day, 'fresh': {'jobs': jobs}, **mix}], day)

    def order(self, *slugs):
        return [item[0][1] for item in scout_carry.order(self.db, [(('lever', slug), {}) for slug in slugs], '2026-11-09')]

    def test_feeds_with_jobs_and_no_mix_come_before_older_feeds_that_have_one(self):
        self.keep('old-mixed', '2026-11-01', kinds={'software': 1.0})
        self.keep('empty', '2026-11-02', jobs=0)
        self.keep('mid-nomix', '2026-11-05')
        self.keep('new-nomix', '2026-11-08')
        self.assertEqual(self.order('old-mixed', 'empty', 'mid-nomix', 'new-nomix', 'never'),
                         ['never', 'mid-nomix', 'new-nomix', 'old-mixed', 'empty'])   # never read, then no mix by age, then the rest by age

    def test_a_feed_with_no_mix_read_today_waits_so_the_others_are_not_starved(self):
        self.keep('read-today', '2026-11-09')
        self.keep('older-mixed', '2026-11-03', kinds={'software': 1.0})
        self.keep('yesterday', '2026-11-08')
        self.assertEqual(self.order('read-today', 'older-mixed', 'yesterday'), ['yesterday', 'older-mixed', 'read-today'])

    def test_a_mix_from_before_the_kinds_grew_is_no_mix(self):
        self.keep('stale', OLD, kinds={'software': 1.0})
        self.keep('fresh', '2026-11-01', kinds={'software': 1.0})
        self.assertEqual(self.order('fresh', 'stale'), ['stale', 'fresh'])

    def test_counts_alone_are_a_mix(self):
        self.keep('counted', '2026-11-01', kind_counts={'ch': {'software': 1}})
        self.keep('plain', '2026-11-02')
        self.assertEqual(self.order('counted', 'plain'), ['plain', 'counted'])



class JobsBeforeEmptyTest(unittest.TestCase):
    """A slowed site may not be read to the end in one run (src/scout_lanes.py): of the feeds read the same day, those that listed jobs go first."""
    def test_within_one_day_feeds_with_jobs_come_first_and_an_older_empty_feed_still_before_them(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        db = job_store.connect(Path(tmp.name) / 'j.sqlite').__enter__()
        db.executescript(scout.TABLES)
        for slug, day, jobs in (('empty', '2026-11-05', 0), ('hiring', '2026-11-05', 4), ('older-empty', '2026-11-03', 0)):
            scout_carry.keep(db, [{'ats': 'lever', 'slug': slug, 'checked': day, 'jobs': jobs, 'kinds': {'software': 1.0}}], day)
        order = scout_carry.order(db, [(('lever', slug), {}) for slug in ('empty', 'hiring', 'older-empty')], '2026-11-09')
        self.assertEqual([item[0][1] for item in order], ['older-empty', 'hiring', 'empty'])


class FailedFeedsWaitTest(unittest.TestCase):
    """Why (29 Dec 2026): a feed that never answered had no row, so it counted as never read and led every run; about 1,500 of each run's 2,100 reads went to them,
    the good feeds were re-verified too slowly, a cohort passed CARRY_DAYS together and every publish was refused (13,267 feeds frozen from 24 Dec)."""
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = job_store.connect(Path(tmp.name) / 'j.sqlite').__enter__()
        self.db.executescript(scout.TABLES)

    def run_on(self, day, slugs, dead=()):
        """One run over these feeds, one at a time: the order they were read in."""
        read = []
        def fetch(system, slug):
            read.append(slug)
            if slug in dead:
                raise OSError('asked us to slow down')
            return [{'id': '1', 'title': 'Engineer', 'location': 'Zurich', 'url': 'u', 'date_posted': '2099-01-01', 'description': '', 'remote': False, 'salary': ''}]
        starter = [{'company': f'Co {slug}', 'ats': 'lever', 'slug': slug} for slug in slugs]   # fictional
        with mock.patch('src.ai.engine.ready', lambda *a, **k: False), mock.patch.object(scout_carry, 'needs_mix', lambda entry: False):   # judged, as nearly all are
            scout.build_index(self.db, starter, fetch, today=day, workers=1, carry=True)
        return read

    def test_a_feed_that_did_not_answer_waits_behind_the_feeds_due_for_a_check(self):
        dead = ['dead-a', 'dead-b']
        self.run_on('2026-11-01', ['good-a'])
        self.run_on('2026-11-03', ['good-b', *dead], dead)
        self.assertEqual(self.run_on('2026-11-04', ['dead-a', 'good-b', 'dead-b', 'good-a'], dead), ['good-a', 'good-b', 'dead-a', 'dead-b'])

    def test_a_feed_that_did_not_answer_gets_its_turn_again(self):
        self.run_on('2026-11-01', ['dead'], ['dead'])
        self.run_on('2026-11-02', ['good'])
        self.assertEqual(self.run_on('2026-11-03', ['good', 'dead'], ['dead']), ['dead', 'good'])

    def test_a_feed_that_answered_before_and_fails_now_goes_to_the_back(self):
        self.run_on('2026-11-01', ['gone'])
        self.run_on('2026-11-02', ['good'])
        self.run_on('2026-11-03', ['gone'], ['gone'])
        self.assertEqual(self.run_on('2026-11-04', ['gone', 'good'], ['gone']), ['good', 'gone'])

    def test_new_feeds_get_a_share_and_do_not_take_the_whole_run(self):
        old = [f'old{i}' for i in range(6)]
        self.run_on('2026-11-01', old)
        read = self.run_on('2026-11-02', [*old, 'new0', 'new1', 'new2'])
        self.assertEqual(read, ['new0', 'old0', 'old1', 'old2', 'new1', 'old3', 'old4', 'old5', 'new2'])


class PublishRefusedTest(unittest.TestCase):
    def test_a_refused_publish_says_why(self):
        def send(request):
            raise urllib.error.HTTPError(request.full_url, 409, 'Conflict', {}, io.BytesIO(b'Refused: 8418 feeds would replace 13267'))
        with self.assertRaisesRegex(RuntimeError, '409.*8418 feeds would replace 13267'):
            scout.publish_index([{'company': 'Co', 'ats': 'lever', 'slug': 'co'}], 'https://example.invalid/api/index', 'key', send=send)


if __name__ == "__main__":
    unittest.main()

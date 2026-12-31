"""The central scout verifies its feeds in slices: the longest-unread first, the rest carried over, so a run always ends in time. No network."""
import contextlib
import io
import json
import sqlite3
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from src import geo, role_kinds, scout, scout_carry, scout_kind_counts, store as job_store
from src.ai import decide


OLD = '2026-01-01'   # a read from before role_kinds.SINCE


def job(title='Engineer'):
    return [{'id': '1', 'title': title, 'location': 'Zurich', 'url': 'u', 'date_posted': '2099-01-01', 'description': '', 'remote': False, 'salary': ''}]


class CarryTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db = job_store.connect(Path(self.tmp.name) / 'j.sqlite').__enter__()
        self.db.executescript(scout.TABLES)
        self.starter = [{'company': f'Co {i}', 'ats': 'lever', 'slug': f'co{i}'} for i in range(60)]   # fictional

    def tearDown(self):
        self.tmp.cleanup()

    def test_a_run_cut_short_carries_the_feeds_it_read_last_time_and_reads_the_unread_ones_first(self):
        feeds, _ = scout.build_index(self.db, self.starter, lambda s, slug: job(), today='2026-10-20', carry=True)
        self.assertEqual(len(feeds), 60)   # first run: all read and kept
        calls = []
        def slow(system, slug):
            calls.append(slug)
            time.sleep(0.05)
            return job()
        self.starter.append({'company': 'New Co', 'ats': 'lever', 'slug': 'newco'})
        feeds, _ = scout.build_index(self.db, self.starter, slow, today='2026-10-21', workers=1, carry=True, deadline=time.monotonic() + 0.2)
        self.assertEqual(calls[0], 'newco')   # never-read first
        self.assertLess(len(calls), 61)       # cut short
        self.assertEqual(len(feeds), 60 + 1 - (0 if 'newco' in calls else 1))   # the others carried over, none lost
        self.assertTrue(any(f['checked'] == '2026-10-20' for f in feeds))   # a carried entry keeps its real read date

    def test_a_feed_not_read_for_a_week_is_not_carried(self):
        scout.build_index(self.db, self.starter[:3], lambda s, slug: job(), today='2026-10-01', carry=True)
        feeds, _ = scout.build_index(self.db, self.starter[:3], lambda s, slug: job(), today='2026-10-20', carry=True, deadline=time.monotonic() - 1)
        self.assertEqual(feeds, [])

    def test_the_log_says_how_old_the_unread_feeds_are_and_what_is_behind_them(self):
        def feed(slug, jobs):
            return {'ats': 'lever', 'slug': slug, 'jobs': jobs}
        scout_carry.keep(self.db, [feed('fresh', 3)], '2026-10-19')
        scout_carry.keep(self.db, [feed('old', 5)], '2026-10-01')
        scout_carry.ensure_health(self.db)
        self.db.execute("INSERT INTO feed_health (ats, slug, first_checked, fails) VALUES ('workable', 'gone', '2026-10-01', 2)")
        line = scout_carry.unread_line(self.db, [('lever', 'fresh'), ('lever', 'old'), ('workable', 'gone'), ('lever', 'new')], '2026-10-20')
        self.assertIn('1 day or less: 1 feeds with 3 jobs', line)
        self.assertIn('over 7 days: 1 feeds with 5 jobs', line)
        self.assertIn('never read: 2 feeds (1 failed when tried; workable 1, lever 1)', line)

    def test_without_carry_nothing_is_kept(self):
        scout.build_index(self.db, self.starter[:3], lambda s, slug: job(), today='2026-10-20')
        self.assertEqual(self.db.execute("SELECT name FROM sqlite_master WHERE name = 'feed_entries'").fetchall(), [])


class StaleFirstTest(unittest.TestCase):
    """A feed whose kept read is too old to be carried is asked before the others, a bounded number of one job system's a run."""
    TODAY, OLDER, OLD, RECENT = '2026-10-20', '2026-10-01', '2026-10-05', '2026-10-18'

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = job_store.connect(Path(tmp.name) / 'j.sqlite').__enter__()

    def feed(self, slug, read=None, asked=None, system='lever', fails=0):
        if read:
            scout_carry.keep(self.db, [{'ats': system, 'slug': slug, 'jobs': 1}], read)
        if asked:
            scout_carry.ensure_health(self.db)
            self.db.execute('INSERT INTO feed_health (ats, slug, first_checked, last_try, fails) VALUES (?, ?, ?, ?, ?)', (system, slug, self.OLDER, asked, fails))
        return ((system, slug), {})

    def order(self, items):
        return [slug for (_, slug), _ in scout_carry.order(self.db, items, self.TODAY)]

    def test_the_oldest_kept_read_goes_first_though_it_was_asked_more_lately_than_others(self):
        items = [self.feed('recent', self.RECENT), self.feed('old', self.OLD, asked='2026-10-19', fails=3),
                 self.feed('older', self.OLDER, asked='2026-10-19', fails=3)]
        self.assertEqual(self.order(items), ['older', 'old', 'recent'])

    def test_only_so_many_of_one_job_system_go_first(self):
        items = [self.feed('recent', self.RECENT)] + [self.feed(f'g{i}', f'2026-10-0{i}', asked='2026-10-19', system='greenhouse') for i in (1, 2, 3)]
        items.append(self.feed('l1', self.OLD, asked='2026-10-19'))
        with mock.patch.object(scout_carry, 'STALE_FIRST', 2):
            self.assertEqual(self.order(items), ['g1', 'g2', 'l1', 'recent', 'g3'])

    def test_a_feed_that_never_answered_does_not_jump_ahead(self):
        items = [self.feed('recent', self.RECENT), self.feed('silent', asked='2026-10-19', fails=9)]
        self.assertEqual(self.order(items), ['recent', 'silent'])

    def test_a_stale_feed_already_asked_today_is_not_asked_first_again(self):
        items = [self.feed('recent', self.RECENT), self.feed('old', self.OLD, asked=self.TODAY, fails=1)]
        self.assertEqual(self.order(items), ['recent', 'old'])


class KeptMixTest(unittest.TestCase):
    """A feed re-read with no AI answer keeps the mix it had (31 Oct 2026: the index went from 47 counted feeds to 0 between two runs with 0 calls)."""
    MIX, COUNTS = {'software': 1.0}, {'ch': {'software': 1}}

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = job_store.connect(Path(tmp.name) / 'j.sqlite').__enter__()
        self.db.executescript(scout.TABLES)
        self.starter = [{'company': f'Co {i}', 'ats': 'lever', 'slug': f'co{i}'} for i in range(47)]   # fictional

    def read(self, today, titles=True, places=True, fetch=lambda s, slug: job()):
        """One run: `titles`/`places` False is a run whose AI answered none of them."""
        with mock.patch.object(role_kinds, 'judged', lambda texts, topic='role-kind': {t: 'software' for t in texts} if titles else {}), \
                mock.patch.object(geo, 'resolve', lambda strings, **_: {'zurich': {'kind': 'city', 'cc': 'CH'}} if places else {}), \
                mock.patch('src.ai.engine.ready', lambda *a, **k: False):
            return scout.build_index(self.db, self.starter, fetch, today=today, carry=True)[0]

    def test_a_run_with_no_calls_keeps_every_feeds_mix(self):
        self.assertEqual(sum(1 for f in self.read('2026-10-30') if f.get('kind_counts')), 47)
        feeds = self.read('2026-10-31', titles=False, places=False)
        self.assertEqual(sum(1 for f in feeds if f.get('kind_counts') == self.COUNTS and f.get('kinds') == self.MIX), 47)
        self.assertEqual({f['checked'] for f in feeds}, {'2026-10-31'})   # read today: only the judgment is old
        feeds = self.read('2026-11-01', titles=False, places=False)
        self.assertEqual(sum(1 for f in feeds if f.get('kinds') == self.MIX), 47, 'and the run after it')

    def test_titles_kept_but_places_lost_keeps_the_counts_through_the_real_decide_and_geo(self):
        """The measured cause: `data/geo.json` was never cached, so a run with kept title answers and no calls knew no place and dropped every count."""
        folder = Path(self.db.execute('PRAGMA database_list').fetchone()[2]).parent
        store = folder / 'geo.json'
        store.write_text(json.dumps({'zurich': {'kind': 'city', 'cc': 'CH', 'lat': 47.4, 'lon': 8.5, 'r': 20}}))
        titles = sqlite3.connect(folder / 'jobs.sqlite')
        self.addCleanup(titles.close)
        decide.remember('job-title-kind', {'engineer': 'software'}, role_kinds.KINDS, db=decide._table(titles))
        with mock.patch.object(geo, 'STORE', store), mock.patch('src.paths.JOBS_DB', folder / 'jobs.sqlite'), mock.patch('src.ai.meanings_pack.first', return_value=None), \
                mock.patch('src.ai.engine.ready', lambda *a, **k: False):
            run = lambda today: scout.build_index(self.db, self.starter, lambda s, slug: job(), today=today, carry=True)[0]
            self.assertEqual(sum(1 for f in run('2026-10-30') if f.get('kind_counts') == self.COUNTS), 47)
            store.unlink()   # the next run starts without the place answers
            feeds = run('2026-10-31')
        self.assertEqual(sum(1 for f in feeds if f.get('kind_counts') == self.COUNTS), 47)

    def test_all_judged_and_none_local_clears_the_counts_instead_of_keeping_them(self):
        self.read('2026-10-30')
        with mock.patch.object(role_kinds, 'judged', lambda texts, topic='role-kind': {t: 'software' for t in texts}), \
                mock.patch.object(geo, 'resolve', lambda strings, **_: {'zurich': {'kind': 'remote'}}), mock.patch('src.ai.engine.ready', lambda *a, **k: False):
            feed = scout.build_index(self.db, self.starter, lambda s, slug: job(), today='2026-10-31', carry=True)[0][0]
        self.assertNotIn('kind_counts', feed, 'a real answer: this employer has no jobs here now')
        self.assertEqual(feed['kinds'], self.MIX)

    def test_the_run_log_tells_kept_counts_from_judged_ones(self):
        self.read('2026-10-30')
        feeds = self.read('2026-10-31', titles=False, places=False)
        self.assertIn('Kind counts by country on 47 of 47 feeds (47 kept from an earlier run, not judged today)', scout.published_line(47, [], feeds))
        self.assertNotIn('kept', scout.published_line(47, [], self.read('2026-11-01')), 'judged again: nothing kept')

    def test_a_kept_mix_stays_dated_by_its_judgment_so_a_later_since_still_drops_it(self):
        self.read('2026-10-30')
        self.read('2026-10-31', titles=False, places=False)
        feeds = self.read('2026-11-01', titles=False, places=False)
        self.assertEqual({f['judged'] for f in feeds}, {'2026-10-30'}, 'two kept runs on: the date of the judgment, not of the read')
        with mock.patch.object(role_kinds, 'SINCE', '2026-10-31T00:00:00+00:00'):
            self.assertEqual(scout_carry.mixes(self.db)[('lever', 'co0')]['kinds'], None)

    def test_a_fresh_judgment_carries_no_old_date(self):
        self.read('2026-10-30')
        self.read('2026-10-31', titles=False, places=False)
        self.assertFalse(any('judged' in f or 'mix_kept' in f for f in self.read('2026-11-01')))

    def test_a_fresh_judgment_replaces_the_kept_one(self):
        self.read('2026-10-30')
        with mock.patch.object(scout_kind_counts, 'of_jobs', lambda jobs: ({'sales': 1.0}, {'de': {'sales': 1}})):
            feeds = self.read('2026-10-31')
        self.assertEqual((feeds[0]['kinds'], feeds[0]['kind_counts']), ({'sales': 1.0}, {'de': {'sales': 1}}))

    def test_titles_judged_with_places_not_keeps_only_the_counts(self):
        self.read('2026-10-30')
        with mock.patch.object(scout_kind_counts, 'of_jobs', lambda jobs: ({'sales': 1.0}, None)):
            feed = self.read('2026-10-31')[0]
        self.assertEqual((feed['kinds'], feed['kind_counts']), ({'sales': 1.0}, self.COUNTS))

    def test_a_feed_never_judged_still_has_no_mix(self):
        feeds = self.read('2026-10-30', titles=False, places=False)   # the 26 Oct rule: no mix, not read
        self.assertFalse(any('kinds' in f or 'kind_counts' in f for f in feeds))

    def test_a_feed_with_no_jobs_now_keeps_no_mix(self):
        self.read('2026-10-30')
        feeds = self.read('2026-10-31', titles=False, places=False, fetch=lambda s, slug: [])
        self.assertFalse(any('kinds' in f or 'kind_counts' in f for f in feeds))

    def test_a_kept_entry_that_is_not_a_mix_is_dropped(self):
        scout_carry.keep(self.db, [{'ats': 'lever', 'slug': 'co0', 'checked': '2026-10-30', 'kinds': {'made-up': 2}, 'kind_counts': {'xx': {'software': 1}}}], '2026-10-30')
        feed = next(f for f in self.read('2026-10-31', titles=False, places=False) if f['slug'] == 'co0')
        self.assertNotIn('kinds', feed)
        self.assertNotIn('kind_counts', feed)

    def test_a_lost_cache_keeps_the_mix_the_published_index_had(self):
        published = {'feeds': [{'ats': 'lever', 'slug': 'co0', 'checked': '2026-10-30', 'kinds': self.MIX, 'kind_counts': self.COUNTS}]}
        scout_carry.seed(self.db, 'https://index.example/api/index', 'key', get=lambda request: published)
        feed = next(f for f in self.read('2026-10-31', titles=False, places=False) if f['slug'] == 'co0')
        self.assertEqual((feed['kinds'], feed['kind_counts']), (self.MIX, self.COUNTS))


class PublishedIndexIsTheBackupTest(unittest.TestCase):
    """A lost cache loses neither feeds nor mixes: the published index restores them (2 Nov 2026: the move to a new repo took 6,833 feeds to 3,848)."""
    MIX, COUNTS = {'software': 1.0}, {'ch': {'software': 3}}
    NEWER = {'finance_admin': 1.0}

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = job_store.connect(Path(tmp.name) / 'j.sqlite').__enter__()
        self.db.executescript(scout.TABLES)
        self.index = [self.feed(f'co{i}') for i in range(47)]

    def feed(self, slug, checked='2026-11-01', **extra):
        return {'company': f'Co {slug}', 'ats': 'lever', 'slug': slug, 'quality': 40, 'checked': checked, 'kinds': self.MIX, 'kind_counts': self.COUNTS, **extra}

    def seed(self, *feeds):
        return scout_carry.seed(self.db, 'https://index.example/api/index', 'key', get=lambda request: {'feeds': list(feeds) or self.index})

    def stored(self, slug):
        return json.loads(self.db.execute("SELECT entry FROM feed_entries WHERE slug = ?", (slug,)).fetchone()[0])

    def run_with_no_ai(self, **kwargs):
        with mock.patch.object(role_kinds, 'judged', lambda texts, topic='role-kind': {}), mock.patch.object(geo, 'resolve', lambda strings, **_: {}), \
                mock.patch('src.ai.engine.ready', lambda *a, **k: False):
            return scout.build_index(self.db, [], lambda s, slug: job(), today='2026-11-02', carry=True, **kwargs)[0]

    def test_an_empty_cache_ends_the_run_with_the_feeds_and_their_mixes(self):
        self.seed()
        feeds = self.run_with_no_ai()
        self.assertEqual(len(feeds), 47)
        self.assertEqual(sum(1 for f in feeds if f.get('kinds') == self.MIX and f.get('kind_counts') == self.COUNTS), 47)

    def test_an_empty_cache_and_a_run_out_of_time_still_carries_them(self):
        self.seed()
        feeds = self.run_with_no_ai(deadline=time.monotonic() - 1)
        self.assertEqual(sum(1 for f in feeds if f.get('kinds') == self.MIX), 47)

    def test_a_restored_feed_is_an_active_source_with_its_name(self):
        self.seed(self.feed('co0'))
        row = self.db.execute("SELECT company, tier, quality, active FROM feed_sources WHERE slug = 'co0'").fetchone()
        self.assertEqual(tuple(row), ('Co co0', 'Standard', 40, 1))

    def test_a_feed_switched_off_by_hand_stays_off(self):
        self.db.execute("INSERT INTO feed_sources (ats, slug, company, active, added_at) VALUES ('lever', 'co0', 'Co', 0, '2026-10-01')")
        self.seed(self.feed('co0'))
        self.assertEqual(self.db.execute("SELECT active FROM feed_sources WHERE slug = 'co0'").fetchone()[0], 0)

    def test_a_published_feed_with_no_name_makes_no_source(self):
        self.seed({**self.feed('co0'), 'company': ''})
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM feed_sources').fetchone()[0], 0)

    def test_a_stored_entry_with_no_mix_takes_the_published_one_and_keeps_its_own_read(self):
        scout_carry.keep(self.db, [{'ats': 'lever', 'slug': 'co0', 'company': 'Co', 'checked': '2026-11-02', 'jobs': 9}], '2026-11-02')
        self.seed(self.feed('co0'))
        entry = self.stored('co0')
        self.assertEqual((entry['kinds'], entry['kind_counts'], entry['jobs'], entry['checked']), (self.MIX, self.COUNTS, 9, '2026-11-02'))
        self.assertEqual(self.db.execute("SELECT verified_at FROM feed_entries WHERE slug = 'co0'").fetchone()[0], '2026-11-02')

    def test_a_stored_mix_is_never_overwritten(self):
        scout_carry.keep(self.db, [{'ats': 'lever', 'slug': 'co0', 'checked': '2026-10-30', 'kinds': self.NEWER}], '2026-10-30')
        self.seed(self.feed('co0'))
        entry = self.stored('co0')
        self.assertEqual((entry['kinds'], entry['kind_counts']), (self.NEWER, self.COUNTS), 'only the part it lacked is filled')

    def test_a_published_mix_from_before_the_kinds_grew_fills_nothing(self):
        scout_carry.keep(self.db, [{'ats': 'lever', 'slug': 'co0', 'checked': '2026-11-02'}], '2026-11-02')
        self.seed(self.feed('co0', checked=OLD))
        self.assertNotIn('kinds', self.stored('co0'))

    def test_a_stored_mix_from_before_the_kinds_grew_gives_way_to_a_newer_published_one(self):
        scout_carry.keep(self.db, [{'ats': 'lever', 'slug': 'co0', 'checked': OLD, 'kinds': self.NEWER}], OLD)
        self.seed(self.feed('co0'))
        self.assertEqual(self.stored('co0')['kinds'], self.MIX)
        self.assertEqual(scout_carry.mixes(self.db)[('lever', 'co0')]['kinds'], self.MIX, 'a re-read keeps it: its date is the published read')
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.seed(self.feed('co0'))
        self.assertNotIn('mixes', out.getvalue(), 'filled once, not again')

    def test_a_stale_part_the_published_index_does_not_offer_is_not_made_new_by_the_fill(self):
        scout_carry.keep(self.db, [{'ats': 'lever', 'slug': 'co0', 'checked': OLD, 'kinds': self.NEWER, 'kind_counts': self.COUNTS}], OLD)
        self.seed({**self.feed('co0'), 'kind_counts': None})
        mix = scout_carry.mixes(self.db)[('lever', 'co0')]
        self.assertEqual((mix['kinds'], mix['kind_counts']), (self.MIX, None))

    def test_a_kept_mix_from_before_the_kinds_grew_is_not_kept_on_a_re_read(self):
        scout_carry.keep(self.db, [{'ats': 'lever', 'slug': 'co0', 'checked': OLD, 'kinds': self.MIX}], OLD)
        self.assertIsNone(scout_carry.mixes(self.db)[('lever', 'co0')]['kinds'])

    def test_a_published_entry_that_is_not_a_mix_fills_nothing(self):
        scout_carry.keep(self.db, [{'ats': 'lever', 'slug': 'co0', 'checked': '2026-11-02'}], '2026-11-02')
        self.seed({**self.feed('co0'), 'kinds': {'made-up': 2}, 'kind_counts': {'xx': {'software': 1}}})
        self.assertNotIn('kinds', self.stored('co0'))
        self.assertNotIn('kind_counts', self.stored('co0'))


class BoundedWaitTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db = job_store.connect(Path(self.tmp.name) / 'j.sqlite').__enter__()
        self.db.executescript(scout.TABLES)
        self.starter = [{'company': f'Co {i}', 'ats': 'lever', 'slug': f'co{i}'} for i in range(3)]

    def test_a_fetch_stuck_past_the_deadline_is_not_waited_for_and_its_feed_is_carried(self):
        scout.build_index(self.db, self.starter, lambda s, slug: job(), today='2026-10-20', carry=True)
        from src import scout_index
        scout_index.FETCH_GRACE_S = 0.2
        self.addCleanup(setattr, scout_index, 'FETCH_GRACE_S', 20)
        import threading   # here, not at the top: this file's imports are part of ledger proofs' lock (tests/unit/press/ledger.py source)
        # Why (L21 flake, CI run 42947986693, 11 Nov 2026): the fetches slept 5 s and then judged their jobs with whatever AI the test running
        # by then had patched in; one "Engineer" title sort landed in L21's fake model and turned it red. They are released when this test ends
        # and waited for (each fetch's return, then its worker's last step), so no work of this test, AI questions included, outlives it.
        release, fetching, returned = threading.Event(), [], []
        all_returned = threading.Condition()

        def stuck(system, slug):
            fetching.append(threading.current_thread())
            try:
                release.wait(5)   # a fetch asleep behind a slow site, until this test ends (5 s: a hang guard)
                return []
            finally:
                with all_returned:
                    returned.append(slug)
                    all_returned.notify_all()

        def end_the_fetches():
            release.set()
            with all_returned:
                all_returned.wait_for(lambda: len(returned) == len(fetching), timeout=30)   # the state: every fetch entered has returned (30 s: a hang guard)
            for thread in fetching:
                thread.join(30)   # the pool was shut down: each worker ends after its fetch's last step (30 s: a hang guard)
            self.assertFalse([t.name for t in fetching if t.is_alive()], 'a fetch of this test is still running after it: a later test would get its AI questions')
        self.addCleanup(end_the_fetches)
        began = time.monotonic()
        feeds, _ = scout.build_index(self.db, self.starter, stuck, today='2026-10-21', workers=3, carry=True, deadline=time.monotonic() + 0.1)
        self.assertLess(time.monotonic() - began, 2)
        self.assertEqual(len(feeds), 3)   # all three carried from the first run


class SeedTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.db = job_store.connect(Path(self.tmp.name) / 'j.sqlite').__enter__()
        self.db.executescript(scout.TABLES)
        self.published = {'feeds': [{'company': f'Co {i}', 'ats': 'lever', 'slug': f'co{i}', 'tier': 'Standard', 'quality': 1, 'jobs': 1, 'relevant': 1,
                                     'checked': '2026-10-22', 'fresh': {}} for i in range(5)]}   # fictional

    def test_a_first_slice_run_keeps_every_feed_of_the_published_index_it_has_not_read(self):
        # 24 Oct 2026: the first slice run had nothing to carry and left 1250 feeds out of the published index
        self.assertEqual(scout_carry.seed(self.db, 'https://x/api/index', 'k', get=lambda request: self.published), 5)
        starter = [{'company': f'Co {i}', 'ats': 'lever', 'slug': f'co{i}'} for i in range(5)]
        feeds, _ = scout.build_index(self.db, starter, lambda s, slug: job(), today='2026-10-24', carry=True, deadline=time.monotonic() - 1)
        self.assertEqual(sorted(f['slug'] for f in feeds), [f'co{i}' for i in range(5)])
        self.assertEqual({f['checked'] for f in feeds}, {'2026-10-22'})   # dated by their real read

    def test_a_download_that_fails_adds_nothing_and_is_not_fatal_when_the_scout_has_its_own_feeds(self):
        scout.build_index(self.db, [{'company': 'Co 0', 'ats': 'lever', 'slug': 'co0'}], lambda s, slug: job(), today='2026-10-23', carry=True)
        def down(request):
            raise OSError('offline')
        self.assertEqual(scout_carry.seed(self.db, 'https://x/api/index', 'k', get=down), 0)

    def test_an_empty_store_that_cannot_read_the_published_index_stops_the_run(self):
        # #2915: the last count is unknown, so whatever this run built could be fewer feeds than the index holds
        def down(request):
            raise OSError('offline')
        out = io.StringIO()
        with self.assertRaises(SystemExit) as stopped, contextlib.redirect_stdout(out):
            scout_carry.seed(self.db, 'https://x/api/index', 'k', get=down)
        self.assertEqual(stopped.exception.code, 1)
        self.assertIn('stopped, nothing published', out.getvalue())

    def test_an_answer_with_no_feeds_list_is_a_read_that_failed(self):
        with self.assertRaises(SystemExit):
            scout_carry.seed(self.db, 'https://x/api/index', 'k', get=lambda request: {'ok': False})

    def test_a_published_index_that_holds_no_feeds_is_read_and_has_nothing_to_lose(self):
        self.assertEqual(scout_carry.seed(self.db, 'https://x/api/index', 'k', get=lambda request: {'feeds': []}), 0)

    def test_a_stopped_run_keeps_what_it_found_and_no_part_of_the_index(self):
        # main's `with connect` rolls back on SystemExit, and an entry saved from a broken answer would make the next empty store look filled
        self.db.execute("INSERT INTO feed_sources (ats, slug, company, tier, added_at) VALUES ('lever', 'found', 'Found', 'Standard', '2026-11-05')")
        broken = {'feeds': [dict(self.published['feeds'][0]), {'ats': 'lever', 'slug': 'bad', 'checked': '2026-10-22', 'company': object()}]}
        with self.assertRaises(SystemExit):
            with self.db:
                scout_carry.seed(self.db, 'https://x/api/index', 'k', get=lambda request: broken)
        self.assertEqual(self.db.execute("SELECT count(*) FROM feed_sources WHERE slug = 'found'").fetchone()[0], 1)
        self.assertEqual(self.db.execute('SELECT count(*) FROM feed_entries').fetchone()[0], 0)

    def test_an_index_read_halfway_leaves_no_entry_behind_when_the_run_goes_on(self):
        scout.build_index(self.db, [{'company': 'Co 0', 'ats': 'lever', 'slug': 'co0'}], lambda s, slug: job(), today='2026-10-23', carry=True)
        broken = {'feeds': [dict(self.published['feeds'][1]), {'ats': 'lever', 'slug': 'bad', 'checked': '2026-10-22', 'company': object()}]}
        self.assertEqual(scout_carry.seed(self.db, 'https://x/api/index', 'k', get=lambda request: broken), 0)
        self.assertEqual([r[0] for r in self.db.execute('SELECT slug FROM feed_entries')], ['co0'])

    def test_an_entry_this_scout_stored_itself_is_not_replaced(self):
        scout.build_index(self.db, [{'company': 'Co 0', 'ats': 'lever', 'slug': 'co0'}], lambda s, slug: job(), today='2026-10-23', carry=True)
        scout_carry.seed(self.db, 'https://x/api/index', 'k', get=lambda request: self.published)
        self.assertEqual(self.db.execute("SELECT verified_at FROM feed_entries WHERE slug = 'co0'").fetchone()[0], '2026-10-23')

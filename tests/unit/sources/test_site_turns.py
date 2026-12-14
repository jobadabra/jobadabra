"""Every employer site is reached over the runs (src/sources/site_turns.py; owner, 14 Dec 2026: "10 best every run"; ledger L06). The owner's scheduled searches
read 39 of 2,280 sites and the next one read the same 39. Runs here are scripted: a run reads as many sites as its clock allows (test_read_budget.py Clock, Inline)."""
import io
import sqlite3
import unittest
from contextlib import redirect_stdout
from datetime import datetime, timedelta, timezone
from unittest import mock

from src import time_budget
from src.sources import feed_facts, feeds, late_reads, read_budget, site_turns
from tests.unit.sources import test_read_budget as scripted

START = datetime(2026, 12, 14, 8, tzinfo=timezone.utc)


class Turns(scripted.Base):
    def setUp(self):
        super().setUp()
        self.db = sqlite3.connect(':memory:')
        self.db.execute(scripted.TABLE)
        self.at, self.broken, self.rests = START, set(), {}
        for patch in (mock.patch.object(feed_facts, '_now', lambda: self.at), mock.patch.object(feeds, 'resting', lambda *a, **k: self.rests)):   # resting (feed_rest) is its own rule
            patch.start()
            self.addCleanup(patch.stop)

    def run_once(self, sources, hours=4, budget=180):
        """One search on slow sites, so it reads its floor (read_budget.READ_FLOOR, 40) -> the sites it asked; the next one is `hours` later."""
        read = []

        def fetcher(source):
            read.append(source['slug'])
            self.clock.spend(0.05)
            if source['slug'] in self.broken:
                raise OSError('down')
            return [scripted.job(int(source['slug'][1:]))]
        time_budget.start(budget)
        with redirect_stdout(io.StringIO()):
            feeds.scan(sources, self.db, fetcher=fetcher, details={})
        self.at += timedelta(hours=hours)
        return read

    def test_every_site_is_read_over_the_runs_and_the_10_best_every_run(self):
        sources, seen = scripted.sites(300), set()
        best = {f's{n}' for n in range(site_turns.BEST)}
        for run in range(10):   # 10 + 30 a run: the 290 others need 10 runs
            read = self.run_once(sources)
            self.assertEqual(len(read), 40, f'run {run}')
            self.assertEqual(set(read[:site_turns.BEST]), best, f'run {run}: the best first, every run')
            seen |= set(read)
        self.assertEqual(len(seen), 300, 'no site waits for ever')

    def test_a_run_starts_where_the_last_one_stopped(self):
        sources = scripted.sites(300)
        first, second = self.run_once(sources), self.run_once(sources)
        self.assertEqual(second[site_turns.BEST:], [f's{n}' for n in range(40, 70)])
        self.assertEqual(set(first) & set(second), {f's{n}' for n in range(site_turns.BEST)})

    def test_a_site_that_hangs_or_fails_goes_to_the_back_and_gets_another_turn(self):
        sources, self.broken = scripted.sites(100), {'s12'}
        tries = []
        for run in range(7):
            if 's12' in self.run_once(sources):
                tries.append(run)
        self.assertEqual(tries, [0, 3, 6], 'tried, then only after the 90 others had their turn (30 a run), not before them each run')

    def test_the_next_best_takes_the_place_of_a_best_site_that_rests(self):
        self.rests = {'lever:s3': '2026-12-20T00:00:00+00:00'}
        self.assertEqual(self.run_once(scripted.sites(300))[:site_turns.BEST], ['s0', 's1', 's2', 's4', 's5', 's6', 's7', 's8', 's9', 's10'])

    def test_the_order_goes_on_after_a_strategy_change(self):
        sources = scripted.sites(300)
        self.run_once(sources)
        with mock.patch.object(feed_facts, 'search_digest', return_value='another search'):
            self.assertIn('s40', self.run_once(sources))

    def test_without_a_budget_the_sites_are_read_as_given(self):
        site_turns.mark(self.db, ['lever:s11'], START.isoformat())
        read = self.run_once(scripted.sites(20), budget=0)
        self.assertEqual(read, [f's{n}' for n in range(20)])

    def test_a_best_site_is_not_read_again_minutes_later(self):
        sources = scripted.sites(60)
        self.run_once(sources, hours=0.5)
        self.assertEqual(self.run_once(sources), [f's{n}' for n in range(40, 60)])

    def test_an_answer_fetched_after_the_last_run_is_taken_right_after_the_best_and_not_asked_again(self):
        sources = scripted.sites(300)
        self.run_once(sources)
        late_reads.keep('employer', 'lever:s250', {'jobs': [scripted.job(250)], 'tag': None})
        order = site_turns.order(sources, read_budget.key_of, site_turns.load(self.db))
        self.assertEqual(order[site_turns.BEST]['slug'], 's250')
        self.assertNotIn('s250', self.run_once(sources), 'no request')
        self.assertFalse(late_reads.has('employer', 'lever:s250'), 'taken')

    def test_an_expired_answer_gives_no_earlier_turn(self):
        sources = scripted.sites(300)
        self.run_once(sources)
        late_reads.keep('employer', 'lever:s250', {'jobs': [scripted.job(250)], 'tag': None}, now=START - timedelta(days=365))
        order = [source['slug'] for source in site_turns.order(sources, read_budget.key_of, site_turns.load(self.db))]
        self.assertEqual(order[site_turns.BEST], 's40', 'the site unread longest, not the one with an old answer')
        self.assertEqual(order.index('s250'), 220, 'in its own turn: 10 best, then s40 on')


if __name__ == '__main__':
    unittest.main()

"""Guard: release — a Find jobs number that falls under the level it held for 3 nights must turn the night red, or one session's gain is undone by the
next unseen (#3685's first build halved scoring; 30 Oct to 5 Nov read 0 right jobs every night). Floors only rise; only the owner's words lower one (finish-line G2).
tools/persona-search/floors.py: pure update + the state's shape + the compare-and-swap save + the PR's Floor-change check."""
import io
import json
import os
import sys
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'tools/persona-search'))
import floors  # noqa: E402

CHAIN = 'codex,claude'


def night(people, eures='off'):
    """people: {n: (kind, raw row)} -> a verdict as gate.compare writes it: `inout` on the verdict row (inout.attach), the rest under `personas`."""
    return {'state': 'success', 'eures': eures, 'rows': [{'persona': n, 'kind': kind, **({'inout': row['inout']} if 'inout' in row else {})} for n, (kind, row) in people.items()],
            'personas': {str(n): {'persona': n, **{k: v for k, v in row.items() if k != 'inout'}} for n, (_, row) in people.items()}}


def run(nights, state=None, resets=()):
    report = None
    for i, verdict in enumerate(nights):
        state, report = floors.update(state, verdict, CHAIN, f'r{i}', f'2026-11-{10 + i:02d}', resets)
    return state, report


def entry(state, n, number):
    (series,) = state['series'].values()
    return series['people'][str(n)][number]


class FloorsOnlyRise(unittest.TestCase):
    def test_a_floor_is_the_best_level_held_3_nights_in_a_row_and_never_falls(self):
        state, report = run([night({1: ('measured', {'local': v})}) for v in (5, 6, 7, 8)])
        self.assertEqual(entry(state, 1, 'right')['floor'], 6)
        state, report = run([night({1: ('none-right', {'local': 3})})], state)
        self.assertEqual((entry(state, 1, 'right')['floor'], entry(state, 1, 'right')['below'], report['red']), (6, 1, []), 'one night under: not red yet')
        state, report = run([night({1: ('none-right', {'local': 3})})], state)
        self.assertEqual([(r['persona'], r['number'], r['floor'], r['now']) for r in report['red']], [(1, 'right', 6, 3)])
        self.assertEqual(entry(state, 1, 'right')['floor'], 6, 'a red night never lowers the floor')
        state, report = run([night({1: ('measured', {'local': 6})})], state)
        self.assertEqual((report['red'], entry(state, 1, 'right')['below']), ([], 0))

    def test_a_floor_outlives_the_nights_that_set_it(self):
        state, _ = run([night({1: ('measured', {'local': 6})})] * 3 + [night({1: ('measured', {'local': 5})})] * 14)
        self.assertEqual(len(entry(state, 1, 'right')['levels']), floors.KEEP)
        self.assertEqual(entry(state, 1, 'right')['floor'], 6, 'the 6s left the kept levels; the floor they set stays')

    def test_inside_the_persons_spread_is_not_under(self):
        state, _ = run([night({1: ('measured', {'local': 6})})] * 3)
        state, report = run([night({1: ('measured', {'local': 5})})] * 2, state)
        self.assertEqual(report['red'], [], 'one job under a floor of 6, with fewer than 5 levels, is inside the spread')

    def test_seconds_to_first_job_is_a_ceiling_that_only_falls(self):
        state, _ = run([night({1: ('measured', {'local': 1, 'counters': {'firstS': s}})}) for s in (90, 80, 70, 60, 60, 60, 60, 60)])
        self.assertEqual(entry(state, 1, 'first_s')['floor'], 60)   # met on 5 of 7 (owner, 8 Dec 2026)
        state, report = run([night({1: ('measured', {'local': 1, 'counters': {'firstS': 200}})})] * 2, state)
        self.assertEqual([(r['number'], r['floor'], r['now']) for r in report['red']], [('first_s', 60, 200)])

    def test_seconds_to_first_job_is_held_on_5_of_7_days_one_level_a_day(self):
        """Owner, 8 Dec 2026: "Met on 5 of 7 nights (Recommended)". On one commit (a80a6dd1, 15-27 Nov) p2's first job came at 15-79 s; worst-of-3 made its
        floor the lucky 20-22 Nov (23 s) and every usual night red. p5's 20 s floor came from two runs on 12 Nov counted as two nights."""
        def days(values):
            state = None
            for i, (day, s) in enumerate(values):
                state, report = floors.update(state, night({1: ('measured', {'local': 1, 'counters': {'firstS': s}})}), CHAIN, f'r{i}', day)
            return entry(state, 1, 'first_s'), report
        p2 = [79, 75, 67, 41, 51, 49, 23, 15, 21, 68, 78, 33, 60, 47]   # 14-27 Nov, the real nights
        held, report = days([(f'2026-11-{14 + i:02d}', s) for i, s in enumerate(p2)])
        self.assertEqual((held['floor'], report['red']), (49, []), 'a level the code meets on 5 of 7 days; its usual nights are not red')
        p5 = [56, 53, 86, 20, 16, 16, 51, 54, 53, 56, 61, 61, 51, 57, 63, 57, 63, 55, 55, 95]   # 9-27 Nov; 12 Nov ran twice (20, 16)
        dates = [f'2026-11-{d:02d}' for d in (9, 10, 11, 12, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27)]
        held, report = days(list(zip(dates, p5)))
        self.assertEqual(held['floor'], 53)
        self.assertEqual([v for d, v in held['levels'] if d == '2026-11-14'], [51])
        twice, _ = days([('2026-11-12', 20), ('2026-11-12', 16), ('2026-11-13', 16)])
        self.assertEqual(twice['levels'], [['2026-11-12', 20], ['2026-11-13', 16]], 'the second run of 12 Nov adds no level: the day\'s first run is its level')
        self.assertEqual(report['red'], [])
        right, _ = run([night({1: ('measured', {'local': v})}) for v in (5, 6, 7, 8)])
        self.assertEqual(entry(right, 1, 'right')['floor'], 6, 'right jobs keep the 3-nights-in-a-row floor')

    def test_new_jobs_on_run_2_are_held_on_5_of_7_days(self):
        """Owner, 15 Dec 2026: "Use 5 of 7 (Recommended)". p2's real nights of 8-14 Dec; a floor of 4 (3 in a row) made its usual 2 red every night."""
        def nights(values):
            return [night({2: ('measured', {'local': 1, 'runs': [{'new_right': 5}, {'new_right': v}]})}) for v in values]
        state, report = run(nights([13, 6, 4, 1, 2, 2, 2]))
        self.assertEqual((entry(state, 2, 'new_on_2')['floor'], report['red']), (2, []))
        state, _ = run(nights([9, 8, 9, 8, 9, 8, 9]))
        _, report = run(nights([0, 0]), state)
        self.assertEqual([(r['number'], r['floor'], r['now']) for r in report['red']], [('new_on_2', 8, 0)], 'a real fall is still red')

    def test_how_a_floor_is_held_is_part_of_the_locked_measure(self):
        import scoreboard
        self.assertIn('S6', dict((pid, gets) for pid, gets, _ in scoreboard.PARTS), 'a new floors rule is a Scoreboard-change: it starts a new series')
        self.assertEqual(json.loads((ROOT / scoreboard.LOCK).read_text(encoding='utf-8')), scoreboard.lock(), 'the lock matches the rule')

    def test_no_first_job_at_all_is_the_worst_time_never_a_skipped_night(self):
        """Gitar on #3719: a measured press that found no job in the person's places has no firstS; skipping it hid the worst case behind a green ceiling."""
        import gate
        self.assertEqual(floors.NO_FIRST_JOB_S, gate.PRESS_LIMIT)
        state, _ = run([night({1: ('measured', {'local': 1, 'counters': {'firstS': 60}})})] * 7)   # a first_s floor needs 7 days (owner, 8 Dec 2026)
        state, report = run([night({1: ('nothing', {'local': 0, 'counters': {'firstS': None}})})] * 2, state)
        self.assertIn(('first_s', 60, floors.NO_FIRST_JOB_S), [(r['number'], r['floor'], r['now']) for r in report['red']])
        self.assertIsNone(floors.first_s({'local': 0}), 'a press that wrote no counters says nothing')

    def test_first_job_causes_distinguish_missing_from_measured_seconds(self):
        for current, limit, expected in [(None, 52, 'no first job seen (limit 52 s)'), (180, 52, 'first job after 180 s (limit 52 s)'), (67, 32, 'first job after 67 s (limit 32 s)')]:
            with self.subTest(firstS=current):
                state, _ = run([night({13: ('measured', {'counters': {'firstS': limit}})})] * 7)
                state, _ = run([night({13: ('measured', {'counters': {'firstS': current}})})], state)
                with tempfile.TemporaryDirectory() as tmp, mock.patch.object(floors, 'read_state', return_value=('c' * 40, state)), mock.patch.object(floors, 'merges_since', return_value=[]):
                    path = Path(tmp, 'verdict.json')
                    path.write_text(json.dumps(night({13: ('measured', {'counters': {'firstS': current}})})))
                    out = io.StringIO()
                    with redirect_stdout(out):
                        self.assertEqual(floors.check(path, Path(tmp, 'state.json'), night=True), floors.RED)
                    self.assertIn('p13: ' + expected + ' two nights in a row', out.getvalue())
                    import lost
                    cause, = lost.floor(json.loads(path.read_text()), night=True)
                    self.assertEqual(cause['detail'], expected + ' two nights in a row')
                    self.assertEqual(cause.get('label'), 'p13 first job late or missing')
                    self.assertEqual(cause['what'], 'p13 first_s')

    def test_eures_in_equals_out_is_a_share(self):
        rows = [night({2: ('measured', {'local': 1, 'inout': {'eures': {'in': 10, 'out': out, 'lost': {}}}})}) for out in (8, 9, 10)]
        state, _ = run(rows)
        self.assertEqual(entry(state, 2, 'eures_inout')['floor'], 0.8)


class WhatNeverCounts(unittest.TestCase):
    def test_not_run_unmeasured_faults_and_second_tries_add_no_level(self):
        state, report = run([night({1: ('not-run', {'local': 0}), 2: ('unmeasured', {'local': 0}), 3: ('fault', {'local': 0}),
                                    4: ('measured', {'local': 9, 'again': 1}), 5: ('measured', {'local': 2})})])
        (series,) = state['series'].values()
        self.assertEqual(sorted(series['people']), ['5'])

    def test_a_new_measure_chain_or_eures_mode_is_its_own_series_and_the_old_one_is_kept(self):
        state, _ = run([night({1: ('measured', {'local': 4})})] * 3)
        state, _ = floors.update(state, night({1: ('measured', {'local': 1})}, eures='on'), CHAIN, 'r9', '2026-11-20')
        self.assertEqual(len(state['series']), 2)
        state, _ = floors.update(state, night({1: ('measured', {'local': 1})}), 'free-ai', 'r10', '2026-11-21')
        self.assertEqual(len(state['series']), 3)
        self.assertTrue(all(key.startswith(floors.measure() + '|') for key in state['series']))

    def test_only_the_owners_reset_lowers_a_floor_once(self):
        state, _ = run([night({1: ('measured', {'local': v})}) for v in (8, 8, 8)])
        reset = [{'persona': 1, 'number': 'right', 'from': '2026-11-13', 'words': 'the EURES reader moved'}]
        state, report = run([night({1: ('measured', {'local': 2})})], state, reset)
        self.assertIsNone(entry(state, 1, 'right')['floor'])
        self.assertEqual(entry(state, 1, 'right')['levels'], [['2026-11-10', 2]])
        state, _ = run([night({1: ('measured', {'local': 2})})] * 2, state, reset)
        self.assertEqual(entry(state, 1, 'right')['floor'], 2, 'applied once: later nights build the new floor')

    def test_a_night_that_measured_nobody_is_not_a_green_night(self):
        state, _ = run([night({1: ('measured', {'local': 4})})] * 3)
        green = next(iter(state['series'].values()))['last_green']
        state, report = floors.update(state, night({1: ('unmeasured', {'local': 0})}), CHAIN, 'r8', '2026-11-20', sha='f' * 40)
        (series,) = state['series'].values()
        self.assertEqual(series['last_green'], green, 'the merges since the last measured green night stay named')

    def test_a_reset_floors_cannot_apply_is_named_not_a_crash(self):
        bad = [{'persona': 1, 'num': 'right', 'from': '10 Nov', 'words': 'x'}]
        (gap,) = floors.reset_gaps([], bad, 'Floor-change: "x"')
        self.assertTrue(gap.startswith('an entry floors cannot apply'), gap)

    def test_a_reset_needs_the_owners_words_in_the_pr(self):
        new = [{'persona': 1, 'number': 'right', 'from': '2026-11-13', 'words': 'the EURES reader moved'}]
        self.assertEqual(floors.reset_gaps([], new, 'nothing said'), ['p1 right from 2026-11-13'])
        self.assertEqual(floors.reset_gaps([], new, 'Floor-change: "the EURES reader moved"'), [])
        self.assertEqual(floors.reset_gaps(new, new, ''), [], 'an old reset needs no new words')


class TheStateIsSafe(unittest.TestCase):
    def test_only_the_known_shape_is_written(self):
        state, _ = run([night({1: ('measured', {'local': 4})})] * 3)
        self.assertEqual(floors.validate(state), [])
        self.assertTrue(floors.validate({'version': 1, 'series': {'x': {}}}))
        self.assertTrue(floors.validate({'version': 1, 'series': {}, 'extra': 1}))
        bad = json.loads(json.dumps(state))
        next(iter(bad['series'].values()))['people']['1']['<script>'] = {}
        self.assertTrue(floors.validate(bad))

    def test_save_refuses_a_bad_shape_and_never_forces_over_a_moved_state(self):
        state, _ = run([night({1: ('measured', {'local': 4})})] * 3)
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(os.environ, {'GITHUB_REPOSITORY': 'o/r'}):
            path = Path(tmp, 's.json')
            path.write_text(json.dumps({'base': None, 'state': {'version': 2}}))
            with redirect_stdout(io.StringIO()):
                self.assertEqual(floors.save_main(path), 1)
            path.write_text(json.dumps({'base': 'a' * 40, 'state': state}))
            calls = []

            def gh(*args, payload=None):
                calls.append(args)
                if '-X' in args and 'PATCH' in args:
                    assert payload['force'] is False
                    raise RuntimeError('Update is not a fast forward')
                return {'sha': 'b' * 40}
            out = io.StringIO()
            with mock.patch.object(floors, 'gh', side_effect=gh), redirect_stdout(out):
                self.assertEqual(floors.save_main(path), 0)
            self.assertIn('not saved (the state moved', out.getvalue())
            self.assertEqual(sum('PATCH' in a for a in calls), 1, 'no retry over a moved state, no force')

    def test_a_failed_save_is_red_not_silent(self):
        state, _ = run([night({1: ('measured', {'local': 4})})] * 3)
        with tempfile.TemporaryDirectory() as tmp, mock.patch.dict(os.environ, {'GITHUB_REPOSITORY': 'o/r'}), \
                mock.patch.object(floors, 'gh', side_effect=RuntimeError('HTTP 403: Resource not accessible by integration')), redirect_stdout(io.StringIO()):
            path = Path(tmp, 's.json')
            path.write_text(json.dumps({'base': None, 'state': state}))
            self.assertEqual(floors.save_main(path), 1)

    def test_a_crash_in_the_floors_is_not_checked_never_red(self):
        with tempfile.TemporaryDirectory() as tmp:
            verdict = Path(tmp, 'verdict.json')
            verdict.write_text(json.dumps(night({1: ('measured', {'local': 0})})))
            with mock.patch.object(floors, 'read_state', return_value=('c' * 40, {'version': 1, 'series': {}})), \
                    mock.patch.object(floors, 'update', side_effect=AttributeError('list has no get')), redirect_stdout(io.StringIO()):
                self.assertEqual(floors.check(verdict, Path(tmp, 'new.json'), night=True), 0)
            self.assertFalse(json.loads(verdict.read_text())['floors']['checked'])

    def test_an_unreadable_state_is_not_checked_never_red_never_a_guessed_floor(self):
        with tempfile.TemporaryDirectory() as tmp:
            verdict = Path(tmp, 'verdict.json')
            verdict.write_text(json.dumps(night({1: ('measured', {'local': 0})})))
            with mock.patch.object(floors, 'read_state', side_effect=RuntimeError('HTTP 502')), redirect_stdout(io.StringIO()):
                self.assertEqual(floors.check(verdict, Path(tmp, 'new.json'), night=True), 0)
            written = json.loads(verdict.read_text())
            self.assertEqual(written['floors'], {'checked': False, 'why': 'state unreadable: RuntimeError: HTTP 502'})
            self.assertEqual(written['measure'], floors.measure())
            self.assertFalse(Path(tmp, 'new.json').exists())

    def test_a_red_night_fails_and_hands_the_state_on_a_by_hand_run_never_writes(self):
        state, _ = run([night({1: ('measured', {'local': 6})})] * 3 + [night({1: ('measured', {'local': 1})})])
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(floors, 'read_state', return_value=('c' * 40, state)), \
                mock.patch.object(floors, 'merges_since', return_value=['[sf] 2/8 Find jobs scores the nearest jobs first (#3685)']), redirect_stdout(io.StringIO()):
            verdict = Path(tmp, 'verdict.json')
            verdict.write_text(json.dumps(night({1: ('measured', {'local': 1})})))
            self.assertEqual(floors.check(verdict, Path(tmp, 'byhand.json'), night=False), 0)
            self.assertFalse(Path(tmp, 'byhand.json').exists())
            verdict.write_text(json.dumps(night({1: ('measured', {'local': 1})})))
            self.assertEqual(floors.check(verdict, Path(tmp, 'new.json'), night=True), floors.RED)
            written = json.loads(verdict.read_text())['floors']
            self.assertEqual(written['merges'], ['[sf] 2/8 Find jobs scores the nearest jobs first (#3685)'], 'once per night, not per red number')
            self.assertNotIn('merges', written['red'][0])
            self.assertEqual(json.loads(Path(tmp, 'new.json').read_text())['base'], 'c' * 40)


if __name__ == '__main__':
    unittest.main()

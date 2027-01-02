"""Guard: release — the one rule of a search PR's before/after check (owner, 3 Jan 2027: "If it's red, we never want to merge. If it's green, then that's because we want to merge"):
without it a loss or a lucky rise reads green, or a proven repair stays red for good."""
import importlib.util
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'tools' / 'persona-search'))
import pair  # noqa: E402
import pair_row  # noqa: E402
import pair_rule  # noqa: E402

LINE = 'Improves: jobs read from board.example 0 → pending (p18)'


def log(*pages):
    """A search's round lines: (word, jobs on the page or None)."""
    return ''.join(f"[{n}s] Job boards: Board round '{word}' in here: " + (f'{jobs} job(s) on the page, {jobs} new, 2 s' if jobs is not None else 'page not read (HTTP 503), 1 s')
                   + f' · https://www.board.example/?q={word}\n' for n, (word, jobs) in enumerate(pages, 30))


def run(before, after, right=(2, 3), body=LINE, attempt=1, valid=True):
    side = lambda pages: {'valid': valid, 'shared': True, 'wait_p90_ms': 1000, 'first_s': '60', 'boards': pair_rule.boards(log(*pages))}   # noqa: E731
    rows = {'p18': {'main': [side(before)], 'pr': [side(after)]}}
    done = {'p18': {'before': right[0], 'after': right[1], 'd': None, 'line': ''}} if valid else {}
    return pair_row.decide(done, ['p18'], {'p18'}, {'p18': None}, attempt, rows, claims=pair.claims(body), named=pair_rule.named(body), nothing=bool(pair.NOTHING_LINE.search(body)))


class TheRule(unittest.TestCase):
    def test_a_named_gain_without_a_loss_is_green_in_plain_words(self):
        out = run([('a', 0), ('b', 0)], [('a', 20), ('b', 20)])
        self.assertEqual((out['conclusion'], out['title']), ('success', 'Good to merge: board.example now gives 40 jobs, was 0. Nobody lost jobs.'))
        self.assertIn('| Civil Engineer, Denmark | 2 | 3 | Could be chance |', out['summary'])

    def test_a_loss_is_red_even_with_the_named_gain(self):
        out = run([('a', 0)], [('a', 20)], right=(15, 5))
        self.assertEqual((out['conclusion'], out['title']), ('failure', 'Do not merge: Civil Engineer, Denmark went from 15 to 5 right jobs.'))

    def test_a_named_gain_that_did_not_come_is_red(self):
        self.assertEqual(run([('a', 20)], [('a', 24)])['conclusion'], 'failure')
        self.assertEqual(run([('a', 0)], [('a', 0)])['conclusion'], 'failure')

    def test_a_rise_in_right_jobs_that_can_be_chance_proves_nothing(self):
        self.assertEqual(run([], [], right=(2, 9), body='Improves: right jobs 2 → pending (p18)')['conclusion'], 'failure')
        self.assertEqual(run([], [], right=(2, 10), body='Improves: right jobs 2 → pending (p18)')['conclusion'], 'success')

    def test_a_pr_that_names_nothing_is_red(self):
        self.assertIn('does not say what it improves', run([('a', 0)], [('a', 20)], body='A better search')['title'])

    def test_only_pages_both_sides_got_count_and_none_is_not_decided(self):
        """Two searches of one minute open different pages by luck: 86 of 261 boards gave "more" that way in the 16 pairs of Dec 2026."""
        luck = run([('a', None)], [('a', 20), ('b', 20)])
        self.assertEqual((luck['conclusion'], luck['rerun']), ('pending', ['p18']))
        again = run([('a', None)], [('a', 20)], attempt=2)
        self.assertEqual((again['conclusion'], again['rerun']), ('pending', []))

    def test_a_run_that_could_not_measure_is_neither_red_nor_green(self):
        self.assertEqual([run([], [], valid=False, attempt=n)['conclusion'] for n in (1, 2)], ['pending', 'pending'])

    def test_a_person_who_loses_all_their_jobs_is_never_green(self):
        """Fewer than 8 jobs is inside the usual difference, so 5 to none read green. Once is asked again; twice is red; back again is green."""
        def go(right, **more):
            rows = {'p18': {side: [{'valid': True, 'boards': pair_rule.boards(log(('a', jobs)))}] for side, jobs in (('main', 0), ('pr', 20))}}
            return pair_row.decide({'p18': {'before': right[0], 'after': right[1], 'd': None}}, ['p18'], {'p18'}, {'p18': None}, rows=rows, named=pair_rule.named(LINE), **more)
        first = go((5, 0), attempt=1)
        self.assertEqual((first['conclusion'], first['rerun']), ('pending', ['p18']))
        kept = pair_row.kept_of(first['summary'])
        again = go((4, 0), attempt=2, kept=kept)
        self.assertEqual((again['conclusion'], again['title']), ('failure', 'Do not merge: Civil Engineer, Denmark went from 4 to 0 right jobs.'))
        self.assertEqual(go((5, 4), attempt=2, kept=kept)['conclusion'], 'success')
        self.assertEqual(go((2, 0), attempt=1)['conclusion'], 'success', 'one or two jobs come and go between two searches')

    def test_a_side_that_does_not_count_gives_no_number_and_the_first_runs_number_stays(self):   # Gitar on #5692
        rows = lambda jobs, valid: {'p18': {side: [{'valid': valid, 'boards': pair_rule.boards(log(('a', n)))}] for side, n in (('main', 0), ('pr', jobs))}}   # noqa: E731
        claims = pair_rule.named(LINE)
        people = {'p18': {'before': 5, 'after': 0}}
        self.assertIsNone(pair_rule.improvements(claims, people, rows(40, False), {})[0]['before'])
        first = pair_rule.improvements(claims, people, rows(20, True), {})
        self.assertEqual(pair_rule.improvements(claims, people, rows(0, False), {}, first)[0]['after'], 20)

    def test_a_body_edited_on_the_website_has_windows_line_ends_and_still_names_its_gain(self):   # Claude review on #5692
        body = 'A search\r\n\r\n' + LINE + '\r\nMore\r\n'
        self.assertEqual(pair.pending(body), [18])
        thing = {'what': 'jobs read from board.example', 'board': 'board.example', 'person': 'p18', 'before': 0, 'after': 40}
        self.assertEqual(pair_rule.filled(body, [thing]), body.replace('pending', '40'))

    def test_the_table_is_narrow_and_the_override_is_gone(self):
        text = run([('a', 0)], [('a', 20)])['summary']
        self.assertTrue(all(line.count('|') == 5 for line in text.splitlines() if line.startswith('|')))
        for name in ('pair.py', 'pair_row.py', 'pair_rule.py'):
            self.assertNotIn('ruleset override', (ROOT / 'tools' / 'persona-search' / name).read_text())

    def test_the_description_check_and_the_pair_read_the_same_lines(self):
        spec = importlib.util.spec_from_file_location('pr_body_check', ROOT / 'tools' / 'pr-body-check.py')
        check = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(check)
        for line in (LINE, '- **Improves:** pages read from a.board.example 1 → 4 (b02)', 'Improves: right jobs → pending (p3)', 'Improves: seconds to the first relevant job 60 → pending (p3)',
                     'Improves: everything (p3)', 'Improves: jobs read from board.example 0 → pending', 'Improves: jobs read from <board> 0 → pending (p<n>)'):
            self.assertEqual(bool(check.IMPROVES.search(line)), bool(pair_rule.named(line)), line)
        self.assertEqual(len(pair_rule.named('\n'.join([LINE, LINE]))), 1)


if __name__ == '__main__':
    unittest.main()

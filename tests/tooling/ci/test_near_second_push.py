"""Guard: release — without it the pre-push tests (tools/near-tests.py) could skip a test that never passed, or excuse a failure the branch added, and push it as green.
The record of what passed (tools/near_record.py), the "red on main too" excuse (tools/near_main.py) and a dead run's place in the queue (tools/near_queue.py)."""
import importlib.util
import os
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / f'tools/{name}.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


A, B, C = ('desktop', 'test/a.test.js'), ('desktop', 'test/b.test.js'), ('desktop', 'test/c.test.js')
label = lambda item: f'{item[0]}/{item[1]}'


class SecondPush(unittest.TestCase):
    def setUp(self):
        self.record = load('near_record')
        self.first = self.record.after(None, 'head1', 'main1', [A, B, C], label, failed=[], left=[label(C)])

    def test_a_missing_or_unreadable_record_runs_everything(self):
        with tempfile.TemporaryDirectory() as folder:
            broken = Path(folder) / 'r.json'
            self.assertIsNone(self.record.load(broken))
            broken.write_text('{half')
            self.assertIsNone(self.record.load(broken))
        plan = self.record.plan(None, 'head1', 'main1', [A, B], [], label)
        self.assertEqual((plan['done'], plan['run']), (False, [A, B]))

    def test_the_same_commit_on_the_same_main_needs_no_run_and_names_what_is_left_to_ci(self):
        plan = self.record.plan(self.first, 'head1', 'main1', [A, B, C], [], label)
        self.assertEqual((plan['done'], plan['run'], plan['passed_on'], plan['left']), (True, [], 'head1', [label(C)]))

    def test_a_second_push_runs_the_files_near_the_new_change_and_those_left_over(self):
        plan = self.record.plan(self.first, 'head2', 'main1', [A, B, C], [B], label)
        self.assertEqual((plan['done'], plan['run'], plan['passed_on']), (False, [B, C], 'head1'))

    def test_a_run_that_failed_is_never_taken_for_passed(self):
        red = self.record.after(None, 'head1', 'main1', [A, B], label, failed=[label(B)], left=[])
        plan = self.record.plan(red, 'head1', 'main1', [A, B], [], label)
        self.assertEqual((plan['done'], plan['run']), (False, [B]))

    def test_a_file_that_was_near_the_new_change_and_did_not_run_loses_its_earlier_pass(self):
        second = self.record.after(self.first, 'head2', 'main1', [B, C], label, failed=[], left=[label(B)])
        self.assertEqual(self.record.plan(second, 'head3', 'main1', [A, B, C], [], label)['run'], [B])


class RedOnMain(unittest.TestCase):
    def setUp(self):
        self.main = load('near_main')

    def names(self, *tests):
        return self.main.names(''.join(f'  ✖ {t}   (test/a.test.js)\n' for t in tests))

    def check(self, branch, on_main, changed=(), rules=()):
        told = {'desktop/test/a.test.js': ''.join(f'  ✖ {t}   (test/a.test.js)\n' for t in branch)}
        return self.main.judge(['desktop/test/a.test.js'], told, set(changed), set(rules), lambda item: None if on_main is None else self.names(*on_main))

    def test_only_a_file_whose_every_failing_test_also_fails_on_main_is_excused(self):
        self.assertEqual(self.check(['reopens the tab'], ['reopens the tab', 'other']), ([], ['desktop/test/a.test.js · reopens the tab']))
        self.assertEqual(self.check(['reopens the tab', 'mine'], ['reopens the tab']), (['desktop/test/a.test.js'], []))

    def test_a_run_on_main_that_cannot_start_or_times_out_excuses_nothing(self):
        self.assertEqual(self.check(['reopens the tab'], None), (['desktop/test/a.test.js'], []))

    def test_rule_tests_changed_tests_and_failures_that_name_no_test_always_stop(self):
        self.assertEqual(self.check(['t'], ['t'], rules=['desktop/test/a.test.js'])[0], ['desktop/test/a.test.js'])
        self.assertEqual(self.check(['t'], ['t'], changed=['desktop/test/a.test.js'])[0], ['desktop/test/a.test.js'])
        self.assertEqual(self.check([], [])[0], ['desktop/test/a.test.js'])
        self.assertEqual(self.check(['test/a.test.js'], ['test/a.test.js'])[0], ['desktop/test/a.test.js'], 'a file that did not load')
        self.assertEqual(self.check(['t', 'test/a.test.js'], ['t'])[0], ['desktop/test/a.test.js'], 'a known red test must not hide a file that did not finish')

    def test_an_excused_file_is_not_recorded_as_passed(self):
        excused = ['desktop/test/a.test.js · reopens the tab (main abc)']
        self.assertEqual(self.main.excused_files(excused), ['desktop/test/a.test.js'])


class Queue(unittest.TestCase):
    def test_a_running_ticket_with_a_free_lock_does_not_hold_the_queue(self):
        queue = load('near_queue')
        if not hasattr(queue.os, 'killpg'):
            self.skipTest('no lock on Windows')
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp) / queue.QUEUE
            folder.mkdir()
            (folder / f'{1:020d}-{queue.os.getpid()}').write_text(str(time.time()))   # clock: relative a ticket holds when its run started; killed while running, its pid now a live process's
            waits = []

            def wait(_):
                waits.append(1)
                self.assertLess(len(waits), 5, 'the dead run still holds the first place')
            said = []
            real, queue.time.sleep = queue.time.sleep, wait
            try:
                turn = queue.one_at_a_time(said.append, temp)
            finally:
                queue.time.sleep = real
            turn.close()
            self.assertEqual(list(folder.iterdir()), [])




class Order(unittest.TestCase):
    """The change's quick tests go first; every rule batch still runs whole, never cut by the limit; two python rule batches at most beside the line (24 Dec 2026, coordinator 27)."""
    def setUp(self):
        import sys
        sys.path.insert(0, str(ROOT / 'tools'))
        self.nt = load('near-tests')

    def test_the_change_quick_tests_lead_and_every_rule_batch_stays_required(self):
        rules = [('desktop', 'test/guards/g.test.js'), ('python', 'tests/guards/test_g.py')]
        out = self.nt.jobs(rules, [A, B], 'node', 'origin/main', True, {label(A)})
        names = [job['label'] for job in out]
        self.assertEqual(names[:2], [self.nt.CYCLES, label(A)])
        batches = [job for job in out if job['files']]
        self.assertEqual(len(batches), 2, 'no rule batch is dropped')
        self.assertTrue(all(job['required'] for job in batches), 'never cut by the limit')
        self.assertLess(names.index(batches[-1]['label']), names.index(label(B)), 'the other tests come after the rule batches')

    def test_two_python_rule_batches_at_most_at_once(self):
        queue = load('near_queue')
        with tempfile.TemporaryDirectory() as folder:
            one, two = queue.python_slot(print, folder), queue.python_slot(print, folder)
            said = []
            import threading
            third = threading.Thread(target=lambda: said.append(queue.python_slot(said.append, folder)))
            third.start()
            for _ in range(500):   # until the third says it waits (a state, not a pause)
                if said:
                    break
                time.sleep(0.01)
            self.assertEqual(said, ['waiting: 2 python rule batches already run on this computer'], 'the third waits')
            one.close()
            third.join(5)
            self.assertEqual(len(said), 2, 'it goes once a place is free')
            two.close()
            said[1].close()


class TwoPlaces(unittest.TestCase):
    """A second run only while the computer has room; a branch's follow-up push before a new branch's first (24 Dec 2026, coordinator 27)."""
    def setUp(self):
        self.queue = load('near_queue')

    def test_room_needs_both_a_low_load_and_free_memory(self):
        self.assertTrue(self.queue.roomy(idle=55, free=8))
        self.assertFalse(self.queue.roomy(idle=25, free=8), 'busy processor')
        self.assertFalse(self.queue.roomy(idle=55, free=2), 'little memory')

    def run_two(self, room, first_follow_up=False, second_follow_up=False):
        import threading
        self.queue.roomy = lambda: room
        with tempfile.TemporaryDirectory() as folder:
            got = []
            first = threading.Thread(target=lambda: got.append(('first', self.queue.one_at_a_time(lambda _w: None, folder, first_follow_up))))
            first.start()
            first.join(5)
            second = threading.Thread(target=lambda: got.append(('second', self.queue.one_at_a_time(lambda _w: None, folder, second_follow_up))))
            second.start()
            second.join(3)
            places = [name for name, _ in got]
            for _, turn in got:
                turn.close()
            second.join(5)
            return places

    def test_a_second_run_starts_only_with_room(self):
        self.assertEqual(self.run_two(room=True), ['first', 'second'])
        self.assertEqual(self.run_two(room=False), ['first'], 'no room: the second waits')

    def test_a_follow_up_ticket_sorts_before_a_new_branch(self):
        with tempfile.TemporaryDirectory() as folder:
            pid = os.getpid()   # alive, so tickets() keeps every one
            first = self.queue.ticket_name(False, ns=2, pid=pid)   # a new branch came first
            fix = self.queue.ticket_name(True, ns=9, pid=pid)   # a follow-up came later
            old = f'{1:020d}-{pid}'   # a run without this rule
            for name in (first, fix, old):
                (Path(folder) / name).write_text('')
            line = [path.name for path in self.queue.tickets(Path(folder), 0)]
            self.assertEqual(line, [old, fix, first], 'an old run keeps its place, then the follow-up, then the new branch')
            self.assertNotEqual(self.queue.ticket_name(True, ns=1, pid=1)[0], self.queue.ticket_name(False, ns=1, pid=1)[0], 'the prefix follows follow_up')

    def test_the_place_line_reads_a_head_ticket_that_has_not_started(self):
        with tempfile.TemporaryDirectory() as folder:
            head, mine = Path(folder) / 'b1-1', Path(folder) / 'b2-2'
            head.touch(); mine.touch()   # the first in line has not started: its ticket is empty
            self.assertTrue(self.queue.place_words([head, mine], mine, Path(folder), time.time()).startswith('place 2 of 2'))   # clock: relative only the place line is read, not any age

    def test_a_push_gives_up_its_place_after_the_owners_wait(self):
        """The owner, 24 Dec 2026: "a push waits at most 5 minutes in that line" (near_queue.MAX_WAIT)."""
        self.assertEqual(self.queue.MAX_WAIT, 300)
        self.queue.roomy = lambda: False
        with tempfile.TemporaryDirectory() as folder:
            first = self.queue.one_at_a_time(lambda _w: None, folder)
            self.assertIsNone(self.queue.one_at_a_time(lambda _w: None, folder, max_wait=0), 'the line is full: it goes without local tests')
            self.assertEqual([p.name for p in (Path(folder) / self.queue.QUEUE).iterdir()], [first.ticket.name], 'its ticket is gone, the running one stays')
            first.close()


if __name__ == '__main__':
    unittest.main()

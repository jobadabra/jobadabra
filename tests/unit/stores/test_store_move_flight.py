"""Several pages in flight (src/stores/move_flight.py): recorded in the list's order by one thread, ended cleanly by an error or a stop."""
import threading
import time
import unittest

from src.stores import move_flight


class OrderedTests(unittest.TestCase):
    def test_answers_come_back_in_the_lists_order_though_they_arrive_in_another(self):
        later = threading.Event()

        def fetch(n):
            if n == 0:
                self.assertTrue(later.wait(5))   # the first answers after the second
            if n == 1:
                later.set()
            return n * 10, threading.get_ident()
        got = list(move_flight.ordered(range(20), fetch, 4))
        self.assertEqual([(item, result[0]) for item, result in got], [(n, n * 10) for n in range(20)])
        self.assertNotIn(threading.get_ident(), {result[1] for _, result in got})

    def test_one_worker_starts_no_thread(self):
        self.assertEqual([r for _, r in move_flight.ordered(range(3), lambda n: threading.get_ident())], [threading.get_ident()] * 3)

    def test_items_are_taken_on_the_callers_thread_and_only_as_places_come_free(self):
        taken = []

        def items():
            for n in range(100):
                taken.append(threading.get_ident())
                yield n
        answers = move_flight.ordered(items(), lambda n: n, 3)
        next(answers)
        self.assertLessEqual(len(taken), 3 * move_flight.AHEAD + 1)
        self.assertEqual(set(taken), {threading.get_ident()})
        answers.close()

    def _stopped(self, error):
        started, ended = [], []

        def fetch(n):
            started.append(n)
            if n == 2:
                raise error
            time.sleep(0.02)
            ended.append(n)
            return n
        got = []
        with self.assertRaises(type(error)):
            for item, _ in move_flight.ordered(range(100), fetch, 3):
                got.append(item)
        self.assertEqual(got, [0, 1])
        self.assertEqual(sorted(started), sorted([*ended, 2]))   # nothing still runs
        self.assertLess(len(started), 3 * move_flight.AHEAD + 4)   # and nothing new was begun after it

    def test_an_error_ends_it_with_nothing_left_running(self):
        self._stopped(LookupError('gone'))

    def test_a_stop_does_too(self):
        self._stopped(KeyboardInterrupt())


if __name__ == '__main__':
    unittest.main()

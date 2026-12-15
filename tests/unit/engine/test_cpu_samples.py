"""Where a cloud search spends its CPU (src/cpu_samples.py): the busy function is named, a waiting thread is not, and nothing runs unless asked."""
import os
import threading
import time
import unittest
from pathlib import Path

from src import cpu_samples

HERE = os.path.dirname(os.path.abspath(__file__))   # this file stands in for the engine's folder


def busy_here(stop):
    total = 0
    while not stop.is_set():
        for i in range(2000):
            total += i * i
    return total


def idle_here(event):
    event.wait()   # a thread of this file that waits: never counted as busy


# Beta and #4780's slow runners (15 Dec 2026): a look can land while busy_here calls into the library, which the sampler names under it.
RECORDED = 'CPU samples 0-1 s: 0.8 CPU s · 95% test_cpu_samples.py:busy_here · 2% test_cpu_samples.py:busy_here > threading.is_set'


class CpuSamplesTest(unittest.TestCase):
    def check(self, line):
        """What the line means: the busy function is named first, and nothing names the waiting thread."""
        self.assertRegex(line, r'^CPU samples 0-\d+ s: [0-9.]+ CPU s · ')
        entries = [entry.split('% ', 1)[1] for entry in line.split(' CPU s · ', 1)[1].split(' · ')]
        self.assertTrue(entries[0].startswith('test_cpu_samples.py:busy_here'), entries)
        self.assertFalse([entry for entry in entries if 'idle_here' in entry], entries)

    def test_a_recorded_line_with_a_library_call_under_the_busy_function_reads_right(self):
        self.check(RECORDED)
        with self.assertRaises(AssertionError):
            self.check(RECORDED.replace('95% test_cpu_samples.py:busy_here', '95% test_cpu_samples.py:idle_here > threading.wait'))

    def test_the_busy_function_is_named_and_a_waiting_thread_is_not(self):
        said, stop, idle = [], threading.Event(), threading.Event()
        threads = [threading.Thread(target=busy_here, args=(stop,)), threading.Thread(target=idle_here, args=(idle,))]
        for thread in threads:
            thread.start()
        try:
            sampler = cpu_samples.Sampler(out=said.append, say=999, root=HERE)
            for _ in range(40):
                sampler.look()
                time.sleep(0.005)
            sampler.end()
        finally:
            stop.set()
            idle.set()
            for thread in threads:
                thread.join()
        self.assertEqual(len(said), 1)
        self.check(said[0])

    def test_nothing_runs_unless_asked_and_a_cloud_search_asks(self):
        from src import hosted_run
        self.assertIsNone(cpu_samples.start_if_asked({}))
        self.assertEqual(hosted_run.environment(Path('folder'), 'https://s.test', 'HR1.r.t', base={})['JOBADABRA_CPU_SAMPLES'], '1')


if __name__ == '__main__':
    unittest.main()

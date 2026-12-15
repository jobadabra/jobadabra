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


class CpuSamplesTest(unittest.TestCase):
    def test_the_busy_function_is_named_and_a_waiting_thread_is_not(self):
        said, stop, idle = [], threading.Event(), threading.Event()
        threads = [threading.Thread(target=busy_here, args=(stop,)), threading.Thread(target=idle.wait)]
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
        self.assertRegex(said[0], r'^CPU samples 0-\d+ s: [0-9.]+ CPU s · \d+% test_cpu_samples\.py:busy_here$')

    def test_nothing_runs_unless_asked_and_a_cloud_search_asks(self):
        from src import hosted_run
        self.assertIsNone(cpu_samples.start_if_asked({}))
        self.assertEqual(hosted_run.environment(Path('folder'), 'https://s.test', 'HR1.r.t', base={})['JOBADABRA_CPU_SAMPLES'], '1')


if __name__ == '__main__':
    unittest.main()

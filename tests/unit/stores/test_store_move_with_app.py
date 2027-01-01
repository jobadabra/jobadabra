"""Guard: data — the move's engine ends the moment the app that started it is gone, and only when the app asked for that (src/stores/move.py)."""
import os
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
# main() as the app runs it, its work replaced by a long wait.
WORK = ('import time\n'
        'from src.stores import move\n'
        'move.open_stores = lambda *a, **k: (print("working", flush=True), time.sleep(60))\n'
        'move.main(["--from", "notion", "--to", "sqlite", "--folder", "unused"])\n')


class EndsWithAppTests(unittest.TestCase):
    def start(self, **env):
        engine = subprocess.Popen([sys.executable, '-c', WORK], cwd=ROOT, env={**os.environ, **env}, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        self.addCleanup(engine.stdout.close)
        self.addCleanup(engine.wait)
        self.addCleanup(engine.kill)
        self.assertEqual(engine.stdout.readline().strip(), b'working')
        engine.stdin.close()   # what the app's death does to it
        return engine

    def test_it_ends_when_the_app_does(self):
        self.assertEqual(self.start(JOBADABRA_ENDS_WITH_APP='1').wait(timeout=20), 1)

    def test_run_by_hand_it_goes_on(self):
        engine = self.start(JOBADABRA_ENDS_WITH_APP='')
        with self.assertRaises(subprocess.TimeoutExpired):
            engine.wait(timeout=2)


if __name__ == '__main__':
    unittest.main()

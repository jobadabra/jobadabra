"""An Always on search ends with its answer, never a silent 14-minute wait (22 Dec 2026, the owner's run_025ae0fdc9c8e1b1 on 0.9.89: a place-words call
waited the AI library's 10 minutes, then a crash in the readers' snapshot left other threads holding the process until the Worker's limit cut it).
Each case plays one of the three: a stalled place-words call, a write into a shared answer map while the snapshot copies it, a crash with a thread still open."""
import os
import subprocess
import sys
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[3]


class ThePlaceWords(unittest.TestCase):
    def setUp(self):
        import tempfile
        from src import paths, time_budget  # noqa: F401 — imported before anything is stood in
        self.folder = tempfile.TemporaryDirectory()
        (Path(self.folder.name) / 'search.json').write_text('{}')
        self.config = mock.patch.object(paths, 'CONFIG', Path(self.folder.name))
        self.config.start()

    def tearDown(self):
        self.config.stop()
        self.folder.cleanup()

    def test_a_stalled_place_words_call_leaves_the_words_as_written_and_never_holds_the_run(self):
        from src import places
        release = threading.Event()
        try:
            with mock.patch.object(places, 'refresh', lambda search, **kw: release.wait(30)), mock.patch('builtins.print') as said:
                began = time.monotonic()
                places.refresh_quietly(wait=0.2)
                took = time.monotonic() - began
            self.assertLess(took, 2, 'the run goes on at the wait, not when the AI answers')
            self.assertIn('matching them as written', ' '.join(str(call.args[0]) for call in said.call_args_list))
        finally:
            release.set()

    def test_a_late_answer_never_writes_the_place_cache_the_run_has_moved_past(self):
        from src import places
        from src.ai import engine
        release, cache = threading.Event(), Path(self.folder.name) / 'places.json'
        cache.write_text('{"kept": {}}')

        def late(client, words):
            release.wait(30)
            return {'lisbon': {'kind': 'city'}}
        with mock.patch.object(places, 'path', lambda: cache), mock.patch.object(places, 'stale_words', lambda *a: ['lisbon']), \
                mock.patch.object(places, 'unread', lambda search: []), mock.patch.object(places, 'from_pack', lambda words: {}), \
                mock.patch.object(places, 'ask', late), mock.patch.object(engine, 'ready', lambda: True), \
                mock.patch.object(engine, 'client', lambda **kw: object()), mock.patch('builtins.print'):
            places.refresh_quietly(wait=0.2)
            release.set()
            for thread in threading.enumerate():
                if thread.name == 'place-words':
                    thread.join(10)
        self.assertEqual(cache.read_text(), '{"kept": {}}')
        with mock.patch.object(places, 'stale_words', lambda *a: []), mock.patch.object(places, 'unread', lambda search: []):
            places.refresh({}, file=cache)   # the next run keeps what arrived late, so a slow AI is not asked for the same words for ever
        self.assertEqual(sorted(places.load(cache)), ['kept', 'lisbon'])

    def test_a_merge_the_run_stopped_waiting_for_keeps_the_late_answer(self):
        from src import places
        release, cache = threading.Event(), Path(self.folder.name) / 'places.json'
        cache.write_text('{}')
        (Path(self.folder.name) / 'places.late.json').write_text('{"lisbon": {"kind": "city"}}')
        real = places.load

        def slow(file=None):
            release.wait(30)   # a slow disk: the run stops waiting before the merge
            return real(file)
        with mock.patch.object(places, 'path', lambda: cache), mock.patch.object(places, 'load', slow), \
                mock.patch.object(places, 'stale_words', lambda *a: []), mock.patch.object(places, 'unread', lambda search: []), mock.patch('builtins.print'):
            places.refresh_quietly(wait=0.2)
            release.set()
            for thread in threading.enumerate():
                if thread.name == 'place-words':
                    thread.join(10)
        self.assertEqual(sorted({**real(cache), **real(Path(self.folder.name) / 'places.late.json')}), ['lisbon'])

    def test_the_wait_is_the_runs_own_when_less_is_left(self):
        from src import places, time_budget
        release = threading.Event()
        try:
            with mock.patch.object(places, 'refresh', lambda search, **kw: release.wait(30)), \
                    mock.patch.object(time_budget, 'end', lambda: time.monotonic() + 0.2), mock.patch('builtins.print'):
                began = time.monotonic()
                places.refresh_quietly(wait=30)
                self.assertLess(time.monotonic() - began, 2)
        finally:
            release.set()


class _WritesWhileCopied:
    """A value whose copy lets another thread write into the map that holds it, the way a reader's answers land while the scope begins."""
    def __init__(self, target):
        self.target = target

    def __deepcopy__(self, memo):
        writer = threading.Thread(target=lambda: self.target.update({'late place': 'in'}), daemon=True)
        writer.start()
        writer.join(0.3)   # with the writers' lock held by the copy the write waits; without it, it lands mid-copy
        return 'copied'


class TheSnapshot(unittest.TestCase):
    def test_a_write_into_a_shared_answer_map_during_the_snapshot_waits_for_it(self):
        from src.ai import batch_scope, place_triage
        from src.sources import feeds
        saved = feeds.PLACED
        try:
            feeds.PLACED = None
            holder = {}
            with mock.patch.object(place_triage, 'known', lambda search: holder):
                shared = feeds._placed_shared()
            shared['first'] = _WritesWhileCopied(shared)
            shared['second'] = 'in'
            with batch_scope.concurrent():   # RuntimeError "dictionary changed size during iteration" before the fix
                pass
            for _ in range(50):
                if 'late place' in shared:
                    break
                time.sleep(0.02)
            self.assertIn('late place', shared, 'the write is kept, after the copy')
        finally:
            feeds.PLACED = saved


class TheCrash(unittest.TestCase):
    def test_an_uncaught_crash_ends_the_process_at_once_though_a_thread_is_still_open(self):
        script = ('import threading, time\nfrom src import run_exit\n'
                  'threading.Thread(target=lambda: time.sleep(60)).start()\n'
                  'def main():\n    raise RuntimeError("dictionary changed size during iteration")\n'
                  'raise SystemExit(run_exit.finish(run_exit.crash_ends(main)))\n')
        began = time.monotonic()
        done = subprocess.run([sys.executable, '-c', script], cwd=ROOT, capture_output=True, text=True, timeout=30,
                              env={**os.environ, 'PYTHONPATH': str(ROOT)})
        self.assertLess(time.monotonic() - began, 20, 'not held by the open thread')
        self.assertEqual(done.returncode, 1)
        self.assertIn('RuntimeError: dictionary changed size during iteration', done.stderr, 'the real cause is said')


if __name__ == '__main__':
    unittest.main()

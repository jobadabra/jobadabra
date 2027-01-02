"""Guard: data — no change is lost, and no half text is sent, while several processes use the account's cache at once. Made-up jobs, a made-up site."""
import subprocess
import sys
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from src.stores import server
from tests.unit.stores.test_store_server import Site, folder, own_jobs_db

ROOT = Path(__file__).resolve().parents[3]
WRITER = """
import sys
from src.stores import server
store = server.open_store({'JOBADABRA_DATA_DIR': sys.argv[1]})
for n in range(int(sys.argv[3])):
    url = f'https://example.com/jobs/{sys.argv[2]}-{n}'
    store.applications.create({'url': url, 'company': 'Demo', 'title': 'Made up'}, 'Saved')
"""


def urls(site):
    return [op['set']['url'] for op in site.heard if op['table'] == 'applications' and 'url' in op.get('set', {})]


class UnlockedTests(unittest.TestCase):
    def setUp(self):
        own_jobs_db(self)
        self.env = folder(self)

    def test_a_row_another_process_notes_while_the_noted_ones_are_collected_is_still_sent(self):
        site = Site()
        store = server.open_store(self.env, site=site)
        cache = store.sync.stores
        cache.applications.create({'url': 'https://example.com/jobs/first', 'company': 'Demo', 'title': 'A'}, 'Saved')   # noted, not yet collected

        def second():
            other = server.open_store(self.env, site=Site())
            other.sync.stores.applications.create({'url': 'https://example.com/jobs/second', 'company': 'Demo', 'title': 'B'}, 'Saved')

        writer, real = threading.Thread(target=second), store.sync._current

        def between(table, key):   # the noted rows have been read; they are not cleared yet
            if writer.ident is None:
                writer.start()
                writer.join(2)
            return real(table, key)

        with mock.patch.object(store.sync, '_current', between):
            store.sync.flush()
        writer.join()
        store.sync.flush()
        self.assertEqual(sorted(urls(site)), ['https://example.com/jobs/first', 'https://example.com/jobs/second'])

    def test_every_row_of_many_writing_processes_arrives_once_while_another_collects(self):
        store = server.open_store(self.env)
        writers = [subprocess.Popen([sys.executable, '-c', WRITER, self.env['JOBADABRA_DATA_DIR'], str(n), '20'], cwd=ROOT, stderr=subprocess.PIPE, text=True) for n in range(4)]
        while any(writer.poll() is None for writer in writers):
            store.sync.collect()
            time.sleep(0.005)   # as the app: now and then. A loop with no pause holds the write lock without end, which no app does
        self.assertEqual([writer.communicate()[1] for writer in writers], [''] * 4)
        site = Site()
        server.open_store(self.env, site=site).sync.flush()
        self.assertEqual(sorted(urls(site)), sorted(f'https://example.com/jobs/{w}-{n}' for w in range(4) for n in range(20)))

    def test_a_reader_never_sees_a_half_or_empty_text(self):
        store = server.open_store(self.env)
        texts = store.sync.stores.texts
        long, short = '# Profile\n' + 'made up line\n' * 40_000, '# Profile\n' + 'another line\n' * 20_000
        texts.set('profile', long)
        done, seen = threading.Event(), set()

        def read():
            while not done.is_set():
                got = texts.get('profile')
                seen.add('whole' if got in (long, short) else f'{len(got)} characters')

        reader = threading.Thread(target=read)
        reader.start()
        try:
            for n in range(200):
                texts.set('profile', short if n % 2 else long)
        finally:
            done.set()
            reader.join()
        self.assertEqual(seen, {'whole'})
        self.assertEqual([p.name for p in texts.path('profile').parent.iterdir() if p.name.endswith('.private-tmp')], [])


if __name__ == '__main__':
    unittest.main()

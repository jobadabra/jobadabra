"""A search never waits for the employer index download when a copy is kept (src/employer_index.py load_beside).
Why (15 Dec 2026, a person's scheduled search): the 16.7 MB index was downloaded inside the 3 minutes, from 0:27 to 1:30, and every reading lane waited
for it: "read 0 of 2,379 sites". The kept copy is read at once; the check runs beside the search and the next search reads what it wrote."""
import json
import tempfile
import threading
import time
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

from src import employer_index

OLD = [{'company': 'Oldco', 'ats': 'lever', 'slug': 'oldco'}]
NEW = [{'company': 'Newco', 'ats': 'lever', 'slug': 'newco'}]


class IndexBesideSearchTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.cache = Path(self.tmp.name) / 'index.json'
        regions = mock.patch.object(employer_index, 'my_regions', return_value=['europe'])
        regions.start()
        self.addCleanup(regions.stop)

    def keep(self, age):
        fetched = (datetime.now(timezone.utc) - age).isoformat(timespec='seconds')   # clock: relative the copy's age against load_beside's own now
        self.cache.write_text(json.dumps({'fetched': fetched, 'etag': '"v1"', 'regions': ['europe'], 'feeds': OLD}))

    def checks_end(self):
        for check in [thread for thread in threading.enumerate() if thread.name == employer_index.CHECK_THREAD]:
            check.join(5)

    def slow_server(self, release):
        def get(url, headers):
            release.wait(10)
            return 200, json.dumps({'feeds': NEW}), '"v2"'
        return get

    def test_an_old_copy_is_read_at_once_and_the_download_lands_for_the_next_search(self):
        self.keep(timedelta(hours=7))
        release = threading.Event()
        began = time.monotonic()
        feeds = employer_index.load_beside(self.cache, get=self.slow_server(release), mint=lambda *_: '')
        self.assertLess(time.monotonic() - began, 1, 'the search waited for the download')
        self.assertEqual([feed['slug'] for feed in feeds], ['oldco'])
        release.set()
        self.checks_end()
        self.assertEqual([feed['slug'] for feed in json.loads(self.cache.read_text())['feeds']], ['newco'])

    def test_a_fresh_copy_starts_no_check(self):
        self.keep(timedelta(minutes=5))
        asked = []
        feeds = employer_index.load_beside(self.cache, get=lambda *call: asked.append(call), mint=lambda *_: '')
        self.checks_end()
        self.assertEqual([feed['slug'] for feed in feeds], ['oldco'])
        self.assertEqual(asked, [])

    def test_with_no_copy_the_first_search_downloads_it(self):
        feeds = employer_index.load_beside(self.cache, get=lambda url, headers: (200, json.dumps({'feeds': NEW}), '"v2"'), mint=lambda *_: '')
        self.assertEqual([feed['slug'] for feed in feeds], ['newco'])

    def test_a_copy_for_other_regions_is_downloaded_now(self):
        self.keep(timedelta(hours=7))
        with mock.patch.object(employer_index, 'my_regions', return_value=['asia']):
            feeds = employer_index.load_beside(self.cache, get=lambda url, headers: (200, json.dumps({'feeds': NEW}), '"v2"'), mint=lambda *_: '')
        self.assertEqual([feed['slug'] for feed in feeds], ['newco'])


    def test_a_search_with_no_copy_waits_for_the_download_already_running_and_asks_for_none(self):
        from src.paths import run_lock
        held, release = threading.Event(), threading.Event()

        def app_download():   # the app's check at start (src/employer_index.py main), still downloading
            with run_lock(folder=self.cache.parent, name=employer_index.INDEX_LOCK, label='downloading the employer index'):
                held.set()
                release.wait(10)
                self.keep(timedelta(0))
        app = threading.Thread(target=app_download)
        app.start()
        held.wait(5)
        threading.Timer(0.5, release.set).start()
        with mock.patch('builtins.print') as said:
            feeds = employer_index.load_beside(self.cache, get=lambda *_: self.fail('a second download'), mint=lambda *_: '')
        app.join(5)
        self.assertEqual([feed['slug'] for feed in feeds], ['oldco'])
        self.assertIn('this search waits for it', ' '.join(str(call) for call in said.call_args_list))

    def test_a_failed_check_beside_the_search_keeps_the_copy(self):
        self.keep(timedelta(hours=7))

        def down(url, headers):
            raise OSError('offline')
        began = time.monotonic()
        with mock.patch('builtins.print'):
            feeds = employer_index.load_beside(self.cache, get=down, mint=lambda *_: '', retry_wait=0)
            self.checks_end()
        self.assertLess(time.monotonic() - began, 2)
        self.assertEqual([feed['slug'] for feed in feeds], ['oldco'])
        self.assertEqual([feed['slug'] for feed in json.loads(self.cache.read_text())['feeds']], ['oldco'])

if __name__ == '__main__':
    unittest.main()

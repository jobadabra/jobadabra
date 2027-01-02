"""A late free job API read told to ask later is a planned wait, not a failure (Sentry JOBADABRA-APP-6V)."""
import io
import os
import sqlite3
import threading
import time
import unittest
from unittest import mock

from src.sources import aggregators, api_lane, careers, host_pace

_READER = careers.READER
SEARCH = {'role_keywords': ['x']}


def setUpModule():   # no page read reaches a real model from this file
    careers.READER = None


def tearDownModule():
    careers.READER = _READER


class BusyLateReadTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:', check_same_thread=False)
        env = mock.patch.dict(os.environ)
        env.start()
        self.addCleanup(env.stop)
        os.environ.pop('JOBADABRA_FIXTURE_DIR', None)

    def test_a_late_read_the_site_asked_to_wait_for_is_left_for_the_next_search_with_no_warning(self):
        go = threading.Event()
        self.addCleanup(go.set)

        def busy(search):
            go.wait(5)
            raise host_pace.Busy('https://api.example.test/jobs', time.time() + 600)   # clock: relative — only the error's own words carry it
        lane = api_lane.start(self.db, SEARCH, readers=[('Slow', busy)])
        self.addCleanup(lane.close)
        go.set()
        with mock.patch('sys.stdout', new_callable=io.StringIO) as said:
            self.assertEqual(aggregators.keep_late(self.db, SEARCH, lane, lambda jobs: None, time.monotonic() + 5), [])   # clock: relative — how long to wait for the thread
        self.assertNotIn('Warning', said.getvalue())
        self.assertIsNone(aggregators.read_lately(self.db, 'Slow', search=SEARCH), 'not marked read: the next search asks it')

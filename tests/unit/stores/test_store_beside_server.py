"""Guard: data — on an account moved to our servers, a thread beside the run reads and writes the store on a connection of its own, and what it writes
is noted and sent like the run's own (src/stores/beside.py; JOBADABRA-APP-7V: "SQLite objects created in a thread can only be used in that same thread")."""
import threading
import unittest
from unittest import mock

from src import run_log
from src.stores import beside, server, sqlite
from tests.unit.stores.test_store_beside import in_thread
from tests.unit.stores.test_store_server import Site, folder, own_jobs_db


class BesideServerTest(unittest.TestCase):
    def setUp(self):
        own_jobs_db(self)
        self.site = Site()
        self.stores = server.open_store(folder(self), site=self.site)
        self.stores.employers.upsert({'name': 'Demo board', 'kind': 'board', 'origin': 'added', 'active': True, 'careers_url': 'https://example.test/jobs'})

    def sent(self, table):
        return [op['set'] for op in self.site.heard if op['table'] == table]

    def test_a_thread_reads_the_employers_and_its_match_reaches_the_account(self):
        here = beside.opener(self.stores)   # in the run's thread

        def work():
            with here() as mine:
                names = [row['name'] for row in mine.employers.list(active=True)]
                mine.matches.upsert({'url': 'https://example.test/jobs/one', 'title': 'SRE', 'company': 'Demo', 'status': 'Open', 'fit': 81})
                return names
        names, error = in_thread(work)
        self.assertIsNone(error)
        self.assertEqual(names, ['Demo board'])
        self.assertEqual([row['fit'] for row in self.stores.matches.list()], [81])
        self.stores.sync.flush()
        self.assertEqual([row['fit'] for row in self.sent('matches')], [81], 'sent once, noted as the run\'s own writes are')

    def test_the_run_row_s_heartbeat_is_written_from_its_own_thread(self):
        run = {'mode': 'search'}
        row = self.stores.cron_runs.begin(run['mode'], 'Mac', {})
        beaten, real = threading.Event(), sqlite.CronRuns.touch

        def touch(table, *args):
            real(table, *args)
            beaten.set()   # only reached when the write went through
        with mock.patch.object(sqlite.CronRuns, 'touch', touch), mock.patch.object(run_log, 'HEARTBEAT_S', 0.01), \
                mock.patch.dict(run_log._open, {'stores': self.stores, 'id': row['id'], 'run': run}):
            run_log._heartbeat(run)   # reopens the store: the patched touch is the one the thread's own has
            self.assertTrue(beaten.wait(5), 'the heartbeat reached the store')

    def test_a_beat_never_puts_back_a_row_the_run_has_finished_meanwhile(self):
        run_id = self.stores.cron_runs.begin('search', 'Mac', {})['id']
        other = self.stores.again()   # the run's own writes, while the beat is between its read and its write
        self.addCleanup(other.sync.db.close)
        real, once = sqlite.CronRuns._get, []

        def between(table, row_id):
            row = real(table, row_id)
            if not once:
                once.append(True)
                other.cron_runs.finish(run_id, 'Done', summary='made up')
            return row
        with mock.patch.object(sqlite.CronRuns, '_get', between):
            self.stores.cron_runs.touch(run_id, {'duration_s': 7})
        if not once:
            other.cron_runs.finish(run_id, 'Done', summary='made up')
        row = self.stores.cron_runs.get(run_id)
        self.assertEqual((row['status'], row['summary'], row['stats']['duration_s']), ('Done', 'made up', 7))

    def test_a_heartbeat_with_no_connection_says_so_on_the_run(self):
        run, said = {'mode': 'search'}, threading.Event()

        def broken(stores):
            def here():
                said.set()
                raise OSError('made up')
            return here
        with mock.patch.object(beside, 'opener', broken), mock.patch.dict(run_log._open, {'stores': self.stores, 'id': 'x', 'run': run}):
            run_log._heartbeat(run)
            self.assertTrue(said.wait(5))
            for thread in threading.enumerate():
                if thread.name == 'run-row-heartbeat':
                    thread.join(2)
        self.assertEqual(run['warnings'], ['Run history heartbeat stopped: OSError'])


if __name__ == '__main__':
    unittest.main()

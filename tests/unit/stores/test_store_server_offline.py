"""Guard: data — the connection lost in the middle of a batch: what the account already took is not applied again, what it did not take still arrives,
and the screen can tell how much waits (src/stores/server.py)."""
import unittest

from src.stores import server
from tests.unit.stores.test_store_server import Site, folder

JOBS = server.BATCH * 2 + 7


class LostMidBatchTests(unittest.TestCase):
    def setUp(self):
        self.site, self.env = Site(), folder(self)
        self.mac = server.open_store(self.env, site=self.site)
        self.real, self.calls, self.fail_at, self.after = self.site.sync, 0, 2, False
        self.site.sync = self.sync

    def sync(self, ops, since, store):
        """The call number `fail_at` is lost: before the account saw it, or (`after`) when it already took everything in it."""
        if ops:
            self.calls += 1
            if self.calls == self.fail_at:
                if self.after:
                    self.real(ops, since, store)
                raise ConnectionError('no internet')
        return self.real(ops, since, store)

    def write(self):
        with self.mac.sync.together():
            for n in range(JOBS):
                self.mac.applications.put({'title': f'Made up {n}', 'url': f'https://example.com/{n}', 'stage': 'Saved'})

    def check(self, still_waiting):
        self.assertEqual(self.mac.sync.state()['waiting'], still_waiting)
        self.assertEqual(len(self.mac.applications.list()), JOBS)   # the screen shows them all, sent or not
        again = server.open_store(self.env, site=self.site)   # the app closed and opened again
        again.sync.refresh()
        self.assertEqual(again.sync.state(), {'waiting': 0, 'refused': 0, 'signed_out': False, 'not_here': False})
        applied = [op['set']['url'] for op in self.site.heard if op['table'] == 'applications']
        self.assertEqual(sorted(applied), sorted(f'https://example.com/{n}' for n in range(JOBS)))
        other = server.open_store(folder(self), site=self.site)
        other.sync.refresh()
        self.assertEqual(len(other.applications.list()), JOBS)

    def test_a_batch_that_never_arrived_goes_later_and_the_first_is_not_sent_again(self):
        self.write()
        self.check(JOBS - server.BATCH)

    def test_a_batch_whose_answer_was_lost_is_not_applied_twice(self):
        self.after = True
        self.write()
        self.check(JOBS - server.BATCH)


if __name__ == '__main__':
    unittest.main()

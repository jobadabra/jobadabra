"""A job the account holds a send record for cannot be deleted there (jobadabra-web shared/store/sync.js remove: 'refused' 'sent'), so a move must rewrite it without deleting it."""
import unittest

from src.stores import memory, move, server
from tests.unit.stores.test_store_move import fill
from tests.unit.stores.test_store_server import Site, folder, own_jobs_db


class MoveASentJobTests(unittest.TestCase):
    def setUp(self):
        own_jobs_db(self)

    def test_a_sent_job_that_changed_during_the_move_still_moves(self):
        site, home = Site(), memory.open_store({})
        app = fill(home)
        env, sync = folder(self), site.sync

        def with_a_send_record(ops, since, store):
            refused, taken = [], []
            for op in ops:
                if op.get('delete') and op['table'] == 'applications':
                    refused.append(op)
                    continue
                # sync.js change(): a live row wins over a change made from an older rev; a field is taken only where the site still holds `was`.
                if op['table'] == 'applications' and op['base'] == 0 and any(e['table'] == 'applications' and e['id'] == op.get('id') for e in site.log):
                    held = site.data('applications', op['id'])
                    op = {**op, 'set': {k: v for k, v in op['set'].items() if held.get(k, '') == op.get('was', {}).get(k)}}
                taken.append(op)
            got = sync(taken, since, store)
            got['results'] += [{'opId': op['opId'], 'status': 'refused', 'why': 'sent'} for op in refused]
            return got
        site.sync = with_a_send_record

        self.assertTrue(move.move(home, server.open_store(env, site=site))['ok'])
        home.applications.update(app, {'title': 'Renamed while it copied'})   # the person keeps working while it copies
        done = move.move(home, server.open_store(env, site=site), begun=True)
        self.assertEqual((done['ok'], done.get('differs')), (True, None))
        self.assertEqual(site.data('applications', app)['title'], 'Renamed while it copied')


if __name__ == '__main__':
    unittest.main()

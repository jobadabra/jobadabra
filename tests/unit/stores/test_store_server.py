"""Guard: data — the account store loses no change: everything written reaches the site, once and in order, and waits there is no connection (src/stores/server.py)."""
import hashlib
import json
import tempfile
import unittest
from unittest import mock
from pathlib import Path

from src import paths
from src.stores import base, server
from tests.store_contract import JOB, StoreContract


class Site:
    """A made-up account that answers as POST /api/store/sync does (ONE-DATABASE-API.md). Never our real site."""

    def __init__(self):
        self.rows, self.log, self.done, self.offline, self.heard, self.busy, self.bytes = {}, [], {}, False, [], False, {}

    def sync(self, ops, since, store):
        if self.offline:
            raise ConnectionError('offline')
        results = [{'opId': op['opId'], 'status': 'busy'} if self.busy else self._one(op) for op in ops]
        changes = [change for change in self.log if change['rev'] > since][:100]
        rev = changes[-1]['rev'] if changes else len(self.log)
        return {'ok': True, 'store': 'store-1', 'results': results, 'changes': changes, 'rev': rev, 'more': rev < len(self.log)}

    def _one(self, op):
        if op['opId'] not in self.done:
            self.heard.append(op)
            if op['table'] in ('applications', 'matches'):
                assert op.get('urlKey'), 'the site refuses a job without its link key'
            record = op.get('id') or 'section-' + op['set']['app_id'][:8] + '-' + op['set']['name']
            held = self.rows.get((op['table'], record), {}).get('data') or {}
            # as the site's shared/store/sync.js: an empty value where there was none is no change, so a new row lacks it
            data = None if op.get('delete') else {**held, **{k: v for k, v in op['set'].items() if k in held or v not in ('', None)}}
            self.done[op['opId']] = {'opId': op['opId'], 'status': 'ok', 'id': record, 'rev': self.put(op['table'], record, data)}
        return self.done[op['opId']]

    def put(self, table, record, data):
        rev = len(self.log) + 1
        self.rows[(table, record)] = {'data': data, 'rev': rev}
        self.log.append({'table': table, 'id': record, 'rev': rev, 'writer': 'mac', 'deleted': data is None, 'data': data})
        return rev

    def put_file(self, app, name, data, store):
        if self.offline:
            raise ConnectionError('offline')
        self.bytes[f'{app}:{name}'] = data
        self.put('files', f'{app}:{name}', {'app_id': app, 'name': name, 'size': len(data), 'sha256': hashlib.sha256(data).hexdigest()})

    def get_file(self, file_id, store):
        return self.bytes[file_id]

    def delete_file(self, file_id, store):
        del self.bytes[file_id]
        self.put('files', file_id, None)

    def data(self, table, record):
        return (self.rows.get((table, record)) or {}).get('data')


def folder(case):
    made = tempfile.TemporaryDirectory()
    case.addCleanup(made.cleanup)
    return {'JOBADABRA_DATA_DIR': made.name}


def own_jobs_db(case):
    """A job database of this test's own (there is none), not the run's shared one, which another test may have left half made."""
    patched = mock.patch.object(paths, 'JOBS_DB', Path(folder(case)['JOBADABRA_DATA_DIR']) / 'jobs.sqlite')
    patched.start()
    case.addCleanup(patched.stop)


class ServerStoreContract(StoreContract, unittest.TestCase):
    match_fields = (*base.MATCH_FIELDS, *base.ACCOUNT_MATCH_FIELDS)

    def make(self):
        return server.open_store(folder(self), site=Site())


class ServerStoreTests(unittest.TestCase):
    def setUp(self):
        self.site = Site()
        self.mac = server.open_store(folder(self), site=self.site)

    def other(self):
        return server.open_store(folder(self), site=self.site)

    # Why (2 Jan 2027, the owner's Mac): a record our server made (a phone's Save) has its id beside it, not in it, and the Mac filed it under ''. A second one replaced the first.
    def test_a_record_our_server_made_is_filed_under_its_id_and_one_filed_without_is_read_again(self):
        ids = ['server-id-1', 'server-id-2']
        for record in ids:
            self.site.put('applications', record, {'url': f'https://example.com/{record}', 'stage': 'Saved'})
            self.site.put('events', f'event-{record}', {'app_id': record, 'kind': 'Saved'})
        self.mac.sync.refresh()
        named = lambda: sorted(row['id'] for row in self.mac.applications.list())
        self.assertEqual(named(), ids)
        self.assertEqual(sorted(row['id'] for row in self.mac.events.list()), ['event-server-id-1', 'event-server-id-2'])
        with self.mac.sync.db, self.mac.sync._unnoted():   # as 0.9.130 left it
            self.mac.sync.db.execute("UPDATE applications SET id = '', data = json_set(data, '$.id', '') WHERE id = 'server-id-1'")
        self.mac.sync.refresh()
        self.assertEqual(named(), ids)
        self.assertEqual(self.site.heard, [], 'nothing is sent, least of all a deletion')
        self.mac.applications.update('server-id-1', {'stage': 'Kit ready'})
        self.mac.sync.flush()
        self.assertEqual(self.site.data('applications', 'server-id-1')['stage'], 'Kit ready')

    def test_a_write_reaches_the_account_at_once(self):
        row = self.mac.applications.create(JOB, 'Saved')
        self.assertEqual(self.site.data('applications', row['id'])['stage'], 'Saved')
        self.mac.applications.set_section(row['id'], 'Notes', 'text')
        self.mac.texts.set('profile', '# Me')
        self.assertEqual(self.site.data('sections', f'section-{row["id"][:8]}-Notes')['markdown'], 'text')
        self.assertEqual(self.site.data('texts', 'profile'), {'markdown': '# Me'})

    def test_a_text_the_window_wrote_straight_to_its_file_goes_out_too(self):
        env = folder(self)
        mac = server.open_store(env, site=self.site)
        path = Path(server.cache_env(env)['JOBADABRA_DATA_DIR']) / 'texts' / 'profile.md'
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text('written by the window', encoding='utf-8')
        self.assertEqual(mac.sync.flush(), 0)
        self.assertEqual(self.site.data('texts', 'profile'), {'markdown': 'written by the window'})
        heard = len(self.site.heard)
        mac.sync.flush()
        self.assertEqual(len(self.site.heard), heard, 'unchanged: not sent again')

    def test_only_the_changed_fields_go_with_what_they_were(self):
        row = self.mac.applications.create(JOB, 'Saved')
        self.mac.applications.update(row['id'], {'notes': 'called'})
        op = self.site.heard[-1]
        self.assertEqual((op['set']['notes'], op['was']['notes'], op['base']), ('called', '', 1))
        self.assertNotIn('title', op['set'])

    def test_offline_changes_wait_and_go_out_in_order_once(self):
        self.site.offline = True
        row = self.mac.applications.create(JOB, 'Saved')
        self.mac.applications.update(row['id'], {'notes': 'one'})
        self.mac.applications.delete(row['id'])
        self.assertEqual((self.site.heard, self.mac.sync.flush()), ([], 3))
        self.site.offline = False
        self.assertEqual(self.mac.sync.flush(), 0)
        self.assertEqual([('delete' in op, op.get('set', {}).get('notes')) for op in self.site.heard], [(False, ''), (False, 'one'), (True, None)])

    def test_a_section_and_a_match_keep_the_ids_the_site_knows_them_by(self):
        row = self.mac.applications.create(JOB, 'Saved')
        self.mac.applications.set_section(row['id'], 'Notes', 'one')
        self.mac.applications.set_section(row['id'], 'Notes', 'two')
        first, second = [op for op in self.site.heard if op['table'] == 'sections']
        self.assertEqual(('id' in first, second['id'], second['set']['name']), (False, f'section-{row["id"][:8]}-Notes', 'Notes'))
        self.mac.matches.upsert({'url': JOB['url'], 'title': 'SRE'})
        other = self.other()
        other.sync.refresh()
        self.mac.matches.remove(JOB['url'])
        self.mac.applications.delete(row['id'])
        other.sync.refresh()
        self.assertEqual((other.matches.list(), other.applications.list(), other.applications.section(row['id'], 'Notes')), ([], [], None))

    def test_an_op_the_site_refuses_is_put_aside_and_the_rest_go_on(self):
        real = self.site._one
        self.site._one = lambda op: {'opId': op['opId'], 'status': 'invalid'} if op['table'] == 'applications' else real(op)
        row = self.mac.applications.create(JOB, 'Saved')
        self.mac.texts.set('profile', '# Me')
        self.assertEqual((self.mac.sync.flush(), self.site.data('texts', 'profile')), (0, {'markdown': '# Me'}))
        self.assertEqual(self.mac.sync.db.execute('SELECT COUNT(*) FROM sync_aside').fetchone()[0], 1)
        self.assertEqual(self.mac.applications.by_id(row['id'])['stage'], 'Saved')

    def test_the_same_link_added_on_two_devices_is_one_row_and_nothing_is_lost(self):
        second = self.other()
        self.site.offline = True
        mine = self.mac.applications.create(JOB, 'Saved')
        theirs = second.applications.create({**JOB, 'url': JOB['url'] + '/?utm_source=x'}, 'Saved')
        self.assertEqual(mine['id'], theirs['id'])
        self.site.offline = False
        self.mac.sync.flush()
        second.sync.flush()
        op = self.site.heard[-1]
        self.assertEqual((op['base'], op['was']['title'], len(self.site.rows)), (0, '', 1))

    def test_a_job_the_site_holds_under_an_older_id_takes_that_id_with_its_notes(self):
        real = self.site._one
        def taken(op):
            if op['table'] == 'applications' and op['id'] != 'moved-id':
                return {'opId': op['opId'], 'status': 'taken', 'id': 'moved-id'}
            return real(op)
        self.site._one, self.site.offline = taken, True
        row = self.mac.applications.create(JOB, 'Saved')
        self.mac.applications.set_section(row['id'], 'Notes', 'mine')
        self.mac.events.add(row['id'], 'note', '2027-01-01T10:00:00Z', note='called')
        self.site.offline = False
        self.assertEqual(self.mac.sync.flush(), 0)
        self.assertEqual(self.mac.applications.get(JOB['url'])['id'], 'moved-id')
        self.assertEqual(self.mac.applications.section('moved-id', 'Notes'), 'mine')
        self.assertEqual(self.site.data('applications', 'moved-id')['title'], JOB['title'])
        self.assertEqual(self.site.data('sections', 'section-moved-id-Notes')['markdown'], 'mine')
        self.assertEqual([row['app_id'] for row in self.mac.events.list()], ['moved-id'])

    def test_signed_out_keeps_what_was_not_sent_and_another_account_gets_none_of_it(self):
        env = {**folder(self), 'JOBADABRA_ACCOUNT_ID': 'one'}
        mac = server.open_store(env, site=self.site)
        real = self.site.sync
        def refuse(*args):
            raise server.SignedOut()
        self.site.sync = refuse
        mac.applications.create(JOB, 'Saved')
        self.assertEqual((mac.sync.flush(), mac.sync.signed_out, len(mac.applications.list())), (1, True, 0))
        self.site.sync = real
        other = server.open_store({**env, 'JOBADABRA_ACCOUNT_ID': 'two'}, site=self.site)
        self.assertEqual((other.sync.flush(), other.applications.list(), self.site.heard), (0, [], []))
        self.assertEqual(server.open_store(env, site=self.site).sync.flush(), 0)
        self.assertEqual(len(self.site.heard), 1)

    def test_data_begun_anew_is_not_brought_back_by_the_old_queue(self):
        env = folder(self)
        mac = server.open_store(env, site=self.site)
        mac.applications.create(JOB, 'Saved')
        mac.texts.set('profile', '# Old')
        self.site.offline = True
        mac.applications.create({**JOB, 'url': JOB['url'] + '-2'}, 'Saved')
        self.site.offline, real = False, self.site.sync
        self.site.rows, self.site.log, heard = {}, [], len(self.site.heard)
        def anew(ops, since, store):
            if store == 'store-1' and not self.site.log:
                raise server.StoreChanged()
            return real(ops, since, store)
        self.site.sync = anew
        with self.assertLogs(server.log, 'WARNING') as said:
            self.assertTrue(mac.sync.refresh())
        self.assertIn('1 unsent', said.output[0])
        self.assertEqual((mac.applications.list(), mac.texts.get('profile'), len(self.site.heard)), ([], '', heard))
        self.assertEqual(len(list(Path(server.cache_env(env)['JOBADABRA_DATA_DIR']).glob('unsent-*.json'))), 1)

    def test_a_move_writes_rows_as_they_are_and_reads_back_from_the_account(self):
        given = {'id': 'old-id', 'url': JOB['url'], 'stage': 'Applied', 'created_at': '2026-01-01', 'updated_at': '2026-01-02'}
        self.mac.applications.place(given)
        self.mac.matches.place({'url': JOB['url'], 'status': 'New', 'first_seen': '2026-01-01'})
        self.assertEqual(self.site.data('applications', 'old-id')['updated_at'], '2026-01-02')
        self.site.rows[('applications', 'old-id')]['data']['stage'] = 'Offer'
        self.site.log[0]['data']['stage'] = 'Offer'
        self.mac.sync.reload()
        self.assertEqual((self.mac.applications.by_id('old-id')['stage'], len(self.mac.matches.list())), ('Offer', 1))
        self.mac.applications.drop('old-id')
        self.mac.matches.drop(JOB['url'])
        self.assertEqual((self.mac.sync.settle(), self.site.data('applications', 'old-id')), (None, None))
        self.site.offline = True
        self.mac.applications.create(JOB, 'Saved')
        with self.assertRaises(server.NotSettled):
            self.mac.sync.reload()
        self.assertEqual(len(self.mac.applications.list()), 1, 'nothing emptied')

    def test_only_a_persons_stage_change_says_how_old_it_is(self):
        self.mac.applications.create(JOB, 'Saved')
        self.mac.applications.set_stage(JOB, 'Closed')
        self.assertNotIn('age', self.site.heard[-1])
        self.site.offline = True
        with self.mac.by_person():
            self.mac.applications.set_stage(JOB, 'Dismissed')
        self.mac.applications.update(self.mac.applications.get(JOB['url'])['id'], {'notes': 'by a run'})
        self.site.offline = False
        self.mac.sync.flush()
        person, run = self.site.heard[-2:]
        self.assertEqual((list(person['age']), 'age' in run, 'personAt' in person), (['stage'], False, False))

    def test_writes_made_together_go_out_in_one_call_of_at_most_200(self):
        calls, real = [], self.site.sync
        self.site.sync = lambda ops, since, store: (calls.append(len(ops)), real(ops, since, store))[1]
        with self.mac.sync.together():
            for number in range(201):
                self.mac.applications.create({**JOB, 'url': f'{JOB["url"]}-{number}'}, 'Saved')
            self.assertEqual(calls, [])
        self.assertEqual(calls, [200, 1])

    def test_a_change_still_waiting_follows_its_job_to_the_id_the_site_holds(self):
        self.site.offline = True
        row = self.mac.applications.create(JOB, 'Saved')
        self.mac.events.add(row['id'], 'note', '2027-01-01T10:00:00Z', note='called')
        sync = self.mac.sync
        sync.collect()
        sync._adopt('applications', row['id'], 'moved-id')
        waiting = [json.loads(queued['op']) for queued in sync.db.execute("SELECT op FROM sync_queue WHERE tbl = 'events'")]
        self.assertEqual([op['set']['app_id'] for op in waiting], ['moved-id'])

    def test_what_the_deleted_data_refused_does_not_block_a_later_move(self):
        real = self.site._one
        self.site._one = lambda op: {'opId': op['opId'], 'status': 'invalid'}
        self.mac.applications.create(JOB, 'Saved')
        self.site._one = real
        with self.assertRaises(server.NotSettled):
            self.mac.sync.settle()
        with self.assertLogs(server.log, 'WARNING'):
            self.mac.sync._begin_again()
        self.assertIsNone(self.mac.sync.settle())

    def test_the_queue_outlives_the_app(self):
        env = folder(self)
        self.site.offline = True
        server.open_store(env, site=self.site).applications.create(JOB, 'Saved')
        self.site.offline = False
        self.assertEqual(server.open_store(env, site=self.site).sync.flush(), 0)
        self.assertEqual(len(self.site.heard), 1)

    def test_another_device_sees_the_changes_and_does_not_send_them_back(self):
        row = self.mac.applications.create(JOB, 'Saved')
        self.mac.applications.set_section(row['id'], 'Notes', 'text')
        second = self.other()
        self.assertTrue(second.sync.refresh())
        self.assertEqual((second.applications.get(JOB['url'])['stage'], second.applications.section(row['id'], 'Notes')), ('Saved', 'text'))
        self.assertEqual(len(self.site.heard), 2, 'nothing went back')
        self.mac.applications.delete(row['id'])
        second.sync.refresh()
        self.assertEqual(second.applications.list(), [])

    def test_a_row_with_a_change_still_waiting_is_not_overwritten(self):
        row = self.mac.applications.create(JOB, 'Saved')
        second = self.other()
        second.sync.refresh()
        self.site.offline = True
        second.applications.update(row['id'], {'notes': 'mine'})
        self.site.offline = False
        self.mac.applications.update(row['id'], {'notes': 'theirs'})
        self.site.busy = True
        second.sync.refresh()
        self.assertEqual(second.applications.get(JOB['url'])['notes'], 'mine')
        self.site.busy = False
        self.assertEqual(second.sync.flush(), 0)


if __name__ == '__main__':
    unittest.main()

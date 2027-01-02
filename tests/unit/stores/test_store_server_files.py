"""Guard: data — a file that is not stored never looks stored, and settings rows wait like any other change (src/stores/server_files.py). A stand-in site, made-up files."""
import hashlib
import json
import unittest
import unittest.mock
from pathlib import Path

from src.stores import __main__ as bridge, server, site_http
from tests.unit.stores.test_store_server import folder


class Site:
    """The account as the two routes show it: settings ops and files."""

    def __init__(self):
        self.files, self.changes, self.ops, self.refuse = {}, [], [], None

    def _change(self, table, row_id, data):
        self.changes.append({'table': table, 'id': row_id, 'rev': len(self.changes) + 1, 'deleted': data is None, 'data': data})

    def sync(self, ops, since, store):
        if self.refuse:
            raise self.refuse
        results = []
        for op in ops:
            self.ops.append(op)
            before = next((c['data'] for c in reversed(self.changes) if c['id'] == op['id'] and c['data']), {})
            self._change(op['table'], op['id'], {**before, **op['set']} if 'set' in op else None)   # the site merges what is sent
            results.append({'opId': op['opId'], 'status': 'ok', 'id': op['id'], 'rev': len(self.changes)})
        return {'store': 's1', 'results': results, 'changes': self.changes[since:], 'rev': len(self.changes), 'more': False}

    def put_file(self, app, name, data, store):
        if self.refuse:
            raise self.refuse
        self.files[f'{app}:{name}'] = data
        self._change('files', f'{app}:{name}', {'app_id': app, 'name': name, 'size': len(data), 'sha256': hashlib.sha256(data).hexdigest()})

    def get_file(self, file_id, store):
        return self.files[file_id]

    def delete_file(self, file_id, store, base=None):
        del self.files[file_id]
        self._change('files', file_id, None)


class FilesAndSettingsTests(unittest.TestCase):
    def setUp(self):
        self.site = Site()
        self.stores = server.open_store(folder(self), self.site)

    def test_a_file_goes_at_once_and_is_listed_from_the_account(self):
        self.stores.files.put('', 'cv/assets/photo.png', b'made-up')
        self.assertEqual(self.stores.files.list(), [{'app': '', 'name': 'cv/assets/photo.png', 'size': 7, 'sha256': hashlib.sha256(b'made-up').hexdigest()}])
        self.assertEqual(self.stores.files.get('', 'cv/assets/photo.png'), b'made-up')
        self.stores.files.delete('', 'cv/assets/photo.png')
        self.assertEqual((self.stores.files.list(), self.stores.files.get('', 'cv/assets/photo.png')), ([], None))

    def test_a_file_that_is_not_stored_raises_its_own_cause(self):
        for error in (ConnectionError('offline'), site_http.TooLarge('too large'), site_http.Full('full'), server.SignedOut('out')):
            self.site.refuse = error
            with self.assertRaises(type(error)):
                self.stores.files.put('', 'cv.pdf', b'x')
        self.assertEqual(self.site.files, {})

    def test_a_settings_row_waits_offline_and_settle_says_so(self):
        self.site.refuse = ConnectionError('offline')
        self.stores.settings.set('fill_switches', {'acceptConsents': True})
        with self.assertRaises(server.NotSettled):
            self.stores.sync.settle()
        self.site.refuse = None
        self.stores.sync.settle()
        self.assertEqual([(op['table'], op['id'], op['set']) for op in self.site.ops], [('settings', 'fill_switches', {'acceptConsents': True})])

    def test_a_field_taken_out_of_a_row_is_taken_out_there_too(self):
        self.stores.settings.set('search', {'roles': ['a'], 'place': 'x'})
        self.stores.settings.set('search', {'roles': ['a']})
        self.assertEqual(self.site.ops[-1]['set'], {'place': None})

    def test_the_preparing_facts_go_whole_every_time(self):
        self.stores.settings.set('prepare_inputs', {'version': 1, 'work': 'a', 'search': 'b'})
        self.stores.settings.set('prepare_inputs', {'version': 1, 'work': 'c', 'search': 'b'})
        self.assertEqual(self.site.ops[-1]['set'], {'version': 1, 'work': 'c', 'search': 'b'})
        self.stores.settings.set('prepare_inputs', {'version': 1, 'work': 'c'})
        self.assertEqual(self.site.ops[-1]['set'], {'version': 1, 'work': 'c', 'search': None})

    def test_a_postings_text_is_capped_goes_both_ways_and_can_be_emptied(self):
        url = 'https://example.com/jobs/2'
        self.stores.matches.upsert({'url': url, 'posting_text': 'x' * 13000})
        self.stores.matches.upsert({'url': url, 'title': 'Made up'})   # a write without it keeps it
        self.assertEqual(len(self.stores.matches.get(url)['posting_text']), 12000)
        self.stores.matches.upsert({'url': url, 'posting_text': ''})
        self.assertEqual(self.stores.matches.get(url)['posting_text'], '')
        sent = self.site.ops[0]
        self.site._change('matches', sent['id'], {**sent['set'], 'posting_text': 'from the server'})
        self.stores.sync.refresh()
        self.assertEqual(self.stores.matches.get(url)['posting_text'], 'from the server')

    def test_a_field_this_version_does_not_know_is_kept_through_a_change_here(self):
        url = 'https://example.com/jobs/1'
        self.stores.matches.upsert({'url': url, 'title': 'Made up'})
        sent = self.site.ops[0]
        self.site._change('matches', sent['id'], {**sent['set'], 'made_up_later': 'from the server'})
        self.stores.sync.refresh()
        self.stores.matches.set_status(url, 'Dismissed')
        held = self.stores.sync.db.execute('SELECT data FROM matches').fetchone()['data']
        self.assertEqual((json.loads(held)['made_up_later'], 'made_up_later' in self.site.ops[-1]['set']), ('from the server', False))

    def test_another_macs_row_arrives(self):
        self.site._change('settings', 'permit_questions', {'permit': ['a'], 'anyCountry': []})
        self.stores.sync.refresh()
        self.assertEqual(self.stores.settings.get('permit_questions'), {'permit': ['a'], 'anyCountry': []})

    def test_the_apps_bridge_reads_and_writes_files_only_inside_its_folder(self):
        env = folder(self)
        stores, inside = server.open_store(env, self.site), Path(env['JOBADABRA_DATA_DIR']).parent / 'cv.pdf'
        inside.write_bytes(b'cv')
        with unittest.mock.patch.dict('os.environ', env):
            bridge.call(stores, 'files', 'put', {'name': 'cv.pdf', 'path': str(inside)})
            inside.unlink()
            self.assertTrue(bridge.call(stores, 'files', 'get', {'name': 'cv.pdf', 'path': str(inside)}))
            for method in ('put', 'get'):
                with self.assertRaises(PermissionError):
                    bridge.call(stores, 'files', method, {'name': 'cv.pdf', 'path': '/etc/hosts'})
        self.assertEqual(inside.read_bytes(), b'cv')


if __name__ == '__main__':
    unittest.main()


class CarriedFilesTests(unittest.TestCase):
    """Guard: data — what the minute's look asks the account for each file, and that it never writes over a newer one."""

    def setUp(self):
        self.site = Site()
        self.stores = server.open_store(folder(self), site=self.site)
        for n in range(5):
            self.stores.files.put('', f'f{n}.json', b'made up %d' % n)
        self.stores.sync.refresh()

    def test_many_files_are_fetched_and_removed_without_reading_the_account_again(self):
        readings = []
        real = self.site.sync
        self.site.sync = lambda *args: readings.append(1) or real(*args)
        for n in range(5):
            self.assertEqual(self.stores.files.get('', f'f{n}.json'), b'made up %d' % n)
            self.stores.files.delete('', f'f{n}.json')
        self.assertEqual(len(readings), 0)

    def test_a_change_names_the_version_the_caller_read(self):
        asked = []
        self.site.put_file = lambda app, name, data, store, base=None: asked.append((name, base))
        rev = next(each['rev'] for each in self.stores.files.held() if each['name'] == 'f1.json')
        self.stores.files.put('', 'f1.json', b'new', base=rev)
        self.stores.files.put('', 'f1.json', b'new')
        self.assertTrue(rev)
        self.assertEqual(asked, [('f1.json', rev), ('f1.json', None)])

    def test_a_cache_from_before_versions_were_kept_says_none(self):
        self.stores.sync.db.execute('DELETE FROM sync_files_rev')
        self.assertEqual({each['rev'] for each in self.stores.files.held()}, {None})


class HeldFilesTests(unittest.TestCase):
    """The app's carrying lists the person's own files often: from what the cache has read, never the whole account again."""

    def test_the_own_files_are_listed_from_the_cache(self):
        site = Site()
        stores = server.open_store(folder(self), site)
        stores.files.put('', 'recordings/call.webm', b'made up')
        stores.files.put('job-1', 'CV.pdf', b'a job file')
        stores.sync.refresh()
        asked = []
        real, site.sync = site.sync, lambda ops, since, store: asked.append(since) or real(ops, since, store)
        held = bridge.call(stores, 'files', 'held', {})
        self.assertEqual([(each['name'], each['sha256']) for each in held], [('recordings/call.webm', hashlib.sha256(b'made up').hexdigest())])
        self.assertEqual(asked, [])
        stores.files.delete('', 'recordings/call.webm')
        stores.sync.refresh()
        self.assertEqual(bridge.call(stores, 'files', 'held', {}), [])

    def test_only_a_deletion_the_account_made_is_called_one(self):
        site = Site()
        stores = server.open_store(folder(self), site)
        stores.files.put('', 'cv.pdf', b'made up')
        stores.files.put('job-1', 'CV.pdf', b'a job file')
        stores.sync.refresh()
        self.assertEqual(bridge.call(stores, 'files', 'gone', {'names': ['cv.pdf', 'CV.pdf']}), [])
        stores.files.delete('', 'cv.pdf')
        stores.files.delete('job-1', 'CV.pdf')
        stores.sync.refresh()
        self.assertEqual(bridge.call(stores, 'files', 'gone', {'names': ['cv.pdf', 'CV.pdf']}), ['cv.pdf'])   # the person's own only
        stores.sync._empty()   # the account begun anew: nothing there was deleted
        self.assertEqual(bridge.call(stores, 'files', 'gone', {'names': ['cv.pdf', 'CV.pdf']}), [])
        stores.files.put('', 'cv.pdf', b'again')
        stores.files.delete('', 'cv.pdf')
        stores.files.put('', 'cv.pdf', b'and again')
        stores.sync.refresh()
        self.assertEqual(bridge.call(stores, 'files', 'gone', {'names': ['cv.pdf', 'CV.pdf']}), [])

"""Guard: a move's way to the account costs no more requests and connections than it must, and several files on the way lose none of the stop and resume.
Why (2 Jan 2027, the owner's move): a comparing round read the whole account three times, over a new connection for each request, and sent files one by one.
A stand-in account with made-up rows; a local made-up server."""
import hashlib
import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from src.stores import move_account, move_own, server, site_http
from tests.unit.stores.test_store_server import folder

PAGE = 100   # the site's (shared/store/object.js)


class Account:
    """The two routes: changes in pages of PAGE after `since`; a file keeps its id under the same name."""

    def __init__(self, rows=0, together=1):
        self.rev, self.rows, self.asked, self.refuse = 0, {}, [], ()
        self.why = site_http.NoLine   # what a refused file is answered
        self.lock, self.gate, self.now, self.most = threading.Lock(), None, 0, 0
        if together > 1:
            self.gate = threading.Barrier(together, timeout=5)
        for n in range(rows):
            self._change('events', f'e{n}', {'app_id': 'a', 'kind': 'note', 'at': '2026-01-01', 'title': str(n)})

    def _change(self, table, row_id, data):
        self.rev += 1
        self.rows[row_id] = {'table': table, 'id': row_id, 'rev': self.rev, 'deleted': data is None, 'data': data}

    def sync(self, ops, since, store):
        self.asked.append(since)
        found = sorted((row for row in self.rows.values() if row['rev'] > since), key=lambda row: row['rev'])
        page = found[:PAGE]
        results = [{'opId': op['opId'], 'status': 'ok', 'id': op.get('id') or 'made', 'rev': self.rev} for op in ops]
        return {'store': 's1', 'results': results, 'changes': page, 'rev': page[-1]['rev'] if page else since, 'more': len(found) > PAGE}

    def put_file(self, app, name, data, store):
        with self.lock:
            self.now += 1
            self.most = max(self.most, self.now)
        try:
            if self.gate:
                self.gate.wait()
            if name in self.refuse:
                raise self.why('made up')
            with self.lock:
                self._change('files', f'{app}:{name}', {'app_id': app, 'name': name, 'size': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
        finally:
            with self.lock:
                self.now -= 1

    def delete_file(self, file_id, store, base=None):
        self._change('files', file_id, None)


class ReadingTests(unittest.TestCase):
    def round_of(self, account):
        """What a comparing round asks of the account when nothing differs: read it, then its files for the person's own, the jobs' and the counts."""
        stores = server.open_store(folder(self), account)
        self.addCleanup(stores.sync.db.close)
        account.asked.clear()
        stores.sync.reload()
        move_own.Own(stores.sync.folder).copy(stores)
        move_own.job_files_up(stores)
        move_account.counts(stores)
        return stores

    def test_a_round_reads_the_whole_account_once(self):
        account = Account(rows=250)
        self.round_of(account)
        self.assertEqual(account.asked.count(0), 1, account.asked)
        self.assertEqual(len(account.asked), 3 + 3, 'three pages once, then one small question for each later look')

    def test_the_files_compared_are_what_the_account_holds_now_not_what_was_read_or_sent(self):
        account = Account()
        account.put_file('', 'cv.pdf', b'one', 's1')
        stores = server.open_store(folder(self), account)
        self.addCleanup(stores.sync.db.close)
        stores.sync.reload()
        self.assertEqual(stores.files.every(), {('', 'cv.pdf'): hashlib.sha256(b'one').hexdigest()})
        account.put_file('', 'photo.png', b'two', 's1')   # another computer's
        account.delete_file(':cv.pdf', 's1')
        self.assertEqual(stores.files.every(), {('', 'photo.png'): hashlib.sha256(b'two').hexdigest()})
        self.assertEqual([each['name'] for each in stores.files.list('')], ['photo.png'])


class SendingTests(unittest.TestCase):
    def own(self, account, count=8):
        stores = server.open_store(folder(self), account)
        self.addCleanup(stores.sync.db.close)
        stores.sync.reload()
        names = [f'f{n}.txt' for n in range(count)]
        for name in names:
            (stores.sync.folder / name).write_bytes(name.encode())
        return stores, move_own.Own(stores.sync.folder, names)

    def test_several_files_are_on_the_way_at_once(self):
        account = Account(together=4)
        stores, own = self.own(account)
        self.assertEqual(own.copy(stores), 8)
        self.assertEqual(account.most, 4)
        self.assertEqual(own.copy(stores), 0)

    def test_a_file_that_does_not_arrive_stops_the_send_and_the_next_run_sends_what_is_left(self):
        account = Account()
        account.refuse = ('f2.txt',)
        stores, own = self.own(account)
        with self.assertRaises(site_http.NoLine):
            own.copy(stores)
        account.refuse = ()
        stores.sync.reload()
        self.assertGreater(own.copy(stores), 0)
        self.assertEqual(own.copy(stores), 0)
        self.assertEqual(len(stores.files.every()), 8)

    def test_a_jobs_waiting_files_go_several_at_once_and_one_that_fails_stays_waiting(self):
        account = Account(together=4)
        stores = server.open_store(folder(self), account)
        self.addCleanup(stores.sync.db.close)
        stores.sync.reload()
        account.refuse = ('n5.txt',)
        stores.applications.put({'id': 'a', 'url': 'https://example.com/a', 'company': 'Made Up', 'title': 'Role'})
        app = stores.applications.list()[0]['id']
        with stores.sync.together():
            for n in range(8):
                stores.applications.attach(app, f'n{n}.txt', str(n).encode(), 'text/plain')
        waiting = [row['name'] for row in stores.sync.db.execute('SELECT name FROM sync_files_waiting ORDER BY name')]
        self.assertEqual(account.most, 4)
        self.assertIn('n5.txt', waiting)
        self.assertEqual(set(waiting) | {row['data']['name'] for row in account.rows.values() if row['table'] == 'files'}, {f'n{n}.txt' for n in range(8)}, 'none is lost')

    def eight_waiting(self, why):
        """Eight job files, several on the way, and the sixth answered with `why`. -> (account, the computer's folder, stores, the names still waiting, the names the account has)."""
        account, env = Account(together=4), folder(self)
        stores = server.open_store(env, account)
        self.addCleanup(stores.sync.db.close)
        stores.sync.reload()
        stores.applications.put({'id': 'a', 'url': 'https://example.com/a', 'company': 'Made Up', 'title': 'Role'})
        app = stores.applications.list()[0]['id']
        account.refuse, account.why = ('n5.txt',), why
        with stores.sync.together():
            for n in range(8):
                stores.applications.attach(app, f'n{n}.txt', str(n).encode(), 'text/plain')
        self.assertEqual(account.most, 4)
        waiting = {row['name'] for row in stores.sync.db.execute('SELECT name FROM sync_files_waiting')}
        there = {row['data']['name'] for row in account.rows.values() if row['table'] == 'files'}
        return account, env, stores, app, waiting, there

    def test_signed_out_with_files_on_the_way_loses_none_and_the_rest_go_after_signing_in_again(self):
        account, env, stores, app, waiting, there = self.eight_waiting(server.SignedOut)
        self.assertTrue(stores.sync.signed_out)
        self.assertIn('n5.txt', waiting)
        self.assertEqual(waiting | there, {f'n{n}.txt' for n in range(8)}, 'nothing is marked as sent that the account lacks')
        account.refuse, account.gate = (), None
        again = server.open_store(env, account)
        self.addCleanup(again.sync.db.close)
        again.sync.refresh()
        self.assertEqual(again.sync.db.execute('SELECT COUNT(*) FROM sync_files_waiting').fetchone()[0], 0)
        self.assertEqual({key[1]: sha for key, sha in again.files.every().items()},
                         {f'n{n}.txt': hashlib.sha256(str(n).encode()).hexdigest() for n in range(8)})

    def test_an_account_begun_anew_with_files_on_the_way_gets_no_more_of_them_and_they_stay_here(self):
        account, env, stores, app, waiting, there = self.eight_waiting(server.StoreChanged)
        self.assertEqual(waiting, set(), 'what was for the deleted data is not sent into the new')
        account.refuse, account.gate = (), None
        stores.sync.refresh()
        self.assertEqual({row['data']['name'] for row in account.rows.values() if row['table'] == 'files'}, there)
        here = stores.sync.stores.applications._folder(app)
        self.assertEqual({path.name for path in here.iterdir()}, {f'n{n}.txt' for n in range(8)})

    def test_a_moves_own_files_stop_at_a_sign_out_and_the_next_run_sends_what_is_left(self):
        for why in (server.SignedOut, server.StoreChanged):
            with self.subTest(why.__name__):
                account = Account()
                account.refuse, account.why = ('f2.txt',), why
                stores, own = self.own(account)
                with self.assertRaises(why):
                    own.copy(stores)
                self.assertNotIn(('', 'f2.txt'), stores.files.every())
                account.refuse = ()
                stores.sync.reload()
                own.copy(stores)
                self.assertEqual((own.copy(stores), len(stores.files.every())), (0, 8))


class Line(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    came, drop, lose = [], False, 0

    def do_POST(self):
        self.rfile.read(int(self.headers['content-length']))
        Line.came.append(self.client_address[1])
        if Line.lose:   # taken in, and its answer lost
            Line.lose -= 1
            self.close_connection = True
            return
        body = json.dumps({'ok': True, 'store': 's1', 'changes': [], 'rev': 0, 'more': False, 'results': []}).encode()
        self.send_response(200)
        self.send_header('content-length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)
        self.close_connection = Line.drop   # closed without a word, as an idle one is

    def log_message(self, *args):
        pass


class ConnectionTests(unittest.TestCase):
    def setUp(self):
        Line.came, Line.drop, Line.lose = [], False, 0
        httpd = ThreadingHTTPServer(('127.0.0.1', 0), Line)
        httpd.daemon_threads = True
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)
        self.site = site_http.HttpSite('DT1.made-up', f'http://127.0.0.1:{httpd.server_port}')

    def test_requests_go_over_one_connection(self):
        for _ in range(5):
            self.site.sync([], 0, None)
        self.assertEqual((len(Line.came), len(set(Line.came))), (5, 1))

    def test_a_connection_the_server_closed_meanwhile_is_not_a_failure(self):
        Line.drop = True
        for _ in range(3):
            self.assertEqual(self.site.sync([], 0, None)['store'], 's1')
        self.assertEqual(len(Line.came), 3, 'each asked once')

    def test_a_write_with_a_base_whose_answer_is_lost_is_not_asked_again(self):
        # Asked again it would carry the old base and be refused, as if another computer had changed the file.
        for write in (lambda: self.site.put_file('', 'cv.pdf', b'x', 's1', base=3), lambda: self.site.delete_file('f1', 's1', base=3)):
            self.site.sync([], 0, None)   # leaves a connection open
            Line.came, Line.lose = [], 1
            with self.assertRaises(OSError):
                write()
            self.assertEqual(len(Line.came), 1)

    def test_a_write_without_a_base_is_asked_again_on_a_new_connection(self):
        self.site.sync([], 0, None)
        Line.came, Line.lose = [], 1
        self.site.put_file('', 'cv.pdf', b'x', 's1')
        self.assertEqual(len(Line.came), 2)


if __name__ == '__main__':
    unittest.main()

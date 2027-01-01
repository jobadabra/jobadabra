"""Guard: data and privacy — the device's token reaches only our site, and every refusal keeps the queue (src/stores/site_http.py). A local made-up server."""
import json
import threading
import unittest
from unittest import mock
from http.server import BaseHTTPRequestHandler, HTTPServer

from src.stores import server, site_http
from tests.unit.stores.test_store_server import folder


class Handler(BaseHTTPRequestHandler):
    answers, seen = [], []

    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['content-length'])))
        Handler.seen.append((self.path, self.headers['authorization'], body))
        status, answer = Handler.answers.pop(0) if Handler.answers else (200, None)
        if answer is None:
            answer = {'ok': True, 'store': 's1', 'changes': [], 'rev': 0, 'more': False,
                      'results': [{'opId': op['opId'], 'status': 'ok', 'id': op.get('id', 'made'), 'rev': 1} for op in body.get('ops', [])]}
        self.send_response(status)
        if status in (301, 302, 307):
            self.send_header('location', '/elsewhere')
        self.end_headers()
        self.wfile.write(json.dumps(answer).encode() if not isinstance(answer, bytes) else answer)

    do_GET = do_POST

    def log_message(self, *args):
        pass


class SiteHttpTests(unittest.TestCase):
    def setUp(self):
        Handler.answers, Handler.seen = [], []
        self.httpd = HTTPServer(('127.0.0.1', 0), Handler)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)
        self.url = f'http://127.0.0.1:{self.httpd.server_port}'
        self.site = site_http.HttpSite('DT1.made-up', self.url)
        self.op = {'opId': 'abcdefgh', 'table': 'texts', 'id': 'profile', 'base': 0, 'set': {'markdown': 'x'}}

    def test_an_op_goes_with_the_token_and_its_answer_comes_back(self):
        got = self.site.sync([self.op], 3, 's0')
        self.assertEqual((got['results'][0]['status'], got['store']), ('ok', 's1'))
        self.assertEqual(Handler.seen, [('/api/store/sync', 'Bearer DT1.made-up', {'ops': [self.op], 'since': 3, 'store': 's0'})])

    def test_a_moves_run_names_its_move_in_every_call(self):
        site = site_http.HttpSite('DT1.made-up', self.url, 'move-1')
        site.sync([], 0, None)
        site.get_file('f1', None)
        self.assertEqual([body.get('move') for _, _, body in Handler.seen], ['move-1', 'move-1'])

    def test_the_way_back_waits_before_it_has_a_move_id_and_still_names_none(self):
        """Why (2 Jan 2027): one "too many" stopped Move back, which reads long before it freezes the account."""
        with mock.patch.object(site_http, 'time') as clock:
            site = site_http.HttpSite('DT1.made-up', self.url, patient=True)
            Handler.answers = [(429, {})] * 3
            self.assertEqual(site.sync([self.op], 0, None)['results'][0]['status'], 'ok')
            self.assertEqual(clock.sleep.call_count, 3)
            self.assertNotIn('move', Handler.seen[-1][2])
            Handler.answers = [(429, {})] * 9
            with self.assertRaises(OSError):
                site.sync([self.op], 0, None)
            self.assertEqual(clock.sleep.call_count, 3 + site_http.WAITS, 'it ends')

    def test_a_move_waits_where_the_site_says_too_many_and_daily_use_does_not(self):
        # site_http's own name for `time`, never the module's sleep: other tests' threads pause too, and were counted (CI, 2 Jan 2027: 207 for 2)
        with mock.patch.object(site_http, 'time') as clock:
            slept = clock.sleep
            Handler.answers = [(429, {}), (429, {})]
            self.assertEqual(site_http.HttpSite('DT1.made-up', self.url, 'move-1').sync([self.op], 0, None)['results'][0]['status'], 'ok')
            self.assertEqual(slept.call_count, 2)
            Handler.answers = [(429, {})] * 9
            with self.assertRaises(OSError):
                site_http.HttpSite('DT1.made-up', self.url, 'move-1').sync([self.op], 0, None)
            self.assertEqual(slept.call_count, 2 + site_http.WAITS)
            Handler.answers = [(429, {})]
            with self.assertRaises(OSError):
                self.site.sync([self.op], 0, None)
            self.assertEqual(slept.call_count, 2 + site_http.WAITS, 'the queue keeps it')

    def test_a_move_goes_on_past_a_server_that_is_away_for_a_moment_and_gives_up_on_one_that_stays_away(self):
        with mock.patch.object(site_http, 'time') as clock:
            site = site_http.HttpSite('DT1.made-up', self.url, 'move-1')
            Handler.answers = [(503, {}), (502, {}), (200, None)]
            self.assertEqual(site.sync([self.op], 0, None)['results'][0]['status'], 'ok')
            self.assertEqual([call.args[0] for call in clock.sleep.call_args_list], list(site_http.AGAIN_S[:2]))
            Handler.answers = [(503, {})] * 9
            with self.assertRaises(OSError):
                site.sync([self.op], 0, None)
            self.assertEqual(clock.sleep.call_count, 2 + len(site_http.AGAIN_S))
            Handler.answers = [(503, {})]
            with self.assertRaises(OSError):
                self.site.sync([self.op], 0, None)
            self.assertEqual(clock.sleep.call_count, 2 + len(site_http.AGAIN_S), 'daily use: the queue keeps it')

    def test_a_dropped_connection_in_a_move_is_asked_again(self):
        site = site_http.HttpSite('DT1.made-up', self.url, 'move-1')
        real, dropped = site.opener.open, []

        def once(*args, **kwargs):
            if not dropped:
                dropped.append(1)
                raise ConnectionResetError('made up')
            return real(*args, **kwargs)
        with mock.patch.object(site, 'opener') as opener, mock.patch.object(site_http, 'time'):
            opener.open.side_effect = once
            self.assertEqual(site.sync([self.op], 0, None)['results'][0]['status'], 'ok')

    def test_a_line_that_hangs_is_tried_once_more_and_no_further(self):
        site = site_http.HttpSite('DT1.made-up', self.url, 'move-1')
        with mock.patch.object(site, 'opener') as opener, mock.patch.object(site_http, 'time'):
            opener.open.side_effect = TimeoutError()
            with self.assertRaises(OSError):
                site.sync([self.op], 0, None)
            self.assertEqual(opener.open.call_count, 2)

    def test_a_delete_already_done_is_done(self):
        Handler.answers = [(404, {})]
        self.site.delete_file('f1', None)
        Handler.answers = [(404, {})]
        with self.assertRaises(OSError):
            self.site.get_file('f1', None)

    def test_a_file_piece_has_longer_than_a_record(self):
        site = site_http.HttpSite('DT1.made-up', self.url, 'move-1')
        waits, real = [], site.opener.open

        def seen(request, timeout=None):
            waits.append(timeout)
            return real(request, timeout=timeout)
        with mock.patch.object(site, 'opener') as opener:
            opener.open.side_effect = seen
            site.get_file('f1', None)
            site.sync([self.op], 0, None)
        self.assertEqual(waits, [site_http.FILE_TIMEOUT, site_http.TIMEOUT])

    def test_each_refusal_is_its_own_error_and_never_a_success(self):
        for answer, kind in (((401, {'error': 'signed out'}), server.SignedOut), ((403, {'error': 'no consent'}), site_http.NoConsent),
                             ((409, {'error': 'store changed'}), server.StoreChanged), ((429, {}), OSError), ((503, {'error': 'later'}), OSError),
                             ((200, b'<html>a proxy</html>'), OSError), ((200, {'ok': True}), OSError)):
            Handler.answers = [answer]
            with self.assertRaises(kind, msg=str(answer)):
                self.site.sync([self.op], 0, None)

    def test_the_token_never_follows_a_redirect_or_leaves_https(self):
        Handler.answers = [(302, {})]
        with self.assertRaises(OSError):
            self.site.sync([], 0, None)
        self.assertEqual(len(Handler.seen), 1)
        with self.assertRaises(ValueError):
            site_http.HttpSite('DT1.made-up', 'http://www.jobadabra.top')

    def test_ops_too_big_for_one_body_go_in_several_calls(self):
        big = [{**self.op, 'opId': f'abcdefg{n}', 'set': {'markdown': 'x' * (900 * 1024)}} for n in range(5)]
        got = self.site.sync(big, 0, None)
        self.assertEqual((len(Handler.seen), len(got['results'])), (2, 5))

    def test_the_store_with_a_token_writes_to_the_site_and_keeps_the_queue_when_signed_out(self):
        env = {**folder(self), 'JOBADABRA_DEVICE_TOKEN': 'DT1.made-up', 'JOBADABRA_SITE': self.url}
        Handler.answers = [(401, {'error': 'signed out'})]
        stores = server.open_store(env)
        stores.texts.set('profile', '# Me')
        self.assertTrue(stores.sync.signed_out)
        self.assertEqual((stores.sync.flush(), stores.sync.signed_out), (0, False))
        self.assertEqual(Handler.seen[-1][2]['ops'][0]['set'], {'markdown': '# Me'})


if __name__ == '__main__':
    unittest.main()

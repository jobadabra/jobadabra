"""Guard: data — the move to the account holds over the real HTTP connection (src/stores/site_http.py): records, the person's own files and settings.
A stand-in server on this computer answers with the made-up account; never our real site."""
import hashlib
import json
import tempfile
import threading
import unittest
from email import message_from_bytes
from email.policy import default
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

from src.stores import move, move_own, server, site_http
from tests.unit.stores import test_store_move_server as plain
from tests.unit.stores.test_store_server import folder


def serve(case):
    """`case.site` behind HTTP, as the two routes answer. -> the address."""
    blobs = {}

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers['content-length']))
            try:
                if self.path == '/api/store/sync':
                    asked = json.loads(body)
                    return self._say(200, case.site.sync(asked['ops'], asked['since'], asked.get('store')))
                if self.headers['content-type'].startswith('multipart/'):
                    parts = message_from_bytes(f'content-type: {self.headers["content-type"]}\r\n\r\n'.encode() + body, policy=default).iter_parts()
                    form = {part.get_param('name', header='content-disposition'): part.get_payload(decode=True) for part in parts}
                    app, name, data = form['app'].decode(), form['name'].decode(), form['file']
                    key = f'file:{app}:{name}'
                    blobs[key] = data
                    case.site.put('files', key, {'app_id': app, 'name': name, 'size': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
                    return self._say(200, {'ok': True, 'id': key})
                asked = json.loads(body)
                if asked['action'] == 'get':
                    return self._say(200, blobs[asked['id']])
                blobs.pop(asked['id'], None)
                case.site.put('files', asked['id'], None)
                return self._say(200, {'ok': True})
            except ConnectionError:
                return self._say(503, {'error': 'later'})

        def _say(self, status, answer):
            self.send_response(status)
            self.end_headers()
            self.wfile.write(answer if isinstance(answer, bytes) else json.dumps(answer).encode())

        def log_message(self, *args):
            pass

    httpd = HTTPServer(('127.0.0.1', 0), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    case.addCleanup(httpd.server_close)
    case.addCleanup(httpd.shutdown)
    return f'http://127.0.0.1:{httpd.server_port}'


class MoveOverHttpTests(plain.MoveToTheAccountTests):
    """Every case of the plain move test, with the account reached over HTTP."""

    def setUp(self):
        super().setUp()
        self.url = serve(self)

    def account(self, files=True):
        stores = server.open_store(self.env, site=site_http.HttpSite('DT1.made-up', self.url))
        stores.sync.holds_files = files
        return stores

    def test_the_persons_own_files_and_settings_arrive_and_are_not_sent_twice(self):
        made = tempfile.TemporaryDirectory()
        self.addCleanup(made.cleanup)
        root = Path(made.name)
        (root / 'cv' / 'assets').mkdir(parents=True)
        (root / 'cv.pdf').write_bytes(b'%PDF made up\r\n--x\r\n')
        (root / 'cv' / 'assets' / 'photo.png').write_bytes(bytes(range(256)))
        own = move_own.Own(root, ['cv.pdf', 'cv/assets/photo.png'], {'search': {'roles': ['made up']}})
        self.assertTrue(move.move(self.home, self.account(), own=own)['ok'])
        target = self.account()
        self.assertEqual({each['name']: each['size'] for each in target.files.list('')}, {'cv.pdf': 19, 'cv/assets/photo.png': 256})
        self.assertEqual((target.files.get('', 'cv/assets/photo.png'), target.settings.get('search')), (bytes(range(256)), {'roles': ['made up']}))
        self.assertEqual(own.copy(target), 0)


if __name__ == '__main__':
    unittest.main()

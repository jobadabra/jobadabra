"""Guard: data. After the move to our servers nothing is written to Notion: a write there would be lost to the person (src/notion/home.py)."""
import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stderr
from pathlib import Path
from unittest import mock

from src.notion import client, home

SRC = Path(__file__).resolve().parents[3] / 'src'
WRITES = [('POST', 'pages'), ('PATCH', 'pages/1'), ('PATCH', 'blocks/1/children'), ('DELETE', 'blocks/1'), ('POST', 'file_uploads'), ('POST', 'databases')]
READS = [('GET', 'pages/1'), ('POST', 'databases/1/query'), ('POST', 'search')]


class MovedWritesTest(unittest.TestCase):
    def asked(self, store_in_settings, method, path, env_store='notion'):
        """Whether the request left for Notion."""
        sent = []

        def opener(request, timeout=0):
            sent.append(request.get_method())
            return io.BytesIO(b'{"results": []}')

        with tempfile.TemporaryDirectory() as folder:
            data = Path(folder) / 'data'
            data.mkdir()
            (Path(folder) / 'settings.json').write_text(json.dumps({'store': store_in_settings}), encoding='utf-8')
            with mock.patch.dict(os.environ, {'JOBADABRA_DATA_DIR': str(data), 'JOBADABRA_STORE': env_store}), redirect_stderr(io.StringIO()) as log:
                try:
                    client.Tracker('ntn_made_up', opener=opener)._request(method, path)
                except home.NotTheHome:
                    self.assertIn('refused', log.getvalue(), 'never silent')
        return bool(sent)

    def test_a_run_begun_before_the_move_writes_nothing_after_it_and_may_still_read(self):
        self.assertEqual([self.asked('server', *each) for each in WRITES], [False] * len(WRITES))
        self.assertEqual([self.asked('server', *each) for each in READS], [True] * len(READS))
        self.assertTrue(self.asked('notion', 'PATCH', 'pages/1'), 'not moved: as before')
        self.assertFalse(self.asked('server', 'GET', 'pages/1', env_store='server'), 'the moved store asks nothing')

    def test_no_other_place_in_the_engine_sends_to_notion(self):
        named = sorted(path.relative_to(SRC).as_posix() for path in SRC.rglob('*.py') if 'Notion-Version' in path.read_text(encoding='utf-8'))   # every request to Notion must send that header
        self.assertEqual(named, ['notion/client.py'], 'a new caller goes through Tracker._request')
        source = (SRC / 'notion' / 'client.py').read_text(encoding='utf-8')
        self.assertEqual(source.count('urllib.request.Request('), source.count('home.refuse('), 'every request built here is gated')


if __name__ == '__main__':
    unittest.main()

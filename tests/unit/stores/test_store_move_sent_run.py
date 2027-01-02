"""Guard: data. The look for what was sent runs on a moved account, whose runs are the server store's: it must still read Notion, and still write nothing there (src/stores/move_sent.py)."""
import io
import json
import os
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

from src.notion import client, home
from src.stores import memory, move_sent, open_stores


class MovedAccountRunTest(unittest.TestCase):
    def test_the_run_reads_notion_and_still_cannot_write_there(self):
        sent = []

        def answers(_opener, request, data=None, timeout=0):
            sent.append(request.get_method())
            return io.BytesIO(b'{"results": [], "has_more": false}')

        account = memory.open_store({})
        with tempfile.TemporaryDirectory() as folder:
            data = Path(folder) / 'data'
            data.mkdir()
            (Path(folder) / 'settings.json').write_text(json.dumps({'store': 'server'}), encoding='utf-8')
            env = {'JOBADABRA_DATA_DIR': str(data), 'JOBADABRA_STORE': 'server', 'NOTION_TOKEN': 'ntn_made_up', 'NOTION_APPLICATIONS_DB': 'db1'}
            with mock.patch.dict(os.environ, env), mock.patch('urllib.request.OpenerDirector.open', answers), mock.patch('src.notion.pace.wait_turn'), \
                    mock.patch.object(move_sent, 'open_stores', lambda env: account if env['JOBADABRA_STORE'] == 'server' else open_stores(env)), \
                    redirect_stdout(io.StringIO()) as said, redirect_stderr(io.StringIO()):
                self.assertEqual(move_sent.main(), 0)
                read = list(sent)
                self.assertEqual(os.environ['JOBADABRA_STORE'], 'server', 'put back after the read')
                os.environ['JOBADABRA_STORE'] = 'notion'   # as during the read: it is the settings that refuse a write
                with self.assertRaises(home.NotTheHome):
                    client.Tracker('ntn_made_up')._request('PATCH', 'pages/1')
        self.assertEqual(json.loads(said.getvalue().strip().splitlines()[-1]), {'brought': 0})
        self.assertTrue(read)
        self.assertEqual(sent, read, 'the write never left')


if __name__ == '__main__':
    unittest.main()

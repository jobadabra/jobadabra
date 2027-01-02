"""Guard: data — after a move the account is the only copy: nothing is taken from it because something is missing on this computer. Only what was emptied or deleted goes
(src/stores/server.py collect). Made-up data, a made-up account."""
import os
import shutil
import sqlite3
import stat
import sys
import threading
import unittest
from pathlib import Path
from unittest import mock

from src.stores import base, server
from tests.unit.stores.test_store_server import Site, folder

JOB = {'title': 'Made up', 'url': 'https://example.com/made-up', 'stage': 'Saved'}


class AbsentTests(unittest.TestCase):
    def setUp(self):
        self.site, self.env = Site(), folder(self)
        self.mac = server.open_store(self.env, site=self.site)
        self.home = Path(server.cache_env(self.env)['JOBADABRA_DATA_DIR'])
        for name in base.TEXTS:
            self.mac.texts.set(name, f'my {name}')
        self.heard = len(self.site.heard)

    def sent(self):
        return self.site.heard[self.heard:]

    def texts(self):
        return {name: self.site.data('texts', name)['markdown'] for name in base.TEXTS}

    def test_a_missing_text_file_sends_nothing_and_is_written_back(self):
        for name in base.TEXTS:
            self.mac.texts.path(name).unlink()
        self.assertEqual(self.mac.sync.flush(), 0)
        self.assertEqual((self.sent(), self.texts()), ([], {name: f'my {name}' for name in base.TEXTS}))
        self.assertEqual({name: self.mac.texts.get(name) for name in base.TEXTS}, self.texts())

    def test_a_missing_folder_of_texts_too(self):
        shutil.rmtree(self.mac.texts.path('profile').parent)
        self.mac.sync.refresh()
        self.assertEqual((self.sent(), self.mac.texts.get('profile')), ([], 'my profile'))

    def test_a_text_the_app_emptied_is_sent(self):
        self.mac.texts.set('profile', '')
        self.assertEqual(self.texts(), {'profile': '', 'answers': 'my answers', 'knowledge': 'my knowledge'})

    def test_emptied_while_offline_by_another_run_it_still_goes(self):
        self.site.offline = True
        server.open_store(self.env, site=self.site).texts.set('profile', '')
        self.site.offline = False
        server.open_store(self.env, site=self.site).sync.flush()
        self.assertEqual(self.texts()['profile'], '')

    def test_an_empty_file_the_app_did_not_empty_is_written_back(self):
        self.mac.texts.set('profile', '')   # emptied once, then written again: that note is spent
        self.mac.texts.set('profile', 'my profile')
        self.heard = len(self.site.heard)
        for name in base.TEXTS:
            self.mac.texts.path(name).write_bytes(b'')   # what a power cut leaves
        self.mac.sync.flush()
        self.assertEqual((self.sent(), {name: self.mac.texts.get(name) for name in base.TEXTS}), ([], {name: f'my {name}' for name in base.TEXTS}))

    def test_an_edit_saved_while_a_lost_file_is_being_written_back_stays(self):
        path, seen = self.mac.texts.path('profile'), self.mac.sync._seen
        path.unlink()

        def saved_meanwhile(table, key):
            if (table, key) == ('texts', 'profile'):
                path.write_text('edited', encoding='utf-8')   # as the window writes it
            return seen(table, key)
        with mock.patch.object(self.mac.sync, '_seen', side_effect=saved_meanwhile):
            self.mac.sync.flush()
        self.assertEqual(self.mac.texts.get('profile'), 'edited')

    def test_another_engine_saving_while_a_lost_file_is_written_back_is_not_overwritten(self):
        """Two store connections: the other engine is between its note and its file while this one finds the file empty."""
        from src.stores import sqlite_rows
        real, at_write, go, done = sqlite_rows.write_whole, threading.Event(), threading.Event(), threading.Event()

        def paced(path, data):
            if data == b'new words':
                at_write.set()
                go.wait(2)
                real(path, data)
                done.set()
                return
            if data == b'my profile':   # the write back: let the other engine finish its write first, if nothing holds it
                go.set()
                done.wait(2)
            real(path, data)
        self.mac.texts.path('profile').write_bytes(b'')
        other = threading.Thread(target=lambda: server.open_store(self.env, site=self.site).texts.set('profile', 'new words'))
        with mock.patch.object(sqlite_rows, 'write_whole', side_effect=paced):
            other.start()
            self.assertTrue(at_write.wait(5))
            self.mac.sync.flush()
            other.join(10)
        self.assertEqual(self.mac.texts.get('profile'), 'new words')

    def test_a_write_cut_short_keeps_the_text_that_was_there(self):
        with mock.patch('os.fsync', side_effect=OSError('power')), self.assertRaises(OSError):
            self.mac.texts.set('profile', 'a newer profile')
        self.assertEqual(self.mac.texts.get('profile'), 'my profile')

    @unittest.skipIf(sys.platform == 'win32', 'Windows cannot flush a folder')
    def test_the_file_and_then_its_folder_are_flushed(self):
        flushed, real = [], os.fsync
        with mock.patch('os.fsync', side_effect=lambda fd: (flushed.append(stat.S_ISDIR(os.fstat(fd).st_mode)), real(fd))):
            self.mac.texts.set('profile', 'a newer profile')
        self.assertEqual(flushed[:2], [False, True])

    def test_a_text_that_cannot_be_read_is_left(self):
        self.mac.texts.path('profile').write_bytes(b'\xff\xfe half a wr')
        self.mac.sync.flush()
        self.assertEqual((self.sent(), self.texts()['profile']), ([], 'my profile'))

    @unittest.skipIf(sys.platform == 'win32' or os.geteuid() == 0, 'needs a file this user may not open')
    def test_nor_one_this_user_may_not_open(self):
        path = self.mac.texts.path('profile')
        path.chmod(0)
        self.addCleanup(path.chmod, 0o600)
        self.mac.sync.flush()
        self.assertEqual(self.sent(), [])

    def test_a_copy_moved_away_under_an_open_engine_sends_nothing(self):
        app = self.mac.applications.put(dict(JOB))['id']
        self.site.offline = True
        self.mac.applications.attach(app, 'cv.pdf', b'made up', 'application/pdf')
        self.mac.applications.set_section(app, 'Notes', 'waiting')
        self.site.offline, self.heard = False, len(self.site.heard)
        shutil.move(str(self.home), str(self.home) + '-moved')
        self.mac.sync.flush()
        self.assertFalse(self.mac.sync.refresh())
        self.assertEqual((self.sent(), self.site.bytes, self.home.exists()), ([], {}, False))

    def test_rows_sections_and_settings_gone_without_a_delete_are_not_deleted(self):
        app = self.mac.applications.put(dict(JOB))['id']
        self.mac.applications.set_section(app, 'Notes', 'text')
        self.mac.settings.set('search', {'minFit': 60})
        self.heard = len(self.site.heard)
        other = sqlite3.connect(self.home / 'tracker.sqlite')   # gone by no statement of this engine's, as in an older file put back
        with other:
            for table in ('sections', 'settings', 'applications'):
                other.execute(f'DELETE FROM {table}')
        other.close()
        self.mac.sync.flush()
        self.assertEqual(self.sent(), [])

    def test_a_section_and_a_job_the_person_deletes_are_deleted(self):
        app = self.mac.applications.put(dict(JOB))['id']
        self.mac.applications.set_section(app, 'Notes', 'text')
        self.heard = len(self.site.heard)
        self.mac.applications.delete(app)
        self.assertEqual(sorted(op['table'] for op in self.sent() if op.get('delete')), ['applications', 'sections'])

    def test_a_job_file_missing_here_stays_on_the_account_and_comes_back(self):
        app = self.mac.applications.put(dict(JOB))['id']
        self.mac.applications.attach(app, 'cv.pdf', b'made up', 'application/pdf')
        self.mac.sync.refresh()
        shutil.rmtree(self.mac.sync.stores.applications._folder(app))
        self.mac.sync.flush()
        self.assertEqual(list(self.site.bytes), [f'{app}:cv.pdf'])
        self.assertEqual([body for _, body, _ in self.mac.applications.files(app)], [b'made up'])


if __name__ == '__main__':
    unittest.main()

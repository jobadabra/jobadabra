"""Guard: data loss — what lies only in the app's folder (the CV, letters, search settings) reaches the account byte for byte, or the move is not complete (src/stores/move_own.py)."""
import hashlib
import tempfile
import unittest
from pathlib import Path

from src.stores import memory, move, move_own


class Account:
    """The account's files and settings, made up."""
    def __init__(self):
        self.held, self.rows, self.puts = {}, {}, []
        self.files = self.settings = self

    def list(self, app):
        return [{'app': key[0], 'name': key[1], 'size': len(body), 'sha256': hashlib.sha256(body).hexdigest()} for key, body in self.held.items() if key[0] == app]

    def put(self, app, name, body):
        self.puts.append(name)
        self.held[app, name] = body

    def delete(self, app, name):
        del self.held[app, name]

    def get(self, key):
        return self.rows.get(key)

    def set(self, key, data):
        self.rows[key] = data


def joined(account):
    """An empty store of this computer with the made-up account's files and settings."""
    stores = memory.open_store({})
    stores.files, stores.settings = account, account
    return stores


class MoveOwnTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root, self.account = Path(folder.name), Account()
        for name, body in (('cv.pdf', b'%PDF one'), ('cv/assets/photo.png', bytes(range(256)))):
            (self.root / name).parent.mkdir(parents=True, exist_ok=True)
            (self.root / name).write_bytes(body)
        self.own = move_own.Own(self.root, ['cv.pdf', 'cv/assets/photo.png'], {'search': {'titles': ['SRE']}})

    def test_the_move_carries_them_and_a_second_one_sends_nothing(self):
        source = memory.open_store({})
        source.texts.set('profile', 'Hi')
        target = joined(self.account)
        done = move.move(source, target, own=self.own)
        self.assertTrue(done['ok'], done)
        self.assertEqual(self.account.held['', 'cv/assets/photo.png'], bytes(range(256)))
        self.assertEqual(self.account.rows, {'search': {'titles': ['SRE']}})
        self.assertEqual(len(self.account.puts), 2)
        self.assertTrue(move.move(source, target, begun=True, own=self.own)['ok'])
        self.assertEqual(len(self.account.puts), 2)

    def test_a_file_rewritten_while_it_is_compared_is_compared_as_it_stood_when_the_pause_began(self):
        still = self.root / 'still'
        still.mkdir()
        (still / 'cv.pdf').write_bytes((self.root / 'cv.pdf').read_bytes())
        own = move_own.Own(self.root, self.own.files, self.own.settings, str(still))
        own.copy(self.account)
        (self.root / 'cv.pdf').write_bytes(b'%PDF rewritten by the app')
        self.assertEqual(own.copy(self.account), 0)
        self.assertEqual(move_own.Own(self.root, self.own.files, self.own.settings).copy(self.account), 1, 'without that copy it differs')

    def test_a_changed_file_is_sent_again_and_one_gone_here_is_dropped(self):
        self.own.copy(self.account)
        self.account.held['app1', 'sent.pdf'] = b'of an application'
        (self.root / 'cv.pdf').write_bytes(b'%PDF two')
        self.assertEqual(move_own.Own(self.root, ['cv.pdf'], self.own.settings).copy(self.account), 2)
        self.assertEqual(self.account.held, {('', 'cv.pdf'): b'%PDF two', ('app1', 'sent.pdf'): b'of an application'})

    def test_a_file_gone_since_it_was_listed_does_not_keep_the_move_from_finishing(self):
        own = move_own.Own(self.root, [*self.own.files, 'waiting-answers.json'], self.own.settings)   # listed, then set aside by the app
        done = move.move(memory.open_store({}), joined(self.account), own=own)
        self.assertTrue(done['ok'], done)

    def test_a_file_missing_for_a_moment_is_sent_when_it_is_back_and_one_gone_for_good_is_dropped(self):
        own = move_own.Own(self.root, ['cv.pdf', 'later.json'], self.own.settings)
        own.copy(self.account)   # later.json is listed and not there yet
        (self.root / 'later.json').write_text('{}')
        self.assertEqual((own.copy(self.account), self.account.held[('', 'later.json')]), (1, b'{}'))
        (self.root / 'later.json').unlink()
        self.assertEqual((own.copy(self.account), ('', 'later.json') in self.account.held, own.copy(self.account)), (1, False, 0))

    def test_an_upload_cut_short_is_never_complete(self):
        put = self.account.put
        self.account.put = lambda app, name, body: put(app, name, body[:-1])
        done = move.move(memory.open_store({}), joined(self.account), own=self.own)
        self.assertEqual((done['ok'], done['why'], done['differs']), (False, 'differs', {'own': 2}))

    def test_a_file_from_the_profile_page_is_kept_once_with_the_cvs_other_versions(self):
        files = [('My/plan?.pdf', b'from notion', 'application/pdf'), ('again.pdf', (self.root / 'cv.pdf').read_bytes(), 'application/pdf')]
        for _round in range(2):
            self.own.add(files)
        self.assertEqual([name for name in self.own.files if 'from-notion' in name], ['cv/sources/from-notion/plan-.pdf'])
        self.assertEqual((self.root / 'cv/sources/from-notion/plan-.pdf').read_bytes(), b'from notion')

    def test_no_file_outside_the_folder_is_read(self):
        (self.root / 'cv/out').symlink_to('/etc')
        for name in ('../secret', '/etc/hosts', 'cv/out/hosts'):
            with self.assertRaises(ValueError):
                move_own.Own(self.root, [name]).copy(self.account)
        self.assertEqual(self.account.puts, [])

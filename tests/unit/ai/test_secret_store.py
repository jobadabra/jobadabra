import os
import shlex
import sys
import unittest
from unittest import mock

from src import secret_store
from src.ai import passwords
from src.sources import google


class FakeKeyring:
    def __init__(self):
        self.items = {}

    def get_password(self, service, user):
        return self.items.get((service, user))

    def set_password(self, service, user, value):
        self.items[(service, user)] = value

    def delete_password(self, service, user):
        self.items.pop((service, user))

    def get_credential(self, service, user):
        found = next(((who, value) for (name, who), value in self.items.items() if name == service and user in (None, who)), None)
        return mock.Mock(username=found[0], password=found[1]) if found else None


class FakeSecurity:
    """A fake macOS `security` tool (never the real one): items in a dict; `security -i` reads its commands from stdin, split as
    its own parser splits them (quotes and backslashes, shlex). `added` holds each add command's words; `calls` each command line."""

    def __init__(self, items=None, keeps=True):
        self.items, self.keeps, self.calls, self.added = ({} if items is None else items), keeps, [], []

    def __call__(self, args, input=None, **kwargs):
        self.calls.append(list(args))
        found = None
        for words in ([shlex.split(line) for line in input.splitlines()] if args[1:] == ['-i'] else [args[1:]]):
            service, account = words[words.index('-s') + 1], words[words.index('-a') + 1]
            if words[0] == 'find-generic-password':
                found = self.items.get((service, account))
            elif words[0] == 'add-generic-password':
                self.added.append(words)
                if self.keeps:
                    self.items[(service, account)] = words[words.index('-w') + 1]
            elif words[0] == 'delete-generic-password':
                self.items.pop((service, account), None)
        return mock.Mock(returncode=0 if found or args[1] != 'find-generic-password' else 44, stdout=(found or '') + '\n')


class RealStoreIsOffLimitsToTestsTest(unittest.TestCase):
    """24 Oct 2026: a test wrote jobadabra.google.scopes into the owner's real Keychain. An unmocked write or delete from a test now raises."""
    def test_an_unmocked_change_fails_loudly_and_reaches_nothing(self):
        for platform in ('darwin', 'win32'):
            with mock.patch.object(sys, 'platform', platform), mock.patch.dict('os.environ', {'JOBADABRA_E2E': '', 'JOBADABRA_TWIN': ''}), \
                    mock.patch.object(secret_store.subprocess, 'Popen', side_effect=AssertionError('reached the real tool')):
                for change in (lambda: secret_store.put('jobadabra.x.token', 'v'), lambda: secret_store.delete('jobadabra.x.token')):
                    with self.assertRaisesRegex(RuntimeError, 'real secret store'):
                        change()

    def test_an_unmocked_read_reads_nothing_and_reaches_nothing(self):
        """#3711 (10 Nov 2026): a test read the owner's real LinkedIn session item; reads were not refused, only changes."""
        for platform in ('darwin', 'win32'):
            with mock.patch.object(sys, 'platform', platform), mock.patch.dict('os.environ', {'JOBADABRA_E2E': '', 'JOBADABRA_TWIN': ''}), \
                    mock.patch.object(secret_store.subprocess, 'Popen', side_effect=AssertionError('reached the real tool')):
                self.assertIsNone(secret_store.get('jobadabra.linkedin-jobs.session', 'linkedin-jobs'))

    def test_the_guard_knows_a_test_is_running(self):
        self.assertTrue(secret_store.under_test())


class OldNameFallbackTest(unittest.TestCase):
    """Rename to Jobadabra (1 Nov 2026, owner: "small fallbacks"): an install made before it keeps its items under job-pilotto.*; they are still found, the
    new name wins, a write goes to the new name only, a delete removes both."""
    def fake_keychain(self, items):
        return FakeSecurity(items)

    def test_an_old_item_is_found_the_new_name_wins_and_a_delete_takes_both(self):
        items = {('job-pilotto.notion.token', 'job-pilotto'): 'old-secret', ('job-pilotto.google.scopes', 'igor'): 'old-scopes'}
        with mock.patch.object(sys, 'platform', 'darwin'), mock.patch.object(secret_store, 'under_test', return_value=False), \
                mock.patch.object(secret_store, '_reaches_real_store', return_value=False), mock.patch.object(secret_store.subprocess, 'run', self.fake_keychain(items)):
            self.assertEqual(secret_store.get('jobadabra.notion.token', 'jobadabra'), 'old-secret')
            self.assertEqual(secret_store.get('jobadabra.google.scopes', 'igor'), 'old-scopes')
            secret_store.put('jobadabra.notion.token', 'new-secret', 'jobadabra')
            self.assertEqual(secret_store.get('jobadabra.notion.token', 'jobadabra'), 'new-secret')
            self.assertEqual(items[('job-pilotto.notion.token', 'job-pilotto')], 'old-secret')   # never written or touched
            secret_store.delete('jobadabra.notion.token', 'jobadabra')
            self.assertIsNone(secret_store.get('jobadabra.notion.token', 'jobadabra'))
            self.assertNotIn(('job-pilotto.notion.token', 'job-pilotto'), items)

    def test_a_name_that_is_not_ours_has_no_older_name(self):
        self.assertIsNone(secret_store.legacy_name('other.service', 'igor'))


class SecretStoreTest(unittest.TestCase):
    def test_windows_uses_the_credential_manager_through_keyring(self):
        store = FakeKeyring()
        with mock.patch.object(sys, 'platform', 'win32'), mock.patch.object(secret_store, '_keyring', return_value=store):
            secret_store.put('jobadabra.google.refresh-token', 'r1', 'igor')
            self.assertEqual(secret_store.get('jobadabra.google.refresh-token', 'igor'), 'r1')
            secret_store.delete('jobadabra.google.refresh-token', 'igor')
            secret_store.delete('jobadabra.google.refresh-token', 'igor')  # already gone: no error
            self.assertIsNone(secret_store.get('jobadabra.google.refresh-token', 'igor'))

    def test_the_mac_keeps_its_keychain_items(self):
        fake = FakeSecurity({('jobadabra.x.password', 'jobadabra'): 'secret'})
        with mock.patch.object(sys, 'platform', 'darwin'), mock.patch.object(secret_store.subprocess, 'run', fake):
            self.assertEqual(secret_store.get('jobadabra.x.password', 'jobadabra'), 'secret')
            secret_store.put('jobadabra.x.password', 'pw', 'jobadabra', label='Jobadabra: x')
        self.assertEqual(fake.calls[0], ['security', 'find-generic-password', '-a', 'jobadabra', '-s', 'jobadabra.x.password', '-w'])
        self.assertEqual(fake.calls[1], ['security', '-i'])
        self.assertEqual(fake.added, [['add-generic-password', '-U', '-a', 'jobadabra', '-s', 'jobadabra.x.password', '-l', 'Jobadabra: x', '-w', 'pw']])
        self.assertEqual(fake.items[('jobadabra.x.password', 'jobadabra')], 'pw')

    def test_a_site_password_keeps_its_email_and_job_beside_it_never_in_the_password(self):
        fake = FakeSecurity()
        with mock.patch.object(sys, 'platform', 'darwin'), mock.patch.object(secret_store.subprocess, 'run', fake), \
                mock.patch.object(passwords, 'copy', lambda text: None), mock.patch('builtins.print'):
            passwords.main(['new', 'career2.successfactors.eu', '--email', 'ilie@example.com', '--job', 'https://jobs.migros.ch/x'])
        stored = [words for words in fake.added if 'jobadabra.career2.successfactors.eu.password' in words][0]
        self.assertEqual(stored[stored.index('-j') + 1], 'email=ilie@example.com job=https://jobs.migros.ch/x')
        self.assertEqual(passwords.note('', ''), None)

    def test_a_site_account_is_named_after_the_profile_so_profiles_never_share_one(self):
        with mock.patch.dict('os.environ', {'JOBADABRA_PROFILE_ID': 'profile-0123456789ab'}):
            self.assertEqual(passwords.service('a.example.com'), 'jobadabra.profile-0123456789ab.a.example.com.password')
        with mock.patch.dict('os.environ', {'JOBADABRA_PROFILE_ID': 'x; evil'}):   # not an id: the old name, which the app lists as unassigned
            self.assertEqual(passwords.service('a.example.com'), 'jobadabra.a.example.com.password')

    def test_new_with_no_copy_stores_and_leaves_the_clipboard_alone(self):
        store, copied = FakeKeyring(), []
        with mock.patch.object(sys, 'platform', 'win32'), mock.patch.object(secret_store, '_keyring', return_value=store), \
                mock.patch.object(passwords, 'copy', copied.append), mock.patch('builtins.print') as printed:
            self.assertEqual(passwords.main(['new', 'auth.jobs.ch', '--no-copy']), 0)
        own = store.items[('jobadabra.auth.jobs.ch.password', 'jobadabra')]
        self.assertNotIn(('jobadabra.sites.password', 'jobadabra'), store.items, 'a new account no longer makes or reuses the one job-site password')
        self.assertEqual(copied, [])
        self.assertNotIn(own, str(printed.call_args_list))
        self.assertEqual(passwords.note('a b@c', 'https://x'), 'job=https://x')   # a value with a space is left out

    def test_shared_with_no_copy_makes_the_password_on_a_host_with_no_clipboard_helper(self):
        """#3532 (AI persona run 42401302994): Settings -> Show failed the first time ("could not be made or read") and worked the second: the run stored the password, then
        its clipboard step raised on a host with no helper. Show asks for --no-copy; Copy (no flag) still needs the clipboard."""
        store = FakeKeyring()
        with mock.patch.object(sys, 'platform', 'linux'), mock.patch.object(secret_store, '_keyring', return_value=store), mock.patch('builtins.print'):
            with self.assertRaises(SystemExit, msg='positive control: without the flag this host cannot copy'):
                passwords.main(['shared'])
            store.items.clear()
            self.assertEqual(passwords.main(['shared', '--no-copy']), 0)
        self.assertIn(('jobadabra.sites.password', 'jobadabra'), store.items)

    def test_no_store_elsewhere_reads_nothing(self):
        with mock.patch.object(sys, 'platform', 'linux'):
            self.assertIsNone(secret_store.get('anything'))
            with self.assertRaises(SystemExit):
                secret_store.put('anything', 'x')

    def test_google_sign_in_is_stored_through_it(self):
        store = FakeKeyring()
        with mock.patch.object(sys, 'platform', 'win32'), mock.patch.object(secret_store, '_keyring', return_value=store), \
                mock.patch.dict('os.environ', {'USER': 'igor'}):
            google.store('id', 'secret', 'refresh', production=False, github=False)
            self.assertEqual(google.credentials(), ('id', 'secret', 'refresh'))
        self.assertIn(('jobadabra.google.auth-at', 'igor'), store.items)


class AppDoorTest(unittest.TestCase):
    """Owner, 14 Nov 2026: "Let's store them in Keychain/Credentials Manager (windows)": desktop/lib/keychain.js keeps the app's secrets (the LinkedIn sign-in) through this door on Windows."""
    def run_door(self, *argv, given=''):
        import io
        out = io.StringIO()
        return secret_store.main(list(argv), stdin=io.StringIO(given), stdout=out), out.getvalue()

    def test_the_secret_comes_on_stdin_and_goes_back_on_stdout(self):
        store = FakeKeyring()
        with mock.patch.object(sys, 'platform', 'win32'), mock.patch.object(secret_store, '_keyring', return_value=store):
            self.assertEqual(self.run_door('put', 'jobadabra.linkedin-jobs.session', '--account', 'linkedin-jobs', given='{"li_at": "x"}'), (0, ''))
            self.assertEqual(store.items, {('jobadabra.linkedin-jobs.session', 'linkedin-jobs'): '{"li_at": "x"}'})
            self.assertEqual(self.run_door('get', 'jobadabra.linkedin-jobs.session', '--account', 'linkedin-jobs'), (0, '{"li_at": "x"}'))
            self.assertEqual(self.run_door('get', 'jobadabra.linkedin-jobs.session'), (0, '{"li_at": "x"}'))   # no account: whichever holds it
            self.assertEqual(self.run_door('delete', 'jobadabra.linkedin-jobs.session', '--account', 'linkedin-jobs'), (0, ''))
            self.assertEqual(store.items, {})
            self.assertEqual(self.run_door('delete', 'jobadabra.linkedin-jobs.session', '--account', 'linkedin-jobs'), (1, ''))
            self.assertEqual(self.run_door('get', 'jobadabra.linkedin-jobs.session', '--account', 'linkedin-jobs'), (1, ''))
            self.assertEqual(self.run_door('put', 'jobadabra.linkedin-jobs.session', '--account', 'linkedin-jobs', given=''), (1, ''))
            self.assertEqual(store.items, {})

    def test_a_test_never_reaches_the_real_store_through_the_door(self):
        with mock.patch.object(sys, 'platform', 'win32'), mock.patch.dict('os.environ', {'JOBADABRA_E2E': '', 'JOBADABRA_TWIN': ''}):
            self.assertEqual(self.run_door('get', 'jobadabra.linkedin-jobs.session'), (1, ''))
            with self.assertRaisesRegex(RuntimeError, 'real secret store'):
                self.run_door('put', 'jobadabra.linkedin-jobs.session', '--account', 'linkedin-jobs', given='v')


class EndToEndIsolationTest(unittest.TestCase):
    """The end-to-end test app runs on the owner's own Mac: the Keychain there holds the owner's real Google sign-in and Telegram bot (2 Oct 2026: a test
    "Gmail check" read the owner's real mail). With JOBADABRA_E2E set the engine sees no Keychain at all."""

    def _keychain_answers(self):
        return mock.patch.object(secret_store.subprocess, 'run', return_value=mock.Mock(returncode=0, stdout='real-secret\n'))

    def test_the_keychain_is_not_read(self):
        with mock.patch.object(sys, 'platform', 'darwin'), self._keychain_answers() as asked, mock.patch.dict('os.environ', {'JOBADABRA_E2E': '1'}):
            self.assertIsNone(secret_store.get('jobadabra.google.refresh-token', 'igor'))
        asked.assert_not_called()

    def test_a_twin_reads_the_owners_google_sign_in_and_nothing_else_and_never_writes_it(self):
        """10 Oct 2026 (owner: "let the twin use the original app Gmail connection"): the twin's sign-up needs the confirmation mail. Only the three
        Google items are read through from the real store (read-only Gmail and Calendar); Telegram, the admin key and every write stay cut off."""
        import tempfile
        google_items = ('jobadabra.google.client-id', 'jobadabra.google.client-secret', 'jobadabra.google.refresh-token')
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 'isolated-secrets.json')
            with mock.patch.object(sys, 'platform', 'darwin'), self._keychain_answers() as asked, \
                    mock.patch.dict('os.environ', {'JOBADABRA_TWIN': '1', 'JOBADABRA_ISOLATED_SECRETS': path}):
                for service in google_items:
                    self.assertEqual(secret_store.get(service, 'igor'), 'real-secret', service)
                asked.reset_mock()
                for service in ('jobadabra.telegram.bot-token', 'jobadabra.anthropic.admin_key', 'jobadabra.google.auth-at'):
                    self.assertIsNone(secret_store.get(service, 'igor'), service)
                asked.assert_not_called()
                secret_store.put('jobadabra.google.refresh-token', 'twin-made', 'igor')   # a write stays in the twin's own file, and wins over the real one
                self.assertEqual(secret_store.get('jobadabra.google.refresh-token', 'igor'), 'twin-made')
                writes = [call for call in asked.call_args_list if '-i' in call.args[0] or 'add-generic-password' in call.args[0]]
                self.assertEqual(writes, [])
        with mock.patch.object(sys, 'platform', 'darwin'), self._keychain_answers() as asked, mock.patch.dict('os.environ', {'JOBADABRA_TWIN': '1', 'JOBADABRA_E2E': '1'}):
            self.assertIsNone(secret_store.get('jobadabra.google.refresh-token', 'igor'))   # a test run is never a twin: it reads nothing
        asked.assert_not_called()

    def test_without_the_flag_the_keychain_is_read_as_before(self):
        with mock.patch.object(sys, 'platform', 'darwin'), self._keychain_answers(), mock.patch.dict('os.environ'):
            os.environ.pop('JOBADABRA_E2E', None)
            self.assertEqual(secret_store.get('jobadabra.google.refresh-token', 'igor'), 'real-secret')

    def test_google_is_not_connected_and_telegram_has_no_token(self):
        from src import telegram
        env = {'JOBADABRA_E2E': '1'}
        with mock.patch.object(sys, 'platform', 'darwin'), self._keychain_answers(), mock.patch.dict('os.environ', env), \
                mock.patch('src.sources.google.os.getenv', side_effect=lambda name, default=None: {'JOBADABRA_E2E': '1'}.get(name, default)):
            self.assertIsNone(google.credentials())
        with mock.patch.object(sys, 'platform', 'darwin'), mock.patch.object(secret_store.subprocess, 'run',
                return_value=mock.Mock(stdout='123456:real-bot-token\n')) as asked, mock.patch.dict('os.environ', env):
            self.assertIsNone(telegram.keychain_token())
        asked.assert_not_called()

    def test_telegram_keychain_token_does_not_need_os_uname_which_windows_lacks(self):
        from src import telegram
        with mock.patch.object(sys, 'platform', 'win32'), mock.patch.object(telegram.os, 'uname', side_effect=AttributeError("module 'os' has no attribute 'uname'"), create=True), \
                mock.patch.object(secret_store.subprocess, 'run') as asked, mock.patch.dict('os.environ'):
            os.environ.pop('JOBADABRA_E2E', None)
            self.assertIsNone(telegram.keychain_token())
        asked.assert_not_called()

    def test_the_admin_key_and_the_notion_fallback_do_not_read_the_keychain_either(self):
        from src.ai import apply_run, budget
        env = {'JOBADABRA_E2E': '1'}
        with mock.patch.object(sys, 'platform', 'darwin'), mock.patch.dict('os.environ', env), mock.patch.object(secret_store.subprocess, 'run') as asked:   # both now read through the store
            os.environ.pop('ANTHROPIC_ADMIN_KEY', None)
            self.assertIsNone(budget.admin_key())
            self.assertEqual(apply_run._keychain_token(), '')
        asked.assert_not_called()

    def test_writes_never_reach_the_keychain_and_go_to_the_runs_own_file(self):
        """8 Oct 2026: reads were isolated but put() was not, so `passwords new` on an account page made a "new" job-site password and
        overwrote the owner's real jobadabra.sites.password (-U). A test run and a twin write to their own file only."""
        import tempfile
        for flag in ('JOBADABRA_E2E', 'JOBADABRA_TWIN'):
            with self.subTest(flag=flag), tempfile.TemporaryDirectory() as folder:
                path = os.path.join(folder, 'isolated-secrets.json')
                with mock.patch.object(sys, 'platform', 'darwin'), self._keychain_answers() as asked, \
                        mock.patch.dict('os.environ', {flag: '1', 'JOBADABRA_ISOLATED_SECRETS': path}), \
                        mock.patch.object(passwords, 'copy'), mock.patch('sys.stdout'):
                    self.assertEqual(passwords.main(['new', 'e2e.wd3.myworkdayjobs.com', '--email', 'e2e@example.com']), 0)
                    own = secret_store.get('jobadabra.e2e.wd3.myworkdayjobs.com.password', 'jobadabra')
                    self.assertTrue(own)   # made in the run's file and read back from it
                    self.assertIsNone(secret_store.get(passwords.SHARED, passwords.ACCOUNT), 'no shared job-site password is made for a new account')
                    secret_store.delete('jobadabra.e2e.wd3.myworkdayjobs.com.password', 'jobadabra')
                    self.assertIsNone(secret_store.get('jobadabra.e2e.wd3.myworkdayjobs.com.password', 'jobadabra'))
                asked.assert_not_called()   # no `security` call at all: neither the read, the write nor the delete
                self.assertTrue(os.path.exists(path), 'the run\'s own file was written')

    def test_an_isolated_run_without_its_own_file_keeps_nothing(self):
        with mock.patch.object(sys, 'platform', 'darwin'), self._keychain_answers() as asked, mock.patch.dict('os.environ', {'JOBADABRA_E2E': '1'}):
            os.environ.pop('JOBADABRA_ISOLATED_SECRETS', None)
            secret_store.put('jobadabra.sites.password', 'Made-In-A-Test-42', 'jobadabra')
            self.assertIsNone(secret_store.get('jobadabra.sites.password', 'jobadabra'))
        asked.assert_not_called()

    def test_a_users_app_still_writes_the_keychain(self):
        fake = FakeSecurity()
        with mock.patch.object(sys, 'platform', 'darwin'), mock.patch.object(secret_store.subprocess, 'run', fake), mock.patch.dict('os.environ'):
            for name in ('JOBADABRA_E2E', 'JOBADABRA_TWIN', 'JOBADABRA_ISOLATED_SECRETS'):
                os.environ.pop(name, None)
            secret_store.put('jobadabra.example.com.password', 'p', 'jobadabra')
        self.assertEqual(fake.added[0][:2], ['add-generic-password', '-U'])


class PasswordsTest(unittest.TestCase):
    def test_generated_passwords_have_every_class_or_none_of_the_refused_symbols(self):
        for _ in range(50):
            password = passwords.generate()
            self.assertEqual(len(password), 16)
            self.assertTrue(any(c.islower() for c in password) and any(c.isupper() for c in password))
            self.assertTrue(any(c.isdigit() for c in password) and any(not c.isalnum() for c in password))
            self.assertTrue(passwords.generate(12, '').isalnum())

    def test_every_new_account_gets_its_own_password_and_existing_ones_are_left_alone(self):
        """10 Oct 2026 (owner): a different generated password per site for NEW accounts; accounts made before keep theirs (one leaked site must not open the others)."""
        store = FakeKeyring()
        store.items[('jobadabra.sites.password', 'jobadabra')] = 'Maple-Rocket-42'
        store.items[('jobadabra.old.example.com.password', 'jobadabra')] = 'Maple-Rocket-42'
        with mock.patch.object(sys, 'platform', 'win32'), mock.patch.object(secret_store, '_keyring', return_value=store), \
                mock.patch.object(passwords, 'copy', lambda text: None), mock.patch('builtins.print'):
            for host in ('a.example.com', 'b.example.com'):
                self.assertEqual(passwords.main(['new', host, '--no-copy']), 0)
            self.assertEqual(passwords.main(['new', 'c.example.com', '--no-copy', '--no-symbols', '--length', '12']), 0)
        made = [store.items[(f'jobadabra.{host}.password', 'jobadabra')] for host in ('a.example.com', 'b.example.com', 'c.example.com')]
        self.assertEqual(len(set(made)), 3, 'a different password each')
        self.assertNotIn('Maple-Rocket-42', made)
        self.assertEqual(len(made[0]), 16)
        self.assertTrue(made[2].isalnum() and len(made[2]) == 12, 'a site\'s rule (no symbols, shorter) is still followed')
        self.assertEqual(store.items[('jobadabra.old.example.com.password', 'jobadabra')], 'Maple-Rocket-42', 'an existing account keeps its password')

    def test_new_stores_and_copies_without_printing_the_password(self):
        store, copied = FakeKeyring(), []
        with mock.patch.object(sys, 'platform', 'win32'), mock.patch.object(secret_store, '_keyring', return_value=store), \
                mock.patch.object(passwords, 'copy', copied.append), mock.patch('builtins.print') as printed:
            self.assertEqual(passwords.main(['have', 'careers.example.com']), 1)
            self.assertEqual(passwords.main(['new', 'careers.example.com']), 0)
            self.assertEqual(passwords.main(['have', 'careers.example.com']), 0)
            self.assertEqual(passwords.main(['copy', 'careers.example.com']), 0)
            self.assertEqual(passwords.main(['clear']), 0)
        stored = store.items[('jobadabra.careers.example.com.password', 'jobadabra')]
        self.assertEqual(copied, [stored, stored, ''])
        self.assertNotIn(stored, str(printed.call_args_list))

    def test_the_old_job_site_password_is_still_made_on_request_but_a_new_site_never_gets_it(self):
        store, copied = FakeKeyring(), []
        with mock.patch.object(sys, 'platform', 'win32'), mock.patch.object(secret_store, '_keyring', return_value=store), \
                mock.patch.object(passwords, 'copy', copied.append), mock.patch('builtins.print') as printed:
            self.assertEqual(passwords.main(['shared']), 0)   # Settings' "Show" for the accounts made before 10 Oct 2026
            self.assertEqual(passwords.main(['new', 'careers.a.com']), 0)
            self.assertEqual(passwords.main(['new', 'auth.b.ch']), 0)
        shared = store.items[('jobadabra.sites.password', 'jobadabra')]
        self.assertRegex(shared, r'^[A-Z][a-x]{2,5}-[A-Z][a-x]{2,5}-[1-9][0-9]$')   # Maple-Rocket-42: no y/z (QWERTZ)
        self.assertEqual([w for w in __import__('src.ai.passwords', fromlist=['WORDS']).WORDS if set(w) & set('yz')], [], 'no y/z in any word (8 Oct 2026: "Hazel" failed one run in ~60)')
        own = [store.items[('jobadabra.careers.a.com.password', 'jobadabra')], store.items[('jobadabra.auth.b.ch.password', 'jobadabra')]]
        self.assertNotIn(shared, own)
        self.assertNotEqual(own[0], own[1])
        self.assertEqual(copied, [shared, own[0], own[1]])
        self.assertNotIn(shared, str(printed.call_args_list))   # the app's run log keeps what is printed

    def test_memorable_passwords_fit_common_sign_up_rules(self):
        for _ in range(500):
            password = passwords.memorable()
            self.assertLessEqual(len(password), 16)
            self.assertGreaterEqual(len(password.replace('-', '')), 12)   # 12-18, no symbols (Migros)
            self.assertTrue(any(c.isupper() for c in password) and any(c.islower() for c in password))
            self.assertTrue(any(c.isdigit() for c in password) and '-' in password)


if __name__ == '__main__':
    unittest.main()

"""Guard: privacy — the real macOS `security -i` parser reads what src/secret_store.py sends it: without it a quoting mistake saves a cut
or wrong secret on every Mac, which the fake `security` cannot see. Runs ONLY on CI's macOS runner (owner, 8 Dec 2026: "Yes, CI runner
only (Recommended)"), in a throwaway keychain file in the runner's temp folder; it refuses to run anywhere else, never the owner's Mac or
a login keychain. tests-python.yml's keychain-mac job runs it."""
import os
import subprocess
import sys
import unittest
import uuid
from unittest import mock

from src import secret_store

ON_CI_MAC = (sys.platform == 'darwin' and os.getenv('GITHUB_ACTIONS') == 'true' and os.getenv('CI') == 'true'
             and os.getenv('JOBADABRA_THROWAWAY_KEYCHAIN') == '1' and bool(os.getenv('RUNNER_TEMP')))
SECRET = 'ya29.' + 'a0Ad52N3' * 40 + ' "quoted" back\\slash $HOME `cmd` it\'s'


def security(*args):
    return subprocess.run(['security', *args], capture_output=True, text=True, check=True).stdout


@unittest.skipUnless(ON_CI_MAC, "CI's macOS runner only (JOBADABRA_THROWAWAY_KEYCHAIN=1): never the owner's Mac")
class RealSecurityKeepsTheSecretWholeTest(unittest.TestCase):
    def setUp(self):
        self.path = os.path.join(os.environ['RUNNER_TEMP'], f'jobadabra-throwaway-{uuid.uuid4().hex}.keychain-db')
        self.default = security('default-keychain', '-d', 'user').strip().strip('"')
        self.search = [line.strip().strip('"') for line in security('list-keychains', '-d', 'user').splitlines() if line.strip()]
        security('create-keychain', '-p', 'throwaway', self.path)
        self.addCleanup(security, 'delete-keychain', self.path)
        security('unlock-keychain', '-p', 'throwaway', self.path)
        security('list-keychains', '-d', 'user', '-s', self.path)
        self.addCleanup(security, 'list-keychains', '-d', 'user', '-s', *self.search)
        security('default-keychain', '-d', 'user', '-s', self.path)
        if self.default:
            self.addCleanup(security, 'default-keychain', '-d', 'user', '-s', self.default)

    def test_a_long_secret_with_every_quote_round_trips_and_lands_in_the_throwaway_keychain(self):
        seen = []
        real = subprocess.run

        def spy(args, **kwargs):
            seen.append(list(args))
            return real(args, **kwargs)
        with mock.patch.object(secret_store, '_reaches_real_store', return_value=False), mock.patch.object(secret_store.subprocess, 'run', spy):
            secret_store.put('jobadabra.ci.throwaway', SECRET, 'ci', label='Jobadabra: "ci"', comment='email=a@example.com job=x?a="1"')
            self.assertEqual(secret_store.get('jobadabra.ci.throwaway', 'ci'), SECRET)
            secret_store.put('jobadabra.ci.throwaway', 'second', 'ci')   # -U: an update replaces it
            self.assertEqual(secret_store.get('jobadabra.ci.throwaway', 'ci'), 'second')
        self.assertFalse([argv for argv in seen if any('a0Ad52N3' in word for word in argv)])
        security('find-generic-password', '-a', 'ci', '-s', 'jobadabra.ci.throwaway', self.path)   # in the throwaway file, nowhere else


if __name__ == '__main__':
    unittest.main()

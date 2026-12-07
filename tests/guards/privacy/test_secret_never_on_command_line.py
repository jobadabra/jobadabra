"""Guard: privacy — a secret saved on a Mac never reaches a command line: without it `security add-generic-password -w <secret>` comes
back, and `ps` shows the secret (an app password, a Google token, a site password) to every process on the computer (owner,
8 Dec 2026: "Separate small PR now (Recommended)"). A fake `security`, never the real one; the real tool's parser is proven once on
CI's macOS runner (test_secret_store_real_keychain.py)."""
import shlex
import sys
import unittest
from unittest import mock

from src import secret_store

LONG = 'ya29.' + 'a0Ad52N3' * 40 + ' "quoted" back\\slash $HOME `cmd` it\'s'   # longer than getpass(3)'s 128 characters, every quoting hazard


class Spy:
    """A fake `security` that keeps items and records every command line it was started with."""

    def __init__(self, keeps=True):
        self.items, self.argv, self.keeps = {}, [], keeps

    def __call__(self, args, input=None, **kwargs):
        self.argv.append(list(args))
        found = None
        for words in ([shlex.split(line) for line in input.splitlines()] if args[1:] == ['-i'] else [args[1:]]):
            key = (words[words.index('-s') + 1], words[words.index('-a') + 1])
            if words[0] == 'add-generic-password' and self.keeps:
                self.items[key] = words[words.index('-w') + 1]
            elif words[0] == 'find-generic-password':
                found = self.items.get(key)
        return mock.Mock(returncode=0 if found or args[1] != 'find-generic-password' else 44, stdout=(found or '') + '\n')


class SecretNeverOnCommandLineTest(unittest.TestCase):
    def save(self, spy, value, **extra):
        with mock.patch.object(sys, 'platform', 'darwin'), mock.patch.object(secret_store.subprocess, 'run', spy):
            secret_store.put('jobadabra.example.token', value, 'jobadabra', **extra)

    def test_the_secret_goes_on_stdin_whole_and_never_in_argv(self):
        spy = Spy()
        self.save(spy, LONG, label='Jobadabra: "x"', comment='email=a@example.com job=https://x.example/?a=1&b="2"')
        self.assertEqual(spy.items[('jobadabra.example.token', 'jobadabra')], LONG)
        self.assertFalse([argv for argv in spy.argv if any(LONG in word or 'a0Ad52N3' in word for word in argv)], spy.argv)

    def test_a_save_the_keychain_did_not_keep_fails_without_naming_the_secret(self):
        with self.assertRaises(RuntimeError) as failed:
            self.save(Spy(keeps=False), LONG)
        self.assertNotIn('a0Ad52N3', str(failed.exception))

    def test_a_line_break_is_refused_before_anything_runs(self):
        spy = Spy()
        with self.assertRaises(ValueError):
            self.save(spy, 'one\nadd-generic-password -a x -s y -w z')
        self.assertEqual(spy.argv, [])


if __name__ == '__main__':
    unittest.main()

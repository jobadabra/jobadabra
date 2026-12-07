"""This computer's own secret store: the macOS Keychain (the `security` tool) or, on Windows, the
Credential Manager (through `keyring`, bundled with the Windows app). Elsewhere (CI, Linux) there is none:
reads return None and writes raise, so callers fall back to the environment.

A test run (JOBADABRA_E2E) or a live-test twin (JOBADABRA_TWIN) never reads or writes the real store: what it saves goes to the
run's own file (JOBADABRA_ISOLATED_SECRETS, set by the app: desktop/lib/keychain.js), and reads see only that file. 8 Oct 2026: reads
were isolated but writes were not, so a local e2e run made a "new" job-site password and overwrote the owner's real one."""
import getpass
import json
import os
import subprocess
import sys

_REAL_RUN = subprocess.run   # a test that replaces these has a fake store; only the genuine ones can reach the owner's Keychain


def under_test():
    """True while a test suite runs this code (unittest, pytest, or the flag a harness sets)."""
    argv0 = (sys.argv[0] if sys.argv else '').replace(os.sep, '/')   # unittest's own runner renames it "python3.x -m unittest"
    return bool(os.getenv('JOBADABRA_UNDER_TEST') or os.getenv('PYTEST_CURRENT_TEST')
                or ' -m unittest' in argv0 or argv0.endswith('unittest/__main__.py'))


def _reaches_real_store():
    """True when a write here would reach a real Keychain / Credential Manager (not a faked tool, and not a platform with no store)."""
    return subprocess.run is _REAL_RUN if sys.platform == 'darwin' else sys.platform == 'win32' and _keyring is _REAL_KEYRING


def _refuse_real_write(real):
    """24 Oct 2026: a test's refused-scope check wrote jobadabra.google.scopes into the owner's real Keychain. A test never writes or
    deletes in the real store: it patches secret_store.put/delete, replaces subprocess.run / _keyring, or runs isolated (JOBADABRA_E2E)."""
    if real and under_test():
        raise RuntimeError('A test tried to change the real secret store (Keychain / Credential Manager). Patch secret_store.put/delete or run isolated.')


def account():
    """The account name secrets are stored under: the login name, as the Keychain items always had."""
    return os.getenv('USER') or getpass.getuser()


def _keyring():
    if sys.platform != 'win32':
        return None
    try:
        import keyring
    except ImportError:
        return None
    return keyring


_REAL_KEYRING = _keyring


def isolated():
    """True in the end-to-end journey (the app sets JOBADABRA_E2E) and in a live-test twin (JOBADABRA_TWIN, desktop/lib/twin.js): both run on
    the owner's own Mac, whose store holds their real Google sign-in and Telegram bot, so they see none."""
    return bool(os.getenv('JOBADABRA_E2E') or os.getenv('JOBADABRA_TWIN'))


def _isolated_items():
    path = os.getenv('JOBADABRA_ISOLATED_SECRETS')
    if not path:
        return path, {}
    try:
        with open(path, encoding='utf-8') as handle:
            return path, json.load(handle) or {}
    except (OSError, ValueError):
        return path, {}


def _isolated_save(path, items):
    if not path:
        return  # an isolated run without its own file keeps nothing, and never the real store
    os.makedirs(os.path.dirname(path) or '.', exist_ok=True)
    # Private to this user (13 Oct 2026: the file holds job-site passwords and was written 0644, readable by every account on the computer).
    with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w', encoding='utf-8') as handle:
        json.dump(items, handle)
    os.chmod(path, 0o600)  # a file made earlier keeps its old mode otherwise


# What a live-test twin may READ from the owner's real store (owner, 10 Oct 2026: "let the twin use the original app Gmail connection"): the Google
# sign-in (read-only Gmail and Calendar), so the sign-up's confirmation mail can be found. Nothing else, and never a write (put/delete stay in the twin's file).
# Narrower than the app's list (desktop/lib/keychain.js twinMayRead: also the job-site passwords, the Ready owner secret and the LinkedIn sign-in), on purpose: the engine reads
# none of those in a twin run; the app reads them itself (Gitar on #4246). An engine reader of one adds it here.
TWIN_MAY_READ = ('jobadabra.google.client-id', 'jobadabra.google.client-secret', 'jobadabra.google.refresh-token')


def _twin_may_read(service):
    return bool(os.getenv('JOBADABRA_TWIN')) and not os.getenv('JOBADABRA_E2E') and service in TWIN_MAY_READ


LEGACY_PREFIX = 'job-pilotto.'   # Why (rename to Jobadabra, 1 Nov 2026, owner "small fallbacks"): items an install made before the rename sit under this prefix and account
LEGACY_ACCOUNT = 'job-pilotto'


def legacy_name(service, user):
    """The (service, account) an install made before the rename stored this item under, or None when there is no older name. Removed 2 stable releases after the rename."""
    if not str(service).startswith('jobadabra.'):
        return None
    return LEGACY_PREFIX + str(service)[len('jobadabra.'):], (LEGACY_ACCOUNT if user == 'jobadabra' else user)


def get(service, user=None):
    """The item under its Jobadabra name; else under the name it had before the rename (read-only: the old item is left as it is)."""
    value = _get_one(service, user)
    older = legacy_name(service, account() if user is None else user)
    return value if value or not older else _get_one(older[0], older[1], allowed_as=service)


def _get_one(service, user=None, allowed_as=None):
    if isolated():
        own = (_isolated_items()[1].get(service) or {}).get('value') or None
        if own or not _twin_may_read(allowed_as or service):   # a twin may read the owner's old-name Google items as it reads the new-name ones
            return own
    if (under_test() or os.getenv('NODE_TEST_CONTEXT')) and _reaches_real_store():   # NODE_TEST_CONTEXT: an engine a desktop `node --test` file started
        # Why (#3711, 10 Nov 2026): a desktop unit test read the owner's real LinkedIn session item; only writes were refused (24 Oct). A test reads nothing real either.
        return None
    user = account() if user is None else user
    if sys.platform == 'darwin':
        result = subprocess.run(['security', 'find-generic-password', '-a', user, '-s', service, '-w'],
                                capture_output=True, text=True)
        return (result.stdout.strip() or None) if result.returncode == 0 else None
    store = _keyring()
    return (store.get_password(service, user) or None) if store else None


def put(service, value, user=None, label=None, comment=None):
    """comment: what the item is for, kept beside it (Keychain only; never a secret)."""
    user = account() if user is None else user
    if isolated():
        from datetime import datetime, timezone
        path, items = _isolated_items()
        items[service] = {'value': value, 'account': user, 'comment': comment or '', 'created': datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}
        _isolated_save(path, items)
        return
    _refuse_real_write(_reaches_real_store())
    if sys.platform == 'darwin':
        # Why (owner, 8 Dec 2026: "Separate small PR now (Recommended)", "Yes, CI runner only (Recommended)"): `-w <value>` put the secret
        # on the command line, which `ps` shows to every process on the computer. The command now goes on stdin to `security -i`; a bare
        # `-w` would prompt through getpass(3), which reads /dev/tty and keeps only 128 characters (a Google token is longer).
        words = ['add-generic-password', '-U', '-a', user, '-s', service, *(['-l', label] if label else []),
                 *(['-j', comment] if comment else []), '-w', value]
        subprocess.run(['security', '-i'], input=' '.join(map(_quoted, words)) + '\n', capture_output=True, text=True, check=True)
        if _get_one(service, user) != value.strip():   # `security -i` answers 0 even when a command fails: read it back
            raise RuntimeError(f'The Keychain did not keep {service}; nothing was saved.')
        return
    store = _keyring()
    if not store:
        raise SystemExit('No secret store on this computer (macOS Keychain or Windows Credential Manager).')
    store.set_password(service, user, value)


def _quoted(word):
    """One word of a `security -i` command line, in double quotes (its parser reads \\ and \" inside them); a line break would end the command."""
    if any(stop in word for stop in '\n\r\0'):
        raise ValueError('A Keychain item cannot hold a line break.')
    return '"' + word.replace('\\', '\\\\').replace('"', '\\"') + '"'


def delete(service, user=None):
    user = account() if user is None else user
    if isolated():
        path, items = _isolated_items()
        if items.pop(service, None) is not None:
            _isolated_save(path, items)
        return
    _refuse_real_write(_reaches_real_store())
    older = legacy_name(service, user)
    for name, who in ((service, user), *([older] if older else [])):   # both names: a deleted credential must not come back from the old item
        if sys.platform == 'darwin':
            subprocess.run(['security', 'delete-generic-password', '-a', who, '-s', name], capture_output=True)
            continue
        store = _keyring()
        if store:
            try:
                store.delete_password(name, who)
            except Exception:  # keyring.errors.PasswordDeleteError: nothing stored
                pass


def get_any(service):
    """The item under `service` whatever account holds it, as `security` without -a finds one on the Mac (desktop/lib/keychain.js reads some items so).
    Windows: keyring's get_credential with no user; elsewhere, or isolated, or a test with the real store: get() under this login's account."""
    store = _keyring()
    if not store or isolated() or ((under_test() or os.getenv('NODE_TEST_CONTEXT')) and _reaches_real_store()):
        return get(service)
    found = store.get_credential(service, None)
    return (found.password or None) if found else get(service)


def main(argv=None, stdin=None, stdout=None):
    """The desktop app's door to this computer's store on Windows (desktop/lib/keychain.js: Electron has no Credential Manager binding).
    `get <service> [--account A]` writes the secret to stdout; `put <service> [--account A]` takes it from stdin, never the command line, which other programs
    can read; `delete <service> [--account A]`. -> 0 done, 1 nothing found or nothing to keep. A store that refuses the write raises (a non-zero exit)."""
    import argparse
    parser = argparse.ArgumentParser(prog='python -m src.secret_store')
    parser.add_argument('verb', choices=('get', 'put', 'delete'))
    parser.add_argument('service')
    parser.add_argument('--account')
    args = parser.parse_args(argv)
    stdin, stdout = stdin or sys.stdin, stdout or sys.stdout
    if args.verb == 'put':
        value = stdin.read()
        if not value:
            return 1
        put(args.service, value, args.account)
        return 0
    found = get_any(args.service) if args.verb == 'get' and not args.account else get(args.service, args.account)   # a delete takes only the account it names
    if args.verb == 'get':
        if not found:
            return 1
        stdout.write(found)
        return 0
    delete(args.service, args.account)
    return 0 if found else 1


if __name__ == '__main__':
    sys.exit(main())

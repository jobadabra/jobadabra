"""`python -m src.stores call <entity> <method> '<json kwargs>'`: one store method, JSON out on stdout.

How the desktop reaches the active store without a second copy of any adapter (desktop/lib/store/*): the store is
the one `open_stores()` picks from the environment (JOBADABRA_STORE). Only data methods: the move (`put`) and
writing raw bytes are refused; `applications attach` takes a `path` instead (attach_file: a file inside the app's own folder). `applications files` reads a job's files as base64 ({name, content_type, size,
data}); a file over FILE_CAP (or past TOTAL_CAP for the job) comes with data null and too_large true, so a screen can
say it is there. Exit 2 on a refused or unknown call, 1 when the method raised (its error as {"error": ...}).
Guarded by tests/unit/stores/test_store_cli.py.
"""
import base64
import contextlib
import json
import os
import stat
import sys
from pathlib import Path

from . import base, job_page, open_stores, sqlite_id

ENTITIES = ('applications', 'events', 'matches', 'interviews', 'insights', 'employers', 'agent_runs', 'cron_runs',
            'texts')
REFUSED = {'put', 'attach'}
FILE_CAP = 8 * 1024 * 1024     # one file, before base64
TOTAL_CAP = 24 * 1024 * 1024   # one job's files together


def encoded_files(files):
    """[(name, bytes, content_type)] → JSON-able dicts, the bytes as base64 while they fit the caps."""
    found, total = [], 0
    for name, data, content_type in files:
        size = len(data)
        fits = size <= FILE_CAP and total + size <= TOTAL_CAP
        total += size if fits else 0
        found.append({'name': name, 'content_type': content_type or 'application/octet-stream', 'size': size,
                      'data': base64.b64encode(data).decode('ascii') if fits else None, 'too_large': not fits})
    return found


def attach_file(stores, kwargs, env=None):
    """`applications attach` {app_id, name, content_type, path}: the bytes are read from `path`, which must be a file inside the app's
    folder (the parent of JOBADABRA_DATA_DIR, where the app keeps its tailored CVs), at most FILE_CAP. The desktop's way to keep a
    file it made (lib/store/files.js attachToJob); no other path and no raw bytes."""
    env = os.environ if env is None else env
    data_dir = env.get('JOBADABRA_DATA_DIR')
    if not data_dir:
        raise PermissionError('attach needs the app folder (JOBADABRA_DATA_DIR)')
    # Both resolved first (os.path.realpath: symlinks and ../ followed), then the file must still be inside the folder and a regular file.
    root = Path(os.path.realpath(data_dir)).parent
    path = Path(os.path.realpath(str(kwargs.get('path') or '')))
    if root not in path.parents or not stat.S_ISREG(os.stat(path).st_mode if path.exists() else 0):
        raise PermissionError('attach reads only a file inside the app folder')
    if path.stat().st_size > FILE_CAP:
        raise PermissionError(f'file too large to attach ({path.stat().st_size} bytes)')
    return stores.applications.attach(str(kwargs['app_id']), str(kwargs.get('name') or path.name), path.read_bytes(),
                                      str(kwargs.get('content_type') or 'application/octet-stream'))


def only(rows, fields):
    """`rows` with only `fields` (None: as they are). Why (3 Jan 2027): posting_text alone was 25 MB of the 30 MB of match rows that the app read and threw away."""
    return rows if fields is None else [{name: row[name] for name in fields if name in row} for row in rows]


def server_copy(stores, fields=None):
    """`fields`: of each record only these, beside its id, url and url_key (None: all of it).
    {'applications': [...], 'matches': [...]}: every record with its `url_key` (base.url_key, the one normalised link), for the copy on our servers
    (desktop/lib/store-push.js picks what leaves). Raises when a table cannot be read, so it is never taken for empty."""
    wanted = None if fields is None else ['id', 'url', 'url_key', *fields]
    read = {name: only([{**row, 'url_key': base.url_key(row.get('url'))} for row in getattr(stores, name).list()], wanted)
            for name in ('applications', 'matches')}
    # Which store this was read from (its kind, and the database ids where it has them): the upload never deletes there what another store simply does not hold.
    local = [sqlite_id.database_id(stores.applications.db)] if stores.name == 'sqlite' else []
    read['store'] = ':'.join([stores.name, *local, *(str(getattr(getattr(stores, name), 'database_id', '') or '') for name in read if not local)])
    return read


def in_app_folder(path, env=None):
    """`path` resolved (symlinks and ../ followed) when it is inside the app's folder (the parent of JOBADABRA_DATA_DIR), else PermissionError."""
    env = os.environ if env is None else env
    if not env.get('JOBADABRA_DATA_DIR'):
        raise PermissionError('needs the app folder (JOBADABRA_DATA_DIR)')
    found = Path(os.path.realpath(str(path or '')))
    if Path(os.path.realpath(env['JOBADABRA_DATA_DIR'])).parent not in found.parents:
        raise PermissionError('only a file inside the app folder')
    return found


def account_files(stores, method, kwargs):
    """The account's files (account_call). A path outside the app's folder, or a call not listed here, raises PermissionError."""
    if method == 'put' and set(kwargs) - {'base'} in ({'name', 'path'}, {'name', 'path', 'from', 'size'}):
        with in_app_folder(kwargs['path']).open('rb') as handle:   # one piece of a large file: `size` bytes from `from`
            handle.seek(int(kwargs.get('from', 0)))
            body = handle.read(int(kwargs.get('size', -1)))
        return stores.files.put('', kwargs['name'], body, **({'base': int(kwargs['base'])} if 'base' in kwargs else {}))
    if method == 'get' and set(kwargs) == {'name', 'path'}:
        data = stores.files.get('', kwargs['name'])
        if data is None:
            return False
        path = in_app_folder(kwargs['path'])
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return True
    if method == 'list' and not kwargs:
        return stores.files.list()
    if method == 'held' and not kwargs:
        return stores.files.held()
    if method == 'gone' and set(kwargs) == {'names'}:
        return stores.files.gone(kwargs['names'])
    if method == 'delete' and set(kwargs) - {'base'} == {'name'}:
        return stores.files.delete('', kwargs['name'], **({'base': int(kwargs['base'])} if 'base' in kwargs else {}))
    raise PermissionError(f'not callable: files.{method}')


def account_call(stores, entity, method, kwargs):
    """The account store's own entities (src/stores/server_files.py). Bytes never cross the bridge: a file is read from and written to a path in the app's folder."""
    if entity == 'files':
        return account_files(stores, method, kwargs)
    if (entity, method) == ('settings', 'get') and set(kwargs) == {'id'}:
        return stores.settings.get(kwargs['id'])
    if (entity, method) == ('settings', 'set') and set(kwargs) == {'id', 'data'}:
        return stores.settings.set(kwargs['id'], kwargs['data'])
    if (entity, method) == ('sync', 'refresh') and not kwargs:
        return stores.sync.refresh()
    if (entity, method) == ('sync', 'pull') and not kwargs:
        return stores.sync.pull()
    if (entity, method) == ('sync', 'store') and not kwargs:
        return stores.sync.known_store()
    if (entity, method) == ('sync', 'state') and not kwargs:
        return stores.sync.state()
    if entity == 'sync' and method == 'refused' and not kwargs:
        return stores.sync.refused()
    if entity == 'sync' and method in ('retry', 'drop') and set(kwargs) == {'id'}:
        return getattr(stores.sync, method)(int(kwargs['id']))
    if (entity, method) == ('sync', 'forget') and not kwargs:
        return stores.sync.forget()
    raise PermissionError(f'not callable: {entity}.{method}')


def call(stores, entity, method, kwargs):
    if entity in ('files', 'settings', 'sync') and stores.name == 'server':
        return account_call(stores, entity, method, kwargs)
    if (entity, method) == ('server_copy', 'read') and set(kwargs) <= {'fields'}:
        return server_copy(stores, **kwargs)
    if (entity, method) == ('server_copy', 'keys') and set(kwargs) == {'urls'}:   # the same key for the phone's rows, whose link may be spelled another way
        return {url: base.url_key(url) for url in kwargs['urls']}
    if (entity, method) == ('applications', 'attach') and 'path' in kwargs and set(kwargs) <= {'app_id', 'name', 'content_type', 'path'}:
        return attach_file(stores, kwargs)
    if (entity, method) == ('job_page', 'read') and set(kwargs) == {'app_id'}:
        return job_page.read(stores, kwargs['app_id'])
    if entity not in ENTITIES or method.startswith('_') or method in REFUSED:
        raise PermissionError(f'not callable: {entity}.{method}')
    protocol = getattr(base, ''.join(part.title() for part in entity.split('_')))
    if not hasattr(protocol, method):
        raise PermissionError(f'not callable: {entity}.{method}')
    # The app's big lists ask for what they draw: `fields` of each row, and of the runs the `newest` that many (the store's list is newest first).
    trim = dict(kwargs) if method == 'list' and entity in ('matches', 'cron_runs') else {}
    fields, newest = trim.pop('fields', None), trim.pop('newest', None)
    result = getattr(getattr(stores, entity), method)(**(trim if method == 'list' and entity in ('matches', 'cron_runs') else kwargs))
    if fields is not None or newest is not None:
        return only(list(result)[:newest], fields)
    if (entity, method) == ('applications', 'files'):
        return encoded_files(result)
    return list(result) if isinstance(result, tuple) else result


def main(argv=None, out=sys.stdout):
    argv = list(sys.argv[1:] if argv is None else argv)
    person = '--person' in argv[3:]   # the person's own press (a button, Telegram, the phone), never a run: stores.by_person()
    argv = argv[:3] + [arg for arg in argv[3:] if arg != '--person']
    if len(argv) not in (3, 4) or argv[0] != 'call':
        print(__doc__.splitlines()[0], file=sys.stderr)
        return 2
    _, entity, method, *rest = argv
    try:
        kwargs = json.loads(rest[0]) if rest else {}
        stores = open_stores()
        try:
            with stores.by_person() if person else contextlib.nullcontext():
                result = call(stores, entity, method, kwargs)
        except PermissionError as refused:
            print(json.dumps({'error': str(refused)}), file=out)
            return 2
    except Exception as error:  # the caller shows it; nothing is swallowed
        print(json.dumps({'error': f'{type(error).__name__}: {error}'}), file=out)
        return 1
    print(json.dumps({'result': result}, default=str), file=out)
    return 0


if __name__ == '__main__':
    sys.exit(main())

"""The cloud search's state (a tar of data/) packed for our server, kept under the size it accepts.

Why (1 Jan 2027, run_341a268c3abb5858): a state over the server's limit was answered 413, nothing said how large it was, and the refusal replaced the run's own reason.
Over the limit, what a later run can fetch again is left out. Still over, nothing is sent and the largest files are named. Tests: tests/unit/engine/test_hosted_state.py."""
import io
import tarfile
from pathlib import Path

from . import jobs_file

STATE_MAX = 50 * 1024 * 1024   # jobadabra-web api/hosted-state.js STATE_MAX: a larger state is refused
REFETCHED = ('data/cache', 'data/discovery-cache', 'data/employer_index.json')   # downloaded or built again when missing
MB = 1024 * 1024


class TooLarge(ValueError):
    pass


def _tar(folder, folded, skip):
    buffer = io.BytesIO()

    def keep(info):
        left = '/reports' in info.name or jobs_file.left_out(info.name, folded) or any(info.name == path or info.name.startswith(f'{path}/') for path in skip)
        return None if left else info
    with tarfile.open(fileobj=buffer, mode='w:gz') as tar:
        if (folder / 'data').exists():
            tar.add(folder / 'data', arcname='data', filter=keep)
    return buffer.getvalue()


def _largest(folder, count=4):
    files = [(path.stat().st_size, path.relative_to(folder / 'data').as_posix()) for path in Path(folder / 'data').rglob('*') if path.is_file()]
    return ', '.join(f'{name} {size / MB:.1f} MB' for size, name in sorted(files, reverse=True)[:count])


def pack(folder, limit=STATE_MAX):
    """The bytes to send. Raises TooLarge when even without what can be fetched again the state is over `limit`."""
    folded = jobs_file.checkpoint(folder / 'data')   # each SQLite file whole, its WAL log folded in (src/jobs_file.py)
    blob = _tar(folder, folded, ())
    print(f'hosted run: state {len(blob) / MB:.1f} MB of {limit / MB:.0f} (largest unpacked: {_largest(folder)})')
    if len(blob) > limit:
        blob = _tar(folder, folded, REFETCHED)
        print(f'hosted run: state over the limit; without what can be fetched again {len(blob) / MB:.1f} MB')
    if len(blob) > limit:
        raise TooLarge(f'the state is {len(blob) / MB:.0f} MB, over the {limit / MB:.0f} MB our server keeps')
    return blob

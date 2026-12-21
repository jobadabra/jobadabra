"""Where a job's saved run lies on its Notion page, remembered on this computer: it is then read or replaced in two requests (A139).

Why (22 Dec 2026, measured on 0.9.88): each read of a run took three requests one after another (the page, its blocks, the section's blocks) and each write four, in the app's
one line of about 3 a second: 219 requests in the first 5 minutes after a start, to 36 addresses. Those reads stay: a start or a press goes by what Notion holds now, so
nothing is sent twice. Only the way is remembered (the section's heading and its one text block), never what it says. Notion marks a deleted block on the block itself, and does
not say whether the blocks inside are marked too, so the heading is asked first. Either one deleted, unknown or changed in kind, or a way older than WAY_S (the job's page may be
in the trash) is looked up from the page again.
Guard: tests/unit/stores/test_store_record_sections.py.
"""
import hashlib
import json
import os
import time
import urllib.error

from ..notion.kept_table import FOLDER

WAY_S = 600


def _file(app_id, name):
    return FOLDER / 'records' / (hashlib.sha256(f'{app_id}\n{name}'.encode()).hexdigest()[:24] + '.json')


def way(app_id, name):
    """(heading id, block id) of the record, or None when it is not known, or was found too long ago."""
    try:
        kept = json.loads(_file(app_id, name).read_text())
        return (kept['heading'], kept['block']) if 0 <= time.time() - kept['at'] < WAY_S else None
    except (OSError, ValueError, KeyError, TypeError):
        return None


def found(app_id, name, heading, blocks):
    """The page was looked up: `blocks` under `heading` hold the record. One text block is remembered, anything else is forgotten."""
    path = _file(app_id, name)
    try:
        if len(blocks or []) != 1 or blocks[0].get('type') != 'paragraph':
            path.unlink(missing_ok=True)
            return
        path.parent.mkdir(parents=True, exist_ok=True)
        beside = path.with_suffix(f'.{os.getpid()}')
        beside.write_text(json.dumps({'heading': heading['id'], 'block': blocks[0]['id'], 'at': time.time()}))
        beside.replace(path)   # whole or not at all: another engine process may read it now
    except OSError:
        pass   # not remembered: the next read looks the page up, as before


def forget(app_id, name):
    """The next read or write of this record looks its page up again. Nothing is asked of Notion; a file that cannot be removed is left."""
    found(app_id, name, None, None)


def ask(tracker, method, app_id, name, body=None):
    """Reads (GET) or replaces (PATCH) the record's block by the remembered way. -> the block as Notion holds it, or None: look the page up."""
    kept = way(app_id, name)
    if not kept:
        return None
    heading_id, block_id = kept
    heading = _live(tracker, 'GET', heading_id)
    block = _live(tracker, method, block_id, body) if heading.get('type', '').startswith('heading_') else {}
    if block.get('type') == 'paragraph':
        return block
    forget(app_id, name)
    return None


def _live(tracker, method, block_id, body=None):
    """The block, or {} when it was deleted."""
    try:
        block = tracker._request(method, f'blocks/{block_id}', body)
    except urllib.error.HTTPError as error:
        if error.code not in (400, 404):   # Notion refuses a deleted block with these; anything else is a failed read or write, said as before
            raise
        return {}
    return {} if block.get('archived') or block.get('in_trash') else block

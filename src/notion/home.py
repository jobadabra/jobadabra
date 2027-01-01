"""The one gate for a person whose data moved to our servers: what Notion may still be asked (src/notion/client.py)."""
import json
import os
import sys
from pathlib import Path


class NotTheHome(RuntimeError):
    """A request to Notion in a run of a person whose data is on our servers: a mistake of ours, never sent."""


def reads_only(method, path):
    """Whether a request changes nothing there: a GET, a database query or the search."""
    asked = path.split('?')[0]
    return method == 'GET' or (method == 'POST' and (asked == 'search' or asked.endswith('/query')))


def moved():
    """Whether the app's settings, beside this run's data folder, say the data is on our servers. Read each time: a move can end while a run that began before it still goes."""
    data = os.getenv('JOBADABRA_DATA_DIR')
    if not data:
        return False
    try:
        return json.loads((Path(data).parent / 'settings.json').read_text(encoding='utf-8')).get('store') == 'server'
    except (OSError, ValueError, AttributeError):
        return False


def refuse(method, path):
    """Raises NotTheHome, saying so in the run's log, for what must not reach Notion.

    A run of the moved store asks nothing (an answer from Notion is old). Any other run of a moved person may read (the "has Notion changed?" check, a later import) and never writes: there the change would be lost."""
    if os.getenv('JOBADABRA_STORE') != 'server' and (reads_only(method, path) or not moved()):
        return
    print(f'Notion {method} {path.split("/")[0].split("?")[0]} refused: the data is on our servers', file=sys.stderr, flush=True)
    raise NotTheHome('Notion is not where the data is')

"""What an earlier whole reading of the source found on each record's page, so that the last comparison reads again only the pages changed since (src/stores/move.py).

Why (1 Jan 2027): a made-up Notion of 1,000 rows takes about 2,000 requests a reading, 11.5 minutes at Notion's limit, and the app is paused for the last one.
The records themselves are always read anew; only their pages are spared, and only when Notion gives the page the same last edit as then and that edit was
well before the reading began (Notion tells it to the minute, and two clocks differ). A page that shows what is kept elsewhere (a page inside it, a synced copy)
is always read again: an edit there leaves its own time as it was (2 Jan 2027: it was compared with the old words and called the same). Kept in the folder being filled, beside the same data, and gone with it.
Guard: tests/unit/stores/test_store_move_notion.py.
"""
import json
import time
from datetime import datetime

MARGIN_S = 600
PART_EVERY_S = 30   # how often a running reading is written down
# Raise it whenever what is remembered about a page, or what is read from one, changes. Why (2 Jan 2027, Server applying): a resumed move crashed on a run
# remembered without its 'row', and would have kept rows read the old way, without the text the new reading brings.
VERSION = 4


def _seconds(stamp):
    """When that was; a time that cannot be read counts as just now, so the page is read again."""
    try:
        return datetime.fromisoformat(stamp.replace('Z', '+00:00')).timestamp()
    except (AttributeError, ValueError):
        return float('inf')


def recent(stamp, reading_began):
    """Whether a page's time can stand over a change made after that reading saw it (Notion tells it to the minute). A time that cannot be read tells nothing."""
    return reading_began - MARGIN_S < _seconds(stamp) < float('inf')


class Known:
    """`before`: {record id: {stamp, at, left, …}} of an earlier reading. `now`: the same of this one, to be kept."""

    def __init__(self, before=None, stamps=None, clock=time.time, files=None, beyond=None):
        self.before, self.stamps, self.now, self.at = before or {}, {}, {}, clock()
        self.first = {}   # {page id: last edit} of pages already read when their table is looked at: the earlier time counts
        self._ask, self._files, self._beyond = stamps, files, beyond
        self.part, self._parted = None, time.monotonic()   # `part(found)`: keeps what was read so far

    def pictures(self, row_id):
        """How many pictures and files are on a row's page, as read now or remembered."""
        seen = self._files().get(row_id) if self._files else None
        return len(seen) if seen else self.now.get(row_id, {}).get('pictures', 0)

    def below(self):
        """The pages read that show what is kept elsewhere."""
        return sorted(self._beyond()) if self._beyond else []

    def look(self, entity):
        """The last edit of every page of a table, asked before its pages are read."""
        if self._ask:
            found = self._ask(entity)
            self.stamps.update(found, **{page: stamp for page, stamp in self.first.items() if page in found})

    def get(self, row_id):
        """What was found on this page, or None when it must be read."""
        was, stamp = self.before.get(row_id), self.stamps.get(row_id)
        if not was or was.get('beyond') or not stamp or was['stamp'] != stamp or was['at'] - _seconds(stamp) < MARGIN_S:
            return None
        self.now[row_id] = was
        return was

    def keep(self, row_id, **found):
        if self.stamps.get(row_id):
            if self._files and (seen := self._files().get(row_id)):
                found['pictures'] = len(seen)
            if self._beyond and row_id in self._beyond():
                found['beyond'] = True
            self.now[row_id] = {**self.now.get(row_id, {}), 'stamp': self.stamps[row_id], 'at': self.at, **found}
            if self.part and time.monotonic() - self._parted >= PART_EVERY_S:
                self.part({**self.before, **self.now})   # the earlier reading's pages not reached yet stay: `get` asks their last edit again
                self._parted = time.monotonic()


def load(path):
    """What `save` kept of an earlier reading; {} when the file is missing, broken or another version's, and then every page is read again."""
    try:
        found = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    return found.get('rows', {}) if isinstance(found, dict) and found.get('version') == VERSION else {}


def save(path, known):
    """Keeps a reading, whole (a Known) or so far (`part`'s rows), for the next run (the constructor's `before`). Whole or not at all: the engine may be ended mid-write."""
    part = path.with_name(f'{path.name}.private-tmp')   # the app knows the ending as half written (desktop/lib/data-sorted.js)
    part.write_text(json.dumps({'version': VERSION, 'rows': getattr(known, 'now', known)}, ensure_ascii=False), encoding='utf-8')
    part.replace(path)

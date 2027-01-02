"""One form for what the account gives back otherwise than it was given, or would refuse, so that a move compares equal (src/stores/move.py).

Why (2 Jan 2027): each of these stopped a move for good on made-up data run against the site's own code. Nothing here changes what a value says.
Guard: tests/unit/stores/test_store_move_fit.py.
"""
import json
import re
import unicodedata
from datetime import datetime

EXACT = 2 ** 53   # the account is JavaScript: a whole number above this is not kept exactly, so it is left as it is and the move says it differs
DAY = re.compile(r'\d{4}-\d{2}-\d{2}')
TIMED = re.compile(r'\d{4}-\d{2}-\d{2}[T ][\d:.+Z-]{4,20}')   # the site's shared/store/account-store.js SHAPES


def exact(value):
    """`value` with 12.0 as 12, at any depth: the account writes a whole number without its ".0". Text stays text."""
    if isinstance(value, float) and value.is_integer() and abs(value) < EXACT:
        return int(value)
    if isinstance(value, dict):
        return {key: exact(each) for key, each in value.items()}
    return [exact(each) for each in value] if isinstance(value, list) else value


def lines(text):
    """One kind of line end, as a text file is read back."""
    return (text or '').replace('\r\n', '\n').replace('\r', '\n')


def _day(said):
    """The day as written; a time after it is left off. None: no day to read."""
    found = DAY.match(said)
    return found[0] if found and (len(said) == 10 or said[10] in 'T ') else None


def _moment(said):
    """The same instant in a form the site takes: a day alone is its midnight, and microseconds go with "Z", or to milliseconds beside another offset."""
    if TIMED.fullmatch(said):
        return said
    if DAY.fullmatch(said):
        return f'{said}T00:00'
    try:
        when = datetime.fromisoformat(said.replace('Z', '+00:00'))
    except ValueError:
        return None
    short = when.isoformat().replace('+00:00', 'Z')
    found = short if TIMED.fullmatch(short) else when.isoformat(timespec='milliseconds')
    return found if TIMED.fullmatch(found) else None


READABLE = {'insights': ('day', _day), 'cron_runs': ('started_at', _moment)}   # the fields the site keeps readable and holds to a shape


# The words the site keeps readable, which a person can type themselves, and its rule for them and for a record's size (shared/store/account-store.js).
WORD_FIELDS = {'applications': 'stage', 'matches': 'status', 'events': 'kind', 'insights': 'category', 'agent_runs': 'ats', 'cron_runs': 'kind'}
RECORD_MAX = 1024 * 1024


def _not_a_word(said):
    return len(said) > 30 or any(unicodedata.category(each)[0] not in 'LN' and each not in ' _.+-' for each in said)


def refused(target):
    """What the account would not take, so that the move can name it: [{table, record, field, word, long}]. The site answers only "invalid", so the reason is read off
    the record by the site's own rules: a word it keeps readable, or a size; neither: only the record is named. A sent job it will not delete is not one of these
    (move_account.sent_ones). A text is never in the answer, only what names the record."""
    found, db = [], getattr(target.sync, 'db', None)
    for row in db.execute('SELECT op, answer FROM sync_aside ORDER BY seq') if db else ():
        op, answer = json.loads(row['op']), json.loads(row['answer'])
        if answer.get('why') == 'sent':
            continue
        table, sent = op.get('table') or '', op.get('set') or {}
        job = target.applications.by_id(sent['app_id']) if sent.get('app_id') else None
        named = job or sent
        record = ' · '.join(filter(None, (named.get('company'), named.get('title') or named.get('name') or op.get('id') or table, sent.get('name') if job else '')))
        field = WORD_FIELDS.get(table) or ''
        word = str(sent.get(field) or '') if field else ''
        bad = _not_a_word(word)
        long = len(json.dumps(sent, ensure_ascii=False, separators=(',', ':')).encode()) > RECORD_MAX
        found.append({'table': table, 'record': record, 'field': field if bad else '', 'word': word if bad else '', 'long': long})
    return found


def fitted(entity, row, leave):
    """`row` as the account takes it. A date that cannot be read goes to `leave(where, [what])`, the notes for what has no place, and the field is empty."""
    if entity not in READABLE:
        return row
    name, fit = READABLE[entity]
    said = str(row.get(name) or '').strip()
    if not said:
        return row
    found = fit(said)
    if found is None:
        leave(' · '.join(filter(None, (entity, row.get('title') or row.get('kind')))), [f'{name}: {said}'])
    return {**row, name: found or ''}

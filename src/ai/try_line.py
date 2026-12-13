"""The last block of the Monday report: one feature the person has not tried, or the one Profile fact forms asked for most. Never both, never an extra message.
Why (owner, 13 Dec 2026, "Yes, as drawn" and, on the Profile, "Yes, add to fd"): docs/superpowers/plans/2026-12-13-feature-discovery.md.
The app picks it (desktop/lib/weekly-line.js) and passes only a fixed name in JOBADABRA_TRY; the words are here, in the person's language. No name (a run on GitHub): no line.
Guarded by tests/unit/ai/test_try_line.py."""
import os
import re
from html import escape

from .. import notification_cards as cards

FEATURES = {'prep': 'interviews', 'review': 'interviews', 'record': 'interviews', 'calendar': 'interviews',
            'tailor': 'jobs', 'batch': 'jobs', 'match': 'jobs', 'import': 'jobs'}   # each with the view its [Open] shows; the link never starts work
FACTS = ('nationality', 'zone_eu', 'zone_uk', 'zone_us', 'notice', 'start', 'salary', 'languages')
OPEN = 'https://www.jobadabra.top/open?view='
SENT = 'Weekly line sent: '   # the app counts the line as shown only when the run prints this


def chosen(value=None):
    """('feature', name, 0) or ('fact', id, how many forms) from JOBADABRA_TRY ("record", "fact:notice:4"); None for anything else."""
    value = os.environ.get('JOBADABRA_TRY', '') if value is None else value
    if value in FEATURES:
        return 'feature', value, 0
    found = re.fullmatch(r'fact:([a-z_]+):(\d{1,3})', value)
    return ('fact', found.group(1), int(found.group(2))) if found and found.group(1) in FACTS else None


def block(pick):
    """The report's last block for what `chosen` gave, its [Open] link included."""
    kind, name, count = pick
    view = FEATURES.get(name, 'jobs')
    link = cards.join('', [f'<a href="{escape(OPEN + view, quote=True)}">', cards.safe(cards.words('try.open')), '</a>'])
    if kind == 'fact':
        return cards.block(cards.safe(cards.words(f'try.fact.{name}')), cards.safe(cards.words('try.factText', count=count)), link)
    return cards.block(cards.safe(cards.words('try.lead')), cards.safe(cards.words(f'try.{name}')), link)

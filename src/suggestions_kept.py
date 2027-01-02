"""Keeps the advice cards only this computer works out in the account (settings/suggestions), so the iPhone shows the same words."""
import sys

from .suggestions import STRENGTH

# The site makes insight, Your week and rejection from the records itself; other rows of the list are not advice cards.
COMPUTED = tuple(kind for kind in STRENGTH if kind not in ('insight', 'rejection', 'week'))


def cards(entries):
    """What each card shows: its words and its button's word, nothing else."""
    return [{'kind': e['kind'], 'title': str(e['title']), 'line': str(e.get('detail') or e.get('source') or ''),
             'button': str(e['actions'][0]['label']) if e.get('actions') else '', 'key': e['key']}
            for e in entries if e['kind'] in COMPUTED]


def keep(stores, entries, now):
    """Writes the list when it changed. Only a moved account has somewhere to keep it."""
    if stores.name != 'server':
        return
    found = cards(entries)
    # Why-changed: the write — a side effect for the phone; signed out or offline, it must not stop the Focus reminder (PR 5659 review)
    try:
        if (stores.settings.get('suggestions') or {}).get('cards', []) != found:
            stores.settings.set('suggestions', {'cards': found, 'made': now.isoformat(timespec='seconds')})
    except Exception as error:
        print(f'Warning: the advice cards were not kept for the iPhone ({type(error).__name__}).', file=sys.stderr)

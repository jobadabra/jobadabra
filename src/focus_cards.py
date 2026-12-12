"""The Telegram side of a Focus item that waits for the person: its age, its day and what happened last (the app's own line is src/focus_waiting.py age_words), and its Done and
Dismiss buttons. The bot answers a press in app-core/src/focus-buttons.js: the callback names here and there are one contract.

Guarded by tests/unit/notion/test_focus_waiting.py and test_focus_telegram.py.
"""
import re

from . import focus_items as fi
from . import notification_cards as cards
from .focus_waiting import STILL_DAYS


def waiting(item):
    """"Waiting 10 days · since 2 Dec · last: they asked for your CV" in the person's language; an item without a known time says "Waiting for your answer." as before."""
    facts = item.get('waited') or {}
    if not facts:
        return cards.words('focus.waiting')
    days, moment = facts['days'], fi._when(facts['at']).astimezone(fi.TZ)
    age = (cards.words('focus.today') if days == 0 else cards.words('focus.yesterday') if days == 1
           else cards.words('focus.waitingDays', count=days) if days < STILL_DAYS else cards.words('focus.waitingWeeks', count=days // 7))
    since = [cards.words('focus.since', {'day': moment.day, 'month': cards.words(f'focus.month.{moment.month}')})] if days > 1 else []
    what = facts['note'] or cards.words(f"focus.last.{facts['last']}")
    return cards.dot(age, *since, cards.safe(cards.words('focus.last', {'what': what})))


def buttons(message, people):
    """(message, keyboard) with a row "Done · <who>" + "Dismiss" for each (item, who) in `people`; the message alone and None when nobody waits.
    An offer's Dismiss asks for a second tap (fask); an item without an application id gets no row."""
    rows, captions = [], []
    for item, who in people:
        page = re.sub('-', '', str(item.get('page_id') or ''))
        if not re.fullmatch('[0-9a-f]{32}', page):
            continue
        done, dismiss = cards.words('focus.doneButton', {'who': fi._short(who, 30) if who else cards.words('focus.recruiter')}), cards.words('focus.dismissButton')
        rows.append([{'text': str(done), 'callback_data': f'fdone:{page}'},
                     {'text': str(dismiss), 'callback_data': f"{'fask' if item['kind'] == 'offer' else 'fdrop'}:{page}"}])
        captions.append([done, dismiss])
    if not rows:
        return message, None
    markup = {'inline_keyboard': rows}
    return cards.with_buttons(message, markup, captions), markup

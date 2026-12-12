"""The Telegram words of a Focus item that waits for the person: its age, its day and what happened last (the app's own line is src/focus_waiting.py age_words).

Guarded by tests/unit/notion/test_focus_waiting.py.
"""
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

"""The Telegram side of a Focus item that waits for the person: its age, its day and what happened last (the app's own line is src/focus_waiting.py age_words), and its Done and
Dismiss buttons. The bot answers a press in app-core/src/focus-buttons.js: the callback names here and there are one contract.

Guarded by tests/unit/notion/test_focus_waiting.py and test_focus_telegram.py.
"""
import re

from . import focus_items as fi
from . import notification_cards as cards
from .focus_waiting import age_parts

# The two presses of a kind: (Done, Dismiss). Feedback has its own: its job is already Rejected, so fdrop (Withdrawn) would rewrite how it ended; reading feedback has nothing to dismiss.
PRESSES = {'offer': ('fdone', 'fask'), 'feedback': ('freq', 'fskip'), 'feedback_review': ('frev', '')}


CARD_WORDS = {
    'today': lambda _: cards.words('focus.today'),
    'yesterday': lambda _: cards.words('focus.yesterday'),
    'days': lambda count: cards.words('focus.waitingDays', count=count),
    'weeks': lambda count: cards.words('focus.waitingWeeks', count=count),
    'since': lambda moment: cards.words('focus.since', {'day': moment.day, 'month': cards.words(f'focus.month.{moment.month}')}),
    'last': lambda facts: cards.safe(cards.words('focus.last', {'what': facts['note'] or cards.words(f"focus.last.{facts['last']}")})),
}


def age(item):
    """"Waiting 10 days · since 2 Dec · last: they asked for your CV" in the person's language, for Telegram and its e-mail (src/focus_waiting.py age_parts decides it); '' without a known time."""
    parts = [CARD_WORDS[part](value) for part, value in age_parts(item)]
    return cards.dot(*parts) if parts else ''


def waiting(item):
    """The line under someone who waits for an answer: the age, or "Waiting for your answer." when its time is unknown."""
    return age(item) or cards.words('focus.waiting')


def buttons(message, people):
    """(message, keyboard) with a row "Done · <who>" + "Dismiss · <who>" (PRESSES) for each (item, who) in `people`; the message alone and None when nobody waits.
    An offer's Dismiss asks for a second tap (fask); an item without an application id gets no row."""
    rows, captions = [], []
    for item, who in people:
        page = re.sub('-', '', str(item.get('page_id') or ''))
        if not re.fullmatch('[0-9a-f]{32}', page):
            continue
        name = {'who': fi._short(who, 30) if who else cards.words('focus.recruiter')}
        done, dismiss = cards.words('focus.doneButton', name), cards.words('focus.dismissButton', name)
        presses = [(press, words) for press, words in zip(PRESSES.get(item['kind'], ('fdone', 'fdrop')), (done, dismiss)) if press]
        rows.append([{'text': str(words), 'callback_data': f'{press}:{page}'} for press, words in presses])
        captions.append([words for _, words in presses])
    if not rows:
        return message, None
    markup = {'inline_keyboard': rows}
    return cards.with_buttons(message, markup, captions), markup


def mail_mark(number):
    """Where the website puts the buttons of person `number` in the e-mail (jobadabra-web api/mail-press.js); it draws nothing for a person without buttons."""
    return f'[[press:{number}]]'


def mail_presses(people):
    """The e-mail's buttons for the same `people` as buttons(): [{page, who, kinds}], None for one without an application id. The website makes the links; the app writes a press (desktop/lib/mail-presses.js)."""
    found = []
    for item, who in people:
        page = re.sub('-', '', str(item.get('page_id') or ''))
        kinds = [press[1:] for press in PRESSES.get(item['kind'], ('fdone', 'fdrop')) if press]
        found.append({'page': page, 'who': who or cards.shown(cards.words('focus.recruiter')), 'kinds': kinds} if re.fullmatch('[0-9a-f]{32}', page) else None)
    return found

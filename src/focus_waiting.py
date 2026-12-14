#!/usr/bin/env python3
"""Focus, part 3: the items where the other side wrote last (reply, book, offer), how long each has waited, and the old replies and bookings that turn into "Still interested?".

Why (12 Dec 2026, owner): an answer nobody gave for two weeks is not "reply today" any more: it asks whether the job is still wanted (Reply or Dismiss) and leaves every
"waiting for you" count. An offer stays your move, whatever its age, until Done or Dismiss (owner, the same day). Each item about a job also says its age, its day and what happened last, in the app, on Telegram and by e-mail.
Invariants: the age counts days of the person's own time zone; an old message never hides an interview that is still ahead; rows are store records and nothing here does I/O
except the AI's kept answer to "does this note ask to book a time" (src/ai/meanings.py).

Guarded by tests/unit/notion/test_focus_waiting.py.
"""
import re

from . import focus_items as fi
from .ai import meanings
from .focus_items import _ago, _booking_link, _field, _gmail, _item, _short, _when, date_words, enum_words
from .focus_state import _bookkeeping
from .notion.ledger import REPLY
from .ui_copy import join, text

STILL_DAYS = 14   # a reply or booking waiting this long is asked about, not asked for (an offer never is)
KINDS = ('offer', 'book', 'reply')
OPEN_EMAIL = ('focusCards.build.m007', 'Open email')
# What happened last when the event's own note does not say it: {code: the words}. The Telegram card has the same codes (notification_catalogs focus.last.*).
LAST = {'offer': 'they made an offer', 'book': 'they asked you to pick a time', 'lead': 'they wrote to you about a job', 'wrote': 'they wrote to you', 'rejected': 'they said no',
        'feedback': 'they sent you feedback', 'asked': 'you asked for feedback', 'you': 'you wrote to them', 'booked': 'an interview was booked', 'interview': 'the interview'}
# The event's kind -> its LAST code. A kind that is not here (a stage set by hand) gives the age alone.
EVENTS = {REPLY: 'wrote', 'Recruiter lead': 'lead', 'Offer': 'offer', 'Rejected': 'rejected', 'Feedback received': 'feedback', 'Feedback requested': 'asked', fi.REPLIED: 'you',
          'Interview scheduled': 'booked', 'Interviewing': 'interview'}


def days_waiting(at, now):
    """Whole days since that moment, on the person's own calendar: 0 today, 1 yesterday."""
    return max((now.astimezone(fi.TZ).date() - at.astimezone(fi.TZ).date()).days, 0)


def _said(note):
    """The event note's own summary of their message, without the email's subject and links; '' when it holds no more than that."""
    said = re.sub(r'\s*\(email: ".*"\)\s*$', '', note or '', flags=re.S)
    said = re.sub(r'(Booking link:\s*)?https?://\S+', '', said).strip(' .')
    return '' if said in fi.NEEDS_ANSWER else _short(said, 70)


def waited(last, kind, now):
    """{'days', 'at', 'last' (a LAST code, '' when the event has no words), 'note' (their message in a few words, or '')} for the event an item waits on; {} when its time is unknown."""
    if not last or not last['at']:
        return {}
    code = 'lead' if last['kind'] == 'Recruiter lead' else kind if kind in ('offer', 'book') else EVENTS.get(last['kind'], '')
    return {'days': days_waiting(last['at'], now), 'at': last['at'].isoformat(), 'last': code, 'note': _said(last['note']) if code == 'wrote' else ''}


def since_last(item, history, now):
    """The `waited` facts of an item about a job: its latest event that already happened (an interview, an e-mail, feedback), the app's own bookkeeping aside.
    Why (owner, 13 Dec 2026): "like when it was the last activity … since when it waits". An item that has its facts, or whose own line already counts the days, gets none; nor does an interview ahead, where only its date matters (owner, the same day)."""
    if 'waited' in item or item['kind'] in ('follow_up', 'prepare') or item.get('quiet', 0) >= fi.QUIET_DAYS:
        return item.get('waited') or {}
    own = {'happened': 'Interviewing', 'review': 'Interviewing', 'waiting': 'Interviewing', 'which_job': REPLY}.get(item['kind'])
    if own:   # these wait since a moment of their own: the interview, or the e-mail that fits no job yet
        return waited({'kind': own, 'at': _when(item.get('at', '')), 'note': ''}, '', now)
    return waited(next((e for e in reversed(history) if e['at'] and e['at'] <= now and not _bookkeeping(e)), None), '', now)


def age_parts(item):
    """What an item's age line says, in order: [(part, value)]: 'today' | 'yesterday' | 'days' | 'weeks' (a count), 'since' (a moment), 'last' (the facts). [] for an item that waits on nothing.
    The one place that decides it: the app (age_words), and the Telegram card and its e-mail (src/focus_cards.py waiting), only put their own catalog's words to it."""
    facts = item.get('waited') or {}
    if not facts:
        return []
    days, moment = facts['days'], _when(facts['at']).astimezone(fi.TZ)
    age = ('today', 0) if days == 0 else ('yesterday', 1) if days == 1 else ('days', days) if days < STILL_DAYS else ('weeks', days // 7)
    return [age, *([('since', moment)] if days > 1 else []), *([('last', facts)] if facts['note'] or facts['last'] else [])]


APP_WORDS = {
    'today': lambda _: text('focusCards.waiting.today', 'Today'),
    'yesterday': lambda _: text('focusCards.waiting.yesterday', 'Yesterday'),
    'days': lambda count: text('focusCards.waiting.days', 'Waiting {count} days', {'count': count}),
    'weeks': lambda count: text('focusCards.waiting.weeks', 'Waiting {count} weeks', {'count': count}),
    'since': lambda moment: text('focusCards.waiting.since', 'since {day}', {'day': date_words(moment, '%d %b', f'{moment.day} {moment:%b}')}),
    'last': lambda facts: text('focusCards.waiting.last', 'last: {what}', {'what': facts['note'] or text(f"focusCards.waiting.{facts['last']}", LAST[facts['last']])}),
}


def age_words(item):
    """"Waiting 10 days · since 2 Dec · last: they asked for your CV" for an item's card in the app, '' for one that waits on nothing."""
    parts = [APP_WORDS[part](value) for part, value in age_parts(item)]
    return join(' · ', parts) if parts else ''


def _link(row, last):
    """Where the conversation is: the email, else the job's own link when that is a mail or a LinkedIn chat."""
    job_url = _field(row, 'url')
    return _gmail(last['source_id']) or (job_url if re.search(r'mail\.google\.com|linkedin\.com/messaging', job_url) else '')


def _link_label(link):
    return text(*OPEN_EMAIL) if 'mail.google' in link else text('focusCards.build.m027', 'Open LinkedIn') if 'linkedin' in link else ''


def _reply(row, last, label, link, when):
    reached = _field(row, 'reached_via') or ('LinkedIn' if 'linkedin' in link else 'Email' if 'mail.google' in link else '')
    where = {'Email': text('focusCards.build.m013', 'by email'), 'LinkedIn': text('focusCards.build.m014', 'on LinkedIn'), 'Phone': text('focusCards.build.m015', 'by phone')}.get(reached, '')
    if last['kind'] == 'Recruiter lead':  # the facts that decide the answer, not the event's note
        facts = ' · '.join(p for p in (_field(row, 'salary'), _field(row, 'location'), _field(row, 'contact').split(' · ')[0]) if p)
        detail = text('focusCards.build.m022', 'Recruiter pitch {when}{value}. {facts}', {'when': when, 'value': join('', [' (', enum_words(reached), ')']) if reached else '', 'facts': facts})
    else:
        detail = text('focusCards.build.m023', 'They wrote {when}. {value}', {'when': when, 'value': last['note'][:140]})
    title = (text('focusCards.build.m024', 'Reply {where}: {label}', {'where': where, 'label': label}) if where
             else text('focusCards.build.replyWithoutChannel', 'Reply: {label}', {'label': label}))
    return _item(1, 'reply', '💬', title, detail, row, link, _link_label(link), done=True, lead=last['kind'] == 'Recruiter lead')


def _book(row, last, label, link, when):
    booking = _booking_link(last['note'])  # a chat's Calendly link: the button opens it, wherever they wrote
    return _item(1, 'book', '📅', text('focusCards.build.m018', 'Book the call: {label}', {'label': label}),
                 text('focusCards.build.m019', 'They asked you to pick a time ({when}). {value}', {'when': when, 'value': last['note'][:140]}), row, booking or link,
                 text('focusCards.build.m020', 'Open booking link') if booking else text(*OPEN_EMAIL) if 'mail.google' in link else text('focusCards.build.m021', 'Open'), done=True)


def _offer(row, last, label, link, when):
    return _item(1, 'offer', '🎉', text('focusCards.build.m016', 'Answer the offer: {label}', {'label': label}),
                 text('focusCards.build.m017', 'Offer {when}. {value}', {'when': when, 'value': last['note'][:140]}), row, link, text(*OPEN_EMAIL) if link else '', done=True)


def answer_item(row, last, label, now):
    """The item for an application whose last message is theirs, or None when nothing is asked of you: a call already on the calendar, or an old message before an interview ahead."""
    upcoming = _when(_field(row, 'next_interview'))
    ahead = bool(upcoming and upcoming > now)
    kind = 'offer' if last['kind'] == 'Offer' else 'book' if meanings.asks_to_book(last['note']) else 'reply'
    # The call is already on the calendar (Next interview): "Book the call" is done. Prepare stays.
    # A later "please confirm this time" is not a booking note, so that reply still shows beside Prepare.
    if kind == 'book' and ahead:
        return None
    link, facts = _link(row, last), waited(last, kind, now)
    item = {'offer': _offer, 'book': _book, 'reply': _reply}[kind](row, last, label, link, _ago(last['at'], now) if last['at'] else '')
    item['waited'] = facts
    item['from_mail'] = bool(_gmail(last['source_id']))   # an e-mail can be "Not a job"; a chat or a call you logged cannot
    if kind == 'offer' or facts.get('days', 0) < STILL_DAYS:
        return item
    if ahead:
        return None
    return {**item, 'kind': 'still', 'priority': 4, 'emoji': '🤔', 'title': text('focusCards.waiting.still', 'Still interested? {label}', {'label': label}),
            'link_label': text('focusCards.waiting.reply', 'Reply')}

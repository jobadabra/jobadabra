"""The Calendar pass: events that belong to an application, interview reminders and the prep message.
Guarded by tests/unit/ai/test_mail_calendar.py."""
import sys
from datetime import datetime, timedelta, timezone
from html import escape

from .. import notification_cards as cards
from . import cost, meanings
from .insights_data import interview_stats
from .mail_config import TZ
from .mail_lines import _short, _who, item
from .mail_match import _event_text, _matches
from .mail_read import _field, _is_calendar_address, _role, _when, classify
from .mail_record import record


def calendar_pass(stores, google, client, model, apps, index, state, stats, now=None, dry_run=False):
    """Match calendar events to applications; returns (lines, reminders) for Telegram."""
    now = now or datetime.now(timezone.utc)
    events = [e for e in google.events(now - timedelta(days=1), now + timedelta(days=21))
              if e.get('status') != 'cancelled' and (e.get('start') or {}).get('dateTime')]
    matched, maybe = [], []
    for event in events:
        rows = [r for r in apps if _matches(r, _event_text(event))]
        if len(rows) == 1:
            matched.append((event, rows[0]))
        else:
            maybe.append(event)
    unmatched = meanings.job_events(maybe, _event_text)   # interviews in any language (AI), the English rule first for free
    if unmatched:
        items = [{'from': '' if _is_calendar_address((e.get('organizer') or {}).get('email')) else (e.get('organizer') or {}).get('email', ''), 'subject': e.get('summary', ''),
                  'date': e['start']['dateTime'], 'body': _event_text(e)} for e in unmatched]
        try:
            unmatched_results = classify(client, model, apps, items, stats)
        except Exception as error:  # noqa: BLE001 — the spend limit: those events are read again next check
            if not cost.limit_reached(error):
                raise
            unmatched_results = {}
        for i, result in unmatched_results.items():
            if result['relevant'] and 0 <= result['application'] < len(apps):
                matched.append((unmatched[i], apps[result['application']]))
    lines, notes = [], Notes()
    for event, row in matched:
        start, end = _when(event['start']['dateTime']), _when(event['end']['dateTime'])
        if dry_run:
            print(f"{start:%Y-%m-%d %H:%M} {event.get('summary', '')!r} -> {_field(row, 'company')}")
            continue
        if start > now:
            changed = record(stores, row, 'Interview scheduled', event.get('created') or now.isoformat(), 'Calendar',
                             f"cal:{event['id']}", f"Calendar: {event.get('summary', '')[:150]} at {start.astimezone(TZ):%a %d %b %H:%M}",
                             index, start.isoformat(), now)
            if changed:
                lines.append(item(row, 'Interview scheduled', when=f"{start.astimezone(TZ):%a %d %b, %H:%M}"))
                _short(stats, 'Interview scheduled', row, f" · {start.astimezone(TZ):%a %d %b %H:%M}")
        found = reminders(stores, row, event, start, end, state, now)
        notes.extend(found)
        notes.prep.extend(found.prep)
    return lines, notes


class Notes(list):
    """The calendar pass's messages, with `prep`: the interview prep messages among them (the person's "Interview reminder" mail). Why (Gitar on jobadabra #3609): a note is a localized
    `_NotificationText`; wrapping it in another type dropped its language, so the prep message is marked here, by identity, and the note itself is left untouched."""

    def __init__(self, items=()):
        super().__init__(items)
        self.prep = []

    def is_prep(self, note):
        return any(note is each for each in self.prep)


def reminders(stores, row, event, start, end, state, now):
    """Prep message the evening before / the morning of, and a nudge for the transcript after."""
    local, messages = now.astimezone(TZ), Notes()
    key_before, key_after = f"prep:{event['id']}", f"after:{event['id']}"
    tomorrow = start.astimezone(TZ).date() == (local + timedelta(days=1)).date() and local.hour >= 17
    today = start.astimezone(TZ).date() == local.date() and start > now
    if (tomorrow or today) and key_before not in state['notified']:
        state['notified'].append(key_before)
        note = prep_message(stores, row, event, start, 'Tomorrow' if tomorrow else 'Today')
        messages.append(note)
        messages.prep.append(note)
    if end < now < end + timedelta(hours=18) and 8 <= local.hour <= 22 and key_after not in state['notified']:
        state['notified'].append(key_after)
        # Already reviewed (a recording or notes saved from the app, Telegram or /interview on or after the call's day): don't ask.
        if not reviewed_since(stores, row, start.astimezone(TZ).date().isoformat()):
            # Why (19 Dec 2026, owner's yes via 27): the raw calendar subject under a "Caption:" label said the event's own words twice.
            messages.append(cards.card(cards.words('calendar.how'), '', [cards.join('\n', [_job_line(row),
                cards.fact(cards.words('notice.nextStep'), cards.words('calendar.sendTranscript'))])], emoji='🎤'))
    return messages


def reviewed_since(stores, row, day):
    """True when an interview of this job is dated `day` (YYYY-MM-DD) or later: the review the nudge asks for exists
    (2 Oct 2026: a recorded review was saved and Telegram asked "How did it go?" an hour later anyway)."""
    from . import interviews  # local import: interviews imports the ledger too
    if stores.name == 'notion' and not interviews.INTERVIEWS_DATABASE_ID:
        return False  # a workspace without 🎤 Interviews
    try:
        return any((review['at'] or '')[:10] >= day for review in stores.interviews.list(app_id=row['id']))
    except Exception as error:  # noqa: BLE001 — the nudge is extra: asked once more rather than failing the check
        print(f'Warning: interviews not read: {type(error).__name__}: {error}', file=sys.stderr)
        return False


def _job_line(row, place=''):
    """The job as one line: "<b>Who</b> · role · place"."""
    return ' · '.join(part for part in (f'<b>{escape(_who(row))}</b>', escape(_role(row))[:60], escape(place)) if part)


def prep_message(stores, row, event, start, day):
    """The interview reminder: "Interview tomorrow, 09:30", the job and its place, who joins, the call's link, what to prepare.
    Why (19 Dec 2026, owner's yes via 27): it was headed by the raw calendar subject ("Notification: … @ Fri 2 Oct 20"), the time
    on a line of its own and the meeting link as bare text."""
    people = [a.get('displayName') or a.get('email', '') for a in event.get('attendees', []) if not a.get('self')]
    weak = list(interview_stats(stores)['topics_answered_weakly'])[:3]
    where = event.get('location') or ''
    place, call = ('', where) if where.startswith('http') else (where, '')
    call = event.get('hangoutLink') or call
    blocks = [cards.join('\n', [part for part in (_job_line(row, place), cards.fact(cards.words('calendar.with'), ', '.join(people[:5])) if people else '',
                                                    cards.join('', [f'<a href="{escape(call, quote=True)}">', cards.words('calendar.join'), '</a>']) if call else '') if part])]
    if weak:
        blocks.append(cards.block(cards.words('calendar.prepare'), *[f'• {escape(t)}' for t in weak]))
    if _field(row, 'next_step'):
        blocks.append(cards.block(cards.words('notice.nextStep'), escape(_field(row, 'next_step'))[:300]))
    page = stores.link(row['id'])  # a store without pages (this Mac) has no link to give
    blocks.append(cards.join('', [cards.words('calendar.consent'),
                  cards.join('', [f'\n<a href="{escape(page, quote=True)}">', cards.words('calendar.application'), '</a>']) if page else '']))
    time = f'{start.astimezone(TZ):%H:%M}'
    title = cards.words('calendar.titleTomorrowAt' if day == 'Tomorrow' else 'calendar.titleTodayAt', {'time': time}) if day in ('Tomorrow', 'Today') else f'Interview {day.lower()}, {time}'
    return cards.card(title, '', blocks, emoji='🗓')

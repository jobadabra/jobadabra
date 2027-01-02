#!/usr/bin/env python3
"""Focus: what to do next in the job search, most important first. No AI, so it costs nothing.

Read from the active store (src/stores: applications, events, interviews, insights; Notion or this Mac), in this order:
1. 💬 Reply: a person wrote (a reply, a recruiter's pitch, an offer) and nothing was done since.
   📅 Book the call: the reply invites you to pick a slot.
2. 🎤 Prepare: an interview is coming (within 48 h first); "did it happen?" once its time passed and nothing was
   recorded (yes: notes and a review; no: moved or cancelled), or 📝 review one that was recorded.
   📨 Follow up: you wrote last (a "Replied" event: your logged chat, your sent Gmail, Done here) and nothing came
   back for FOLLOW_UP_HOURS; no interview ahead. It replaces "Move it forward" for that job.
   🤝 Move it forward: a Screening with nothing booked and no news for 3 days. ⏳ Waiting for their next step
   after an interview you reviewed, until 3 days without news.
3. 📨 Apply: today's applications against the daily target, with the jobs whose kit is ready.
4. 🔎 Learn: the latest rejection lesson; ⏳ applications waiting 7+ days without a human reply.

"Done" on a reply item logs a "Replied" event (the store keeps it; the item then goes away). The Desktop App shows
the list (Focus) and, at 11:00, 15:00 and 19:00, reminds you (notification, and Telegram with --send) when
you're behind the daily target or someone waits for an answer.

Usage:
  python -m src.focus [--target 30]            # the list as JSON (for the app); the target defaults to
                                               # "Daily applications target" on ⚙️ Search settings
  python -m src.focus done <page id> replied   # you answered: log it
  python -m src.focus done <page id> details_skipped  # you don't know the employer yet: it stays skipped
  python -m src.focus history                   # what you resolved from Focus, newest first
  python -m src.focus remind [--target 30] [--send]
"""
from .ui_copy import text, join, wire
from .focus_items import date_words, missing_words, enum_words
import argparse
from datetime import date, datetime, timedelta, timezone
from html import escape
from . import notification_cards as cards
import json
import os
import sys
from zoneinfo import ZoneInfo

from . import telegram, tgcard, tz
from .app_source import APP_SOURCE, is_app_source
from . import feedback
from .desktop_jobs import has_kit
from .features import disabled
from .notion import client as notion
from .notion import funnel as funnel_steps
from .notion.ledger import OUTCOME_STAGES, REPLY
from .stores import base
from . import focus_cards, focus_mail, focus_waiting, suggestions, suggestions_pay, suggestions_search
# The helpers live in focus_items.py and focus_state.py; every name stays importable from here.
from .focus_items import (  # noqa: F401
    TZ, DEFAULT_TARGET, REPLIED, ENDED, NEEDS_ANSWER, WAITING_DAYS, QUIET_DAYS, SOON_HOURS, STALE_DAYS,
    FOLLOW_UP_HOURS, YOURS, THEIRS, _when, _ago, _field, _role, _asked_subject,
    answered_questions, _gmail, _booking_link, _item, _short, present, summary, _days_ago)
from .focus_state import (  # noqa: F401
    BOOKKEEPING, _bookkeeping, _events_by_app, _interviewed, reviewed_interviews, _day, prep_state,
    _applied_today, _applied_ids, _applied_by_day, PLACEHOLDER_URL, thin, questions, details_token, _same_interview,
    _skipped_details, follow_up, funnel, origin_of, _key, turns)

STRATEGY_ROWS = (*suggestions_search.ROWS, 'ideas')   # the rows Strategy hides by an answer kept in the store
# Why (insights PR 1c, owner 28 Oct 2026): the Jobs drawers' rows are made in the window (renderer/question-entries.js), so Focus only says which of their keys a Not now still hides.
QUESTION_ROWS = ('letter', 'details', 'learned')


def _prepared(row):
    """True when Apply would start this application first: it has its kit (src/desktop_jobs.py has_kit, the rule the Jobs list gives Apply)."""
    return has_kit(_field(row, 'stage') or '', _field(row, 'next_step') or '')


def _shown(item, by_app, now, gmail):
    """An item with the card's words (present), how long it has waited (`waited` facts and the app's `age` line) and its place and topic in the list."""
    item['waited'] = focus_waiting.since_last(item, by_app.get(_key(item['page_id']), []), now)
    return {**present(item, gmail), 'age': focus_waiting.age_words(item), 'place': suggestions.place(item['kind']), 'topic': suggestions.item_topic(item['kind'])}


def build(rows, events, interviews=(), *, target=DEFAULT_TARGET, now=None, insights=(), gmail=True, tune=None, search=()):
    """{'items': [...], 'suggestions': [...], 'today': {...}}: the focus list, most important first, each item with its place
    (Up next or Suggestions, src/suggestions.py), and the engine's suggestions. Pure: no I/O. rows, events, interviews,
    insights: store records (an application's or insight's 'link' is its page, when the store has one); tune: src/tune.py's answer;
    search: Strategy's search entries (src/suggestions_search.py)."""
    now = now or datetime.now(timezone.utc)
    today = now.astimezone(TZ).date()
    by_app, interviewed, items = _events_by_app(events), _interviewed(interviews), []
    for row in rows:
        stage, key = _field(row, 'stage'), _key(row['id'])
        history = by_app.get(key, [])
        status = _field(row, 'feedback_status')
        kinds = {e['kind'] for e in history}
        received = _field(row, 'employer_feedback')
        last_received = max((e['at'] for e in history if e['kind'] == feedback.RECEIVED and e['at']), default=None)
        last_reviewed = max((e['at'] for e in history if e['kind'] == feedback.REVIEWED and e['at']), default=None)
        if not disabled('feedback') and received and (not last_reviewed or (last_received and last_received > last_reviewed)):
            detail = text('focusCards.build.m001', 'Read their feedback, then choose what to practise before your next interview. It also feeds your insights and weekly report.')
            items.append(_item(2, 'feedback_review', '💬', text('focusCards.build.m002', 'Learn from employer feedback'), detail, row, employer_feedback=received))
        if stage == 'Rejected':
            if received or feedback.SKIPPED in kinds or status == 'Skipped':
                continue
            if feedback.REQUESTED in kinds or status == 'Asked for feedback':
                kind, detail = 'feedback_wait', (text('focusCards.build.m003', 'Your request is sent. Gmail checks will collect their reply; you can also paste feedback here.') if gmail else
                                                 text('focusCards.build.m004', 'Your request is sent. Connect Gmail to collect their reply, or paste feedback here.'))
            elif feedback.eligible_status(_field(row, 'feedback_status'), history):
                kind, detail = 'feedback', text('focusCards.build.m005', 'You reached Screening or later. Ask for one or two concrete points: real feedback helps improve your next interview.')
            else:
                continue
            rejection = next((e for e in reversed(history) if e['kind'] == 'Rejected'), {})
            items.append(_item(4 if kind == 'feedback_wait' else 2, kind, '💬', text('focusCards.build.m006', 'Ask for feedback'), detail, row,
                               _gmail(rejection.get('source_id')), text('focusCards.build.m007', 'Open email'), draft=feedback.draft(row), employer_feedback=''))
            continue
        if stage in ENDED:
            continue
        # Talking or interviewing, but the employer isn't known (an agency's invitation, a hidden client): ask the
        # owner for the details (the app opens its Log box on this job: paste the LinkedIn chat or the job link).
        # Asked until you log something on the job (the Log box): then you've said what you know; what the chat
        # didn't say (a hidden employer, no salary) stays visible on the job, not as a to-do.
        told = any(e['source_id'].startswith('paste:') for e in history)
        missing = [] if told else thin(row)
        # An agency keeping its client hidden after you already had the call (a reviewed interview): the employer isn't
        # something pasting more messages will fill in, so it is not a to-do (it shows on the job once they name it).
        if 'company' in missing and _field(row, 'via') and interviewed.get(key, {}).get('reviewed'):
            missing = [m for m in missing if m != 'company']
        # Only once an interview is booked: an agency keeping the employer hidden while you're only talking is normal.
        coming_at = _when(_field(row, 'next_interview'))
        # Why (owner's notifications, Dec 2026: "What can be done for an interview that is in the past?"): details help only before the call; after it, "Did the interview happen?" asks.
        if stage in ('Interview scheduled', 'Interviewing') and missing and not (coming_at and coming_at <= now):
            # Skip means "I don't know yet" for this interview. A later date asks again; the same one stays quiet.
            if _skipped_details(history, coming_at, stage):
                missing = []
            else:
                when = text('focusCards.build.m008', 'Interview {value}', {'value': date_words(coming_at.astimezone(TZ), '%a %d %b, %H:%M')}) if coming_at and coming_at > now else enum_words(stage)
                who = _field(row, 'company') or _field(row, 'via') or text('focusCards.build.m009', 'a recruiter')
                items.append(_item(1, 'details', '🧩', text('focusCards.build.m010', 'Add details: {who} — {value}', {'who': who, 'value': _role(row)[:70]}),
                                   text('focusCards.build.m011', "{when}, but Jobadabra doesn't know the {value}. Paste the LinkedIn chat, the recruiter's message or the job link: it fills in the job, so your prep and kit fit it.", {'when': when, 'value': missing_words(missing, alternative=True)}),
                                   row, missing=missing, interview_at=_field(row, 'next_interview'), from_mail=any(_gmail(e['source_id']) for e in history),
                                   said=next((note for e in reversed(history) if _gmail(e['source_id']) and (note := focus_mail.said(e['note']))), '')))
        last = next((e for e in reversed(history) if not _bookkeeping(e)), None)
        company = _field(row, 'company') or _field(row, 'via') or text('focusCards.build.m012', 'A recruiter')
        label = join(' — ', [company, _role(row)[:70]])
        if last and last['kind'] in NEEDS_ANSWER:
            asked, upcoming = focus_waiting.answer_item(row, last, label, now), _when(_field(row, 'next_interview'))
            items += [asked] if asked else []
            # An interview still ahead keeps its own "Prepare" item next to the answer that is waiting (the recruiter
            # asking you to confirm the time must not hide the preparation for it).
            if not (upcoming and upcoming > now and last['kind'] != 'Offer'):
                continue
        coming = _when(_field(row, 'next_interview'))
        if coming and coming > now:
            hours = (coming - now).total_seconds() / 3600
            if hours <= 14 * 24:
                prep_at = _field(row, 'interview_prep')
                kit = prep_state(prep_at, reviewed_interviews(interviews, row['id']), history)
                detail = (text('focusCards.build.m028', 'Interview {value}. Read the posting and your kit, and practise the topics you answered weakly before.', {'value': date_words(coming.astimezone(TZ), '%a %d %b, %H:%M')}))
                if kit['stale']:
                    detail = join('', [detail, text('focusCards.build.m029', " {reason}: build a new kit for this round; the earlier one stays on the job's page.", {'reason': kit['reason']})])
                items.append(_item(1 if hours <= SOON_HOURS else 2, 'prepare', '🎤', text('focusCards.build.m030', 'Prepare: {label}', {'label': label}), detail, row,
                                   at=coming.isoformat(), prep_at=prep_at, prep_stale=kit['stale'],
                                   prep_reason=kit['reason'], prep_since=kit['since'], prep_why=kit['why']))
                continue
        seen = interviewed.get(key, {})
        if coming and coming <= now:
            held_day = coming.astimezone(TZ).date().isoformat()
            if seen.get('day', '') < held_day:  # nothing recorded since: ask (one item per interview)
                items.append(_item(1, 'happened', '🔎', text('focusCards.build.m031', 'Did the interview happen? {label}', {'label': label}),
                                   text('focusCards.build.m032', 'It was {value}. Yes: note how it went (salary, next steps, people, questions) and it moves on. No: say if it moved or was cancelled.', {'value': date_words(coming.astimezone(TZ), '%a %d %b, %H:%M')}),
                                   row, at=coming.isoformat()))
                continue
            if seen.get('reviewed', '') < held_day and now - timedelta(days=3) < coming:
                items.append(_item(2, 'review', '📝', text('focusCards.build.m033', 'Review the interview: {label}', {'label': label}),
                                   text('focusCards.build.m034', "It was {value}. It's recorded: review it (Interviews) while you remember it: you get a review of every answer.", {'value': date_words(coming.astimezone(TZ), '%a %d %b')}), row))
                continue
        follow = follow_up(row, history, now, seen) if not (coming and coming > now) else None
        if follow:  # you wrote last and they haven't answered: before "move it forward", which it replaces
            items.append(follow)
            continue
        talking = ('Recruiter lead', 'Screening', 'Interview scheduled', 'Interviewing')
        if seen.get('reviewed') and stage in talking and not (coming and coming > now):
            # An interview was held and reviewed: their move. Calm until QUIET_DAYS pass without news.
            news = max([seen['reviewed']] + [e['at'].astimezone(TZ).date().isoformat() for e in history if e['at']])
            quiet = (today - date.fromisoformat(news)).days
            if quiet >= STALE_DAYS:
                continue  # long quiet after an interview: not a to-do any more (as before reviews were read)
            if quiet < QUIET_DAYS:
                items.append(_item(4, 'waiting', '⏳', text('focusCards.build.m035', "Waiting for {company}'s next step", {'company': company}),
                                   text('focusCards.build.waitingOne' if QUIET_DAYS - quiet == 1 else 'focusCards.build.waitingOther', 'Interview reviewed. Next: {next_step}. Nothing to do yet; follow up if there is no news in {count} day.' if QUIET_DAYS - quiet == 1 else 'Interview reviewed. Next: {next_step}. Nothing to do yet; follow up if there is no news in {count} days.', {'next_step': seen['next_step'] or text('focusCards.build.m036', 'not stated'), 'count': QUIET_DAYS - quiet}),
                                   row, next_step=seen['next_step'], after_interview=True, quiet=quiet, at=news))
            else:
                items.append(_item(2, 'nudge', '🤝', text('focusCards.build.m038', 'Move it forward: {label}', {'label': label}),
                                   text('focusCards.build.m039', 'No news for {quiet} days since the interview. Next step was: {value}. Ask where things stand.', {'quiet': quiet, 'count': quiet, 'value': seen['next_step'] or text('focusCards.build.m036', 'not stated')}), row, quiet=quiet))
            continue
        if stage in ('Screening', 'Interview scheduled') and not (coming and coming > now):
            quiet = (now - last['at']).days if last and last['at'] else QUIET_DAYS
            if quiet >= QUIET_DAYS or stage == 'Interview scheduled':
                items.append(_item(2, 'nudge', '🤝', text('focusCards.build.m038', 'Move it forward: {label}', {'label': label}),
                                   text('focusCards.build.m041', '{stage}, nothing booked{value}. Propose times for the next call, or ask where things stand.', {'stage': enum_words(stage), 'value': text('focusCards.build.m040', ' and no news for {quiet} days', {'quiet': quiet, 'count': quiet}) if quiet >= QUIET_DAYS else ''}), row, quiet=quiet))
    items += questions(rows, events, now)
    done_today = _applied_today(rows, by_app, today)
    left = max(target - done_today, 0)
    if left:
        # Why (5 Nov 2026, owner): "The user cares only about applying": the row names the best jobs to apply to; Kit ready is internal, so a job there is a Saved job.
        # Prepared jobs first, then by fit: the order an Apply batch takes them (desktop/lib/apply.js pick, then pickMissing).
        waiting_jobs = sorted((r for r in rows if _field(r, 'stage') in ('Saved', 'Kit ready')), key=lambda r: (not _prepared(r), -(r.get('fit') or 0)))
        best = list(dict.fromkeys(name for r in waiting_jobs if (name := _field(r, 'company'))))[:2]
        items.append(_item(3, 'apply', '📨', text('focusCards.build.applyOne' if left == 1 else 'focusCards.build.applyOther', 'Apply to {count} more job today' if left == 1 else 'Apply to {count} more jobs today', {'count': left}),
                           join("", [text('focusCards.build.m043', '{done_today} of {target} today.', {'done_today': done_today, 'target': target}), text('focusCards.build.m044', ' Your best: {value}.', {'value': ", ".join(best)}) if best else '']),
                           applied=done_today, left=left, best=best, target=target))
    waiting = [r for r in rows if _field(r, 'stage') in ('Applied', 'Confirmation received')
               and (applied := _when(_field(r, 'applied_on'))) and (now - applied).days >= WAITING_DAYS]
    if waiting:
        items.append(_item(4, 'waiting', '⏳', text('focusCards.build.applicationsOne' if len(waiting) == 1 else 'focusCards.build.applicationsOther', '{count} application waiting {days}+ days' if len(waiting) == 1 else '{count} applications waiting {days}+ days', {'count': len(waiting), 'days': WAITING_DAYS}),
                           text('focusCards.build.m046', 'No human reply yet. For the ones you care most about, message the recruiter or a team member on LinkedIn; let the rest go (they close as No response after 21 days).')))
    order = {'offer': 0, 'book': 1, 'which_job': 1.2, 'happened': 1.3, 'details': 1.5, 'reply': 2, 'prepare': 3, 'review': 4,
             'follow_up': 4.5, 'feedback_review': 5,
             'feedback': 6, 'nudge': 7, 'apply': 8, 'learn': 9, 'still': 9.5, 'feedback_wait': 10, 'waiting': 11}
    items.sort(key=lambda i: (i['priority'], order[i['kind']]))
    # Why (owner, 22 Dec 2026, live: a recruiter's row "Reply today" had no way out): the row's menu offers "Dismiss" for outreach never applied to, "I'm out: withdraw" for an application.
    sent = _applied_ids(rows, by_app)
    items = [_shown({**item, 'applied_to': _key(item['page_id']) in sent} if item['page_id'] else item, by_app, now, gmail) for item in items]
    # The weekly report's door counts only when the app can carry it out now (src/suggestions.py DOORS).
    doors = {'find_jobs', 'tailor'} | ({'tune'} if suggestions.tune_entry(tune) else set()) | ({'prep'} if any(i['kind'] == 'prepare' for i in items) else set())
    return wire({'items': items, 'today': {'applied': done_today, 'target': target,
                                      'history': _applied_by_day(rows, by_app, today)},
            'suggestions': suggestions.pool(insights=insights, tune=tune, events=events, now=now, doors=doors, rows=rows, search=search),
            # Strategy draws its rows from its own fresh check: these are the ones answered (Not now, Not true) wherever they were shown.
            'suggestions_hidden': sorted(key for key in suggestions.hidden(insights, now) if key.split(':')[0] in STRATEGY_ROWS + QUESTION_ROWS + ('hosted', 'focus')),   # 'focus': the funnel advice (renderer/pages/funnel-cards.js focus:funnel:<step>), drawn by the window
            'mail': focus_mail.updates(rows, events, now),   # what the mail check recorded, for the daily message
            'summary': summary(items), 'funnel': funnel(rows, events), 'turns': turns(rows, by_app),   # who wrote last: Up next's tabs (renderer/pages/focus-waiting.js)
            'answered_questions': answered_questions(rows, events),
            'generated_at': now.isoformat(timespec='seconds')})


def settings_target():
    """The daily target from ⚙️ Search settings ("Daily applications target"), read from Notion first."""
    from .notion import search_settings
    search_settings.sync_quietly()
    try:
        return max(int(search_settings.load_cached()['preferences'].get('daily_applications_target') or DEFAULT_TARGET), 1)
    except (TypeError, ValueError):
        return DEFAULT_TARGET


def gmail_connected():
    """Whether a Gmail check can run here (a Google sign-in saved, mail not switched off). A revoked sign-in still counts: the Gmail check says that one itself."""
    from .sources.google import Google
    from .sources.gmail_imap import gmail_reader
    try:
        return gmail_reader(Google.from_env()) is not None   # replies are collected from Gmail only: an app password, or a sign-in that may read it
    except Exception:  # noqa: BLE001 - the wording only; Focus never fails on it
        return True


def _linked(stores, records):
    """Records with their page's link ('' when the store has no pages)."""
    return [{**r, 'link': stores.link(r['id']) or ''} for r in records]


def _tune(rows):
    """Tune my strategy's answer (src/tune.py, counts only, no AI) from the applications already read; None when there is no jobs cache
    yet or it can't be read: Focus never fails on Tune. Why (insights PR 1a, 28 Oct 2026): Tune comes to you after every search."""
    from . import store, tune
    from .paths import jobs_db, load_search_config
    path = jobs_db()
    if not os.path.exists(path):
        return None
    try:
        with store.connect(path) as db:
            return tune.run(db, None, load_search_config(), stages={r['url'].strip(): r.get('stage') or None for r in rows if r.get('url')})
    except Exception:  # noqa: BLE001 - a missing table or settings file: no Tune entry
        return None


def load(stores, *, target=None, now=None, gmail=None):
    """Applications, events, interviews, every insight (answers to suggestions can be old) and (without a target given) the
    Search settings target, read at once from the store; Tune from the jobs cache on this Mac."""
    # Side by side only for a store reached over the network (Notion: a page load waits for the slowest read, not the sum); a store on
    # this Mac is read in turn: its sqlite connection refuses another thread (the SQLite store's Focus and Reports failed, 9 Oct 2026).
    read = notion.together if base.CLOUD in (stores.caps or ()) else (lambda *calls: [call() for call in calls])
    rows, events, interviews, target, insights = read(
        stores.applications.list, stores.events.list, stores.interviews.list,
        lambda: target or settings_target(), stores.insights.list)
    return build(_linked(stores, rows), events, _linked(stores, interviews), target=target, now=now,
                 insights=_linked(stores, insights), gmail=gmail_connected() if gmail is None else gmail, tune=_tune(rows),
                 search=[*suggestions_search.now(suggestions.set_aside(insights)), *suggestions_pay.now(rows)])


def _who(item):
    """Who an item is about, for the reminder and its card: the company, else the agency, else the job, else "A recruiter".
    Why (owner's Telegram, 2 Dec 2026): two waiting answers both read "A recruiter" although the agency and the job were known."""
    return item.get('company') or item.get('via') or item.get('job') or ''


def _waiting(items):
    """The items that wait for the person's answer: what the reminder counts, names and gives buttons to."""
    return [item for item in items if item['kind'] in focus_waiting.KINDS]


def _answerable(items):
    """The items of the card that get buttons: at most three answers, then at most three about feedback (as reminder_card lists them)."""
    return _waiting(items)[:3] + [item for item in items if item['kind'] in ('feedback', 'feedback_review')][:3]


def reminder(focus, now=None):
    """One reminder text, or '' when there's nothing worth interrupting for."""
    now = now or datetime.now(timezone.utc)
    today, items = focus['today'], focus['items']
    waiting = _waiting(items)
    soon = [i for i in items if i['kind'] == 'prepare' and i['priority'] == 1]
    # Behind the target: fewer than the share of the day that has passed (from 8:00 to 20:00).
    hour = now.astimezone(TZ).hour + now.astimezone(TZ).minute / 60
    expected = today['target'] * min(max((hour - 8) / 12, 0), 1)
    behind = today['applied'] < expected
    parts = []
    if waiting:
        parts.append(f"💬 {len(waiting)} {'person waits' if len(waiting) == 1 else 'people wait'} for your answer: "
                     + ', '.join(_who(i) or 'a recruiter' for i in waiting[:3]))
    if soon:
        parts.append('🎤 Interview soon: ' + ', '.join(_who(i) for i in soon[:2]))
    learning = [i for i in items if i['kind'] in ('feedback', 'feedback_review')]
    if learning:
        parts.append(f"💬 {len(learning)} feedback action(s): " + ', '.join(_who(i) for i in learning[:3])
                     + ' — one useful point can improve your next interview')
    if behind:
        parts.append(f"📨 {today['applied']}/{today['target']} applications today")
    return '\n'.join(parts)


def reminder_card(focus, now=None, mail=False):
    """The reminder as a Telegram card: "Your focus", one block per thing that needs you, then "Today". mail: its e-mail form, with a mark where each person's buttons go (focus_cards.mail_mark)."""
    now = now or datetime.now(timezone.utc)
    today, items = focus['today'], focus['items']
    waiting = _waiting(items)
    soon = [i for i in items if i['kind'] == 'prepare' and i['priority'] == 1]
    learning = [i for i in items if i['kind'] in ('feedback', 'feedback_review')]
    hour = now.astimezone(TZ).hour + now.astimezone(TZ).minute / 60
    behind = today['applied'] < today['target'] * min(max((hour - 8) / 12, 0), 1)
    # One line a person in a group (owner, 19 Dec 2026, via coordinator 27, the one look of every Telegram message): "• <b>Who</b> · what waits", in place of a heading
    # per person over the same sentence. In the e-mail form each person's mark stays on the line under them (where the site draws their buttons).
    line = lambda who, what, extra='': cards.join('', ['• <b>', who, '</b>', cards.join(' · ', ['', what]) if what else '', extra])
    marked = lambda part, number: cards.join('\n', [part, focus_cards.mail_mark(number)]) if mail else part
    learned = lambda item: cards.join('\n', ['', focus_cards.age(item)]) if focus_cards.age(item) else ''   # its age on the line under it: one line would run past 120 characters
    blocks = [cards.block('', *[marked(line(cards.safe(_who(item)) if _who(item) else cards.words('focus.recruiter'), focus_cards.waiting(item)), number)
                                for number, item in enumerate(waiting[:3])]),
              cards.block('', *[line(escape(_who(item)), cards.words('focus.soon')) for item in soon[:2]]),
              cards.block('', *[marked(line(escape(_who(item)), cards.words('focus.askFeedback' if item['kind'] == 'feedback' else 'focus.learning'), learned(item)), number)
                                for number, item in enumerate(learning[:3], len(waiting[:3]))])]   # the order of _answerable
    blocks = [block for block in blocks if cards.shown(block).strip()]
    if behind or not blocks:
        blocks.append(cards.block(cards.words('focus.today'), cards.safe(cards.words('focus.progress', {'applied': today['applied'], 'target': today['target']}))))
    counts = [cards.words('focus.waitingCount', count=len(waiting)) if waiting else '',
              cards.words('focus.soonCount', count=len(soon)) if soon else '',
              cards.words('focus.learningCount', count=len(learning)) if learning else '']
    return cards.card(cards.words('focus.title'), cards.dot(*counts), blocks, emoji='🧭')


# ---- history: what you resolved from Focus (Notion keeps it: 📈 Application Events from the app, and 💡 Insights you rated)
HISTORY_TITLES = {
    'Replied': ('💬', 'Replied to {company}'),
    'Feedback requested': ('🙋', 'Asked {company} for feedback'),
    'Feedback received': ('📥', 'Got feedback from {company}'),
    'Feedback reviewed': ('📝', "Reviewed {company}'s feedback"),
    'Feedback skipped': ('⏭️', 'Skipped asking {company} for feedback'),
    'Details skipped': ('⏭️', "Don't know the employer yet: {company}"),
    'Interview cancelled': ('🚫', 'Interview with {company} cancelled'),
    'Interview scheduled': ('📅', 'Interview with {company} moved'),
    'Interviewing': ('🎤', 'Interview with {company} held'),
    'Screening': ('🎤', 'Screening call with {company} held'),
}

ANSWERED_THERE = (REPLIED, feedback.REQUESTED, feedback.REVIEWED, feedback.SKIPPED)   # what the buttons under the card log


def history(stores, days=90):
    """Newest first: [{at, kind, emoji, title, note, url}] for the last `days` days."""
    since = (date.today() - timedelta(days=days)).isoformat()
    apps = {app['id']: app for app in stores.applications.list()}
    items = []
    for event in stores.events.list():
        # An answer, or feedback, marked Done under the Telegram message or in its e-mail is the same Done as the app's.
        if not (is_app_source(event['source']) or (event['source'] in ('Telegram', 'E-mail') and event['kind'] in ANSWERED_THERE)) or (event['at'] or '')[:10] < since:
            continue
        kind, app = event['kind'] or '', apps.get(event['app_id']) or {}
        company = app.get('company') or app.get('title') or text('focusCards.build.m047', 'an employer')
        emoji, title = HISTORY_TITLES.get(kind, ('✓', f'{kind} · {{company}}'))
        items.append({'at': event['at'] or '', 'kind': kind, 'emoji': emoji, 'title': text('focusCards.history.' + str(list(HISTORY_TITLES).index(kind)), title, {'company': company}) if kind in HISTORY_TITLES else title.format(company=company),
                      'note': (event['note'] or '')[:240], 'url': stores.link(event['id']) or ''})
    for insight in stores.insights.list(since=since):
        rated = (insight['fields'] or {}).get('feedback')
        if not rated:
            continue
        items.append({'at': insight['day'] or '', 'kind': 'insight', 'emoji': '💡', 'title': text('focusCards.build.m048', 'Insight: {rated}', {'rated': rated}),
                      'note': (insight['title'] or '')[:240], 'url': stores.link(insight['id']) or ''})
    # Interviews reviewed (their "Review the interview" step leaves Up next once the review is saved). When: the
    # record's creation (the store keeps no last-edit time for an interview).
    for interview in stores.interviews.list():
        at = interview['created_at'] or ''
        if not interview['overall'] or at[:10] < since:
            continue
        overall = (interview['overall'] or '').capitalize()
        items.append({'at': at, 'kind': 'interview_review', 'emoji': '🎤',
                      'title': text('focusCards.build.m050', 'Reviewed the interview: {value}', {'value': interview['title'] or text('focusCards.build.m049', 'an interview')}),
                      'note': text('focusCards.build.m051', 'Outcome: {overall}', {'overall': overall}) if overall else '', 'url': stores.link(interview['id']) or ''})
    return wire(sorted(items, key=lambda item: item['at'], reverse=True))


def _last_sent_file():
    """Where the last Focus card sent is kept: <data folder>/focus-last-sent.json ({"day": local YYYY-MM-DD, "text": the card})."""
    from .paths import DATA
    return DATA / 'focus-last-sent.json'


def already_sent_today(message, now=None):
    """True when this exact Focus card already went out today (this Mac's day): the reminder runs several times a day and repeats only what changed.
    Why (owner, 2 Dec 2026): the same "Your focus" card came up to 4 times a day for two weeks; chosen: "only when it changed (or once a day)".
    A missing or unreadable file means not sent."""
    try:
        last = json.loads(_last_sent_file().read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return False
    return last.get('day') == (now or datetime.now()).date().isoformat() and last.get('text') == message


def remember_sent(message, now=None):
    """Keeps the card just delivered as today's last; a write that fails only means the next run may send it again."""
    try:
        _last_sent_file().write_text(json.dumps({'day': (now or datetime.now()).date().isoformat(), 'text': message}), encoding='utf-8')
    except OSError:
        pass


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('command', nargs='?', default='list', choices=('list', 'done', 'remind', 'history'))
    parser.add_argument('page_id', nargs='?')
    parser.add_argument('what', nargs='?', default='replied')
    parser.add_argument('--target', type=int, help='default: "Daily applications target" on ⚙️ Search settings')
    parser.add_argument('--send', action='store_true', help='remind: also send it to Telegram')
    args = parser.parse_args(argv)
    from . import ledger_store, suggestions_kept
    from .stores import open_stores
    stores = open_stores()
    if args.command == 'history':
        print(json.dumps({'items': history(stores)}, ensure_ascii=False))
        return 0
    if args.command == 'done':
        if not args.page_id:
            raise SystemExit('done needs the application page id')
        row = stores.applications.by_id(args.page_id)
        if not row:
            raise SystemExit(f'No application {args.page_id}')
        if args.what == 'details_skipped':
            token = details_token(_when(_field(row, 'next_interview')), _field(row, 'stage'))
            ledger_store.add_event(stores, row, 'Details skipped', APP_SOURCE, note="You don't know the employer yet",
                                   source_id=f'skip-details:{token}')
        else:
            ledger_store.add_event(stores, row, REPLIED, APP_SOURCE, note='You followed up (marked done in Focus)'
                                   if args.what == 'followed_up' else 'You answered (marked done in Focus)')
        print(json.dumps({'ok': True}))
        return 0
    try:
        focus = load(stores, target=args.target)
    except Exception as error:
        from . import notion_outage
        if stores.name != 'notion' or not notion_outage.is_unreachable(error):
            raise
        code = f' (HTTP {error.code})' if hasattr(error, 'code') else ''
        print(f'Warning: Focus could not read Notion{code}; reminder skipped.')
        return 0
    suggestions_kept.keep(stores, focus.get('suggestions', []), datetime.now(TZ))
    if args.command == 'remind':
        text = reminder(focus)
        if text and args.send:
            from .features import disabled
            if not disabled('telegram'):
                token, chat_id = telegram.credentials()   # (None, None) = e-mail only
                people = [(item, _who(item)) for item in _answerable(focus['items'])]
                message, keyboard = focus_cards.buttons(reminder_card(focus), people)
                email = (cards.shown(reminder_card(focus, mail=True)), focus_cards.mail_presses(people))
                if not already_sent_today(message):
                    if telegram.deliver(message, token, chat_id, keyboard, email=email, **cards.delivery(message, keyboard)) is not None:
                        remember_sent(message)
        print(json.dumps({'text': text}))
        return 0
    print(json.dumps(focus, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())

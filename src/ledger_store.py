"""The application ledger on the store (src/stores): stage events, the Applied mark and the frozen record, for every
adapter (sqlite, notion, memory). What src/notion/ledger.py does on a Notion `tracker`, written on records.

The rules are shared, not copied: when an event repeats one already there (src/stores/rules.py add_event), what a
record holds (build_fields) and its section's text (record_markdown) come from src/notion/ledger_events_util.py and
ledger_record.py, which the Notion path asks too. On Notion the section is today's "🗂 Application record" toggle
(the store's block codec). Callers that still hold a tracker keep src/notion/ledger.py until their lane moves.
Guarded by tests/unit/notion/test_ledger_store.py (memory store; Notion parity on the stand-in).
"""
import json
import re
import uuid
from datetime import date, datetime, timedelta, timezone

from . import gone_pages, notification_cards as cards, tz
from .ai import kit as kit_module, score_evidence
from .day import iso_day
from .notion import ledger
from .notion.ledger_record import RECORD_HEADING, build_fields, cv_version, record_markdown
from .sources import ats
from .stores import base, rules


def find(stores, url):
    app = stores.applications.get(url)
    if not app:
        raise LookupError(f'No Applications row for {url}')
    return app


# ---------- events ----------

def day_of(at):
    """The date `at` (a date, or a time) falls on in the account's own time zone (JOBADABRA_TZ), as 2027-01-31; '' when it cannot be read."""
    from .notion.ledger_events_util import moment
    found = moment(at)   # the earliest time there is when it cannot: moving that into a zone west of UTC raises
    return '' if found.year < 1900 else found.astimezone(tz.local_zone()).date().isoformat()


def upkeep_event_id(app, stage, day):
    """The id of an event the daily upkeep writes for itself, from (job link, stage, day): the Mac and the search on our server derive the same
    one, so the two running on one day leave one event, not two. A job with no link is told by its record. With no `day`, '': the store gives its own."""
    if not day:
        return ''
    link = base.url_key(app['url']) if (app.get('url') or '').strip() else f'no-link:{app["id"]}'
    return uuid.uuid5(uuid.NAMESPACE_URL, f'{link}|{stage}|{day}').hex


def add_event(stores, app, kind, source, *, at=None, note='', source_id='', interview_at='', event_id=''):
    """One event of the application `app` (its record), as src/notion/ledger.py add_event: the dedupe is
    rules.add_event's (one copy, above the interface); a repeat is returned as it is, marked `_existing`."""
    event, existing = rules.add_event(stores, app, kind, source, at=at, note=note, source_id=source_id,
                                      interview_at=interview_at, event_id=event_id)
    return {**event, '_existing': True} if existing else event


def archive_events(stores, app, kind):
    """This application's events of one kind leave its timeline (an Applied that never was); how many."""
    return stores.events.archive(app['id'], kind)


# ---------- the frozen record ----------

def _kit(stores, app_id):
    """The application kit: the JSON fence in the kit's section (the last one), or None."""
    text = stores.applications.section(app_id, kit_module.KIT_HEADING) or ''
    fences = re.findall(r'```json\n(.*?)\n```', text, re.S)
    try:
        return json.loads(fences[-1]) if fences else None
    except ValueError:
        return None


def _match_columns(found):
    """A match as the record has always held it: each 🎯 Job Matches column by its name, as ledger_blocks.plain reads it (an empty
    select or date is None, empty text '', a multi-select a list). The names come from the Notion adapter's column map, the record's
    own format on every store."""
    from .stores.notion_matches import COLUMNS, PARTS
    empty_none = {'select', 'date', 'number', 'url'}
    values = {column: (None if kind in empty_none and found.get(field) in ('', None) else found.get(field))
              for field, column, kind in COLUMNS}
    detail = found.get('fit_detail') or {}
    values.update({column: (detail.get('parts') or {}).get(part) for part, column in PARTS})
    values.update({'Strengths': detail.get('strengths') or '', 'Gaps': detail.get('gaps') or '', 'CV evidence': score_evidence.pack(detail.get('evidence'))})
    if found.get('last_update'):
        values['Last update'] = found['last_update']
    return values


def match_of(stores, url, app):
    """The job's scores as src/notion/ledger_record.py match_for gives them ({'Score', 'Seniority', ...}): its 🎯 match, every
    column, when there is one (stores.matches.get: one row, not the list), else the application's own fit columns (a job you
    added has no match)."""
    found = stores.matches.get(url)
    if found:
        return _match_columns(found)
    app = app or {}   # company_for asks before there is an application
    own = {'Score': app.get('fit'), 'Seniority': app.get('seniority'), 'Work mode': app.get('work_mode'),
           'Tier': app.get('tier'), 'Salary': app.get('salary')}
    if app.get('recruiter'):
        own['Recruiter'] = True
    return {name: value for name, value in own.items() if value not in (None, '')}


def run_of(stores, url, app, run_dir=None):
    """The form-filling run ({'agent', 'minutes', ...}): the local run file, else the latest agent run of the job."""
    run = ledger.run_state(url, run_dir)
    if run is not None:
        return run
    # Why (A173, 22 Dec 2026): only the row's fields are used; with conversations, every past run cost a request or more and "Marked Applied" came 3 minutes late.
    runs = [r for r in stores.agent_runs.list(transcript=False) if base.url_key(r['url']) == base.url_key(url)]
    fields = [r.get('fields') or {} for r in runs]
    latest = max(fields, key=lambda f: f.get('started') or '', default=None)
    if not latest or not latest.get('agent'):
        return None
    return {'agent': str(latest['agent']).lower(), 'minutes': latest.get('minutes'), 'status': latest.get('status')}


def sent_form(stores, url, kit=None):
    """What the application's form held, from its newest fill's own rows ({fields, cover_letter, cv}), or None when no fill kept values.
    Why (A211, 22 Dec 2026, owner's app): only a terminal script ever wrote the form snapshot, so every application sent from the app
    froze the kit's drafts as its answers. The letter counts only when the form took one; the CV is the file that went in."""
    runs = [r for r in stores.agent_runs.list(transcript=False) if base.url_key(r['url']) == base.url_key(url)]
    runs = [f for f in (r.get('fields') or {} for r in runs) if any(row.get('value') for row in (f.get('data') or {}).get('fields') or [])]
    if not runs:
        return None
    data = max(runs, key=lambda f: f.get('started') or '')['data']
    held = [row for row in data['fields'] if row.get('outcome') == 'filled']
    cv = next((row['value'] for row in held if row.get('value') and row.get('source') == 'your CV'), '')
    drafts = [a['answer'] for a in (kit or {}).get('answers') or [] if a.get('answer')]
    fields = [{'label': row.get('label', ''), 'required': row.get('required'), 'value': _whole(row.get('value') or '', drafts),
               **({'accepted': 'sent' if row.get('accepted') is True else 'filling'} if row.get('source') == CONSENT_SETTING else {})} for row in held]
    letter = any(re.search(r'cover|letter', row.get('label') or '', re.I) for row in held)
    return {'fields': fields, 'cover_letter': (kit or {}).get('cover_letter', '') if letter else '', 'cv': cv}


CONSENT_SETTING = 'your consent setting'   # a row's source when the Consent boxes setting accepted it (extension/page/fill-report.js)
CUT_AT = (300, 2000)   # where a kept value is cut now, and in records written before 22 Dec 2026


def _whole(value, drafts):
    """A kept value is cut at its limit (app-core/src/fill-values.js): the draft it is the start of gives the rest."""
    return next((draft for draft in drafts if len(value) in CUT_AT and draft.startswith(value)), value)


def record(stores, url, *, now=None, force=False, posting=ats.posting, cv_path=ledger.DEFAULT_CV,
           snapshot_dir=None, run_dir=None):
    """Freeze the application record: its columns on the application, its text as the "🗂 Application record"
    section. Returns (app, 'recorded' | 'exists'); an existing record is kept unless force, or only kit drafts were
    known and the submitted form now is."""
    now = now or datetime.now(timezone.utc)
    app = find(stores, url)
    kit = _kit(stores, app['id'])
    form = ledger.form_snapshot(url, snapshot_dir) or sent_form(stores, url, kit)
    upgrade = form and app.get('answers_captured') != 'Form'
    if app.get('recorded') and not (force or upgrade):
        return app, 'exists'
    fields, data = build_fields(url, app, kit, match_of(stores, url, app), posting(url), form,
                                run_of(stores, url, app, run_dir), (form or {}).get('cv') or cv_version(cv_path), now)
    app = stores.applications.update(app['id'], fields)
    stores.applications.set_section(app['id'], RECORD_HEADING, record_markdown(data))
    return app, 'recorded'


# ---------- stages ----------

def mark_applied(stores, url, source='CLI', today=None, **record_options):
    """Stage → Applied (rules.mark: never over a later stage), an Applied event, and the frozen record. The record
    never blocks the marking: a failure there is reported, and `record --force` can redo it. Same lines as
    src/notion/ledger.py mark_applied."""
    today = today or date.today()
    app, outcome = rules.mark(stores, {'url': url}, 'Applied', today)
    lines = [f'{url}: {outcome}']
    if outcome != base.UNCHANGED:
        add_event(stores, app, 'Applied', source)
    try:
        _, recorded = record(stores, url, **record_options)
        lines.append(f'application record: {recorded}')
    except Exception as error:  # noqa: BLE001 — marking must succeed even if the snapshot can't
        lines.append(f'application record skipped: {type(error).__name__}: {error}')
    return '\n'.join(lines)


def set_stage(stores, url, stage, source='CLI', note=''):
    """Move an application to an outcome stage and log the event (a reply is an event only)."""
    if stage not in ledger.EVENT_KINDS:
        raise ValueError(f'Stage must be one of: {", ".join(ledger.EVENT_KINDS)}')
    if stage == 'Applied':
        return mark_applied(stores, url, source)
    app = find(stores, url)
    if stage != ledger.REPLY:
        changes = {'stage': stage}
        if stage == 'Rejected' and not app.get('feedback_status'):
            from . import feedback
            history = stores.events.list(app_id=app['id'])
            if app.get('stage') in feedback.REACHED or feedback.eligible_status(app.get('feedback_status'), history):
                changes['feedback_status'] = 'Not asked'
        app = stores.applications.update(app['id'], changes)
    add_event(stores, app, stage, source, note=note)
    return f'{url}: {stage}'


# ---------- an application made elsewhere ----------

def _fields_of(props):
    """Application fields from Notion-shaped column values (src/ai/added.py application_columns still writes those)."""
    from .stores import notion_rows
    return {field: notion_rows.read(props[column], kind) for field, column, kind in notion_rows.APPLICATION_COLUMNS
            if column in props}


def company_for(stores, url, meta):
    """The employer of a job page, as src/notion/ledger.py company_for: its metadata, else the scored job's (job board APIs often
    omit it), else the board's slug in the URL."""
    if meta.get('company'):
        return meta['company']
    return match_of(stores, url, None).get('Company') or ats.company_in_slug(ats.detect(url))


def add_application(stores, url, *, applied=None, approx=False, channel=None, via=None, source='CLI', meta=None,
                    today=None, origin=None, found=None):
    """Track an application made outside Jobadabra (or before it): the application at Applied, an Applied event on
    its date, and the frozen record. Same arguments and summary line as src/notion/ledger.py add_application.
    found: a dict that gets the application record ('row') and whether it was created ('created')."""
    from .notion import origin as origin_rule
    today = today or date.today()
    applied = applied or today
    meta = dict(meta if meta is not None else ledger.page_meta(url))
    meta['company'] = company_for(stores, url, meta)
    guess_channel, guess_via = ledger.channel_for(url)
    channel, via = channel or guess_channel, via if via is not None else guess_via
    fields = {'stage': 'Applied', 'applied_on': applied.isoformat(), 'date_approximate': bool(approx), 'channel': channel}
    if via:
        fields['via'] = via
    columns = _fields_of(meta.get('application_columns') or {})
    app = stores.applications.get(url)
    existed = bool(app)
    if app:
        if app['stage'] in ledger.OUTCOME_STAGES and app['stage'] != 'Applied':
            return cards.words('receipt.alreadyAt', {'stage': app['stage'], 'title': app['title']})
        fields.update({name: value for name, value in columns.items()
                       if name == 'fit' or app.get(name) in (None, '')})  # what you set stays
        app = stores.applications.update(app['id'], fields)
    else:
        posted = iso_day(meta.get('date_posted'))
        fields.update({'url': url, 'title': (meta.get('title') or url)[:200], 'company': meta.get('company') or '',
                       'location': meta.get('location') or '', 'source': 'Manual' if source == 'CLI' else source,
                       'origin': origin_rule.LABELS[origin_rule.stored(origin) or origin_rule.OUTBOUND]})
        if ledger._day(posted):
            fields['posted'] = posted
        fields.update(columns)
        app = stores.applications.create({k: v for k, v in fields.items() if k != 'stage'}, 'Applied')
    if found is not None:
        found.update(row=app, created=not existed)
    add_event(stores, app, 'Applied', source, at=applied.isoformat(),
              note='Applied outside Jobadabra' + ('; date is an upper bound (on or before)' if approx else ''))
    try:
        _, recorded = record(stores, url, posting=lambda _url: meta)
    except Exception as error:  # noqa: BLE001
        recorded = cards.words('receipt.recordSkipped', {'error': type(error).__name__})
    title = app.get('title') or meta.get('title') or url
    company = app.get('company') or meta.get('company') or '?'
    when = cards.join('', [cards.words('receipt.onOrBefore') if approx else '', applied.isoformat()])
    recorded_view = (cards.words('receipt.recorded' if recorded == 'recorded' else 'receipt.exists')
                     if recorded in ('recorded', 'exists') else recorded)
    return cards.words('receipt.tracked', {'title': title, 'company': company, 'when': when, 'channel': channel,
        'via': cards.words('receipt.via', {'via': via}) if via else '', 'recorded': recorded_view})


# ---------- the scheduled checks ----------

def latest_events(stores):
    """app id → {'kind', 'at'} of its latest stage event, 'last' (its latest event of any kind), 'replied' and
    'kinds', as src/notion/ledger.py latest_events gives them per Notion page."""
    from .notion.ledger_events_util import moment
    latest = {}
    for event in stores.events.list():
        at, kind = event['at'] or '', event['kind']
        item = latest.setdefault(event['app_id'], {'kind': None, 'at': '', 'last': '', 'replied': False})
        item['last'] = max(item['last'], at, key=moment) if item['last'] else at
        item['replied'] |= kind == ledger.REPLY
        item.setdefault('kinds', set()).add(kind)
        if kind in ledger.OUTCOME_STAGES and (not item['at'] or moment(at) >= moment(item['at'])):
            item.update(kind=kind, at=at)
    return latest


def sync(stores, now=None, no_response_days=ledger.NO_RESPONSE_DAYS, dry_run=False):
    """A stage set without an event (edited by hand) becomes one, dated by the row's last change; an application with
    no reply after no_response_days goes to No response. The same summary line as the Notion path."""
    from .notion.ledger_events_util import moment
    now = now or datetime.now(timezone.utc)
    apps = stores.applications.list(stages=list(ledger.OUTCOME_STAGES))
    latest = latest_events(stores)
    logged, silent = 0, 0
    for app in apps:
        stage = app['stage']
        info = latest.get(app['id'], {'kind': None, 'at': '', 'last': '', 'replied': False})
        last_at = info['last']
        if info['kind'] != stage and stage not in info.get('kinds', ()):
            when = app['applied_on'] if stage == 'Applied' else app.get('updated_at')
            if not dry_run:
                source, note = (('Backfill', 'First event for an application tracked before the ledger')
                                if info['kind'] is None else
                                ('Notion edit', 'Stage changed in Notion; time is when the row was last edited'))
                at = when or now.isoformat(timespec='seconds')
                add_event(stores, app, stage, source, at=at, note=note, event_id=upkeep_event_id(app, stage, day_of(at)))
            logged, last_at = logged + 1, max(last_at, when or '', key=moment)
        applied = ledger._day(app['applied_on'])
        last = ledger._day(last_at) or applied
        # Why (1 Jan 2027): a person who set the job back after "No response" had it moved again 30 days later for the same silence. One silence moves a job
        # once: while "No response" is still the latest outcome event, nothing newer has happened. A later confirmation or a dated new Applied starts another.
        if (stage in ledger.WAITING_STAGES and info['kind'] != 'No response' and not info['replied'] and applied and last
                and (now.date() - last).days >= no_response_days):
            if not dry_run:
                app = stores.applications.update(app['id'], {'stage': 'No response'})
                from_day = day_of(last_at) or day_of(app['applied_on'])   # the same fallback as the silence itself (`last`)
                ran_out = from_day and (date.fromisoformat(from_day) + timedelta(days=no_response_days)).isoformat()
                add_event(stores, app, 'No response', 'Auto rule', event_id=upkeep_event_id(app, 'No response', ran_out),
                          note=f'No reply {(now.date() - applied).days} days after applying')
            silent += 1
    return f'Ledger sync: {len(apps)} applications, {logged} stage change(s) logged, {silent} moved to No response.'


MATCH_BOARDS = 20   # job boards asked about unsaved matches in one run, the best-fit matches first: one read of each board's own list


def _gone(url, company, silent):
    """True only when the job's board lists jobs and no longer this one. `silent`: boards that could not tell, not asked again this run (a refusal is never retried)."""
    board = ats.detect(url)
    if board in silent:
        return False
    live = ats.is_live(url, company)
    if live is None and board:
        silent.add(board)
    return live is False


def _close_gone_matches(stores, silent, dry_run, busy=()):
    """Open matches nobody saved or applied to whose board no longer lists them → match status Closed (they leave the list, as a refresh removes them). Returns how many."""
    stages, boards, closed = stores.applications.stages(), set(), 0
    for row in sorted(stores.matches.list('Open'), key=lambda row: -float(row.get('fit') or 0)):
        url = (row.get('url') or '').strip()
        board = ats.detect(url)
        if not board or stages.get(base.url_key(url)) or base.url_key(url) in busy or (board not in boards and len(boards) >= MATCH_BOARDS):
            continue
        boards.add(board)
        if not _gone(url, row.get('company') or '', silent):
            continue
        print(f'Posting taken down, match closed: {url} · {row.get("title") or url}')
        if not dry_run:
            stores.matches.set_status(url, 'Closed')
        closed += 1
    return closed


def close_gone(stores, *, dry_run=False, busy=()):
    """Saved / Kit ready jobs whose posting was taken down → Closed (the kit stays), and unsaved matches too (_close_gone_matches). The job's own board decides; one
    that can't tell closes nothing. Returns (summary line, ["Title (Company)", …] of the saved ones) as the Notion path.

    Why (31 Dec 2026, a user, ref 41297806fac0650d): jobs that were no longer open stayed among the matches; every open one, seen or not for 7 days, is asked about."""
    busy = {base.url_key(u) for u in busy}   # being applied to on this computer now: none of the three closes it
    apps = stores.applications.list(stages=list(ledger.NOT_STARTED))
    closed, silent = [], set()
    for app in apps:
        url = (app['url'] or '').strip()
        if not url or base.url_key(url) in busy or not _gone(url, app['company'], silent):
            continue
        current = stores.applications.get(url)  # read again: the owner may have started applying since
        if (current or {}).get('stage') not in ledger.NOT_STARTED:
            continue
        name = f"{app['title'] or url} ({app['company'] or '?'})"
        print(f'Posting taken down, marked Closed: {url} · {name}')
        if not dry_run:
            stores.applications.update(current['id'], {'stage': 'Closed'})
        closed.append(name)
    matches = _close_gone_matches(stores, silent, dry_run, busy)
    pages = gone_pages.close(stores, dry_run, busy=busy)
    return f'Taken-down postings: {len(apps)} saved/kit-ready job(s), {len(closed)} closed; {matches} unsaved match(es) closed, {pages} on their own pages.', closed

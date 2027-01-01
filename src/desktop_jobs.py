"""The desktop app's job list and posting: stage_status, jobs(), posting(), store_posting() (a pure move out of desktop.py).

Guarded by tests/unit/stores/test_desktop.py, tests/unit/notion/test_desktop_notion_list.py, tests/unit/ai/test_refresh_batch.py, tests/unit/sources/test_places_strict.py.
"""
import json
import sqlite3
import sys
from datetime import datetime, timedelta, timezone

from . import digest, store
from .day import readable
from .ai import enrich, kit, provenance, score, score_evidence
from .desktop_job_copies import merge_copies
from .notion.client import job_code
from .stores.base import url_key
from .stores.matches_sync import route_key
from .sources.posting_text import label

NOT_ELIGIBLE = kit.NOT_ELIGIBLE

# Notion Applications Stage -> the app's status. With Notion connected the Stage is the only source of truth;
# the local applications.status column is a cache refreshed from it on every list.
def stage_status(stage):
    if not stage:
        return 'unreviewed'
    # Why (5 Nov 2026, owner): Kit ready is internal, a prepared job is a Saved job ("The user cares only about applying"); as 'unreviewed' its row read New.
    if stage in ('Saved', 'Kit ready', 'Recruiter lead'):  # a recruiter's pitch you haven't answered yet: worth a look, not applied
        return 'saved'
    if stage in ('Dismissed', 'Closed'):
        return 'dismissed'
    return 'applied'  # Applying, Applied and everything after it (replies, interviews, rejection, offer)


GONE = ('Not seen', 'Closed')  # Job Matches statuses of postings no longer listed
# Applications stages that don't keep a gone posting in the list: not applied yet (owner, 7 Oct 2026: a refresh removes jobs that are at most
# saved or have a prepared kit; applied, interviewing and the rest stay).
NOT_YET = ('', 'Saved', 'Kit ready')


def skills_of(value):
    """The skills the AI read from a posting, as a list: a '; '-joined store column or the facts' own list, distinct, at most 8."""
    items = value.split(';') if isinstance(value, str) else (value or [])
    return list(dict.fromkeys(str(item).strip() for item in items if str(item).strip()))[:8]


def blank_profile(profile, local=None, readable=True):
    """Whether fit scores are paused for want of a Profile (score.unfilled): the one test behind Strategy's and Jobs' "Your Profile is empty" notice (#2759).
    `local`: the Profile file on this Mac (paths.local_profile()), which wins when there is one. `profile`: the store's Profile text, or None when it
    could not be read; `readable` False when no store holds it (Notion not connected): nothing is said then."""
    if local:
        return score.unfilled(local)
    return score.unfilled(profile) if readable and profile is not None else False


def has_kit(stage, step):
    """True when an application's answers are drafted: its stage, or the Next step a draft writes (src/ai/kit.py next_step). Apply and Focus read this one rule."""
    return stage == 'Kit ready' or step.startswith(('📝 Kit ready', kit.NOT_ELIGIBLE))


_place_unclear = digest.place_unclear   # one rule for the Jobs list and the digest


def _neighbours():
    """The title keys the AI title sort called a close neighbour of the person's work, not the work itself (src/ai/title_triage.py near), and the key of a title. Read from
    the store at each list: the search that sorted the titles ran in another process. Nothing for a store read without the search."""
    try:
        from .ai import title_triage
        from .sources import feeds
        return title_triage.near(feeds._SEARCH), feeds.title_key
    except Exception as error:  # noqa: BLE001 — the list never fails on a sort it cannot read
        print(f'Jobs: the title sort\'s close neighbours could not be read ({type(error).__name__}); they are listed before their score this time', file=sys.stderr, flush=True)
        return set(), str


STRONG_FIT = 70   # a Strong match (desktop/renderer/jobs-view.js STRONG_FIT, matchLabel): never cut from the list


def eu_only(job):
    """True when the job takes only people who may work in the EU and the person may not (src/sources/feed_places.py needs_eu_rights); False for a list read without the search."""
    try:
        return digest.needs_eu_rights(job)
    except Exception as error:  # noqa: BLE001 — the list never fails on a place answer it cannot read
        print(f'Jobs: the EU work rights flag could not be read ({type(error).__name__}); this list is shown without it', file=sys.stderr, flush=True)
        return False


def _waits(job, fit, held):
    """True for a job held out of the list until its score is in (not counted: owner, 9 Dec 2026, "drop the pill"): held back (`held`: every unscored one, or a close neighbour of the person's work), not scored yet,
    never looked at by the person and not imported by them. One rule for both list modes."""
    return bool(held) and not fit and (job.get('application_status') or 'unreviewed') == 'unreviewed' and (job.get('notes') or '') != 'imported'


def with_kinds(found, events):
    """The list's rows, each application without an Origin carrying its events' kinds, oldest first (`events`: the store's events).
    Why (8 Dec 2026, owner: "Fix the data (Recommended)"): an Origin left empty is derived from the first contact (src/notion/origin.py);
    the funnel read the events and the Jobs screen did not, so one job was inbound in Focus and outbound on the Jobs Applied card."""
    kinds = {}
    for event in sorted(events or (), key=lambda event: event.get('at') or ''):
        kinds.setdefault((event.get('app_id') or '').replace('-', ''), []).append(event.get('kind') or '')
    return [{**item, 'kinds': kinds.get((item.get('page_id') or '').replace('-', ''), [])} if item.get('page_id') and not item.get('origin') else item
            for item in found]


def needs_kinds(found):
    """True when some application has no Origin: only then is the events read worth its time."""
    return any(item.get('page_id') and not item.get('origin') for item in found or ())


def origin_events(found, events):
    """The events with_kinds needs, read scoped (`events`: the store's Events): a derived Origin changes only when a "Recruiter lead"
    event is there (src/notion/origin.py), so one read of those, then each listed application without an Origin that has one reads
    its own events (their order decides). Not the whole history on every Jobs refresh (Gitar, #4550)."""
    wanted = {(item.get('page_id') or '').replace('-', ''): item['page_id'] for item in found if item.get('page_id') and not item.get('origin')}
    leads = {(event.get('app_id') or '').replace('-', '') for event in events.list(kind='Recruiter lead')} & set(wanted)
    return [event for key in sorted(leads) for event in events.list(app_id=wanted[key])]


# The languages a posting may be counted for, as the extractor names them (src/ai/enrich.py LANGUAGES). Not English, which most postings ask, so it would hide the one worth
# naming; not 'Other', which has no name. The words for each: desktop/renderer/pages/feature-hints.js and src/ai/try_line.py.
LANGUAGE_CODES = {'German': 'de', 'French': 'fr', 'Italian': 'it', 'Spanish': 'es', 'Portuguese': 'pt', 'Dutch': 'nl'}


def languages_asked(rows, local, facts):
    """{row's link: [language codes its posting requires]} for the listed jobs this computer's search has read (desktop/lib/asked-facts.js counts them).
    Why beside the rows, not in them (owner, 13 Dec 2026, "Languages only, free"): a row holds the store's own fields; this is a count of "at least", so a computer without the crawl just counts fewer."""
    found = {}
    for row in rows:
        read = facts.get((local.get(url_key(row['url'])) or {}).get('id')) or {}
        codes = [LANGUAGE_CODES[each['language']] for each in read.get('languages') or [] if each.get('level') == 'required' and each.get('language') in LANGUAGE_CODES]
        if codes:
            found[row['url']] = codes
    return found


def _closed(row):
    """True when the window may list the row under Closed: its stage, or its stored form check found the posting gone (desktop/lib/apply-readiness.js writes it; whether it still
    holds is the window's rule, desktop/renderer/open-to-apply.js, so a few rows more than it shows may come through)."""
    if row['stage'] == 'Closed':
        return True
    try:
        return json.loads(row.get('apply_readiness') or '{}')['read']['why'] == 'posting_gone'
    except (ValueError, KeyError, TypeError):
        return False


def jobs(db, limit=200, stages=None, notion=False, notion_jobs=None, kit_inputs=None, hide_unscored=False):
    """The Jobs list, best fit first (unscored after scored, then the rule-based rank).

    notion_jobs (Tracker.notion_jobs): the list itself, from Notion (the source of truth), with Notion's fields only;
    the cache is kept in step with it, and adds only jobs a search found but couldn't write to Notion yet (marked
    unsynced). Without it (Notion unreachable, or not connected) the list comes from the cache, marked stale.
    stages: job URL -> (Stage, Next step, page URL), for the cache-only list."""
    stages = stages or {}
    close, key_of = _neighbours()
    candidates, blocked = digest.eligible_jobs(db)
    # Why (14 Dec 2026): a link the person added is listed before it has a score or a store row, so a filter (an excluded company, a language) must not hide it here either.
    candidates = candidates + [job for job in blocked if (job.get('notes') or '') == 'imported']
    fits = score.load(db)
    facts = enrich.load(db)   # the AI's reading of each posting: the skills shown as tags under a job
    # Why (fq, 5 Nov 2026, a tester: "the same posting shows up several times in Jobs"): Notion keeps one form of a link and this Mac's cache another (a slash, the host's case,
    # tracking parameters), so every join below goes by the one identity (stores.base.url_key), never the raw string: a raw join listed the cache copy again as unsynced.
    local = {url_key(job.get('url')): job for job in candidates}
    # A link you added stays in the list even when a crawl would have filtered that company or that wording out.
    asked = {url_key(job.get('url')) for job in candidates + blocked if (job.get('notes') or '') == 'imported'}
    hidden = {url_key(job.get('url')) for job in blocked} - asked
    # Deleted here (delete_job): left out even while Notion's query still returns its trashed page (it lags; the totals settled 3 refreshes later).
    hidden |= {url_key(url) for url in _deleted_urls(db)}
    # Closed on this Mac (gone from its site, or outside your places) while its Notion row still says Open: Notion is told at the end of the
    # refresh; the list leaves it out now, so the count drops as the refresh works (owner, 7 Oct 2026). A job you acted on stays (NOT_YET).
    try:
        closed_here = {url_key(row[0]) for row in db.execute("SELECT url FROM jobs WHERE state IN ('unmatched', 'expired', 'closed')")}
    except sqlite3.Error:   # a test's bare database
        closed_here = set()
    rows = []

    def row(job, fit, reason, status, stage, step, page, **extra):
        return {'id': job.get('id'), 'code': job_code(job['url']) if job.get('url') else '',
                'title': label(job.get('title')), 'company': job.get('company') or '', 'location': job.get('location') or '',
                'work_mode': job.get('work_mode') or '', 'url': job.get('url') or '',
                'posted_at': readable(job.get('posted_at')), 'first_seen_at': job.get('first_seen_at') or '',
                # Why (14 Nov 2026, owner, asked via AskUserQuestion: "LinkedIn Easy Apply"): 'linkedin' draws the "LinkedIn Easy Apply" chip (desktop/renderer/account-chip.js).
                'apply_route': job.get('apply_route') or '',
                'eu_rights': eu_only(local.get(url_key(job.get('url'))) or job),   # the "Needs EU work rights" chip: from this computer's place answers, never a stored fact
                'status': status, 'fit': fit, 'reason': reason or '', 'skills': skills_of(extra.pop('technologies', '') or (facts.get(job.get('id')) or {}).get('technologies')), 'rank': digest.rank_score(job) if job.get('id') else 0,
                'notion_url': page or '',  # the job's Applications page: kit, verdict, notes
                'stage': stage or '',  # the Applications Stage (Applied, Interviewing, Rejected…): the app's application counters
                # A kit writes Next step (Kit ready / Not eligible); the stage can stay Saved if the job was starred first.
                'kit': has_kit(stage, step or ''),
                'ineligible': step[len(NOT_ELIGIBLE):] if (step or '').startswith(NOT_ELIGIBLE) else '', **extra}

    if notion_jobs is not None:
        seen = set()
        for item in notion_jobs:
            url, stage = item['url'], item.get('stage')
            ident = url_key(url)
            seen.add(ident)
            if ident in hidden or (digest.company_excluded(item) and ident not in asked) or (
                    (item.get('match_status') in GONE or ident in closed_here) and (stage or '') in NOT_YET):
                continue
            status = stage_status(stage) if stage else {'Applied': 'applied', 'Dismissed': 'dismissed'}.get(item.get('match_status'), 'unreviewed')
            cached = local.get(ident)
            if cached and status != (cached.get('application_status') or 'unreviewed'):  # keep the cache in step
                store.set_application_status(db, cached['id'], status)
            # Only Notion's fields: a field the list needs is a Notion column (config/notion_schema.json), never cache-only.
            job = {'url': url, 'title': item.get('title'), 'company': item.get('company'), 'location': item.get('location'),
                   'work_mode': item.get('work_mode'), 'first_seen_at': item.get('first_seen', ''),
                   # Why (14 Nov 2026, owner, asked via AskUserQuestion: "Yes, add the column (Recommended)"): the Notion and Mac stores hold the route as its column words; the row carries the key the chip reads.
                   'apply_route': route_key(item.get('apply_route')),
                   # Why (7 Nov 2026, Apply readiness R1 review): a stored form check is valid while this posting date holds (desktop/lib/apply-readiness.js isFresh), so the row carries the store's Posted column (a Match or Application field, never cache-only) or the check never goes stale.
                   'posted_at': item.get('posted') or ''}
            # A kit's inputs vs today's: current, earlier (drafted before the CV, Profile or answers changed), unknown.
            kit_state = provenance.kit_state(item.get('kit_inputs'), kit_inputs) if has_kit(stage, item.get('next_step') or '') else ''
            rows.append(row(job, item.get('fit'), item.get('reason'), status, stage, item.get('next_step'), item.get('notion_url'),
                            rejection=item.get('rejection') or '', rejection_lesson=item.get('rejection_lesson') or '',
                            feedback_status=item.get('feedback_status') or '', employer_feedback=item.get('employer_feedback') or '',
                            page_id=item.get('page_id') or '', fit_detail=item.get('fit_detail') or None, technologies=item.get('technologies') or '',
                            kit_state=kit_state, next_interview=item.get('next_interview') or '',
                            # Outbound or inbound (desktop/renderer/origin.js), and what the "In conversation" rows show.
                            origin=item.get('origin') or '', source=item.get('source') or '', notes=item.get('notes') or '',
                            kinds=item.get('kinds') or [],   # its events' kinds, oldest first: origin.js decides as the funnel does (with_kinds)
                            applied_on=item.get('applied_on') or '',
                            # Why (13 Nov 2026, owner: "Fix it in this PR"): the stored apply check (desktop/lib/apply-readiness.js owns its format), so a row keeps "Needs you" and "Account needed" after a restart.
                            apply_readiness=item.get('apply_readiness') or '',
                            via=item.get('via') or '', next_step=item.get('next_step') or ''))
        for url, job in local.items():  # found by a search, not in Notion yet (its sync failed): shown, marked
            if url and url not in seen:
                fit = fits.get(job['id'])
                # Found, not read and scored yet: a refresh takes them a batch at a time (src/daily.py), so they wait, counted, not listed as
                # matches (owner, 7 Oct 2026: half the list showed "–"). Without an AI nothing would ever score them: then they are listed.
                unclear = not fit and _place_unclear(job)
                # Why (12 Nov 2026, owner, asked via AskUserQuestion by sa: "Three answers, neighbours wait (Recommended)"): a close neighbour of the person's work is listed once its score is in, never before.
                if not unclear and _waits(job, fit, hide_unscored or key_of(job.get('title')) in close):
                    continue
                rows.append(row(job, fit.get('score') if fit else None, (fit.get('summary') or fit.get('reason')) if fit else '',
                                job.get('application_status') or 'unreviewed', None, '', '', unsynced=True, fit_detail=_fit_detail(fit),
                                place_unclear=unclear))
    else:
        stage_of = {url_key(url): value for url, value in stages.items()}   # Notion's form of a link may differ from the cache's
        def notion_row(job):  # (Stage, Next step, Notion page URL); tests may pass plain stages
            value = stage_of.get(url_key(job.get('url')), (None, '', ''))
            return (tuple(value) + ('', ''))[:3] if isinstance(value, tuple) else (value, '', '')
        for job in candidates:
            fit = fits.get(job['id'])
            stage, step, page = notion_row(job)
            if notion:  # Notion wins; keep the local cache in step
                truth = stage_status(stage)
                if truth != (job.get('application_status') or 'unreviewed'):
                    store.set_application_status(db, job['id'], truth)
                    job = {**job, 'application_status': truth}
            if _waits(job, fit, key_of(job.get('title')) in close) and not _place_unclear(job):
                continue   # a close neighbour of the person's work, not scored yet: listed with its score, as in the branch above (12 Nov 2026)
            rows.append(row(job, fit.get('score') if fit else None, (fit.get('summary') or fit.get('reason')) if fit else '',
                            job.get('application_status') or 'unreviewed', stage, step, page, fit_detail=_fit_detail(fit),
                            place_unclear=not fit and _place_unclear(job)))
    rows = merge_copies(rows)   # one row per posting listed under several links; the stored rows stay as they are
    rows.sort(key=lambda r: (r['fit'] is not None, r['fit'] or 0, r['rank']), reverse=True)
    # Every application stays in the list, however low its fit, so the app's application counters are complete; so does every strong match
    # (owner, 8 Dec 2026: "70+, never cut"), so the New strong matches card and its list count them all. So does every job found closed: its view
    # (Closed) has no "Show more" and counts the rows it was sent (#5559).
    kept = rows[:limit] + [r for r in rows[limit:] if r['status'] == 'applied' or _closed(r) or (r['fit'] or 0) >= STRONG_FIT]
    loaded = {id(r) for r in kept}
    beyond = [r for r in rows if id(r) not in loaded]
    # New this week among the rows not sent: the app adds them to its own count, so a cut list's counts stay whole (7 Oct 2026: "200 new
    # this week" of 1,335). Rows not loaded are unscored or below-strong job matches, never applications.
    week = (datetime.now(timezone.utc) - timedelta(days=7)).date().isoformat()
    return {'jobs': kept, 'total': len(rows), 'filtered': len(blocked), 'languages_asked': languages_asked(kept, local, facts),
            'review_beyond': sum(1 for r in beyond if r['status'] == 'unreviewed'),   # the Jobs badge counts them too
            # Scored / unscored among the rows not loaded: the app's counts (renderer/jobs-view.js jobCounts, notScored) stay whole on a cut list.
            'scored_beyond': sum(1 for r in beyond if r['fit'] is not None),
            'unscored_beyond': sum(1 for r in beyond if r['fit'] is None),   # with scored_beyond, every row not loaded: the list bar's parts add up to the total (owner, 8 Dec 2026)
            'week_beyond': sum(1 for r in beyond if (r.get('first_seen_at') or '')[:10] >= week)}


def posting(db, code):
    """The job whose code (job_code of its URL) is given, with the posting text stored by the crawl."""
    rows = db.execute("""SELECT jobs.title, jobs.url, jobs.location, jobs.description, jobs.posted_at, jobs.first_seen_at,
                                companies.name company, sources.name source, sources.kind source_kind
                          FROM jobs JOIN companies ON companies.id=jobs.company_id LEFT JOIN sources ON sources.id=jobs.source_id
                          WHERE jobs.url IS NOT NULL""").fetchall()
    for row in rows:
        if job_code(row['url']) == code:
            return {'ok': True, 'code': code, 'title': row['title'], 'company': row['company'], 'url': row['url'],
                    'location': row['location'] or '', 'description': row['description'] or '',
                    # where and when: the Description tab's facts (the source and its kind, when the search first found it, when it was posted)
                    'source': row['source'] or '', 'source_kind': row['source_kind'] or '',
                    'first_seen_at': row['first_seen_at'] or '', 'posted_at': readable(row['posted_at'])}
    return {'ok': False, 'error': 'job not found'}


def postings(db, codes, limit=12000):
    """{'ok': True, 'texts': {code: the first `limit` characters of its posting}} for the given codes, in one read; a job with no text in the crawl is left out."""
    wanted, texts = set(codes), {}
    for url, text in db.execute("SELECT url, substr(description, 1, ?) FROM jobs WHERE url IS NOT NULL AND description IS NOT NULL AND description != ''", (limit,)):
        code = job_code(url)
        if code in wanted:
            texts[code] = text
    return {'ok': True, 'texts': texts}


NO_POSTING = "This job has no description yet. Paste it in the job's Description tab, then tailor."


def store_posting(stores, code):
    """A job kept only in the store, not in the crawl (a recruiter's message, a LinkedIn chat pasted as screenshots, Add
    details): its posting is the description saved with it (inbox.py / prep.py), read by prep.role_text from the job's
    sections. {'ok': False, 'error'} says what is missing."""
    from .ai import prep
    record = next((app for app in stores.applications.list() if app['url'] and job_code(app['url']) == code), None)
    if not record:
        return {'ok': False, 'error': 'job not found'}
    text = prep.role_text(stores, record)
    if prep.about_role(text) < prep.MIN_POSTING:
        return {'ok': False, 'error': NO_POSTING}
    return {'ok': True, 'code': code, 'title': record['title'], 'company': record['company'] or record['via'] or '',
            'url': record['url'], 'location': record['location'] or '', 'description': text}

def _deleted_urls(db):
    """Jobs deleted on this Mac (delete_job); none in a store without its tables yet."""
    try:
        return {row[0] for row in db.execute("SELECT url FROM jobs WHERE state='deleted'")}
    except sqlite3.OperationalError:
        return set()


def _fit_detail(fit):
    """A local score's parts, strengths and gaps, in the shape Notion's Job Matches row gives (the score card)."""
    if not fit:
        return None
    joined = lambda items: '; '.join(items) if isinstance(items, list) else (items or '')
    return {'strengths': joined(fit.get('strengths')), 'gaps': joined(fit.get('gaps')),
            'parts': {key: (fit.get('components') or {}).get(key) for key in ('role_fit', 'location', 'compensation', 'growth', 'risk')},
            'evidence': score_evidence.shown(fit)}

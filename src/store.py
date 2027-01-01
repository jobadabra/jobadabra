#!/usr/bin/env python3
"""Canonical local store for jobs, companies, sources and application state."""
from datetime import datetime, timezone
import json
import re
from pathlib import Path
import sqlite3

from . import jobs_file
from .day import readable
from .notion.dedupe import normalize_url
from .sources.feeds import excluded_title
from .sources.posting_text import label


SCHEMA = """
CREATE TABLE IF NOT EXISTS companies (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    website TEXT,
    careers_url TEXT,
    size TEXT,
    verification TEXT NOT NULL DEFAULT 'unknown',
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sources (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    url TEXT,
    kind TEXT NOT NULL DEFAULT 'unknown',
    last_status TEXT,
    last_checked_at TEXT
);
CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY,
    canonical_key TEXT NOT NULL UNIQUE,
    source_id INTEGER NOT NULL REFERENCES sources(id),
    company_id INTEGER NOT NULL REFERENCES companies(id),
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    location TEXT,
    city TEXT,
    work_mode TEXT,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'open',
    classification TEXT,
    confidence REAL,
    salary_json TEXT,
    notes TEXT
);
CREATE TABLE IF NOT EXISTS applications (
    job_id INTEGER PRIMARY KEY REFERENCES jobs(id),
    status TEXT NOT NULL DEFAULT 'unreviewed',
    updated_at TEXT NOT NULL,
    notes TEXT
);
CREATE INDEX IF NOT EXISTS jobs_city_idx ON jobs(city);
CREATE INDEX IF NOT EXISTS jobs_state_idx ON jobs(state);
"""


NEWER = (('posted_at', 'TEXT'), ('description', 'TEXT'), ('identity', 'TEXT'), ('apply_route', 'TEXT'), ('found_via', 'TEXT'), ('text_trimmed', 'INTEGER'))   # columns added after the first jobs files: an older file gets them at its next open
# apply_route: where a job is applied to, as its own page says: 'linkedin' (LinkedIn's Easy Apply), 'employer' (the employer's site), '' not known (src/sources/linkedin_guest.py apply_route).


# found_via: the public name of the board or feed that FIRST found the job ('added by hand' for one the person added), '' for a job found before this column
# existed: never guessed, never changed by a later source (A146, owner, 22 Dec 2026: "track it down exactly how did we get/reach that job").
def public_source(name, kind=''):
    """The source's name as found_via keeps it: a plain board or feed name; '' for a URL or anything with parameters or punctuation that carries a query. Callers pass a fixed board, feed or alert name (src/sources/*: aggregators, google_jobs.SOURCE, job_alerts, employer feeds), never a search text: this guard only stops a URL or a query string from slipping in."""
    if kind == 'you':
        return 'added by hand'
    name = (name or '').strip()
    return name if name and len(name) <= 80 and not re.search(r'[:/?=&@#\\]', name) else ''


def _missing(db):
    """The NEWER columns this jobs file lacks, as (name, type)."""
    columns = {row['name'] for row in db.execute("PRAGMA table_info(jobs)")}
    return [(name, kind) for name, kind in NEWER if name not in columns]


def connect(path):
    """The jobs file at `path`, made or brought up to date (SCHEMA, then the NEWER columns), rows as sqlite3.Row. Safe for two first opens at once."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    db = jobs_file.wal(sqlite3.connect(path))   # WAL, 30 s for another writer (src/jobs_file.py: run_18565982e843e94a)
    db.row_factory = sqlite3.Row
    db.executescript(SCHEMA)
    # Databases restored from older runs predate these columns.
    # Why (#3721, 10 Nov 2026): two first opens of one file both read "no column" and both ran ALTER TABLE, and the second died ("duplicate column
    # name"). An opener that finds a column missing takes the write lock (BEGIN IMMEDIATE) and looks again, so a second one waits and then finds it;
    # an opener that finds them all takes no lock, so an open never waits behind the search's own writes.
    if _missing(db):
        with db:
            db.execute('BEGIN IMMEDIATE')
            for name, kind in _missing(db):
                db.execute(f"ALTER TABLE jobs ADD COLUMN {name} {kind}")
    db.execute("CREATE INDEX IF NOT EXISTS jobs_identity_idx ON jobs(identity)")
    return db


# ---------- one job, many sources ----------
# The same posting now arrives from the employer's feed, jobs.ch, an aggregator and an alert email, each under its own address. Its identity is
# the company and the title written loosely (no legal form, no gender or workload marks, no punctuation); the city decides only when both
# sides name one. A second source of a known open job is merged into it instead of becoming a second job to list and score.
LEGAL = re.compile(r'\b(ag|sa|gmbh|sagl|ltd|limited|inc|llc|plc|se|bv|nv|ab|oy|as|srl|spa|co|corp|corporation|company|group|holding|schweiz|switzerland|suisse)\b')
MARKS = re.compile(r'\((?:[mwfdhxa]\s*/\s*)+[mwfdhxa]\)|\b[mwfdh]\s*/\s*[mwfdh](?:\s*/\s*[mwfdhx])?\b|\ball genders\b|\d{1,3}\s*(?:-|–|bis)?\s*\d{0,3}\s*%|\(a\)')


def _words(text):
    return ' '.join(re.findall(r'[a-z0-9äöüéèàç+#]+', text))


def identity(company, title):
    """'Acme AG', 'Senior DevOps Engineer (m/w/d) 80-100%' -> 'acme|senior devops engineer'; '' when either is missing."""
    company = _words(LEGAL.sub(' ', (company or '').lower()))
    title = _words(MARKS.sub(' ', (title or '').lower()))
    return f'{company}|{title}' if company and title and company not in ('unknown employer', 'undisclosed employer') else ''


def _site(host):
    """The site a host belongs to (jobs.lever.co and api.lever.co are one site): its last two labels."""
    return '.'.join((host or '').lower().split('.')[-2:])


def folded(text):
    """A place text with accents and case removed: 'Zürich' -> 'zurich'."""
    import unicodedata
    return unicodedata.normalize('NFKD', (text or '').lower()).encode('ascii', 'ignore').decode()


def _city(text):
    """A place's first part, accents and case removed: 'Zürich, Switzerland' and 'Zurich' are the same city."""
    return _words(folded(text).split(',')[0].split(';')[0].split(' - ')[0])


def cities_agree(one, other):
    """True unless both places name a city and the cities differ ('Zürich, Switzerland' and 'Zurich' agree; a place naming no city agrees with any)."""
    city, other = _city(one), _city(other)
    return not city or not other or city == other or city in other or other in city


def _same_company(one, other):
    """'akkodis' and 'akkodis germany tech experts' are one employer: equal, or one name is the other's first whole words."""
    return one == other or other.startswith(one + ' ') or one.startswith(other + ' ')


def same_job(db, item, company_name, board=False):
    """The open job this item is another copy of (same title; the same employer, or one's name the other's first words; same city when
    both name one; on ANOTHER site), or None. Two postings with the same title on one employer's site are two openings (a feed lists each
    requisition once); on a job board (board=True) they are the same ad listed again (18 Oct 2026: one Berlin "Technical Producer" was
    3 of a music candidate's top 10: XING as "Akkodis Germany Tech Experts GmbH", talent.com twice as "AKKODIS" and "Akkodis")."""
    from urllib.parse import urlsplit
    key = identity(company_name, item.get('title'))
    if not key:
        return None, ''
    company, title = key.split('|', 1)
    place = item.get('city') or item.get('location')
    host = _site(urlsplit(item.get('url') or '').hostname)
    rows = db.execute("SELECT id, location, city, url, identity FROM jobs WHERE state = 'open' AND substr(identity, instr(identity, '|') + 1) = ?",
                      (title,)).fetchall()
    for row in sorted(rows, key=lambda row: row['identity'] != key):   # the exact name first
        if not _same_company(company, row['identity'].split('|', 1)[0]):
            continue
        if host and host == _site(urlsplit(row['url'] or '').hostname) and not board:
            continue
        if cities_agree(place, row['city'] or row['location']):
            return row, key
    return None, key


def _now():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def _id(db, table, name, values):
    row = db.execute(f"SELECT id FROM {table} WHERE name=?", (name,)).fetchone()
    if row:
        return row['id']
    cur = db.execute(f"INSERT INTO {table} (name, {', '.join(values)}) VALUES (?, {', '.join('?' for _ in values)})",
                     (name, *values.values()))
    return cur.lastrowid


def added_source_ids(db):
    """Source ids of jobs you added yourself (src/ai/added.py, kind 'you'): tracked on Applications only, never
    mirrored into Job Matches, which holds what a search found."""
    return {row['id'] for row in db.execute("SELECT id FROM sources WHERE kind='you'")}


def upsert_job(db, item, source_name, source_url='', source_kind='job board', now=None):
    """Write one found job. Invariant: its title, employer, place and city are stored as plain text (HTML entities decoded)."""
    now = now or _now()
    # Why (4 Nov 2026, a tester on 0.9.6: "Audit Pharmaceutical &amp; Life Sciences" in the Jobs list): the sources decode their own text (ats._job, aggregators._job);
    # this is the backstop for any writer that did not, and a row stored escaped is repaired when its exact job is seen again. The caller's dict is copied, not changed.
    item = {**item, **{key: label(item[key]) for key in ('title', 'company', 'location', 'city') if isinstance(item.get(key), str) and item[key]}}
    company_name = item.get('company') or 'Unknown employer'
    source_id = _id(db, 'sources', source_name, {'url': source_url, 'kind': source_kind})
    company_id = _id(db, 'companies', company_name, {'updated_at': now})
    db.execute("UPDATE sources SET url=COALESCE(NULLIF(?, ''), url), kind=?, last_checked_at=?, last_status='ok' WHERE id=?",
               (source_url, source_kind, now, source_id))
    db.execute("UPDATE companies SET updated_at=? WHERE id=?", (now, company_id))
    # Prefer the canonical application URL so the same job discovered through
    # a board and an employer feed can converge to one record.
    # The same posting listed twice (tracking parameters, a trailing slash, the host's case) is one job: the key is the normalized URL, the same rule that
    # keeps one Notion row per job. A row stored by an older version under its raw URL is found by that key and moved to the normalized one.
    raw_key = f"url:{item.get('url')}" if item.get('url') else None
    key = f"url:{normalize_url(item.get('url'))}" if item.get('url') else f"{source_name}:{item.get('id')}"
    existing = db.execute("SELECT id, first_seen_at, canonical_key FROM jobs WHERE canonical_key IN (?, ?) ORDER BY canonical_key=? DESC",
                          (key, raw_key or key, key)).fetchone()
    if existing and existing['canonical_key'] != key:
        db.execute("UPDATE jobs SET canonical_key=? WHERE id=?", (key, existing['id']))
    fields = (source_id, company_id, item.get('title', 'Untitled'), item.get('url', ''),
              item.get('location', ''), item.get('city', ''), item.get('work_mode', ''), now, now,
              item.get('classification'), item.get('confidence'),
              json.dumps(item.get('salary')) if item.get('salary') is not None else None,
              item.get('notes'))
    duplicate, key_identity = (None, identity(company_name, item.get('title'))) if existing else same_job(db, item, company_name, board=source_kind == 'job board')
    if duplicate:
        # Another source of a job we already hold: keep the first copy (its address, its Notion row, its score); take this copy's text
        # when the first has none (an alert email's job borrows the employer feed's description, and the other way round), note the source.
        db.execute("UPDATE jobs SET last_seen_at=?, notes=TRIM(COALESCE(notes, '') || ' · also on ' || ?) WHERE id=? AND instr(COALESCE(notes, ''), ?) = 0",
                   (now, source_name, duplicate['id'], f'also on {source_name}'))
        db.execute("UPDATE jobs SET last_seen_at=? WHERE id=?", (now, duplicate['id']))
        if item.get('description'):
            db.execute("UPDATE jobs SET description=? WHERE id=? AND COALESCE(description, '') = ''", (item['description'], duplicate['id']))
        return duplicate['id'], 'seen'
    if existing:
        db.execute("""UPDATE jobs SET source_id=?, company_id=?, title=?, url=?, location=?, city=?,
            work_mode=?, last_seen_at=?, classification=?, confidence=?, salary_json=?, notes=?,
            state=CASE WHEN state='deleted' THEN 'deleted' ELSE 'open' END WHERE id=?""",
                   (*fields[:7], fields[8], fields[9], fields[10], fields[11], fields[12], existing['id']))
        job_id = existing['id']
        status = 'changed' if item.get('status') == 'changed' else 'seen'
    else:
        cur = db.execute("""INSERT INTO jobs (canonical_key, source_id, company_id, title, url, location, city,
            work_mode, first_seen_at, last_seen_at, classification, confidence, salary_json, notes, found_via)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""", (key, *fields, public_source(source_name, source_kind)))
        job_id = cur.lastrowid; status = 'new'
    if key_identity:
        db.execute("UPDATE jobs SET identity=? WHERE id=?", (key_identity, job_id))
    if posted := readable(item.get('date_posted')):   # an unreadable date changes nothing
        db.execute("UPDATE jobs SET posted_at=? WHERE id=?", (posted, job_id))
    # Only overwrite with real text: a failed detail fetch must not erase a stored description.
    if item.get('description'):
        db.execute("UPDATE jobs SET description=? WHERE id=?", (item['description'], job_id))
    db.execute("INSERT OR IGNORE INTO applications(job_id, status, updated_at) VALUES (?, 'unreviewed', ?)", (job_id, now))
    return job_id, status


def job_keys(url):
    """The cached job's lookup for a link: its identity key (as upsert_job writes it), the raw key, the raw link. The one place that knows the key format:
    use it as `WHERE canonical_key IN (?, ?) OR url=?`. Why (fq, 5 Nov 2026, Gitar): three callers each spelled it, and a missed one brings back the duplicate row."""
    return (f'url:{normalize_url(url)}', f'url:{url}', url)


def track_applied(db, url, meta, now=None):
    """A job applied to outside Jobadabra (/add, the app's Applied elsewhere), in the jobs list as Applied.
    A job a search already found keeps its crawled details; only its status changes. Returns the job id."""
    row = db.execute("SELECT id FROM jobs WHERE canonical_key IN (?, ?) OR url=?", job_keys(url)).fetchone()
    if row:
        job_id = row['id']
    else:
        job_id, _ = upsert_job(db, {'url': url, 'title': meta.get('title') or url, 'company': meta.get('company'),
                                    'location': meta.get('location') or '', 'date_posted': meta.get('date_posted'),
                                    'description': meta.get('description')},
                               'Applied elsewhere', source_url=url, source_kind='manual', now=now)
    set_application_status(db, job_id, 'applied')  # commits
    return job_id


def import_watch_report(db, report):
    statuses = []
    for job in report.get('jobs', []):
        # Employer feeds are their own source; aggregated results (Google Jobs) name theirs.
        _, status = upsert_job(db, job, job.get('source') or label(job['company']), source_url=job['url'],
                               source_kind=job.get('source_kind', 'employer feed'))
        statuses.append(status)
    db.commit()
    return statuses


def import_company_report(db, report):
    statuses = []
    for company in report.get('companies', []):
        for job in company.get('jobs', []):
            if excluded_title(job.get('title')):
                continue  # e.g. "SAP ABAP Developer" from a "software engineer" search: never worth an AI call
            item = dict(job)
            item['company'] = company.get('company') or item.get('company')
            item['notes'] = '; '.join(company.get('notes', []))
            _, status = upsert_job(db, item, item.get('source', 'discovery'), source_url=item.get('url', ''), source_kind='job board')
            statuses.append(status)
        now = _now()
        db.execute("""UPDATE companies SET website=?, careers_url=?, size=?, verification=?, updated_at=? WHERE name=?""",
                   (company.get('website'), (company.get('career_pages') or [None])[0], company.get('size'),
                    'career_link_found' if company.get('career_pages') else 'needs_research', now, label(company.get('company'))))
    db.commit()
    return statuses


# A job's state (owner, 10 Oct 2026: "closed" said nothing): open; UNMATCHED = found, but outside your search (place or title); EXPIRED = the posting is gone
# (not seen for days, dropped from its feed, or 404/410); deleted = you deleted it. A job seen again is reopened by upsert_job, then filtered again.
UNMATCHED, EXPIRED = 'unmatched', 'expired'
NOT_OPEN = ('unmatched', 'expired', 'closed')   # 'closed': rows written before 10 Oct 2026, sorted into the two by close_elsewhere
PRUNE_DAYS = 60


def close_stale(db, days=7, now=None, who=None):
    """Close open jobs not seen for `days`; a job seen again is reopened by upsert_job. Returns the count. who: a Counter filled with their
    employers, for the refresh's log line."""
    from datetime import timedelta
    cutoff = ((now or datetime.now(timezone.utc)) - timedelta(days=days)).isoformat(timespec='seconds')
    if who is not None:
        who.update(row[0] for row in db.execute("""SELECT companies.name FROM jobs JOIN companies ON companies.id = jobs.company_id
            WHERE jobs.state = 'open' AND jobs.last_seen_at < ?""", (cutoff,)))
    closed = db.execute("UPDATE jobs SET state=? WHERE state='open' AND last_seen_at < ?", (EXPIRED, cutoff)).rowcount
    db.commit()
    return closed


def place_name(location):
    """A location as one short place name for a summary line: its first part, without a postal code ("1211 Genf, Genf, CH" -> "Genf")."""
    first = str(location or '').split(',')[0].split(' - ')[0].strip()
    return re.sub(r'^\d{4,5}\s+', '', first) or 'no place'


def grouped(counts, top=8):
    """Counter -> "Lausanne 120, Vevey 31, … and 23 more": what a refresh added or removed, readable in one line."""
    items = counts.most_common()
    shown = ', '.join(f'{name} {n}' for name, n in items[:top])
    rest = len(items) - top
    return shown + (f' and {rest} more' if rest > 0 else '')


def close_elsewhere(db, wanted, where=None):
    """Close open jobs whose place is no longer one of yours (wanted: feeds.wanted_location), after the places changed (7 Oct 2026: a search
    narrowed from all of Switzerland to Romandie kept 1,300 St. Gallen and Zürich jobs as matches). A job you acted on (any status but
    a job you added yourself, or one without a place is kept. A job seen again in your places is reopened by upsert_job.
    Owner, 7 Oct 2026: jobs at most saved or with a prepared kit go too; ones you applied to, interview for, or got an answer from stay."""
    rows = db.execute("""SELECT jobs.id, jobs.location, jobs.work_mode, jobs.title, jobs.url, jobs.description FROM jobs LEFT JOIN applications ON applications.job_id = jobs.id
        WHERE jobs.state = 'open' AND COALESCE(applications.status, 'unreviewed') IN ('unreviewed', 'saved', 'dismissed')
        AND COALESCE(jobs.notes, '') != 'imported'
        AND COALESCE(jobs.location, '') != ''""").fetchall()
    # the whole job, as every other path sees it (7 Oct 2026: without its address and text, a posting read for its place was never found)
    gone = [row for row in rows if not wanted({'location': row[1], 'remote': 'remote' in (row[2] or '').lower(), 'title': row[3] or '',
                                                'url': row[4] or '', 'description': row[5] or ''})]
    if where is not None:   # the places they were in, for the refresh's log line
        where.update(place_name(row[1]) for row in gone)
    gone = [row[0] for row in gone]
    db.executemany("UPDATE jobs SET state=? WHERE id = ?", [(UNMATCHED, job_id) for job_id in gone])
    # Rows closed before the two names existed: outside your search now -> unmatched, else the posting went away -> expired (schema evolution).
    legacy = db.execute("SELECT id, location, work_mode, title, url, description FROM jobs WHERE state = 'closed'").fetchall()
    for row in legacy:
        fits = wanted({'location': row[1] or '', 'remote': 'remote' in (row[2] or '').lower(), 'title': row[3] or '', 'url': row[4] or '', 'description': row[5] or ''})
        db.execute("UPDATE jobs SET state=? WHERE id=?", (EXPIRED if fits else UNMATCHED, row[0]))
    db.commit()
    return len(gone)


def prune_gone(db, days=PRUNE_DAYS, now=None):
    """Delete jobs unmatched or expired and not seen by any feed for `days`, that you never acted on (unreviewed or dismissed, not imported, no
    Notion row): their dedupe value is gone (a feed that dropped them for 60 days will not bring them back as new). With their scores, enrichments
    and shown marks. Returns the count. Owner, 10 Oct 2026: the cache only grew."""
    from datetime import timedelta
    cutoff = ((now or datetime.now(timezone.utc)) - timedelta(days=days)).isoformat(timespec='seconds')
    has_notion = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='notion_matches'").fetchone()
    in_notion = 'AND jobs.url NOT IN (SELECT url FROM notion_matches)' if has_notion else ''
    ids = [row[0] for row in db.execute(f"""SELECT jobs.id FROM jobs LEFT JOIN applications ON applications.job_id = jobs.id
        WHERE jobs.state IN ({','.join('?' * len(NOT_OPEN))}) AND jobs.last_seen_at < ? AND COALESCE(applications.status, 'unreviewed') IN ('unreviewed', 'dismissed')
        AND COALESCE(jobs.notes, '') != 'imported' {in_notion}""", (*NOT_OPEN, cutoff))]
    tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}   # the AI tables are made by their own modules
    for table in [name for name in ('scores', 'enrichments', 'shown', 'applications') if name in tables]:
        db.executemany(f'DELETE FROM {table} WHERE job_id = ?', [(job_id,) for job_id in ids])
    db.executemany('DELETE FROM jobs WHERE id = ?', [(job_id,) for job_id in ids])
    db.commit()
    return len(ids)


def close_dropped(db, read_names, grace_hours=12, now=None, most=0.5):
    """Close open jobs of employer feeds this check no longer reads at all (7 Oct 2026: a photographer's search still listed Netflix jobs from
    before the tech lists were left out, for STALE_DAYS). `read_names`: the companies of every feed this check meant to read, rested ones
    included. Job boards are never closed here. A job seen again reopens (upsert_job). Nothing is closed when it would be more than `most` of
    the open feed jobs (a list that failed to load looks like everything dropped). Returns the count."""
    from datetime import timedelta
    cutoff = ((now or datetime.now(timezone.utc)) - timedelta(hours=grace_hours)).isoformat(timespec='seconds')
    rows = db.execute("""SELECT jobs.id, sources.name FROM jobs JOIN sources ON sources.id = jobs.source_id
        WHERE jobs.state = 'open' AND sources.kind = 'employer feed' AND jobs.last_seen_at < ?""", (cutoff,)).fetchall()
    total = db.execute("""SELECT COUNT(*) FROM jobs JOIN sources ON sources.id = jobs.source_id
        WHERE jobs.state = 'open' AND sources.kind = 'employer feed'""").fetchone()[0]
    names = set(read_names)
    dropped = [row[0] for row in rows if row[1] not in names]
    if not dropped or len(dropped) > most * total:
        return 0
    db.executemany("UPDATE jobs SET state=? WHERE id = ?", [(EXPIRED, job_id) for job_id in dropped])
    db.commit()
    names = sorted({row[1] for row in rows if row[1] not in names})
    print(f"Closed jobs of employers your search no longer reads: {', '.join(names[:15])}{f' and {len(names) - 15} more' if len(names) > 15 else ''}")
    return len(dropped)


def digest_jobs(db, limit=10, only_new=False):
    query = """SELECT jobs.*, companies.name company, applications.status application_status
               FROM jobs JOIN companies ON companies.id=jobs.company_id
               JOIN applications ON applications.job_id=jobs.id WHERE jobs.state='open'"""
    if only_new:
        query += " AND jobs.first_seen_at=jobs.last_seen_at"
    query += " ORDER BY jobs.last_seen_at DESC LIMIT ?"
    return [dict(row) for row in db.execute(query, (limit,)).fetchall()]


def delete_job(db, job_id):
    """A job you deleted (after dismissing it): kept as a marker, never shown or synced again, and a search that sees the same posting
    again does not bring it back (upsert keeps 'deleted')."""
    db.execute("UPDATE jobs SET state='deleted' WHERE id=?", (job_id,))


def set_application_status(db, job_id, status, notes=None):
    allowed = {'unreviewed', 'saved', 'dismissed', 'applied', 'interview', 'rejected', 'offer'}
    if status not in allowed:
        raise ValueError(f'Unknown application status: {status}')
    db.execute("UPDATE applications SET status=?, updated_at=?, notes=COALESCE(?, notes) WHERE job_id=?",
               (status, _now(), notes, job_id))
    db.commit()

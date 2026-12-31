"""The central scout's feed slices: each run verifies the feeds not read for longest, and carries the others over from their last verified entry.
Why: 22-23 Oct 2026, re-reading every known feed on every run took 12 to 39+ minutes; the job must end in 15-20 minutes (owner).
Tests: tests/unit/engine/test_scout_carry.py."""

import json
import urllib.request
from collections import Counter
from datetime import datetime, timedelta

from . import role_kinds, scout_overrun

CARRY_DAYS = 7   # a feed not verified for this long leaves the index until it answers again
# Why (31 Dec 2026): 2,609 feeds had not been read for over CARRY_DAYS, out of the index, and waited their turn like the rest (a request the pace gate never sent had
# counted as asking until that day, so they looked lately asked). 400 a job system: one run read 480 greenhouse feeds with none of them told to slow down.
STALE_FIRST = 400
NEW_EVERY = 4    # one read in this many goes to a feed never tried, so new finds are read without taking the run from the feeds due for a check


def ensure(db):
    db.execute('CREATE TABLE IF NOT EXISTS feed_entries (ats TEXT NOT NULL, slug TEXT NOT NULL, entry TEXT NOT NULL, verified_at TEXT NOT NULL, '
               'PRIMARY KEY (ats, slug))')


def ensure_health(db):
    """Each feed's freshness from night to night (src/scout_index.py health writes it); `last_try` is the last day it was asked, answered or not."""
    db.execute('CREATE TABLE IF NOT EXISTS feed_health (ats TEXT NOT NULL, slug TEXT NOT NULL, first_checked TEXT NOT NULL, '
               'last_relevant TEXT, PRIMARY KEY (ats, slug))')
    have = {row[1] for row in db.execute('PRAGMA table_info(feed_health)')}
    for column, kind in (('last_ok', 'TEXT'), ('fails', 'INTEGER DEFAULT 0'), ('jobs', 'INTEGER'), ('last_new', 'TEXT'), ('last_listed', 'TEXT'), ('last_try', 'TEXT')):
        if column not in have:
            db.execute(f'ALTER TABLE feed_health ADD COLUMN {column} {kind}')   # a table from before 6 Oct 2026 (last_try: 29 Dec 2026)


def needs_mix(entry):
    """True when this stored entry lists open jobs but has no valid mix (kinds or per-country counts): the feeds the scout's few AI calls are for."""
    if int((entry.get('fresh') or {}).get('jobs') or 0) <= 0:
        return False
    have = _mix(entry)
    return not (have['kinds'] or have['kind_counts'])


def order(db, items, today=None):
    """The known feeds, the one due longest first: by the last day it was asked (verified, or tried with no answer), so reads go to the feeds about to pass CARRY_DAYS
    and a feed that did not answer waits its turn; one read in NEW_EVERY goes to a feed never tried. A feed with open jobs and no mix, not read today, still goes first.
    Why (11 Nov 2026, sk 1/4): the order was by last read only and `keep` stamps a read with no AI answer as
    verified, so a feed read after the run's cap was used went to the back with no mix, while the calls went to feeds that already had one (2,768 of 7,447 feeds, a third of
    the employers with jobs in a person's places, had none). A no-mix feed already read today waits: the first sweep of thousands of them must not keep the others past CARRY_DAYS.
    Right behind the no-mix ones: the feeds that fell out of the index (_fell_out), the oldest kept read first.
    Why (29 Dec 2026): "never verified" came first, so about 1,500 feeds that never answer (workable and workday asked us to slow down) led every run, about 600 good feeds
    a run were re-verified, the 17-18 Dec reads expired together and every publish was refused (13,267 feeds frozen from 24 Dec)."""
    ensure(db)
    ensure_health(db)
    today = today or datetime.now().date().isoformat()
    seen = {(r[0], r[1]): (r[2], needs_mix(json.loads(r[3]))) for r in db.execute('SELECT ats, slug, verified_at, entry FROM feed_entries')}
    tried = {(r[0], r[1]): (r[2] or r[3] or r[4], bool(r[5]))
             for r in db.execute('SELECT ats, slug, last_try, last_ok, first_checked, fails FROM feed_health')}

    fell_out = _fell_out(items, seen, tried, today)

    def key(item):
        at, unjudged = seen.get(item[0], ('', False))
        asked, failed = tried.get(item[0], ('', False))
        if unjudged and not failed and at < today:
            return (0, max(at, asked), failed)
        return (1, at, failed) if item[0] in fell_out else (2, max(at, asked), failed)
    new = [item for item in items if item[0] not in seen and item[0] not in tried]
    due = sorted((item for item in items if item[0] in seen or item[0] in tried), key=key)
    out = []
    while new or due:
        out += new[:1] + due[:NEW_EVERY - 1]
        del new[:1], due[:NEW_EVERY - 1]
    return out


def _fell_out(items, seen, tried, today):
    """The feeds whose kept read is older than CARRY_DAYS and that were not asked today, the oldest first, STALE_FIRST of one job system at most. A feed that never
    answered has no kept read, so it is never one."""
    cutoff = (datetime.fromisoformat(today) - timedelta(days=CARRY_DAYS)).date().isoformat()
    stale = sorted((item[0] for item in items if item[0] in seen and seen[item[0]][0] < cutoff and tried.get(item[0], ('', False))[0] < today),
                   key=lambda feed: seen[feed][0])
    taken, out = Counter(), set()
    for feed in stale:
        if taken[feed[0]] < STALE_FIRST:
            taken[feed[0]] += 1
            out.add(feed)
    return out


def keep(db, entries, at):
    """Remember the verified, published entries (each with its freshness) so the next runs can carry them."""
    ensure(db)
    for entry in entries:
        db.execute('INSERT OR REPLACE INTO feed_entries (ats, slug, entry, verified_at) VALUES (?, ?, ?, ?)',
                   (entry['ats'], entry['slug'], json.dumps(entry, ensure_ascii=False), at))
    db.commit()


def carried(db, skipped, at):
    """The kept entries of feeds this run did not reach, when verified within CARRY_DAYS: [entry]."""
    ensure(db)
    cutoff = (datetime.fromisoformat(at) - timedelta(days=CARRY_DAYS)).date().isoformat()
    out = []
    for key in skipped:
        row = db.execute('SELECT entry, verified_at FROM feed_entries WHERE ats = ? AND slug = ?', key).fetchone()
        if row and row[1] >= cutoff:
            entry = json.loads(row[0])
            entry.pop('answers', None)   # last read's marks: the run log counts this run's reads only (answers_line)
            out.append(entry)
    return out


def unread_line(db, left_over, at):
    """One log line about the feeds the deadline left unread: how long ago each was last read and how many jobs it listed then, carried or not.
    Why (31 Dec 2026): a run left 6,052 feeds unread and its log could not say how old they were or what was behind them."""
    ensure(db)
    ensure_health(db)
    day = datetime.fromisoformat(at).date()
    ages = {name: [0, 0] for name in ('1 day or less', '2-3 days', f'4-{CARRY_DAYS} days', f'over {CARRY_DAYS} days')}
    never, stale, tried = Counter(), Counter(), 0
    for system, slug in left_over:
        row = db.execute('SELECT entry, verified_at FROM feed_entries WHERE ats = ? AND slug = ?', (system, slug)).fetchone()
        if not row:
            never[system] += 1
            tried += bool(db.execute('SELECT 1 FROM feed_health WHERE ats = ? AND slug = ? AND fails > 0', (system, slug)).fetchone())
            continue
        age = (day - datetime.fromisoformat(row[1][:10]).date()).days
        bucket = list(ages)[0 if age <= 1 else 1 if age <= 3 else 2 if age <= CARRY_DAYS else 3]
        stale[system] += age > CARRY_DAYS
        ages[bucket][0] += 1
        ages[bucket][1] += int(json.loads(row[0]).get('jobs') or 0)
    read = ', '.join(f'{name}: {feeds} feeds with {jobs} jobs' for name, (feeds, jobs) in ages.items())
    def by_system(counts):
        return ', '.join(f'{system} {count}' for system, count in counts.most_common(6) if count)
    old = f' ({by_system(stale)})' if by_system(stale) else ''
    new = f'; {by_system(never)}' if never else ''
    return f'Scout: not read this run, by last read: {read}{old}; never read: {sum(never.values())} feeds ({tried} failed when tried{new})'


def unread(db, left_over, failed, at):
    """carried() for the feeds this run has no answer about: those it did not reach (`left_over`) and those whose site told us to slow down (`failed` with `busy`).
    Why (31 Dec 2026): a slow-down says nothing about the feed. Dropped as failed, the job systems that limit us took thousands of feeds read that week out of one
    run, and the site refused it (10183 over 11907)."""
    busy = [(r['ats'], r['slug']) for r in failed if r.get('busy')]
    again = carried(db, busy, at)
    if busy:
        print(f'Scout: {len(busy)} feeds were told to slow down; {len(again)} of them are carried over from their last read')
    if left_over:
        print(unread_line(db, left_over, at))
    return carried(db, left_over, at) + again


def _judged(entry):
    """The date of this entry's mix: `judged` when the mix is older than the read (kept, or taken from the published index), else its read."""
    return str(entry.get('judged') or entry.get('checked') or '')[:10]


def _mix(entry):
    """{kinds, kind_counts}: this entry's valid judgment, each part None when it has none. Why (5 Nov 2026, #2915): one read before role_kinds.SINCE was judged on the
    old kinds, so it counts as none; `checked` is the only date a published entry carries (the site keeps fixed fields)."""
    if _judged(entry) < role_kinds.SINCE[:10]:
        return {'kinds': None, 'kind_counts': None}
    return {'kinds': role_kinds.valid(entry.get('kinds')), 'kind_counts': role_kinds.valid_counts(entry.get('kind_counts'))}


# The entry fields built from an AI answer about its places, beside the kind mix (_mix): a re-read the AI could not answer keeps them (answer_fields), and the published
# index restores them (_fill_answers). Why (6 Nov 2026, owner: "coverage is still empty"): #3310 kept the mix only, and 3,614 feeds lost their countries after 2 Nov.
ANSWER_FIELDS = ('countries', 'regions')


def mixes(db):
    """{(ats, slug): {kinds, kind_counts, judged, countries, regions}}: each kept entry's last valid judgment and its date, and its last place answers. A re-read
    the AI could not judge keeps these."""
    ensure(db)
    out = {}
    for system, slug, text in db.execute('SELECT ats, slug, entry FROM feed_entries'):
        entry = json.loads(text)
        out[(system, slug)] = {**_mix(entry), 'judged': _judged(entry), **{name: entry.get(name) or [] for name in ANSWER_FIELDS}}
    return out


def answer_fields(read, last):
    """An entry's place answers: read = {field: (ids, unanswered texts)} from this read, last = mixes() for this feed. A field with a text the AI did not answer
    keeps its last ids too (it can't tell which place they came from, so a place gone keeps its country until every place is answered again); a field all answered
    is this read's, an answer of none empties it. Also `answers` {kept, new, dropped: [fields]} for the run log (answers_line), and none: [fields] answered empty, which
    seed() never refills (dropped is only the first such read). The site keeps fixed fields: not published."""
    out, marks = {}, {'kept': [], 'new': [], 'dropped': [], 'none': []}
    for name, (ids, unanswered) in read.items():
        before = list(last.get(name) or [])
        value = sorted(set(ids) | set(before)) if unanswered else list(ids)
        out[name] = value
        if unanswered and set(before) - set(ids):
            marks['kept'].append(name)
        elif value and not before:
            marks['new'].append(name)
        elif before and not value:
            marks['dropped'].append(name)
        if not value and not unanswered:
            marks['none'].append(name)
    return {**out, 'answers': {mark: names for mark, names in marks.items() if names}}


def answers_line(feeds):
    """One log line per AI-answered field: entries with it, kept from an earlier answer, newly answered, dropped by an answer of none. A run that drops many reads so."""
    def count(name, mark):
        return sum(1 for f in feeds if name in (f.get('answers') or {}).get(mark, []))
    return 'AI answers on the feeds: ' + ', '.join(
        f"{name} {sum(1 for f in feeds if f.get(name))} ({count(name, 'kept')} from an earlier answer, {count(name, 'new')} new, {count(name, 'dropped')} dropped)" for name in ANSWER_FIELDS)


def mix_fields(kinds, counts, last):
    """An entry's {kinds, kind_counts, mix_kept, judged}, each only when it has one: this read's judgment, else `last` (mixes) for a part the AI could not judge. Counts
    of {} are a judgment, none local, so they clear the old ones. mix_kept feeds the run log's count (published_line); judged keeps a kept mix dated by its judgment,
    not by today's read, so a later role_kinds.SINCE still drops it. The site keeps fixed fields: neither is published."""
    kept = {'kinds': last.get('kinds') if not kinds else None, 'kind_counts': last.get('kind_counts') if counts is None else None}
    fields = {'kinds': kept['kinds'] or kinds, 'kind_counts': kept['kind_counts'] or counts, 'mix_kept': any(kept.values())}
    fields['judged'] = last.get('judged') if fields['mix_kept'] else None
    return {name: value for name, value in fields.items() if value}


def _restore_source(db, entry):
    """Make a published feed a known source again: build_index reads and carries only those. A row already there is left as it is, so a feed switched off stays off.
    Returns 1 when added."""
    if not entry.get('company'):
        return 0
    before = db.total_changes
    db.execute('INSERT OR IGNORE INTO feed_sources (ats, slug, company, tier, quality, added_at) VALUES (?, ?, ?, ?, ?, ?)',
               (entry['ats'], entry['slug'], str(entry['company'])[:120], entry.get('tier') or 'Standard', entry.get('quality'), str(entry['checked'])[:10]))
    return db.total_changes - before


def _fill_mix(db, key, stored, published):
    """Give a stored entry the parts of the published mix it lacks, and nothing else: a part it has is never replaced, and its own read stays. Returns 1 when filled."""
    entry = json.loads(stored)
    have, offered = _mix(entry), _mix(published)
    missing = {part: offered[part] for part in have if not have[part] and offered[part]}
    if not missing:
        return 0
    filled = {**{name: value for name, value in entry.items() if name not in have or have[name]}, **missing, 'judged': str(published['checked'])[:10]}   # a stale part goes: `judged` must not make it new
    db.execute('UPDATE feed_entries SET entry = ? WHERE ats = ? AND slug = ?', (json.dumps(filled, ensure_ascii=False), *key))
    return 1


def _fill_answers(db, key, stored, published):
    """Give a stored entry the place answers it lacks from the published entry; one it has, or one its last read answered none, is never replaced. Returns 1 when filled."""
    entry = json.loads(stored)
    none = (entry.get('answers') or {}).get('none') or []
    missing = {name: published[name] for name in ANSWER_FIELDS if name not in none and not entry.get(name) and isinstance(published.get(name), list) and published[name]}
    if not missing:
        return 0
    db.execute('UPDATE feed_entries SET entry = ? WHERE ats = ? AND slug = ?', (json.dumps({**entry, **missing}, ensure_ascii=False), *key))
    return 1


def seed(db, url, key, get=None):
    """The index published now is the backup of what this scout stored: a first slice run, or a cache lost, must never drop a feed or a mix (24 Oct 2026: the first slice
    run left 1250 feeds out of the index; 2 Nov 2026: a new repo's empty cache took 6,833 feeds to 3,848, as a feed with an entry but no source is neither read nor carried).
    Adds the entries this scout lacks, dated by their own read; the sources it lacks; the mix parts its entries lack.
    Returns the number of entries added; a download that fails adds none (said), and stops the run when this scout has no entry of its own."""
    ensure(db)
    db.commit()   # Why (5 Nov 2026, #2915): main's `with connect` rolls back on a stop, and the run's finds are worth keeping; an index read halfway is not
    empty = not db.execute('SELECT 1 FROM feed_entries LIMIT 1').fetchone()

    def default_get(request):
        with urllib.request.urlopen(request, timeout=60) as response:
            return json.load(response)
    try:
        published = (get or default_get)(urllib.request.Request(url, headers={'Authorization': f'Bearer {key}', 'User-Agent': 'jobadabra-scout'}))
        have = {(r[0], r[1]): r[2] for r in db.execute('SELECT ats, slug, entry FROM feed_entries')}
        added = sources = filled = answered = 0
        for entry in published['feeds']:
            if not isinstance(entry, dict) or not entry.get('ats') or not entry.get('slug') or not entry.get('checked'):
                continue
            feed = (entry['ats'], entry['slug'])
            sources += _restore_source(db, entry)
            if feed in have:
                filled += _fill_mix(db, feed, have[feed], entry)
                stored = db.execute('SELECT entry FROM feed_entries WHERE ats = ? AND slug = ?', feed).fetchone()[0]   # after the mix, so neither undoes the other
                answered += _fill_answers(db, feed, stored, entry)
                continue
            db.execute('INSERT OR IGNORE INTO feed_entries (ats, slug, entry, verified_at) VALUES (?, ?, ?, ?)',
                       (*feed, json.dumps(entry, ensure_ascii=False), str(entry['checked'])[:10]))
            added += 1
        db.commit()
        if added or sources or filled or answered:
            print(f'Scout: restored from the published index: {added} entries, {sources} sources, {filled} mixes, {answered} place answers')
        return added
    except Exception as error:  # noqa: BLE001 — with entries of its own the run goes on; with none it stops below
        db.rollback()
        print(f'Warning: the published index was not read for carrying ({type(error).__name__}: {error})')
        if empty:   # Why (5 Nov 2026, #2915): the last count is unknown, so any publish could shrink the index; the site refuses a publish keeping under 90% of the stored employers (web#454, owner 6 Nov 2026; 2 Nov: 6,833 to 3,848 passed the old half line)
            scout_overrun.stop_run('Scout: stopped, nothing published: no stored feeds and the published index was not read, so this run could lose feeds')
        return 0

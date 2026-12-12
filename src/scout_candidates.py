"""Source scout, harvest: where candidate employers come from (seed lists, Hacker News "Who is hiring?", hiring-without-whiteboards,
jobs.ch employers seen, Wikidata) and `harvest`, which queues them in scout_candidates.
Tests: tests/unit/sources/test_scout.py, tests/guards/rules/test_seeds_private.py, tests/unit/ai/test_scout_ideas.py, tests/unit/sources/test_scout_e2e.py.
"""

import json
import os
import re
import time
import urllib.parse
from datetime import datetime, timedelta
from html import unescape
from pathlib import Path
from . import finder_reads, scout_core
from .paths import CONFIG, keyword_regex, load_search_config, place_regex
from .sources import ats
from .scout_core import HN_THREADS, ensure_tables, SEED_ORIGINS, TECH_LIST_ORIGINS, _SEARCH, _get_json, _get_text, clean_name, key_for, now


LOCATION_WORDS = place_regex([*_SEARCH['locations']['top_tier'], *_SEARCH['locations']['country_wide'],
                                *_SEARCH['locations']['abroad'], 'remote'])
ROLE_WORDS = keyword_regex(_SEARCH['role_keywords'])


def starter_list():
    """This install's own starter feeds (config/sources.json), without the ones the app used to ship (they come from the central index)."""
    sources = json.loads((CONFIG / 'sources.json').read_text()) if (CONFIG / 'sources.json').exists() else []
    if scout_core.CENTRAL:
        return sources
    from .legacy_lists import SHIPPED_FEEDS
    return [s for s in sources if (s.get('ats', 'greenhouse'), s.get('slug') or s.get('board')) not in SHIPPED_FEEDS]


def seed_candidates(seeds):
    from .legacy_lists import SHIPPED_SEED_NAMES
    for c in _seed_candidates(seeds):
        if scout_core.CENTRAL or c['name'] not in SHIPPED_SEED_NAMES:   # an install's copy of the old shipped seeds: central now
            yield c


def _seed_candidates(seeds):
    for entry in seeds['tier1_known']:
        yield dict(name=entry['name'], origin='Tier 1 seed', priority=100, tier='Tier 1',
                   ats=entry['ats'], slug=entry['slug'])
    for name in seeds['tier1']:
        yield dict(name=name, origin='Tier 1 seed', priority=95, tier='Tier 1')
    for entry in seeds['manual_watch']:
        yield dict(name=entry['name'], origin='Tier 1 seed (no public feed)', priority=90, tier='Tier 1',
                   careers=entry['careers'], status='manual')
    for region, names in seeds['regional'].items():
        for name in names:
            yield dict(name=name, origin=f'Seed list: {region}', priority=55)


def hacker_news_candidates(threads=HN_THREADS, get=_get_json):
    """Companies from recent 'Ask HN: Who is hiring?' posts that mention our places and matching roles.

    Uses the official Hacker News search API (hn.algolia.com)."""
    stories = get('https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&query=hiring&hitsPerPage=6')
    stories = [s for s in stories['hits'] if 'who is hiring' in s['title'].lower()][:threads]
    for story in stories:
        thread = get(f"https://hn.algolia.com/api/v1/items/{story['objectID']}")
        for post in thread.get('children', []):
            text = unescape(post.get('text') or '')
            plain = re.sub(r'<[^>]+>', ' ', text)
            if not (LOCATION_WORDS.search(plain) and ROLE_WORDS.search(plain)):
                continue
            name = clean_name(re.split(r'\s[|\-–(]\s?|\s\(', plain.strip(), 1)[0])
            if not name or len(name) < 2 or len(name.split()) > 5:
                continue
            links = re.findall(r'href="([^"]+)"', text) + re.findall(r'https?://\S+', plain)
            found = next((ats.detect(link) for link in links if ats.detect(link)), None)
            yield dict(name=name, origin=f"Hacker News: {story['title'][-16:-1]}", priority=85 if found else 60,
                       ats=found[0] if found else None, slug=found[1] if found else None)


def whiteboards_candidates(get=_get_text):
    """Companies from the open list poteto/hiring-without-whiteboards located in the configured places (or remote)."""
    readme = get('https://raw.githubusercontent.com/poteto/hiring-without-whiteboards/main/README.md')
    for line in readme.splitlines():
        match = re.match(r'- \[([^\]]+)\]\(([^)]+)\) \| ([^|]+)', line)
        if not match or not LOCATION_WORDS.search(match.group(3)):
            continue
        name, url = match.group(1).strip(), match.group(2).strip()
        found = ats.detect(url)
        yield dict(name=name, origin='hiring-without-whiteboards', priority=70 if found else 35,
                   ats=found[0] if found else None, slug=found[1] if found else None, careers=url,
                   website=None if found else url)


def local_company_candidates(db):
    """Employers already seen on jobs.ch / TechTree, with their careers link and website when known. They are Swiss
    employers by origin, so they go first: 85 with a known feed address, 75 otherwise."""
    for row in db.execute('SELECT name, careers_url, website FROM companies'):
        found = ats.detect(row['careers_url'] or '')
        yield dict(name=row['name'], origin='jobs.ch employer', priority=85 if found else 75,
                   ats=found[0] if found else None, slug=found[1] if found else None, careers=row['careers_url'],
                   website=row['website'] or None)


WIKIDATA_ROWS = 1500   # rows one list keeps


def wikidata_query(country='Switzerland', staffed=True, of='Q4830453'):
    """Wikidata's organisations of class `of` (a business by default) in this country, with their websites. The country is found by its English
    name and an ISO code, so "Georgia" is the country (8 Oct 2026: a search in Lisbon had only Swiss companies). `staffed=False` also takes
    companies with no head count, which Wikidata lacks for many countries.
    Why (12 Dec 2026): as one join this ran past the service's 60 s limit (HTTP 500 for Switzerland and Germany, in every run), because each
    organisation's class was walked up the class tree. Now the classes under `of` are listed once, and the reading follows the order written
    (optimizer "None"), from the smallest side: head counts (few worldwide) for a staffed list, the class for a narrow one (hospitals, schools),
    the country for every business of a country. Measured that day (#4625), in up to six countries: staffed 7-30 s, all businesses 11-21 s, hospitals and
    schools 2-28 s, schools in France 46 s; staffed lists read from the country's side still failed for Germany and the US.
    Invariant: the staffed list is cut only after it is sorted by size (a cut before would drop the biggest at random); the other one has no order
    worth waiting for, so it stops at WIKIDATA_ROWS."""
    country_is = f'wdt:P297 "{country}"' if re.fullmatch(r'[A-Z]{2}', country) else f'rdfs:label "{country}"@en; wdt:P297 []'   # an ISO code or an English name
    if staffed:
        read = '?c wdt:P1128 ?staff. hint:Prior hint:rangeSafe true. FILTER(?staff >= 30) ?c wdt:P17 ?country. ?c wdt:P856 ?site; wdt:P31 ?kind. INCLUDE %kinds'
    elif of == 'Q4830453':
        read = '?c wdt:P17 ?country. ?c wdt:P856 ?site; wdt:P31 ?kind. INCLUDE %kinds'
    else:
        read = 'INCLUDE %kinds ?c wdt:P31 ?kind. ?c wdt:P17 ?country. ?c wdt:P856 ?site.'
    kept, cut, size = (' ?staff', '', '') if staffed else ('', f' LIMIT {WIKIDATA_ROWS}', ' OPTIONAL { ?c wdt:P1128 ?staff }')
    return ('SELECT ?label ?site (MAX(?staff) AS ?employees)\n'
            f'WITH {{ SELECT DISTINCT ?kind WHERE {{ ?kind wdt:P279* wd:{of} }} }} AS %kinds\n'
            f'WITH {{ SELECT DISTINCT ?c ?site{kept} WHERE {{ hint:SubQuery hint:optimizer "None". ?country {country_is}. '
            f'{read} }}{cut} }} AS %found\n'
            f'WHERE {{ INCLUDE %found ?c rdfs:label ?label. FILTER(LANG(?label) = "en"){size} }}'
            f' GROUP BY ?label ?site ORDER BY DESC(?employees) LIMIT {WIKIDATA_ROWS}')


WIKIDATA_QUERY = wikidata_query()


WIKIDATA_TIMEOUT_S = 150         # the service itself stops a query at 60 s (12 Dec 2026); the wait leaves room for its queue
WIKIDATA_MAX_AGE = timedelta(days=7)   # the list of Swiss companies barely changes in a week


def wikidata_rows(get=_get_json, cache=None, clock=None, query=WIKIDATA_QUERY):
    """Wikidata's answer, kept on disk for a week (data/cache/wikidata-companies.json): one slow query a week instead of one a run,
    and a failed or slow day reuses the last good list (said in the log) instead of leaving a search outside IT with no list at all."""
    from .paths import DATA
    cache = Path(cache) if cache else DATA / 'cache' / 'wikidata-companies.json'
    current = (clock or now)()
    try:
        kept = json.loads(cache.read_text())
        kept_at = datetime.fromisoformat(kept['at'])
    except (OSError, ValueError, KeyError, TypeError):
        kept, kept_at = None, None
    if kept and current - kept_at < WIKIDATA_MAX_AGE:
        return kept['rows']
    url = 'https://query.wikidata.org/sparql?format=json&query=' + urllib.parse.quote(query)
    try:
        rows = get(url, timeout=WIKIDATA_TIMEOUT_S)['results']['bindings']
        finder_reads.note(finder_reads.WIKIDATA, True)
    except Exception as error:  # noqa: BLE001 — the copy from before, when there is one
        finder_reads.note(finder_reads.WIKIDATA, False)
        if not kept:
            raise
        print(f'Warning: Wikidata not reached ({type(error).__name__}): using its list from {kept_at.date().isoformat()}')
        return kept['rows']
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps({'at': current.isoformat(), 'rows': rows}, ensure_ascii=False))
    return rows


def search_countries():
    """The countries of the user's places (src/places.py), Switzerland when none is known yet: the product's first market."""
    try:
        from . import places
        return places.countries(load_search_config()) or ['Switzerland']
    except Exception as error:  # noqa: BLE001 — no places worked out (offline, no AI): as before
        print(f'Warning: the countries of your places are not known ({type(error).__name__}): looking in Switzerland')
        return ['Switzerland']


def wikidata_candidates(get=_get_json, cache=None, clock=None, countries=None):
    """Companies with a website in each country of your places, from Wikidata's open SPARQL service: those with 30+ employees (bigger first), then
    the ones with no head count, small companies and startups among them (owner, 18 Oct 2026: also in big countries, now that the queue ranks
    each source by its yield, src/scout_queue.py; before, only where Wikidata had fewer than 200 with a head count). Any trade: the probe then keeps only those whose
    careers page lists jobs for your roles in your places. Each country's list is kept a week (Switzerland's in the file it always had)."""
    from .paths import DATA
    base = Path(cache) if cache else DATA / 'cache' / 'wikidata-companies.json'
    for country in countries or search_countries():
        slug = re.sub(r'[^a-z]+', '-', country.lower()).strip('-')
        file = base if country == 'Switzerland' else base.with_name(f'{base.stem}-{slug}{base.suffix}')
        try:
            rows = wikidata_rows(get, file, clock, wikidata_query(country))
            rows = rows + wikidata_rows(get, file.with_name(f'{file.stem}-all{file.suffix}'), clock, wikidata_query(country, staffed=False))
        except Exception as error:  # noqa: BLE001 — one country down leaves the others
            print(f'Warning: Wikidata companies in {country} skipped ({type(error).__name__}: {error})')
            continue
        origin = 'Wikidata: Swiss companies' if country == 'Switzerland' else f'Wikidata: companies in {country}'
        seen = set()
        for row in rows:
            name, site = row['label']['value'], row['site']['value']
            if site in seen:
                continue
            seen.add(site)
            staff = int(float(row.get('employees', {}).get('value', 0) or 0))
            yield dict(name=name, origin=origin, priority=60 if staff >= 200 else 50 if staff else 45, website=site)


# Employers of a kind of role (src/role_kinds.py KINDS) are often not tagged "business" on Wikidata: a hospital is a hospital, a school a school
# (19 Oct 2026: 906 German hospitals with a website, 110 of them reachable as a business; the central list had 4 healthcare employers in
# Germany). Wikidata's own classes for the organisations that employ each kind; open data, no site or vendor names.
INDUSTRIES = {'healthcare': ('Q16917', 'Q837142'),          # hospital, nursing home
              'hospitality': ('Q27686', 'Q18534542'),       # hotel, restaurant chain
              'logistics': ('Q1468664', 'Q83698915'),       # logistics company, trucking company
              'education': ('Q3914',),                      # school
              'trades': ('Q811930',),                       # construction company
              'sales_retail': ('Q507619', 'Q18043413')}     # retail chain, supermarket chain
INDUSTRY_QUERIES_PER_RUN = 1    # Wikidata's service takes up to a minute a query: an install asks one new (class, country) a run, each kept a week
CENTRAL_INDUSTRY_QUERIES = 12   # the central scout has no time limit of its own


def industry_pairs(kinds, countries):
    """Every (kind, class, country) to ask, in a fixed order: the queue a run takes its slice of."""
    return [(kind, of, country) for kind in sorted(set(kinds) & set(INDUSTRIES)) for of in INDUSTRIES[kind] for country in countries]


def wikidata_industry_candidates(db, kinds, countries, get=_get_json, cache=None, clock=None, per_run=INDUSTRY_QUERIES_PER_RUN):
    """The organisations that employ these kinds of role in these countries (INDUSTRIES), a few (class, country) queries a run in turn
    (scout_meta 'industry_cursor'), each list kept a week. Origin "Wikidata <kind>: <country>", so the queue learns each kind's yield."""
    from .paths import DATA
    pairs = industry_pairs(kinds, countries)
    if not pairs:
        return
    db.execute('CREATE TABLE IF NOT EXISTS scout_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
    row = db.execute("SELECT value FROM scout_meta WHERE key = 'industry_cursor'").fetchone()
    start = int(row[0]) if row and str(row[0]).isdigit() else 0
    db.execute("INSERT OR REPLACE INTO scout_meta (key, value) VALUES ('industry_cursor', ?)", (str((start + per_run) % len(pairs)),))
    base = Path(cache) if cache else DATA / 'cache' / 'wikidata-industry.json'
    for n in range(min(per_run, len(pairs))):
        kind, of, country = pairs[(start + n) % len(pairs)]
        slug = re.sub(r'[^a-z]+', '-', country.lower()).strip('-')
        try:
            rows = wikidata_rows(get, base.with_name(f'{base.stem}-{of}-{slug}{base.suffix}'), clock, wikidata_query(country, staffed=False, of=of))
        except Exception as error:  # noqa: BLE001 — one class or country down leaves the others
            print(f'Warning: Wikidata {kind} in {country} skipped ({type(error).__name__}: {error})')
            continue
        seen = set()
        for row in rows:
            name, site = row['label']['value'], row['site']['value']
            if site not in seen:
                seen.add(site)
                yield dict(name=name, origin=f'Wikidata {kind}: {country}', priority=55, website=site)


def industry_countries(countries):
    """The countries to ask Wikidata about: the search's own; for the central scout every European one, as ISO codes (pool_tags.EUROPE,
    the columns of /admin/job-search/scouting's kind x country coverage)."""
    if scout_core.CENTRAL:
        from .pool_tags import EUROPE
        return [code.upper() for code in EUROPE]
    return list(countries)


def central_countries(db, countries):
    """The countries the general company list asks Wikidata about: the search's own, and for the central scout also the thinnest European country
    (src/scout_cells.py next_country, an ISO code), one per run: each query takes up to a minute (24 Oct 2026: Estonia had 1 employer)."""
    if not scout_core.CENTRAL:
        return countries
    from . import scout_cells
    thin = scout_cells.next_country(db)
    if thin:
        print(f'Scout: the company list also looks in {thin}, one of the countries with the fewest employers with local jobs.')
    return list(countries or search_countries()) + ([thin] if thin else [])


def search_kinds():
    """The kinds of role the scout looks for employers of: every one for the central scout, the search's own otherwise (none when unknown)."""
    if scout_core.CENTRAL:
        return tuple(INDUSTRIES)
    try:
        from . import role_kinds
        return tuple(role_kinds.of_search(load_search_config()) or ())
    except Exception as error:  # noqa: BLE001 — no kinds worked out (offline, no AI): no industry lists this run
        print(f'Warning: the kinds of your roles are not known ({type(error).__name__}): no industry lists this run')
        return ()


def linkedin_employer_candidates(db, index=None):
    """The employers of this Mac's open saved jobs still on LinkedIn's address (no employer copy found, src/sources/employer_copy.py) with no known feed (the
    downloaded index and feed_sources): origin LINKEDIN_ORIGIN, most jobs first. Read from the saved jobs, the one owner of that state.
    Why (owner, 14 Nov 2026, asked via AskUserQuestion: "Scout reads the store (Recommended)"): a flag file the press wrote drew ~10 Gitar rounds of wrong-flag cases."""
    from .sources import employer_copy, linkedin_guest
    if index is None:   # the cached index only, never a download (like src/scout_need.py covered)
        from . import employer_index
        index = (employer_index._read(employer_index.CACHE) or {}).get('feeds') or []
    rows = db.execute("SELECT c.name AS name, COUNT(*) AS n FROM jobs j JOIN companies c ON c.id = j.company_id WHERE j.state = 'open' AND j.url LIKE ? "
                      "GROUP BY c.name ORDER BY n DESC, c.name", (linkedin_guest.JOB_URL.split('{')[0] + '%',)).fetchall()
    known = [*index, *employer_copy._local_feeds(db)]
    return [dict(name=row['name'], origin=LINKEDIN_ORIGIN, priority=LINKEDIN_PRIORITY) for row in rows if not employer_copy.feeds_of(row['name'], known)]


def board_employer_candidates():
    """Employers named on the jobs that boards and aggregators list, whatever the role: origin "Board employer" (src/sources/board_employers.py)."""
    from .sources import board_employers
    return board_employers.candidates()


def skipped_origins(seeds, technical):
    """The origins (prefixes) a search does not harvest or probe: none for an IT search, the tech-only lists for any other."""
    if technical:
        return ()
    return TECH_LIST_ORIGINS + (SEED_ORIGINS if seeds.get('tech_only', True) else ())


def named(name, source, country=''):
    """A list source with its name (for tests and logs) and the one country whose employers it lists ('' = any)."""
    source.list_name, source.country = name, country
    return source


def default_sources(db, seeds, countries, skip=()):
    """The lists a run reads. A list of one country's employers (jobs.ch) only when one of the search's places is in that country
    (owner, 18 Oct 2026: a Lisbon or Berlin search started with Swiss names); a search outside IT reads no tech-only list."""
    every = [named('seeds', lambda: seed_candidates(seeds)), named('hacker news', hacker_news_candidates), named('whiteboards', whiteboards_candidates),
             named('jobs.ch employers', lambda: local_company_candidates(db), 'Switzerland'),
             named('wikidata', lambda: wikidata_candidates(countries=central_countries(db, countries))), named('board employers', board_employer_candidates),
             named('wikidata industries', lambda: wikidata_industry_candidates(db, search_kinds(), industry_countries(countries),
                                                                               per_run=CENTRAL_INDUSTRY_QUERIES if scout_core.CENTRAL else INDUSTRY_QUERIES_PER_RUN))]
    if skip:
        every = [s for s in every if s.list_name not in ('hacker news', 'whiteboards')]
    return [s for s in every if not s.country or s.country in countries]


MET_ORIGIN = 'Met by you'
from .sources.board_employers import BOARD_ORIGIN   # one copy (Gitar on #4274)
LINKEDIN_ORIGIN = 'LinkedIn employer'   # an employer of a saved job still on LinkedIn's address (linkedin_employer_candidates)
LINKEDIN_PRIORITY = 80   # after the seeds and met employers (90+), before a board's names (65)
MET_PRIORITY = 96      # a company the person met comes before every list (seeds are 90-100, boards 65)
MET_PER_RUN = 200


def met_company_candidates(stores):
    """Every employer behind a job the person pursues (a pasted link, "Applied elsewhere", a recruiter lead, a mail), through the store's
    application rows, whichever way each one got there: its name, and the job system its link names when it names one. Never the title or
    text of a job: the scout needs the employer, not the posting."""
    try:
        rows = stores.applications.list()
    except Exception as error:  # noqa: BLE001 — a store that cannot list leaves the scout with its other sources
        print(f'Warning: employers you met not read: {type(error).__name__}: {error}')
        return
    seen = set()
    for row in rows:
        name = str(row.get('company') or '').strip()[:120]
        if not name or key_for(name) in seen or len(seen) >= MET_PER_RUN:
            continue
        seen.add(key_for(name))
        found = ats.detect(str(row.get('url') or ''))
        yield dict(name=name, origin=MET_ORIGIN, priority=MET_PRIORITY, ats=found[0] if found else None, slug=found[1] if found else None)


def harvest_met(db, seeds, stores, skip=()):
    """Add the employers the person met, also on a day the shared list needs no new names, and move one already queued up to the front."""
    if stores is None:
        return 0
    ensure_tables(db)
    for c in met_company_candidates(stores):
        db.execute("UPDATE scout_candidates SET priority = MAX(priority, ?) WHERE key = ? AND status IN ('pending', 'none', 'low', 'watch')",
                   (MET_PRIORITY, key_for(c['name'])))
    return harvest(db, seeds, [lambda: met_company_candidates(stores)], skip)


def harvest(db, seeds, sources=None, skip=(), until=None):
    """Add unseen candidates; returns how many were new. Failing sources are skipped, and so are candidates whose origin is in `skip`.
    until (time.monotonic()): no list starts after it and a list's reads wait at most the time left (scout_core._timeout)."""
    scout_core._reads_end[0] = until
    try:
        return _harvest(db, seeds, sources, skip, until)
    finally:
        scout_core._reads_end[0] = None


def _harvest(db, seeds, sources, skip, until):
    ensure_tables(db)
    extra = [name for name in os.getenv('JOBADABRA_EXCLUDED_COMPANIES', '').split(',') if name.strip()]
    excluded = {key_for(name.strip()) for name in seeds.get('excluded', []) + extra}
    known = {row['key'] for row in db.execute('SELECT key FROM scout_candidates')}
    if sources is None:
        # JOBADABRA_FIXTURE_DIR (the end-to-end journey, desktop/e2e): the seeds only, no Hacker News or whiteboard crawl.
        sources = [lambda: seed_candidates(seeds)] if os.getenv('JOBADABRA_FIXTURE_DIR') else default_sources(db, seeds, search_countries(), skip)
    added = 0
    for number, source in enumerate(sources):
        if until is not None and time.monotonic() >= until:
            print(f"Scout: its time for new names is up: {len(sources) - number} employer list(s) wait for the next run")
            break
        word = finder_reads.LISTS.get(getattr(source, 'list_name', ''))
        try:
            candidates = list(source())
            finder_reads.note(word, True)
        except Exception as error:
            finder_reads.note(word, False)
            print(f'Warning: candidate source skipped: {type(error).__name__}: {error}')
            continue
        for c in candidates:
            key = key_for(c['name'])
            if key in known and c.get('website'):   # a name first seen without an address (Hacker News) learns it from a catalog
                db.execute('UPDATE scout_candidates SET website = COALESCE(website, ?) WHERE key = ?', (c['website'], key))
            if key in known and c['origin'] == LINKEDIN_ORIGIN:
                # Why (Gitar on #4274): a board name still waiting that the person's LinkedIn search also lists is checked even on a covered day.
                db.execute('UPDATE scout_candidates SET origin = ?, priority = MAX(priority, ?) WHERE key = ? AND status = ? AND origin = ?',
                           (LINKEDIN_ORIGIN, c['priority'], key, 'pending', BOARD_ORIGIN))
            if not key or key in excluded or key in known or c['origin'].startswith(skip):
                continue
            known.add(key)
            db.execute("""INSERT INTO scout_candidates (key, name, origin, priority, tier, ats, slug, careers, website, status, added_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                       (key, c['name'], c['origin'], c['priority'], c.get('tier', 'Standard'), c.get('ats'),
                        c.get('slug'), c.get('careers'), c.get('website'), c.get('status', 'pending'), now().isoformat(timespec='seconds')))
            added += 1
    db.commit()
    return added

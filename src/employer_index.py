"""The central employer index: feeds found and verified by one scout for everyone, downloaded by every install.

Nothing about the user goes up: a plain GET with a random install id and the token the website gives that id
(the full list is not a public download; the website's own counters use a separate public summary). The result
is cached on disk and checked about hourly (an unchanged list is a 304 by its publish time); if the service is down the cache is used (however old), else nothing, and
`merge` then falls back to the user's own starter feeds (config/sources.json, empty unless they added some: every starting source is central
since 6 Oct 2026), so a run never fails because of this.
"""
from datetime import datetime, timedelta, timezone
import json
import time
import os
import re
import secrets
import threading
import urllib.request

from . import role_kinds, source_rank
from .press import rank
from .paths import DATA
from . import service

OUTCOMES = {'no_feed': 30, 'refused': 30, 'unreachable': 7}   # fixed words, days each rests (see scout_core)
from .sources import ats, page_recipes

REGION_NAMES = ('europe', 'north_america', 'latin_america', 'asia_pacific', 'middle_east_africa', 'remote')   # site/src/pool.js REGIONS

URL = 'https://www.jobadabra.top/api/index'
CACHE = DATA / 'employer_index.json'
MAX_AGE = timedelta(minutes=55)   # checked about hourly (7 Oct 2026): an unchanged list costs one tiny 304, the central scout publishes every 6 h
TIMEOUT = 10


def _get(url, headers):
    """(status, body text, etag); 304 has no body. Raises on network errors and other statuses."""
    request = urllib.request.Request(url, headers={'User-Agent': ats.USER_AGENT, **headers})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            return response.status, response.read().decode('utf-8'), response.headers.get('ETag')
    except urllib.error.HTTPError as error:
        if error.code == 304:
            return 304, '', None
        raise


def _mint(base, install):
    """The index token for this install id from the website ('' when it cannot be had: the download is then tried without)."""
    request = urllib.request.Request(f'{base}/api/install-token', method='POST',
                                     data=json.dumps({'install': install, 'purpose': 'index'}).encode(),
                                     headers={'User-Agent': ats.USER_AGENT, 'Content-Type': 'application/json'})
    def ask():
        with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
            return str(json.load(response).get('token') or '')
    return service.site_token(install, 'index', ask)   # kept once given; quiet the rest of the day after a refusal (the download is then tried without)


def index_token(install):
    """This install's index token for our site ('' when it cannot be had): the employer index's, also the national services read through our site
    (src/sources/national.py _site_get)."""
    return _mint(service.SITE, install)


def fresh_of(fresh):
    """A feed's freshness as the index carries it (src/scout.py health): fixed fields, or None."""
    if not isinstance(fresh, dict) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(fresh.get('ok') or '')):
        return None
    number = lambda value: int(value) if isinstance(value, (int, float)) and 0 <= value < 10**6 else 0
    return {'ok': fresh['ok'], 'fails': number(fresh.get('fails')), 'jobs': number(fresh.get('jobs')),
            'trend': fresh.get('trend') if fresh.get('trend') in ('up', 'flat', 'down') else 'flat',
            'new': fresh.get('new') if re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(fresh.get('new') or '')) else None}


def clean_nofeed(items):
    """The central list of employers with no readable job site (published by the central scout): fixed fields, or dropped."""
    out = []
    for item in items if isinstance(items, list) else []:
        if isinstance(item, dict) and re.fullmatch(r'[a-z0-9]{1,120}', str(item.get('key') or '')) and re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(item.get('last') or '')):
            out.append({'key': item['key'], 'last': item['last'], 'outcome': item.get('outcome') if item.get('outcome') in OUTCOMES else 'no_feed'})
    return out[:5000]


def clean_boards(items):
    """Per job board, what it gives people by label (src/scout.py board_stats): fixed shape, or dropped."""
    out = []
    for item in items if isinstance(items, list) else []:
        if isinstance(item, dict) and re.fullmatch(r'[a-z_]{2,30}', str(item.get('board') or '')) and isinstance(item.get('by'), dict):
            by = {name: {tag: pair for tag, pair in (tags or {}).items() if isinstance(pair, list) and len(pair) == 2 and all(isinstance(n, int) for n in pair)}
                  for name, tags in item['by'].items() if isinstance(tags, dict)}
            out.append({'board': item['board'], 'installs': int(item.get('installs') or 0), 'matched': int(item.get('matched') or 0), 'by': by})
    return out[:30]


def clean_sites(items):
    """The facts about sites the pool serves (src/sources/visits_jobpages.py pool_facts, src/ai/board_ideas.py served): dicts with a host and a kind, kept as served."""
    return [item for item in items if isinstance(item, dict) and isinstance(item.get('host'), str) and isinstance(item.get('kind'), str)][:3000] if isinstance(items, list) else []


SPECIFIC = ('families', 'metros', 'roles', 'countries')   # the most telling label first: a photographer's family says more than "Europe"


def cached_feeds(cache=None):
    """The feeds of the list already on this computer; nothing is fetched."""
    return (_read(cache or CACHE) or {}).get('feeds') or []


def board_rate(board, me, cache=None):
    """(installs, matched) of people like this user on a job board, by their most specific label with data, or None."""
    stored = _read(cache or CACHE) or {}
    line = next((b for b in stored.get('boards') or [] if b['board'] == board), None)
    if not line:
        return None
    for name in SPECIFIC:
        pairs = [line['by'].get(name, {}).get(tag) for tag in me.get(name) or []]
        pairs = [pair for pair in pairs if pair]
        if pairs:
            return sum(p[0] for p in pairs), sum(p[1] for p in pairs)
    return None


def me_now(search=None):
    """This user's fixed-list labels (src/contribute.py): role kinds, families, countries, metros. Nothing leaves the Mac here."""
    from . import contribute
    from .together import together   # Why (#2913, 2 Nov 2026): the two sets of lookups are independent
    (roles, _), fine = together(lambda: contribute.tags(search), lambda: contribute.fine_tags(search))
    return {'roles': roles, **fine}


QUIET_FROM = '2026-10-21'   # shadow mode until then (owner, 7 Oct 2026): quiet feeds are named in the log but still crawled


def quiet_label(feed, me):
    """The label of this user's that makes the feed quiet for them ('photography'), or ''."""
    if not quiet_for(feed, me):
        return ''
    quiet = (feed.get('fits') or {}).get('quiet') or {}
    return ', '.join(tag for name in ('families', 'roles') for tag in me.get(name) or [] if tag in (quiet.get(name) or []))


def quiet_for(feed, me):
    """True when installs of every family (or, without one, every role kind) of this user read the feed fine and none found a job there."""
    quiet = (feed.get('fits') or {}).get('quiet') or {}
    for name in ('families', 'roles'):
        mine = [tag for tag in me.get(name) or [] if tag != 'other']
        if mine:
            return all(tag in (quiet.get(name) or []) for tag in mine)
    return False


def for_you(index, me, n=8):
    """The employers of the central list that worked best for people like this user: [{company, interview, applied, why}], best first.
    Only feeds with published outcome totals (3+ installs) and a label of this user's among their fits."""
    scored = []
    for feed in index:   # each pick is logged by the caller (coverage.employers_for_you) with its score and reason
        pool, fits = feed.get('pool') or {}, feed.get('fits') or {}
        if not pool or quiet_for(feed, me):
            continue
        shared = [name for name in SPECIFIC if set(me.get(name) or []) & set(fits.get(name) or [])]
        if not shared:
            continue
        score = 3 * pool.get('interview', 0) + pool.get('applied', 0) + 2 * pool.get('matched', 0) / max(1, pool.get('installs', 1))
        score *= {'families': 3, 'metros': 2.5, 'roles': 1.5, 'countries': 1}[shared[0]]
        why = {'families': 'your kind of work', 'metros': 'your area', 'roles': 'your kind of role', 'countries': 'your country'}[shared[0]]
        scored.append((score, {'company': feed['company'], 'interview': pool.get('interview', 0), 'applied': pool.get('applied', 0), 'why': why,
                               'score': round(score, 1), 'label': shared[0]}))
    return [item for _, item in rank.sources(scored, rank.feed_quality)[:n] if item['interview'] or item['applied']]


def central_nofeed(cache=None, today=None, days=30):
    """{key} of employers some install or the central scout found with no readable job site in the last `days` days (6 Oct 2026): this
    install's scout skips them instead of probing the same dead end."""
    if os.getenv('JOBADABRA_FIXTURE_DIR') and cache is None:   # a fixture run reads nothing downloaded (as load() does)
        return set()
    day = today or datetime.now(timezone.utc).date()
    stored = _read(cache or CACHE) or {}
    return {item['key'] for item in stored.get('nofeed') or []
            if item.get('last', '') >= (day - timedelta(days=min(days, OUTCOMES.get(item.get('outcome'), days)))).isoformat()}


def fresh_nofeed(items, today=None):
    """{key} of the dead ends in `items` ({key, last, outcome}) still resting today; the same rule as central_nofeed, for a list just fetched."""
    day = today or datetime.now(timezone.utc).date()
    return {item['key'] for item in clean_nofeed(items)
            if item['last'] >= (day - timedelta(days=OUTCOMES[item['outcome']])).isoformat()}


def clean(feeds):
    """Only well-formed entries for feeds we can crawl: unknown ATS names or missing slugs are dropped."""
    out = []
    for item in feeds if isinstance(feeds, list) else []:
        if not isinstance(item, dict):
            continue
        system, slug, company = item.get('ats'), item.get('slug'), item.get('company')
        if system in ats.FETCHERS and isinstance(slug, str) and slug and isinstance(company, str) and company:
            places = item.get('places')
            name = item.get('name')
            out.append({'company': company, 'ats': system, 'slug': slug, 'quality': item.get('quality'),
                        **({'name': name.strip()[:120]} if isinstance(name, str) and name.strip() else {}),   # shown only (employer_shown.py)
                        'checked': item.get('checked'),
                        'places': [p for p in places if isinstance(p, str)] if isinstance(places, list) else None,
                        'fits': item.get('fits') if isinstance(item.get('fits'), dict) else None,
                        **({'kinds': role_kinds.valid(item.get('kinds'))} if role_kinds.valid(item.get('kinds')) else {}),
                        **({'kind_counts': role_kinds.valid_counts(item.get('kind_counts'))} if role_kinds.valid_counts(item.get('kind_counts')) else {}),
                        **({'fresh': fresh_of(item.get('fresh'))} if fresh_of(item.get('fresh')) else {}),
                        **({'pool': {k: int(item['pool'].get(k) or 0) for k in ('installs', 'matched', 'applied', 'interview')}}
                           if isinstance(item.get('pool'), dict) else {}),
                        'regions': [r for r in item.get('regions') or [] if isinstance(r, str) and r in REGION_NAMES],
                        **({'recipe': item['recipe']} if system == 'careers' and page_recipes.valid(item.get('recipe')) else {})})
    return out


def _read(cache):
    try:
        data = json.loads(cache.read_text())
        return {'fetched': data.get('fetched'), 'etag': data.get('etag'), 'feeds': clean(data.get('feeds')),
                'install': data.get('install'), 'regions': data.get('regions') or [], 'nofeed': clean_nofeed(data.get('nofeed')), 'boards': clean_boards(data.get('boards')),
                'sites': clean_sites(data.get('sites')), 'ranking': source_rank.clean(data.get('ranking')),
                'generated': data.get('generated') if isinstance(data.get('generated'), str) else None}
    except (OSError, ValueError, AttributeError):
        return None


CHECK_THREAD = 'index-check'   # the check beside a search (tests wait for it by this name)
INDEX_LOCK = 'index'   # one download at a time per data folder: the app's check at start, after setup, beside a search
FIRST_WAIT = 120   # seconds a search with no copy waits for a download already running, rather than starting a second one


def _locked(cache, options, wait=0):
    """load() under the index lock; None when another process holds it past `wait` seconds (it is downloading now)."""
    from .paths import LockTimeout, run_lock
    try:
        with run_lock(folder=cache.parent, name=INDEX_LOCK, label='downloading the employer index', wait_max=wait, poll=0.2):
            return load(cache, **options)
    except LockTimeout:
        return None


def _usable(stored):
    return bool(stored and stored['feeds'] and stored['fetched'] and stored['regions'] == my_regions())


def load_beside(cache=None, **options):
    """The index for a search: the kept copy at once, whatever its age, and the hourly check in a thread beside the search, so the next search reads
    what it wrote. With no copy, or a copy for other regions: downloaded here, or, when the app is downloading it now, that download is waited for
    (at most FIRST_WAIT) instead of a second one. Options: load's.
    Why (15 Dec 2026, a person's scheduled search): the 16.7 MB index was downloaded inside the 3 minutes, from 0:27 to 1:30, and every reading lane
    waited for it: "read 0 of 2,379 sites" (owner: "the employer list download should happen in the background", "immediately after install").
    A failed check beside the search keeps the copy and says so in the log, not on the run."""
    cache = cache or CACHE
    if os.getenv('JOBADABRA_FIXTURE_DIR'):
        return load(cache, **options)
    stored = _read(cache)
    if not _usable(stored):
        feeds = _locked(cache, options)
        if feeds is not None:
            return feeds
        print(f'Employer index: the app is downloading the list of employers now; this search waits for it (at most {FIRST_WAIT // 60} min)', flush=True)
        _wait_for(cache)
        stored = _read(cache)
        return stored['feeds'] if _usable(stored) else load(cache, **options)
    try:
        fresh = datetime.now(timezone.utc) - datetime.fromisoformat(stored['fetched']) < MAX_AGE
    except ValueError:
        fresh = False
    if not fresh:
        threading.Thread(target=_locked, args=(cache, options), daemon=True, name=CHECK_THREAD).start()
    return stored['feeds']


def _wait_for(cache):
    """Until the download another process runs ends, at most FIRST_WAIT seconds."""
    from .paths import LockTimeout, run_lock
    try:
        with run_lock(folder=cache.parent, name=INDEX_LOCK, label='search start', wait_max=FIRST_WAIT, poll=1):
            pass
    except LockTimeout:
        pass


problem = ''   # why the last load() could not download the index ('' when it could, or did not need to): the run reports it
def _whole(parsed):
    """The answer without any lone UTF-16 half (JSON "\\ud83c", an emoji the site cut in two): it cannot be written as UTF-8, and the cache write would drop the whole index.
    Why (#4534, 8 Dec 2026): one cut name in the served index left every search from 5 Dec with no employer index. Each drop is counted in the run log, so the site's cut stays visible."""
    text = json.dumps(parsed, ensure_ascii=False)
    halves = sum(1 for char in text if '\ud800' <= char <= '\udfff')
    if not halves:
        return parsed
    print(f'Employer index: {halves} half emoji dropped from the served names (the site cut them)')
    return json.loads(text.encode('utf-8', 'ignore').decode('utf-8'))


RETRY_WAIT = 3   # seconds before the one retry of a failed download (a blip must not cost the whole crawl its 247 feeds)


def my_regions():
    """This install's regions from its own search settings (src/contribute.py tags), or [] (then the whole list is asked for)."""
    try:
        from .contribute import tags
        return tags()[1]
    except Exception:  # noqa: BLE001 — no search settings yet: the whole list, as before
        return []


def load(cache=None, url=None, get=_get, now=None, install_id=None, retry_wait=None, mint=None):
    """The downloaded index (list of feeds), from the cache when it is under a day old. Never raises."""
    global problem
    problem = ''
    if os.getenv('JOBADABRA_FIXTURE_DIR'):   # the end-to-end journey: only its own fixture feeds, nothing downloaded
        return []
    retry_wait = RETRY_WAIT if retry_wait is None else retry_wait
    cache = cache or CACHE
    url = url or os.getenv('JOBADABRA_INDEX_URL') or URL
    now = now or datetime.now(timezone.utc)
    # Only the slice for this install's own regions (fixed words: europe, remote...): nothing else about the user goes up.
    regions = my_regions()
    if regions:
        url = f"{url}{'&' if '?' in url else '?'}regions={','.join(regions)}"
    stored = _read(cache)
    if stored and stored['regions'] != regions:
        stored = {**stored, 'fetched': None, 'etag': None, 'generated': None}   # the search moved to other regions: download the new slice
    if stored and stored['fetched']:
        try:
            if now - datetime.fromisoformat(stored['fetched']) < MAX_AGE:
                return stored['feeds']
        except ValueError:
            pass
    headers = {'Accept': 'application/json'}
    # The id is random and local: the one the app shares with the pool when you opted in, else one kept next to the cache.
    install_id = install_id or os.getenv('JOBADABRA_INSTALL_ID') or (stored or {}).get('install')
    if not (install_id and re.fullmatch(r'[A-Za-z0-9_-]{8,64}', install_id)):
        install_id = secrets.token_hex(12)
    headers['X-Install-Id'] = install_id
    if stored and stored.get('generated'):   # "still this publish?": answered without a download or a count against the day's quota
        headers['X-Index-Generated'] = stored['generated']
    mint = mint if mint is not None else (_mint if get is _get else (lambda base, install: ''))
    token = mint(url.rsplit('/api/', 1)[0], install_id)
    if token:
        headers['Authorization'] = f'Bearer {token}'
    if stored and stored['etag']:
        headers['If-None-Match'] = stored['etag']
    try:
        for attempt in (1, 2):
            try:
                status, body, etag = get(url, headers)
                if status == 304 and stored:
                    feeds, etag, dead, boards, sites = stored['feeds'], stored['etag'] or etag, stored.get('nofeed') or [], stored.get('boards') or [], stored.get('sites') or []
                    generated, ranking = stored.get('generated'), stored.get('ranking') or {}
                else:
                    parsed = _whole(json.loads(body))
                    feeds, dead, boards, sites = clean(parsed.get('feeds')), clean_nofeed(parsed.get('nofeed')), clean_boards(parsed.get('boards')), clean_sites(parsed.get('sites'))
                    generated = parsed.get('generated') if isinstance(parsed.get('generated'), str) else None
                    ranking = source_rank.clean(parsed.get('ranking'))   # each role kind × country's sources (src/source_rank.py)
                break
            except Exception:  # noqa: BLE001 — once more after a short wait, then the outer handler decides
                if attempt == 2:
                    raise
                time.sleep(retry_wait)
        entry = {'fetched': now.isoformat(timespec='seconds'), 'etag': etag, 'install': install_id, 'regions': regions, 'feeds': feeds, 'nofeed': dead, 'boards': boards, 'sites': sites, 'ranking': ranking, 'generated': generated}
        cache.parent.mkdir(parents=True, exist_ok=True)
        part = cache.with_name(cache.name + '.part')   # whole or not at all: a check beside a search may be cut by the search's end (load_beside)
        part.write_text(json.dumps(entry, indent=1, ensure_ascii=False) + '\n')
        os.replace(part, cache)
        return feeds
    except Exception as error:  # noqa: BLE001 — the index is a bonus: any trouble means "use what we have"
        problem = f'{type(error).__name__}: {error}'
        print(f'Warning: employer index not downloaded ({problem}); '
              f'using {"the cache" if stored else "the starter list only"}')
        return stored['feeds'] if stored else []


def merge(starter, index, skip=lambda company: False):
    """Starter list first (it keeps its names), then downloaded feeds not already in it, minus skipped companies."""
    merged = {}
    for source in [*starter, *index]:
        key = (source.get('ats', 'greenhouse'), source.get('slug') or source['board'])
        if key not in merged and not skip(source['company']):
            merged[key] = dict(source)
    return list(merged.values())


def relevant(index, wanted_location, wanted_kinds=None, me=None, keep=(), today=None, said=None, countries=None, counts=None):
    """Only feeds with roles in the user's own places (their search.json), so a worldwide index doesn't cost every
    crawl the time of feeds it would throw away. A feed with no place information (older index) is kept. With the kinds of role the user
    looks for (role_kinds.of_search), also only feeds that hire for one of them: a software company is skipped for a photographer
    (6 Oct 2026), judged by its jobs in the user's `countries` (default: me's) when the scout counted them there (role_kinds.located); a feed
    with no mix yet is not read (owner, 26 Oct 2026). With `me` (this user's labels), also not a feed that many installs of their family
    read fine and never found a job at (quiet_for, 7 Oct 2026): before QUIET_FROM only named (shadow mode), and never a company in `keep`
    (where this user already has a scored job). `said`, a list, gets one line per decision for the log: [(company, label, 'out'|'shadow')].
    `counts`, a dict, gets 'in_places' (feeds in the places) and 'for_kind' (those of them hiring for the kind, before `keep` and quiet), so the log line needs no pass of its own.
    Why (3 Jan 2027): three passes over 9,000 employers for one list and one line took about 100 s of a 135 s search on a busy Mac, and no site was read.
    The feeds whose places name the user's come first, those with no place information after them (kept, not dropped): the feeds read first are the top of this list (src/first_jobs.py pick).
    Why (#2920, 7 Nov 2026, p6 Zagreb): 372 of 413 feeds passing the filter had no place information, so the first 15 reads came from employers nobody had seen hiring there (0 of 21 role matches in Zagreb)."""
    kept = []
    shadow = (today or datetime.now(timezone.utc).date().isoformat()) < QUIET_FROM
    countries = countries if countries is not None else (me or {}).get('countries')
    for f in index:
        if f.get('places') and not any(wanted_location({'location': place}) for place in f['places']):
            continue
        fits = role_kinds.fits(role_kinds.located(f, countries), wanted_kinds)
        if counts is not None:
            counts['in_places'] = counts.get('in_places', 0) + 1
            counts['for_kind'] = counts.get('for_kind', 0) + bool(fits)
        if not fits and not (wanted_kinds and role_kinds.UNKNOWN in wanted_kinds and f['company'] in keep):
            continue   # an unknown kind still reads the companies where this user already has a scored job
        label = quiet_label(f, me) if me and f['company'] not in keep else ''
        if label and said is not None:
            said.append((f['company'], label, 'shadow' if shadow else 'out'))
        if label and not shadow:
            continue
        kept.append(f)
    return rank.sources(kept, rank.seen_hiring_there)   # the weight is the order: feeds naming your places, then the feeds with no place information


def refresh():
    """One check now, unless another process downloads it at this moment (then None): the app's start and the end of setup (src/search_prepared.py)."""
    return _locked(CACHE, {})


def main():
    """`python -m src.employer_index`: the app's check at every start (desktop/lib/index-early.js), at low priority so the app stays quick."""
    if hasattr(os, 'nice'):
        os.nice(10)
    feeds = refresh()
    print('Employer index: another download runs now' if feeds is None else f'Employer index: {len(feeds)} employer(s) kept' + (f' ({problem})' if problem else ''), flush=True)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())

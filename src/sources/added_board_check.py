"""The check of a job board's address before the person adds it (Settings, Employers & job boards, "Add a job board"): the page is read once, as a search
will read it, and the AI says which jobs match the page they pasted. Nothing is saved here; the app saves the row it gives (src/sources/added_boards.py).
Why the AI and not a number of jobs (measured 15 Dec 2026 on 22 boards): three boards gave 23, 39 and 99 jobs that ignored the search on the page, and the
right pages gave 18 to 40; only the titles and places tell. The raw number is never shown: it counts jobs the person did not ask for.
Answers: {'ok': True, 'kind': 'board'|'employer', 'partly', 'searched' (asked the person's roles from now on, not the page as pasted), 'name', 'jobs' (matching the page), 'fit' (the person's roles and places), 'row'} or
{'ok': False, 'reason'}: 'address', 'private', 'login', 'gone', 'refuses', 'unreadable', 'no_jobs', 'search_lost' (none of its jobs match and it has no search we can ask), 'later' (the AI did not answer).
Invariants: a login site is never opened, a refusal is not retried, no headless try for a site that refused (owner, 15 Dec 2026).
Tests: tests/unit/sources/test_added_board_check.py."""
import hashlib
import re
import time
import urllib.error
import urllib.parse

from ..press import stage
from . import added_boards, ats, board_check, careers, careers_parse, host_pace, refused_reads

CHECK_SECONDS = 60
MOST = 0.5           # the share of the jobs read that must match the page for "it works"; below it the search was lost ("partly")
JUDGED = 100         # jobs judged at most: two AI calls
TOPIC = 'added board job matches its page'
ANSWERS = ('matches', 'does not match')
INSTRUCTIONS = ("A person opened a page of a job site with the search or filter described first (the page's address, title and heading). Say whether the job "
                "after it belongs to what that page lists: 'matches' when its title and place fit the page's search words, place and filters, in any "
                "language, or when the page has no search and lists every job; 'does not match' when it ignores the page's search (another occupation, "
                "or another place) or is no job at all (a menu, an article, a category).")


def address(raw):
    """(https address, None) or (None, reason)."""
    text = str(raw or '').strip()
    if '//' not in text:
        text = f'https://{text}'
    try:
        parts = urllib.parse.urlsplit(text)
        port = parts.port
    except ValueError:
        return None, 'address'
    host = (parts.hostname or '').lower()
    if parts.scheme not in ('http', 'https') or '.' not in host or len(text) > 1000 or re.search(r'\s', text):
        return None, 'address'
    if parts.username or parts.password or port not in (None, 80, 443) or careers._address(host) == 'private':
        return None, 'private'
    # Why (#4768): some boards put their search filters in a client-side route.
    fragment = urllib.parse.quote(parts.fragment, safe="/?:@!$&'()*+,;=%~-._")
    url = urllib.parse.urlunsplit(('https', host, urllib.parse.quote(parts.path or '/', safe="/%:@!$&'()*+,;=~-._"), parts.query.replace('{', '%7B').replace('}', '%7D'), fragment))
    return (url, None) if refused_reads.allowed(url) else (None, 'login')


def _name(said, host):
    """The site's name as its page says it, when the address says the same; else the address. A results page is titled by its search ("Praca DevOps" on
    nofluffjobs.com, 15 Dec 2026), and two boards under one name would be one row."""
    plain = re.sub(r'[\W_]+', '', str(said or '').lower())
    return said if len(plain) > 3 and plain in re.sub(r'[\W_]+', '', host) else host


def _heading(url, page):
    """The pasted page in a few words: what its address, title and first heading say it lists."""
    title = re.search(r'<title[^>]*>(.*?)</title>', page or '', re.S | re.I)
    first = re.search(r'<h1[^>]*>(.*?)</h1>', page or '', re.S | re.I)
    plain = lambda found: ' '.join(re.sub(r'<[^>]+>', ' ', found.group(1)).split())[:150] if found else ''  # noqa: E731
    return f'Address: {urllib.parse.unquote_plus(url)[:200]}\nTitle: {plain(title)}\nHeading: {plain(first)}'


def matching(url, page, jobs, decide=None):
    """Of these jobs, the ones the pasted page's own search would list; None when the AI did not answer."""
    from ..ai import decide as ai
    ask, seen, heading = decide or ai.decide, {}, _heading(url, page)
    for job in jobs[:JUDGED]:
        text = f"{heading}\nJob: {str(job.get('title') or '')[:120]} · {str(job.get('location') or '')[:60]}"
        seen.setdefault(hashlib.sha256(text.encode()).hexdigest()[:24], (text, []))[1].append(job)
    said = ask(TOPIC, {key: text for key, (text, _) in seen.items()}, ANSWERS, INSTRUCTIONS) if seen else {}
    if not said or len(said) < len(seen) / 2:
        return None
    return [job for key, (_, some) in seen.items() if said.get(key) == 'matches' for job in some]


class _Pages:
    """The page reader of one check: each address asked once, to the check's end; what stopped it is kept."""
    def __init__(self, fetch):
        self.pages, self.why = {}, ''
        self.fetch = added_boards.timed(fetch, {'until': time.monotonic() + CHECK_SECONDS})

    def __call__(self, url, *args, **kwargs):
        if url not in self.pages:
            try:
                self.pages[url] = str(self.fetch(url, *args, **kwargs) or '')
            except urllib.error.HTTPError as error:
                self.why = self.why or ('refuses' if error.code in host_pace.REFUSED else 'gone' if error.code in (404, 410) else 'unreadable')
                raise
            except careers.NameNotResolved:
                self.why = self.why or 'gone'
                raise
            except (OSError, ValueError):   # its time is up, the connection broke, or it is no page
                self.why = self.why or 'unreadable'
                raise
        return self.pages[url]


def _row(kind, name, pasted, feed, **more):
    return {'name': name, 'kind': kind, 'origin': added_boards.ORIGIN, 'active': True, 'careers_url': pasted, 'feed': feed,
            'website': f'https://{urllib.parse.urlsplit(pasted).hostname}/', **more}


def _employer(name, url, system, slug, jobs, judge):
    return {'ok': True, 'kind': 'employer', 'partly': False, 'name': name, 'jobs': len(jobs), 'fit': len(judge(jobs)),
            'row': _row('Employer', name, url, url, ats=system, slug=slug, feed_status='Feed found', integration='Working')}


def _home(url):
    parts = urllib.parse.urlsplit(url)
    return not (parts.query or parts.fragment) and parts.path.strip('/') == ''


def check(raw, search, fetch=None, show=None, decide=None, judge=None, listing=None):
    """The answer for one pasted address (see the header). fetch, show, decide, judge, listing (ats.fetch): stand-ins for tests."""
    from . import board_forms, board_yield, found_boards
    url, reason = address(raw)
    if reason:
        return {'ok': False, 'reason': reason}
    judge = judge or board_yield.is_relevant
    show = show or (careers.renderer() if fetch is None else None)
    pages = _Pages(fetch or careers.get_text)
    system = ats.detect(url)
    if system and system[0] in ats.FETCHERS:   # a company's jobs page on a known job system: added as an employer (owner, 15 Dec 2026)
        with stage.guard('added board check: job system') as caught:
            jobs = (listing or ats.fetch)(*system)
        if caught:   # gone or down
            return {'ok': False, 'reason': 'gone'}
        name = next((job['company'] for job in jobs if job.get('company')), '') or system[1].replace('-', ' ').title()
        return _employer(name, url, *system, jobs, judge)
    with stage.guard('added board check: page') as caught:
        page = pages(url)
    if caught:   # pages.why says what stopped it
        return {'ok': False, 'reason': pages.why or ('refuses' if caught.reason == 'Refused' else 'unreadable'), 'host': added_boards.host_of(url)}
    host = added_boards.host_of(url)
    board = added_boards.board(_name(board_check.name_of(page, host), host), url)
    if board_check.kind(board, pages)[0] == 'one employer':
        jobs = careers.read_page(url, pages)
        if jobs:
            return _employer(board['name'], url, 'careers', careers_parse.encode(url), jobs, judge)
        found = careers.discover(url, pages) or {}   # its home page was pasted: the job page or job system it links to
        if not found.get('slug') or found.get('empty'):
            return {'ok': False, 'reason': 'no_jobs', 'host': host}
        with stage.guard('added board check: job system') as caught:
            jobs = found.get('jobs') or (listing or ats.fetch)(found['ats'], found['slug'])
        if caught:   # its job system does not answer
            return {'ok': False, 'reason': 'unreadable', 'host': host}
        return _employer(board['name'], url, found['ats'], found['slug'], jobs, judge)
    templates = board_forms.home_templates(board, pages, (url, page)) if _home(url) else []
    reads = [{**board, 'search_url': template} for template in templates[:2]] or [board]   # a home page is searched with the person's roles and places
    jobs, state, used = [], 'empty', reads[0]
    for used in reads:
        jobs, state, _ = found_boards.read_board(used, search, pages, early=True, show=show)
        if jobs:
            break
    if not jobs:
        why = 'refuses' if state == 'browser' and getattr(state, 'why', '') != board_yield.SCRIPTED_WORDS else 'unreadable' if state == 'browser' else 'no_jobs'
        return {'ok': False, 'reason': why, 'host': host}
    matched = jobs if '{role}' in used['search_url'] else matching(url, page, jobs, decide)   # its own search was asked the person's words: the fit tells
    if matched is None:
        return {'ok': False, 'reason': 'later', 'host': host}
    partly = len(matched) < MOST * min(len(jobs), JUDGED)
    feed = used['search_url']
    if partly:   # "Add it anyway": searched with the person's roles and places from then on, when the board has a search of its own
        feed = next(iter(board_forms.home_templates(board, pages)), feed)
        if not matched and '{role}' not in feed:   # nothing right on its page and no search to ask: adding it would bring only wrong jobs
            return {'ok': False, 'reason': 'search_lost', 'host': host}
    return {'ok': True, 'kind': 'board', 'partly': partly, 'searched': '{role}' in feed, 'name': board['name'], 'host': host, 'jobs': len(matched), 'fit': len(judge(matched)) if matched else 0,
            'row': _row(added_boards.KIND, board['name'], url, feed, feed_status='Feed found', integration='Working')}

"""Whether a proposed job board is one (owner, 19 Oct 2026, step 1 of the local-sources sketch: two of a driver's three trade boards were
made up: fahrerjobs.de is one haulage company's own site, trucker.jobs has no address). Empty reads check an identity that still needs
confirmation; an observed listing needs a contrary verdict corroborated on a later day before retirement. Its home page is fetched (structure only: no address, or a home page that is not there, is 'gone'; a refusal is left to the read),
and the AI gives one fixed answer from that summary, with prior listing facts when available (src/ai/decide.py). Nothing is checked
while the AI page reader is off (careers.READER None: tests, a user who keeps pages from the AI). found_boards.read reads a spare board in place of one
that is not a board, hands 'one employer' to the scout with its website (board_employers.note_site) and skips them later
(board_yield.pick). Tests: tests/unit/sources/test_board_check.py.
field_kind: the same question for THIS search's field, asked before a board the web search found joins the list (owner's yes, 26 Oct 2026, discovery
sketch "AI judges the page": a pilot search's web search returned a recruiter, a news site's search page and an empty board as trade boards).
Tests: tests/unit/sources/test_board_judge.py."""
import json
import re
import socket
import urllib.error
import urllib.parse
from html.parser import HTMLParser

from . import careers
from ..press import stage

KINDS = ('job board', 'one employer', 'other')
NOT_A_BOARD = ('gone', 'one employer', 'other', 'abroad')   # what is read in place of a board, not as one
TOPIC = 'job site kind'
INSTRUCTIONS = ("Say what this website is, from its name, description and the texts of its links. 'job board': it lists job offers "
                "from many different employers (a job portal, a job search site, a staffing agency's list of its clients' jobs). 'one "
                "employer': it is one company's or organisation's own site, even with a careers page. 'other': anything else (a directory, "
                "news, a parked or empty domain).")
LISTING_INSTRUCTIONS = ("Classify the requested listing using its URL, observed jobs and home page. Company strings may name subsidiaries. "
                "The organisation's home page may describe its own work while its job listing serves many employers. 'job board': it lists job offers "
                "from many different employers (a job portal, a job search site, a staffing agency's list of its clients' jobs). 'one "
                "employer': it is one company's or organisation's own site, even with a careers page. 'other': anything else (a directory, "
                "news, a parked or empty domain).")
LINKS = 40   # link texts sent at most


class _Digest(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.title, self.meta, self.links, self._in = '', {}, [], None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'meta' and (attrs.get('name') or attrs.get('property')) in ('description', 'og:site_name', 'og:description'):
            self.meta.setdefault(attrs.get('name') or attrs.get('property'), (attrs.get('content') or '').strip())
        if tag in ('title', 'a'):
            self._in = tag
            if tag == 'a':
                self.links.append('')

    def handle_endtag(self, tag):
        if tag == self._in:
            self._in = None

    def handle_data(self, data):
        if self._in == 'title':
            self.title += data
        elif self._in == 'a' and self.links:
            self.links[-1] += data


def _read(page):
    digest = _Digest()
    with stage.guard('job boards: page parse'):   # a broken page: what was read so far
        digest.feed(page)
    return digest


def digest(page):
    """The page's name, description and link texts, as the AI is asked about it."""
    found = _read(page)
    links = list(dict.fromkeys(text for text in (' '.join(link.split()) for link in found.links) if 1 < len(text) < 60))[:LINKS]
    return '\n'.join(part for part in (f"Name: {' '.join(found.title.split())}", f"Site: {found.meta.get('og:site_name', '')}",
                                       f"Description: {found.meta.get('description') or found.meta.get('og:description', '')}",
                                       'Links: ' + ' | '.join(links)) if part.split(': ', 1)[1])


def name_of(page, host):
    """The site's own name (og:site_name, else its title's first part), else its host."""
    found = _read(page)
    title = re.split(r'\s*[|·:]\s+|\s+[\-–—]\s+', ' '.join(found.title.split()))[0]   # "Name: page" / "Name | page" / "Name - page\"
    return found.meta.get('og:site_name') or title or host


def home(board):
    parts = urllib.parse.urlsplit(board['search_url'])
    return f'{parts.scheme}://{parts.netloc}/'



def remember(board, entry, jobs=()):
    """Keep observed listing facts before a partial read can end; only the AI assigns site_kind."""
    from ..ai import board_ideas
    if jobs or entry.get('paid_for') or entry.get('relevant') or board_ideas._proved(board):
        entry['listing_seen'] = True
    if jobs:
        entry['listing_companies'] = list(dict.fromkeys(job['company'] for job in jobs if job.get('company')))[:LINKS]
        entry.pop('site_doubt', None)


def with_rounds(data, rounds):
    """Add streamed listing facts to the save snapshot, never to an entry an unfinished reader owns."""
    if rounds is None:
        return data
    saved = json.loads(json.dumps(data))
    for read_item, jobs in rounds.observed:
        board = read_item[0]
        remember(board, saved['boards'][board['host']], jobs)
    return saved


ALWAYS_THERE = 'www.jobadabra.top'   # a name that resolves whenever this computer is online


def _no_such_name(address):
    """True when a second look-up still finds no such name while ours resolves: one bad network moment must not drop a good board."""
    return careers._address(urllib.parse.urlsplit(address).hostname) == 'unresolved' and careers._address(ALWAYS_THERE) != 'unresolved'


def checked(board, entry, fetch, day):
    """Keep an observed listing eligible until a contrary AI verdict is corroborated on a later day.
    Explicit earlier identities retain their existing handling; an unknown or busy answer confirms nothing.
    """
    site, page = kind(board, fetch, evidence={**entry, 'check_day': day})
    if site == 'job board':
        entry.pop('site_doubt', None)
    elif site in ('one employer', 'other') and entry.get('listing_seen') and entry.get('site_kind') is None:
        prior = entry.get('site_doubt', {})
        # Why (21 Dec 2026, owner, p8): one contrary verdict must not erase a listing that already gave jobs.
        if prior.get('kind') != site or prior.get('day', '') >= day or not prior.get('day'):
            entry['site_doubt'] = {'kind': site, 'day': day}
            entry.pop('site_page', None)
            entry.pop('gone_days', None)
            return None, page
    return site, page


def kind(board, fetch, ask=None, evidence=None):
    """(kind, home page): kind 'gone', 'job board', 'one employer', 'other', or None when unknown (no AI, a refusal, a passing error)."""
    if careers.READER is None:   # the AI page reader is off (tests, a user who keeps pages from the AI): no check at all
        return None, ''
    address = home(board)
    try:
        page = str(fetch(address) or '')
    except urllib.error.HTTPError as error:
        return ('gone' if error.code in (404, 410) else None), ''
    except urllib.error.URLError as error:
        return ('gone' if isinstance(error.reason, socket.gaierror) and _no_such_name(address) else None), ''
    except careers.NameNotResolved:
        return ('gone' if _no_such_name(address) else None), ''
    except ValueError:   # careers.get_text: the host has no public address
        return 'gone', ''
    except Exception:  # noqa: BLE001 — a refusal or a passing error: the read's own answer stands
        return None, ''
    if not page.strip():
        return None, page
    from ..ai import decide
    if ask is None:
        ask = decide.one
    # Why (21 Dec 2026, p8): the institutional home alone hid the public job-search section being classified.
    key = urllib.parse.urlsplit(address).hostname
    text, instructions = digest(page), INSTRUCTIONS
    if evidence and evidence.get('listing_seen'):
        instructions = LISTING_INSTRUCTIONS
        day = evidence.get('check_day', '')
        key = f"{day}|{key}|listing:{board['search_url']}"
        companies = json.dumps(evidence.get('listing_companies', []), ensure_ascii=False)[:decide.MAX_TEXT // 12]
        context = f"{day}; prior jobs; company strings: {companies}\nListing: {board['search_url']}"
        # Why (21 Dec 2026, p8): all added facts share one quarter of the allowance, preserving at least three quarters for the home.
        home_label = '\nHome:\n'
        prefix = context[:decide.MAX_TEXT // 4 - len(home_label)] + home_label
        text = prefix + text[:decide.MAX_TEXT - len(prefix)]
    answer = ask(TOPIC, key, text, KINDS, instructions)
    return (answer if answer in KINDS else None), page


FIELD_KINDS = ('field board', 'job board', 'one employer', 'other')
FIELD_TOPIC = 'job site kind for a field'
FIELD_INSTRUCTIONS = ("Say what this website is for the person looking for work given first, from its name, description and the texts of its "
                      "links. 'field board': it lists job offers from many employers in that person's field (a job board of the field, a "
                      "recruiter's list of many clients' jobs in it, the job section of the field's trade press or association). 'job board': it "
                      "lists job offers from many employers of any field (a general job portal). 'one employer': it is one company's or "
                      "organisation's own site, even with a careers page. 'other': anything else (news without job offers, a directory, a shop, "
                      "a parked or empty domain).")


def field_kind(board, fetch, roles, ask=None):
    """'field board', 'job board', 'one employer' or 'other' for the page this board was found as (its home page when it is a search template),
    for someone looking for work as `roles`; None when unknown (the page reader off, no page, no AI answer): the board then stands as found."""
    if careers.READER is None:
        return None
    address = home(board) if '{' in board['search_url'] else board['search_url']
    try:
        page = str(fetch(address) or '')
    except Exception:  # noqa: BLE001 — a refusal or a passing error: the board stands, its read and check come later
        return None
    if not page.strip():
        return None
    if ask is None:
        from ..ai import decide
        ask = decide.one
    text = f"Looking for work as: {', '.join(roles)}\n{digest(page)}"
    answer = ask(FIELD_TOPIC, urllib.parse.urlsplit(address).hostname, text, FIELD_KINDS, FIELD_INSTRUCTIONS)
    return answer if answer in FIELD_KINDS else None


COUNTRY_ANSWERS = ('this country', 'several countries or remote', 'another country')
COUNTRY_TOPIC = 'job board country'
COUNTRY_INSTRUCTIONS = ("A job board's page and the country named first. Say where the job offers it lists are: 'this country' when they are in "
                        "that country (a national or local board of it), 'several countries or remote' when they span countries or are remote "
                        "jobs, 'another country' when they are in one other country.")


def lists_country(board, fetch, country_name, ask=None):
    """'this country', 'several countries or remote' or 'another country' for the jobs this board's page lists; None when unknown (no page,
    no AI answer). The central scout counts a board's place-less jobs in a country only on 'this country' (src/scout_boards.py; owner,
    26 Oct 2026, "AI names the board's country"). Tests: tests/unit/sources/test_board_country.py."""
    address = home(board) if '{' in board['search_url'] else board['search_url']
    try:
        page = str(fetch(address) or '')
    except Exception:  # noqa: BLE001 — a refusal or a passing error: unknown
        return None
    if not page.strip():
        return None
    if ask is None:
        from ..ai import decide
        ask = decide.one
    answer = ask(COUNTRY_TOPIC, urllib.parse.urlsplit(address).hostname, f'Country: {country_name}\n{digest(page)}', COUNTRY_ANSWERS, COUNTRY_INSTRUCTIONS)
    return answer if answer in COUNTRY_ANSWERS else None

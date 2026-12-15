"""The job boards the person added themselves (plan: jobadabra-web docs/superpowers/plans/2026-12-15-added-job-boards.md): read in every search, exactly
at the address they pasted, beside the boards Jobadabra finds (src/sources/boards_first.py). The list is the store's employers of kind KIND and origin
ORIGIN (one copy, on every store); what the last read gave is data/added_boards.json, a cache. The check before one is added: added_board_check.py.
Why not through found_boards.read (owner, 15 Dec 2026: "exactly as pasted"): that read drops a board after 3 empty searches and swaps its address for
its own search form or section; a person's filters must stay, and only the person removes their board.
Invariants: at most MAX_BOARDS, BOARD_SECONDS for a board's first page, nothing past the lane's end; a refusal is never retried in the run; the pasted
address leaves this computer only for Always on, while it is on (owner, 15 Dec 2026; deleted with the rest when it goes off; take() is that run's
side); facts name the site and countries only. Tests: tests/unit/sources/test_added_boards.py."""
import json
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import datetime, timezone

from . import careers, read_budget
from ..ai import slots
from ..press import stage

KIND, ORIGIN = 'Job board', 'Your list'   # the employer row's kind and origin of a board the person added (added_board_check.py _row gives it, the app saves it)
MAX_BOARDS = 10      # owner, 15 Dec 2026: 10 a person, so the boards Jobadabra finds keep their time
BOARD_SECONDS = 30   # for one board's first page; a slower one is read by the next search
PLACES = 20          # places of a board's relevant jobs kept to name its countries
WORKERS = 4          # boards read at once, each its own site


def _file():
    from ..paths import DATA
    return DATA / 'added_boards.json'


def kept():
    """{address: {host, state, jobs, relevant, places, at}}: what the last read of each added board gave."""
    try:
        data = json.loads(_file().read_text())
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def host_of(url):
    """The site of an address, in small letters without www.; '' when it is no address."""
    try:
        return (urllib.parse.urlsplit(url).hostname or '').lower().removeprefix('www.')
    except ValueError:
        return ''


def board(name, url):
    """The board as found_boards.read_board reads it: a fixed address is one page for every search word, a link with {role} is asked in them."""
    return {'name': name or host_of(url), 'host': host_of(url), 'search_url': url, 'countries': [], 'kinds': ['any'], 'source_kind': 'added'}


def listed(stores):
    """The person's active added boards, the oldest first, at most MAX_BOARDS. `feed` is the address to read: the pasted one, or the board's own search link
    when a home page was pasted."""
    rows = [row for row in stores.employers.list(active=True) if row.get('kind') == KIND and row.get('origin') == ORIGIN]
    rows.sort(key=lambda row: str(row.get('added') or row.get('created_at') or ''))
    boards = [board(row.get('name'), row.get('feed') or row.get('careers_url') or '') for row in rows]
    return [one for one in boards if one['host'] and one['search_url'].startswith('https://')][:MAX_BOARDS]


def take(sent, employers):
    """Always on (src/hosted_run.py): the boards the app sent with the search, [{url, name}] as jobadabra-web api/hosted-state.js boardsOf keeps them,
    become this run's added rows; a row the person removed on their computer goes. -> the addresses kept. The site's URL parser writes the {role} of a
    path as %7Brole%7D: put back, or the board would be asked for that text."""
    wanted = {}
    for item in (sent or [])[:MAX_BOARDS]:
        url = str((item or {}).get('url') or '').replace('%7Brole%7D', '{role}').replace('%7brole%7d', '{role}')
        if url.startswith('https://') and host_of(url):
            wanted[url] = str(item.get('name') or host_of(url))[:80]
    for row in employers.list(active=None):
        if row.get('kind') == KIND and row.get('origin') == ORIGIN and (row.get('feed') or row.get('careers_url')) not in wanted:
            employers.remove(row['name'])
    for url, name in wanted.items():
        employers.upsert({'name': name, 'kind': KIND, 'origin': ORIGIN, 'active': True, 'careers_url': url, 'feed': url, 'website': f'https://{host_of(url)}/'})
    return list(wanted)


def beside(lane, stores):
    """The boards' lane with the person's own boards read in it too, from its start; the lane as given (None: there is none; no store: no list)."""
    if lane is not None and stores is not None:
        from ..stores import beside as store_beside
        here = store_beside.opener(stores)   # in the run's thread: the store's connection is its own

        def own(on_board):
            with here() as mine:
                boards = listed(mine)
            read(lane.search, boards, on_board=on_board)
        lane.also(own)
    return lane


def timed(fetch, clock):
    """`fetch` until clock['until'] (monotonic; None: no end of its own): past it a page is not asked."""
    def within(url, *args, **kwargs):
        if clock['until'] is not None and time.monotonic() > clock['until']:
            raise TimeoutError('its time is up')
        return fetch(url, *args, **kwargs)
    return within


def read(search, boards, on_board=None, fetch=None, show=None, judge=None):
    """Every job of these boards (as read), each board's handed to on_board as it ends, in this thread; the lane reads their next pages after
    (found_boards.read_board early). A board open at the lane's end is left for the next search."""
    from . import board_yield, found_boards
    if not boards or read_budget.past_cut():
        return []
    judge = judge or board_yield.is_relevant
    show = show or (careers.renderer() if fetch is None and careers.READER is not None else None)
    fetch = fetch or careers.get_text
    print(f"Your job boards: reading {', '.join(one['name'] for one in boards)}", flush=True)

    def one(item):
        clock = {'until': time.monotonic() + BOARD_SECONDS}
        try:
            return found_boards.read_board(item, search, timed(fetch, clock), early=True, show=show and timed(show, clock))[:2]
        finally:
            clock['until'] = None   # its next pages are the lane's, which has its own end
    pool, found, notes = ThreadPoolExecutor(max_workers=min(WORKERS, len(boards))), [], kept()
    notes = {item['search_url']: notes[item['search_url']] for item in boards if item['search_url'] in notes}   # a removed board leaves the cache
    open_reads = {pool.submit(slots.carry(one), item): item for item in boards}
    while open_reads:
        ended, _ = wait(open_reads, timeout=read_budget.seconds_left(read_budget.cut_at()), return_when='FIRST_COMPLETED')
        if not ended:
            print(f"Your job boards: {', '.join(item['name'] for item in open_reads.values())} still being read at the search's time; read next time", flush=True)
            break
        for future in ended:
            item, jobs, state, relevant = open_reads.pop(future), [], 'failed', []
            with stage.guard('added boards: read') as caught:
                jobs, state = future.result()
                relevant = judge(jobs) if jobs else []
            print(f"Your job boards: {item['name']} {len(jobs)} job(s), {len(relevant)} relevant" + (f' (not read: {caught.reason})' if caught else
                  ' (refuses automated reading)' if state == 'browser' else ''), flush=True)
            notes[item['search_url']] = {'host': item['host'], 'state': 'ok' if jobs else str(state), 'jobs': len(jobs), 'relevant': len(relevant),
                                         'places': sorted({str(job.get('location') or '')[:80] for job in relevant} - {''})[:PLACES],   # facts(): the countries it gave jobs in
                                         'at': datetime.now(timezone.utc).isoformat(timespec='seconds')}
            found += jobs
            if jobs and on_board:
                on_board(jobs)
    pool.shutdown(wait=False, cancel_futures=True)
    _file().write_text(json.dumps(notes, ensure_ascii=False, indent=1))
    return found


def facts(countries=None):
    """What may be shared about them: a site's name and the countries its last read gave jobs in for the person's roles and places, of the ones they search
    (countries: those ids; a board for Poland says nothing of the Germany also searched, #4760). No such job, or no known country: not shared. Never its address (the person's own search is in it). The site gives a board to everyone once 3 installs sent it, or on the owner's word."""
    from .. import pool_tags
    gave = {}
    for note in kept().values():
        if note.get('host') and note.get('places'):
            gave.setdefault(note['host'], set()).update(pool_tags.countries(note['places']))
    if not any(gave.values()):
        return []
    if countries is None:
        from ..contribute import fine_tags
        countries = fine_tags()['countries']
    return [{'host': host, 'kind': 'board_host', 'board': {'countries': sorted(seen & set(countries))}} for host, seen in sorted(gave.items()) if seen & set(countries)]

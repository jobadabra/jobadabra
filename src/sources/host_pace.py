"""Each site read at the pace it allows (owner, 20 Oct 2026: "read slower to avoid this too many requests", "detect and adapt to each
site/platform automatically"). Every engine reader of a public site opens its requests here (`open`), or asks for its turn (`turn`) and
reports the answer (`answer`) when it fetches another way (the headless browser).

- 401/403 are refusals (REFUSED), exactly as before: never retried, never worked around.
- 429, and 503 with a Retry-After, mean "slow down", never "refused": the site's gap doubles (at least its Retry-After), the request waits
  and is tried again up to RETRIES times in the run; past MAX_WAIT it raises Busy (an OSError, so a reader's "failed, try later" path takes
  it) and the job waits for the next run. Before 20 Oct 2026 one 429 parked a whole shared job-system host for 7 days.
- A domain that never asked us to slow down is not waited for at all (START_GAP 0): a gap per domain from the start made a search's
  feed crawl 2-4x slower on its big job systems (measured on the sre/music search tapes, 20 Oct 2026, PR #1610).
- A 403 (never a 401, owner 22 Oct 2026) that comes right after a fast burst (BURST_MIN requests within BURST_WINDOW seconds, no gap yet) is read once as "too fast", not
  as a refusal (the 6 Oct 2026 jobs.ch 403 on a burst, lost when START_GAP went to 0): the gap becomes BURST_GAP, the request is tried again,
  and a 403 after that is the refusal it always was (#1640).
- After SPEEDUP_AFTER answers in a row without a slow-down, the gap shrinks by SPEEDUP; under MIN_GAP it is dropped (back to no wait).
- One pace per registrable domain (careers_parse.registrable): every employer on a shared job system shares it, since the limit is on our address.
- What was learned (gap, calm-until, the good answers in a row) is kept in data/host_pace.json, only numbers per domain, so the next run starts at it.
  Its age is counted from the site's last slow-down.
Tests: tests/unit/sources/test_host_pace.py (fake local server, every reader in the class).
"""
import contextlib
import email.utils
import ipaddress
import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

REFUSED = (401, 403)      # a refusal: respected, never retried
SLOW = (429, 503)         # "slow down" (503 only with a Retry-After)
START_GAP = 0.0           # seconds between two requests to a domain that never asked us to slow down: none
MIN_GAP = 0.25            # a learned gap shrunk below this is dropped
MAX_GAP = 120.0
SPEEDUP_AFTER = 10
SPEEDUP = 0.8
BURST_MIN = 3             # this many requests within BURST_WINDOW seconds make a burst
BURST_WINDOW = 2.0
BURST_GAP = 1.0           # the gap a refusal right after a burst sets; a refusal at this gap or slower is final
RETRIES = 3               # tries again in the same run after a slow-down
MAX_WAIT = 10.0           # longer than this and the request waits for the next run (Busy): a search never stalls on one site
KEEP_DAYS = 30            # a learned pace older than this is forgotten

clock = time.time   # tests set a fake clock and sleep, so waits don't depend on the machine
sleep = time.sleep
FILE = None         # tests point it at a temp file; else data/host_pace.json

_lock = threading.Lock()
_state = None       # domain -> {'gap', 'calm', 'ok', 'at'}; 'next' (the next free slot) lives only in this process


@contextlib.contextmanager
def patient(until, floor=0.0):
    """While the block runs, this thread may wait in OUR queue for a site until `until` (a clock() time) instead of MAX_WAIT, its requests at least `floor` seconds
    apart. The site's own waits are as for everyone: one that asks for more than MAX_WAIT is Busy. For the central scout's slow lanes (src/scout_lanes.py)."""
    thread = threading.current_thread()   # kept on the thread itself: it lasts as long as the block, and no module state
    before = getattr(thread, 'pace_queue', None)
    thread.pace_queue = (until, floor)
    try:
        yield
    finally:
        thread.pace_queue = before


class NotAsked(Exception):
    """Raised by a reader that got no answer from its site this search: its own gate said "not now" before the first request (a cloud turn refused, a full
    window, the read cut) and no refusal of the site was in force. aggregators.scan leaves it unmarked, so the next search asks again.
    Why (14 Nov 2026, Always on run_4b38d7e4e614a395 then run_1d768eb072bbfaf0): LinkedIn's read refused by the site's turn returned no jobs and was marked read,
    so the next run rested it 6 h and never asked; a read that got an answer, a 429 included, returns what it read and rests as any other."""


class Busy(OSError):
    """The site asked us to slow down for longer than this run waits: try it in a later run. Not a refusal."""

    def __init__(self, url, until):
        super().__init__(f'{domain(url)} asked us to slow down until {time.strftime("%H:%M", time.localtime(until))}')
        self.url, self.until = url, until


def domain(url):
    from .careers_parse import registrable
    host = urllib.parse.urlsplit(url if '//' in str(url) else f'https://{url}').hostname or ''
    try:
        return str(ipaddress.ip_address(host))   # an address has no domain: itself
    except ValueError:
        return registrable(host)


def _file():
    if FILE:
        return FILE
    from ..paths import DATA
    return DATA / 'host_pace.json'


def _load():
    global _state
    if _state is None:
        try:
            kept = json.loads(_file().read_text())
        except (OSError, ValueError):
            kept = {}
        since = clock() - KEEP_DAYS * 86400
        _state = {key: {'gap': float(line.get('gap') or START_GAP), 'calm': float(line.get('calm') or 0), 'ok': int(line.get('ok') or 0), 'at': float(line.get('at') or 0)}
                  for key, line in (kept.items() if isinstance(kept, dict) else []) if isinstance(line, dict) and float(line.get('at') or 0) >= since}
    return _state


def _save(state):
    learned = {key: {'gap': round(line['gap'], 2), 'calm': round(line['calm']), 'ok': line['ok'], 'at': round(line['at'])} for key, line in state.items()
               if line['gap'] > START_GAP or line['calm'] > clock()}
    try:
        path = _file()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(learned, indent=1, sort_keys=True) + '\n')
    except OSError:
        pass   # the pace is still kept for this run


def _line(state, key):
    return state.setdefault(key, {'gap': START_GAP, 'calm': 0.0, 'ok': 0, 'at': clock()})


def waiting(url):
    """When this site lets us ask again (epoch seconds), or 0 when it never asked us to slow down."""
    with _lock:
        calm = _load().get(domain(url), {}).get('calm', 0)
    return calm if calm > clock() else 0


def turn(url):
    """Wait for this domain's next slot; Busy when the site asked to slow down, or the requests queued for it, for longer than MAX_WAIT."""
    key = domain(url)
    with _lock:
        line = _line(_load(), key)
        now = clock()
        queue = getattr(threading.current_thread(), 'pace_queue', None)
        until, floor = queue or (now + MAX_WAIT, 0.0)
        if line['calm'] - now > MAX_WAIT or (queue and line['gap'] > MAX_WAIT):   # the site needs longer than we wait
            raise Busy(url, max(line['calm'], now + line['gap']))
        at = max(line.get('next', 0), line['calm'], now)
        if at > until:   # the queue of waiting requests counts too, not only the site's calm-until (23 Oct 2026: 6 workers x a 120 s gap = minutes asleep)
            raise Busy(url, at)
        line['next'] = at + max(line['gap'], floor)
        line['recent'] = [t for t in line.get('recent', []) if t > at - BURST_WINDOW] + [at]
    if at > now:
        sleep(at - now)


def retry_after(headers):
    """Seconds from a Retry-After header (a number or an HTTP date); None when absent or unreadable."""
    value = str((headers or {}).get('Retry-After') or '').strip()
    if not value:
        return None
    if value.isdigit():
        return float(value)
    try:
        return max(0.0, email.utils.parsedate_to_datetime(value).timestamp() - clock())
    except (TypeError, ValueError, IndexError):
        return None


def answer(url, status, wait=None, burst=True):
    """What the site answered. A slow-down (429, or 503 with a Retry-After) widens its gap; a run of good answers narrows it.
    True when it was a slow-down. burst=False: a 403 is a refusal even right after a fast burst (a source whose owner said any 403 ends it)."""
    slow = status == 429 or (status == 503 and wait is not None)
    key = domain(url)
    with _lock:
        state = _load()
        line = _line(state, key)
        now = clock()
        if burst and status == 403 and line['gap'] < BURST_GAP and len([t for t in line.get('recent', []) if t > now - BURST_WINDOW]) >= BURST_MIN:
            slow, wait = True, BURST_GAP   # a refusal right after a fast burst: slow down once before it counts
            line['recent'] = []
        if slow:
            line['at'] = now
            line['gap'] = min(MAX_GAP, max(line['gap'] * 2, 1.0, wait or 0))
            line['calm'] = max(line['calm'], now + max(wait or 0, line['gap']))
            line['ok'] = 0
            _save(state)
        elif status < 400:
            line['ok'] += 1
            if line['ok'] >= SPEEDUP_AFTER and line['gap'] > START_GAP:
                gap = line['gap'] * SPEEDUP
                line['gap'], line['ok'] = (gap if gap >= MIN_GAP else START_GAP), 0
            # Why-changed: fix — a gap over MAX_WAIT allows about one request a run, so SPEEDUP_AFTER answers in one run never came and the site stayed slow.
            if line['gap'] > START_GAP or line['ok'] == 0:
                _save(state)
    return slow


def open(request, timeout=15, opener=None, burst=True, on_attempt=None):  # noqa: A001 — the readers' urlopen
    """urllib.request.urlopen at the site's pace: waits its turn, retries a slow-down, raises Busy when the site needs longer.
    burst=False: a 403 right after a fast burst is raised at once, never asked again (answer).
    on_attempt: called right before each real attempt, after the turn-taking wait (a caller that times the site's silence starts its clock there).
    Why (14 Nov 2026, Gitar on #4177): a stall's printed wait must not count this sleep or an earlier slow-down retry."""
    url = request.full_url if isinstance(request, urllib.request.Request) else str(request)
    for attempt in range(RETRIES + 1):
        turn(url)
        if on_attempt:
            on_attempt()
        try:
            response = (opener or urllib.request.urlopen)(request, timeout=timeout)
        except urllib.error.HTTPError as error:
            if not answer(url, error.code, retry_after(error.headers), burst):
                raise
            if attempt == RETRIES:
                raise Busy(url, max(waiting(url), clock())) from error
            continue
        status = getattr(response, 'status', None)
        answer(url, status if isinstance(status, int) else 200)
        return response


def reset():
    """Forget the in-process state (tests)."""
    global _state
    with _lock:
        _state = None

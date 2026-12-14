"""The employer sites' read inside the search's time budget (owner, 26 Oct 2026, of a pilot search that read 1,123 employers for 5 minutes:
"it shouldn't just go brute force and check all the employers, it should be smart" / "Stop at 3 minutes and tell you what's left for the
next run"). The sites come best first (src/source_rank.py order, then the list's own order); a timed search starts no new site READ_SECONDS
after its read began (or at the run's deadline, the earlier), always reading the first READ_FLOOR. The sites it did not reach are kept
(data/employers_left.json) for a scheduled search's extra minutes (read_ahead.py); the next run's order is site_turns.py's: the best, then the sites unread longest. No budget (a CLI
or cloud run, a test without one): every site, as before. Used by src/sources/feed_scan.py. Tests: tests/unit/sources/test_read_budget.py.
Every read of the run ends at its cut, half the budget (owner, 26 Oct 2026: "A find jobs session should take at most 3min"): the titles, places
and scores of what was read get the other half of the same deadline (src/time_budget.py); a read stage past the cut only queues (past_cut).
Tests: tests/unit/sources/test_three_minutes.py, tests/unit/sources/test_read_cut.py.
A lane of its own (src/ai/slots.py in_lane: the job boards, src/sources/boards_first.py Beside) reads to the run's end instead of this cut; every
read in its threads (slots.carry) sees that end as its cut. Tests: tests/unit/sources/test_board_lane_clock.py."""
import json
from concurrent.futures import FIRST_COMPLETED, TimeoutError as Late, wait
from datetime import datetime

from .. import paths, time_budget
from ..press import budget, resume

READ_SECONDS = budget.value('read_budget.READ_SECONDS')    # of the search's 3 minutes (time_budget.part): no new site after this; the AI steps get the time after the cut
READ_FLOOR = budget.value('read_budget.READ_FLOOR')      # sites read whatever the read's clock says, before the cut: the best ones of every search
READ_GRACE = budget.value('read_budget.READ_GRACE')      # a site already open may take this long past the read's time; then it is left for the next run, not waited for
PASS_MIN = budget.value('read_budget.PASS_MIN')    # the last judging pass starts at least this long before the run's end (pass_at)
PASS_MAX = budget.value('read_budget.PASS_MAX')    # and at most this long before it
BETWEEN_S = budget.value('read_budget.BETWEEN_S')        # how often a read's loop looks at what its open reads ended meanwhile (as_done `between`)
LEFT = object()      # result(): the site was still being read at the cut
LEFT_DAYS = 7        # a kept list older than this is dropped (a search moved on)
FILE = 'employers_left.json'


def _file():
    return paths.DATA / FILE


_short = [False]   # the boards read first gave enough jobs: only the best READ_FLOOR employer sites (src/sources/boards_first.py)


def short(on=True):
    """From now, a timed search's employer read keeps only its floor (on), or its whole time again (off)."""
    _short[0] = on


def lane_end():
    """The end of the lane this thread reads in (src/ai/slots.py in_lane), None outside one: the employer sites' read and the slice keep the cut."""
    from ..ai import slots
    return slots.lane()


def run_end():
    """The run's own end for a lane: when no AI call starts any more (time_budget.ended, TAIL before the deadline); None without a budget.
    Why (lanes 4a, owner, 11 Nov 2026, asked via AskUserQuestion: "Run's deadline, own lane (Recommended)"): the job boards started at
    49-59 s on a first press and the read cut stopped them at 67.5 s; they listed jobs in 1 of 49 first runs since the cut came (26 Oct, be074c43)."""
    if time_budget.DEADLINE is None or time_budget.BEGAN is None:
        return None
    return time_budget.end() - time_budget.part(time_budget.TAIL)


def pass_at(*, started=None, published=False):
    """Estimate the pass moment from current paces until the worker publishes `started` once; then return that run-owned cutoff.
    `published` reads only that value (None before the worker begins judging), so gates never freeze an estimate.
    Why (#4416): construction and reader gates precede this search's pace measurements; only the worker commits its actual snapshot boundary.
    Reserve cold map/place/vague or title work plus one scheduler grain; scaled bounds cover full batches before run_end."""
    end = run_end()
    if end is None:
        return None
    clock, cut = time_budget.CLOCK, time_budget.CLOCK.board_pass
    with clock._lock:
        if started is not None and cut[0] is None:
            cut[0] = started
        if published or cut[0] is not None:
            return cut[0]
    paces = {**time_budget.PACE, **time_budget._paces()}
    places = 2 * paces['place_rounds'] + paces['place_vague']
    need = max(places, paces['title_rounds']) + BETWEEN_S
    at = end - min(max(need, time_budget.part(PASS_MIN)), time_budget.part(PASS_MAX))
    # Why (#4416): pace I/O stays outside the lock; a concurrent worker publication takes precedence over this estimate.
    with clock._lock:
        return cut[0] if cut[0] is not None else at


def deadline(now=None):
    """The monotonic time after which no new site starts, or None when the search has no budget. In a lane: the lane's end."""
    if time_budget.DEADLINE is None:
        return None
    if lane_end() is not None:
        return lane_end()
    started = now if now is not None else time_budget.now()
    if _short[0]:
        return started
    return min(started + time_budget.part(READ_SECONDS), max(cut_at() - time_budget.part(READ_GRACE), started))


def cut_at():
    """The monotonic time a timed search stops waiting for any site still being read: employer sites, job boards, the boards its web search
    found, the web search itself (owner's run d4561921e533, 26 Oct 2026: no new site after 2 minutes, but ~22 slow ones already open held the
    read until 5 min 37 s). From the search's start, READ_GRACE past READ_SECONDS; None without a budget. In a lane: the lane's end."""
    if time_budget.DEADLINE is None or time_budget.BEGAN is None:
        return None
    if lane_end() is not None:
        return lane_end()
    cut = time_budget.BEGAN + time_budget.part(READ_SECONDS + READ_GRACE)
    if time_budget.STAGE_END is not None:   # a step with its share of the press (the job boards' step): its reads end with its AI calls
        cut = min(cut, time_budget.STAGE_END - time_budget.part(time_budget.TAIL))
    return cut


def past_cut(now=None):
    """Start no new lane read past pass_at, while cut_at still lets open reads finish to run_end.
    Why (14 Nov 2026, owner: "Yes, stop new reads then (Recommended)"): leave time to judge the jobs already read inside this search."""
    at = pass_at(published=True) if lane_end() is not None else cut_at()
    return at is not None and (now if now is not None else time_budget.now()) >= at


def seconds_left(at):
    """How long to wait for an open site before the cut (None: no cut, wait for it)."""
    return None if at is None else max(0.0, at - time_budget.now())


def result(future, at):
    """The future's result, or LEFT when the cut comes first (its site is not waited for). A failed read raises as future.result() does."""
    try:
        return future.result(timeout=seconds_left(at))
    except Late:
        return LEFT


def as_done(futures, at, feeders=None, between=None):
    """(future, its result) for each of `futures` as it ends, until the cut `at`; then (future, LEFT) for each still open, in the given order.
    Futures that end together come in the given order. A failed read raises out of the loop once every read that ended with it is given (Gitar,
    #3892: none of them lost with it); the reads still open are not taken (the caller's stage guard reports the source). Not waiting for the
    slowest is the point:
    Why (#3892, 12 Nov 2026): taken in the list's order, a slow first board held the boards read before it ended past the titles' time.
    feeders {future: join}: a future that names more reads; when it ends, join(its result) -> their futures, which are waited for with the
    rest. A feeder is never given to the caller, ended or still open (found_boards.read `later`).
    between(): called in this thread about every BETWEEN_S while reads are open, and before each ended read is given (a board's rounds are handed
    as they end: src/sources/board_rounds.py); None waits for the next ended read as before."""
    feeders = feeders or {}
    pending = [*futures, *feeders]
    while pending:
        left = seconds_left(at)
        turn = left if between is None else BETWEEN_S if left is None else min(BETWEEN_S, left)
        ended, _ = wait(pending, timeout=turn, return_when=FIRST_COMPLETED)
        if between is not None:
            between()
        if not ended:
            if between is not None and (left is None or left > turn):
                continue
            break
        batch = [future for future in pending if future in ended]
        for future in batch:
            pending.remove(future)
        failed = [future for future in batch if future.exception() is not None]
        for future in batch:
            if future in feeders and future not in failed:
                pending.extend(feeders[future](future.result()))
            elif future not in failed:
                yield future, future.result()
        if failed:
            raise failed[0].exception()
    for future in pending:
        if future not in feeders:
            yield future, LEFT


def over(at, index, now=None):
    """True when the site at `index` (0-based, in read order) must wait for the next run. On a search tape the answer is the recorded one
    (src/budget_tape.py), so a replay reads the same sites as the recording on any machine."""
    if at is None:
        return False
    if index < READ_FLOOR:   # the floor beats the read's time, never the cut
        return past_cut(now)
    # Why (ps E2a-2, 8 Nov 2026): the boards first now read beside the employer sites, so "they gave enough" (short) may come after the read took
    # its deadline: from then no new site past the floor. Inside the tape's decision, so a replay reads the sites its recording read.
    if now is not None:
        return _short[0] or now >= at
    from .. import budget_tape
    return budget_tape.decide('read_over', [index], lambda: _short[0] or time_budget.now() >= at)


def key_of(source):
    """A site's name in the job cache and the kept files: "<feed kind>:<its slug>"."""
    return f'{source.get("ats", "greenhouse")}:{source.get("slug") or source["board"]}'


def left(now=None):
    """The sites the last timed read did not reach, in the order they wait (what src/sources/read_ahead.py reads); [] when that is over LEFT_DAYS ago."""
    try:
        kept = json.loads(_file().read_text())
        at = datetime.fromisoformat(kept['at'])
    except (OSError, ValueError, KeyError, TypeError):
        return []
    if ((now or time_budget.wall()) - at).days >= LEFT_DAYS:
        return []
    return [site for site in kept.get('sites') or [] if isinstance(site, dict) and (site.get('slug') or site.get('board'))]


def ranked(sources):
    """A timed search's sites in the shared ranking's order (src/source_rank.py order: the proven best first, 1 slot in 5 for one not tried,
    the proven dead left out and said); as given without a budget, without a ranking for this search, or when the ranking cannot be read."""
    if time_budget.DEADLINE is None or not sources:
        return list(sources)
    try:
        from .. import places, source_rank
        search = paths.load_search_config(matching=False)
        ordered, skipped = source_rank.order(sources, search, places.countries(search, places.load(), limit=None))
    except Exception as error:  # noqa: BLE001 — the read goes on in the list's own order
        print(f'Warning: employer ranking not used ({type(error).__name__})', flush=True)
        return list(sources)
    if skipped:
        print(f'Employers: {len(skipped)} left out: other installs read them for this kind of role in your countries and found no local job.', flush=True)
    return ordered


def keep_left(unread, read, total, now=None):
    """Remember the sites not reached, in their order (none: the file goes), and say it in the log. Whose turn comes next is src/sources/site_turns.py's."""
    resume.ran('employer sites')   # this process ran the step: its end-of-run count may say 0 (src/press/resume.py)
    try:
        if unread:
            _file().parent.mkdir(parents=True, exist_ok=True)
            _file().write_text(json.dumps({'at': (now or time_budget.wall()).isoformat(timespec='seconds'), 'keys': [key_of(s) for s in unread],
                                  'sites': [{name: s[name] for name in ('company', 'ats', 'slug', 'board') if s.get(name)} for s in unread]}) + '\n')
        elif _file().exists():
            _file().unlink()
    except OSError:
        pass
    if unread:
        print(f'Employers: read {read} of {total} sites in the time; the next search continues with the other {len(unread)}.', flush=True)
        time_budget.later('employer sites', len(unread), 'sites')

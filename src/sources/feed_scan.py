"""Reading every employer feed of a search (feeds.scan): download in parallel, place and sort the titles with AI once, keep the jobs of your
roles and places, record their seen history. Moved out of feeds.py (500-line rule); every name it uses is read from feeds at call time, so
tests patch feeds.* as before. A timed search reads best first and stops at its time (src/sources/read_budget.py). Tests: tests/unit/sources/test_read_budget.py, tests/unit/sources/test_feed_scan_parallel.py, tests/unit/sources/test_coverage.py, tests/unit/sources/test_non_it_crawl.py."""
import os
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait

from . import ats, feed_facts, feed_places, feeds, late_reads, read_budget, site_turns
from ..ai import slots, title_queue
from .. import read_methods, source_yield, time_budget


def _item(source, job, status):
    return {"company": job.get("employer") or source["company"], "id": str(job["id"]),   # a portal's jobs keep their own employer (visits.py)
            "title": job["title"], "location": job["location"] or "Unspecified", "url": job["url"], "date_posted": job.get("date_posted") or "",
            "description": job.get("description") or "", "work_mode": "Remote (stated)" if job.get("remote") else "",
            "salary_text": job.get("salary") or "", "status": status}


def _sure(index, source, download, db, now, shown):
    """The jobs of one site that need no AI to be kept (role words in the title, one of your places): recorded now and kept in `shown`
    by (site, job id), so the full pass after the AI sort takes them as they are (still "new")."""
    jobs, failure = download
    if failure:
        return []
    board, found = _key(source), []
    with db:
        for job in jobs or []:
            if feeds.sure_title(job["title"]) and feeds.wanted_location(job):
                item = shown[(index, str(job["id"]))] = _item(source, job, feeds.record(db, board, job, now))
                found.append(item)
    return found


def _hander(db, sources, downloads, shown, now, on_sorted):
    """The hand(jobs) a batch of landed titles calls (#2918): its jobs in your places are recorded once, kept in `shown` (the pass after the whole sort takes them as
    they are) and given to on_sorted(items); None when nobody listens."""
    if not on_sorted:
        return None
    owner = {id(job): (index, source) for index, (source, (jobs, failure)) in enumerate(zip(sources, downloads)) if not failure for job in jobs or []}

    def hand(fit_jobs):
        items = []
        with db:
            for job in fit_jobs:
                index, source = owner[id(job)]
                if (index, str(job["id"])) not in shown:
                    board = _key(source)
                    shown[(index, str(job["id"]))] = _item(source, job, feeds.record(db, board, job, now))
                    items.append(shown[(index, str(job["id"]))])
        if items:
            feeds.run_counts.matched(items)
            on_sorted(items)
    return hand


_key = read_budget.key_of


def _plan(sources, db, now):
    """Which of `sources` this search reads, in the thread that owns `db` -> (resting, read minutes ago, to read in read order, rest dates, kept facts)."""
    with db:   # the end-to-end journey's fixture feeds answer the same every run: nothing rests there, nothing is skipped as unchanged
        db.execute(feeds.REST_TABLE)
        rest, facts = ({}, {}) if os.getenv('JOBADABRA_FIXTURE_DIR') else (feeds.resting(db, now), feed_facts.load(db))
        tried = site_turns.load(db, facts)
    rested = [source for source in sources if _key(source) in rest]
    ranked = read_budget.ranked([source for source in sources if _key(source) not in rest])
    timed = time_budget.DEADLINE is not None   # without a budget every site is read, as given
    best = {_key(source) for source in ranked[:site_turns.BEST]} if timed else set()

    def judged_lately(source):   # judged for this search minutes ago; one of the best is read again sooner
        key = _key(source)
        return feed_facts.fresh(facts.get(key), now, site_turns.BEST_FRESH_HOURS if key in best else feed_facts.FRESH_HOURS)
    same = [source for source in sources if _key(source) not in rest and judged_lately(source)]
    due = [source for source in (site_turns.order(ranked, _key, tried) if timed else ranked) if not judged_lately(source)]
    return rested, same, due, rest, facts   # the best first, then by turns (src/sources/site_turns.py)


def _kept_answer(key, facts, state):
    """(jobs, failure) of a site read after the last search (late_reads), its "changed since?" tag put on `state` as a read would; None: ask the site."""
    kept = late_reads.take('employer', key)
    if isinstance(kept, list):   # still open at the last search's cut
        return kept, None
    if not isinstance(kept, dict):
        return None
    if kept.get('same'):   # unchanged since a list judged for this search; after a Strategy change there is no such list, so the site is read
        return (None, ats.Unchanged('unchanged when read ahead')) if feed_facts.ask(facts.get(key)) else None
    if not isinstance(kept.get('jobs'), list):
        return None
    state.etag, state.pages = kept.get('tag'), 1
    return kept['jobs'], None


def read_site(source, facts, fetcher, notes):
    """Read one employer site, in any thread -> (jobs, failure); notes[its key] = (its "changed since?" state, seconds, True when the answer was read after the last search's cut)."""
    key, started = _key(source), time_budget.now()
    with read_methods.reading(key, 'plain_page' if source.get('ats') == 'careers' else 'feed_api') as counted:   # a careers page is read as a page
        with ats.conditional(feed_facts.ask(facts.get(key))) as state:   # a 304 comes back as ats.Unchanged
            late = _kept_answer(key, facts, state)   # read after the last search: its answer, not a second read
            got = late if late is not None else feeds._fetched(fetcher, source)
        counted.failed = got[1] is not None   # a failed read is not a source read
        counted.jobs = 0 if counted.failed else read_methods.in_places(got[0])
    seconds = round(time_budget.now() - started, 1)
    source_yield.timed('employer feed', source['company'], seconds)
    notes[key] = (state, seconds, late is not None)
    return got


class EarlySites:
    """The employer sites the first-jobs slice does not read, downloaded from second 0 beside it; the full read (scan, early=) takes each answer instead of
    reading the site, so its titles are asked while the search still has time. Only downloads here: the job store stays with the thread that owns it.
    Why (sa, 11 Nov 2026, 32 Search check logs): the full read started when the slice ended, 96-121 s into the press and past the read cut (90 s), and read
    "0 of 130 sites" for every person with more than the slice's 15 employers (0 of 228, 0 of 147, 0 of 56)."""

    def __init__(self, sources, db, skip=(), fetcher=None):
        _, _, due, _, facts = _plan(sources, db, feed_facts._now().isoformat(timespec="seconds"))
        skipped, stop, fetcher = {_key(source) for source in skip}, read_budget.deadline(), fetcher or feeds.fetch

        def read(n, source):   # None: its turn came after the read's time, so it is the next search's (read_budget.keep_left)
            return None if read_budget.over(stop, n) else read_site(source, facts, fetcher, self.notes)
        self.notes = {}
        self.pool = ThreadPoolExecutor(max_workers=feeds.FETCH_WORKERS)
        # n is the site's place in the FULL read order, the slice's sites counted: the floor (read_budget.READ_FLOOR) protects the same sites as in scan (review of #3832)
        self.reads = {_key(source): self.pool.submit(slots.carry(read), n, source) for n, source in enumerate(due) if _key(source) not in skipped}

    def close(self):
        """No site starts any more; one being read ends by itself."""
        self.pool.shutdown(wait=False, cancel_futures=True)


def _judge_read_ahead(pending, take, db, sources, downloads, shown, now, on_sorted, on_read):
    """Take the sites read ahead that have ended and sort their titles now, before the scan waits for the ones still open; the pass after the scan's own sort
    finds these titles decided. on_read() also runs as each batch lands: the boards' lane is shown meanwhile.
    Why (sa, 11 Nov 2026, local p10 search): 149 of 154 sites were in at 45 s and the scan waited for the other 5 to the read's end (68 s) before it asked
    about any title: 23 s of the press with nothing judged."""
    for done in [future for future in pending if future.done()]:
        take(done)
    landed = [got if got is not None else ([], None) for got in downloads]
    jobs = [job for found, failure in landed if not failure for job in found or []]
    if not jobs:
        return
    hand = _hander(db, sources, landed, shown, now, on_sorted)

    def handed(fit_jobs):
        if hand:
            hand(fit_jobs)
        if on_read:
            on_read()
    with title_queue.handing_to(handed):
        feed_places.triage_with_places(jobs)


def scan(sources, db, fetcher=None, details=None, on_jobs=None, on_sorted=None, on_read=None, early=None):  # noqa: C901 (Why (6 Nov 2026): far over the limit before this change; the hand-over only moved to _hander, no new branch; splitting scan is its own change)
    """Fetch every source, keep SRE-type titles in preferred locations, record seen history. report['funnel'] counts what the
    crawl saw and what the role keywords caught (src/coverage.py), so a search that is too narrow can be said out loud.
    on_jobs(jobs): called with each site's sure jobs as soon as that site is read (owner, 18 Oct 2026: jobs shown as quickly as possible;
    the driver's 133 of 134 sites were read by 61 s and the last held every job until 156 s). A job the AI later places outside your
    places leaves the list at the search's end (store.close_elsewhere).
    on_sorted(jobs): called, in this thread, with the jobs of each batch of titles the AI sorts as it lands (#2918): recorded as the sure ones are, kept in `shown`,
    so the pass after the whole sort takes them as they are.
    on_read(): called, in this thread, after each site is read, jobs or not: what another reader beside it handed meanwhile is shown then
    (src/sources/boards_first.py Beside).
    early: an EarlySites already reading some of these sites: its answers are taken, a site it has is never read twice."""
    fetcher = fetcher or feeds.fetch
    now = feed_facts._now().isoformat(timespec="seconds")
    fixtures = os.getenv('JOBADABRA_FIXTURE_DIR')
    rested, same, sources, rest, facts = _plan(sources, db, now)
    total = len(sources)
    if rested:   # said every run, so a short list is never a mystery
        print(f'Employers resting: {len(rested)} gave no match for your roles in your places {feeds.REST_AFTER} checks in a row; checked again after '
              f'{min(rest[_key(source)] for source in rested)[:10]}.')
    from ..progress import Ticker
    ticker, read = Ticker('Reading employer job sites', len(sources)), [0, 0]   # [sites read, jobs listed]
    took, asked, taken, notes = {}, {}, [], {}   # seconds per site read (source_yield.timed); each read's "changed since?" state; sites read after the last cut (late_reads); read_site's notes
    downloads, shown = [None] * len(sources), {}
    stop, cut, cut_off = read_budget.deadline(), read_budget.cut_at(), False   # no new site past its read's time, no wait past the cut
    pool = ThreadPoolExecutor(max_workers=feeds.FETCH_WORKERS)   # a few hundred feeds must fit in the job's time; not waited for at the cut
    ahead = early.reads if early is not None else {}
    pending = {ahead[_key(source)]: index for index, source in enumerate(sources) if _key(source) in ahead}   # begun at second 0: taken as they end
    begun, at = set(pending.values()), [0]
    try:
        def take(done):   # one site that has ended: the counting and the database work stay in this thread, one site at a time
            index = pending.pop(done)
            downloads[index] = done.result()
            if downloads[index] is not None:   # None: read ahead, and its turn came after the read's time
                note = notes.get(_key(sources[index])) or (early.notes.get(_key(sources[index])) if early is not None else None) or (None, None, False)
                asked[_key(sources[index])], took[_key(sources[index])], late = note
                if late:
                    taken.append(_key(sources[index]))
                read[0] += 1
                read[1] += len(downloads[index][0] or [])
                ticker.tick(read[0], f' · {read[1]:,} jobs listed')
                feeds.run_counts.looked(downloads[index][0] or [])   # this search's own number, each job once (src/run_counts.py)
                if on_jobs and (found := _sure(index, sources[index], downloads[index], db, now, shown)):
                    feeds.run_counts.matched(found)   # counted as each site is read; the full pass after the AI sort adds the rest, never takes one back
                    on_jobs(found)
            if on_read:
                on_read()

        def submit():   # the next site, in read order, unless its time is up: sites are started as others end, never all at once
            while at[0] in begun:
                at[0] += 1
            if at[0] < len(sources) and not read_budget.over(stop, len(begun)):
                pending[pool.submit(slots.carry(read_site), sources[at[0]], facts, fetcher, notes)] = at[0]
                begun.add(at[0])
        for _ in range(feeds.FETCH_WORKERS * 2):
            submit()
        if early is not None:
            _judge_read_ahead(pending, take, db, sources, downloads, shown, now, on_sorted, on_read)
        while pending:
            finished, _ = wait(pending, timeout=read_budget.seconds_left(cut), return_when=FIRST_COMPLETED)
            if not finished:   # the cut: the sites still open are left for the next run (src/sources/read_budget.py cut_at)
                cut_off = True
                for open_read, index in pending.items():   # not killed: what they read when they end is the next search's (late_reads)
                    late_reads.when_done(open_read, 'employer', _key(sources[index]), lambda got: got[0] if got and got[1] is None and got[0] is not None else None)
                break
            for done in finished:
                take(done)
                submit()
    finally:
        pool.shutdown(wait=not cut_off, cancel_futures=True)
    if taken:
        print(f"Employers: {len(taken)} site(s) read after the last search taken from it, not read again", flush=True)
    site_turns.mark(db, [_key(sources[index]) for index in range(len(sources)) if downloads[index] is not None or index in pending.values()], now)   # a site open at the cut had its turn
    kept = [index for index in range(len(sources)) if downloads[index] is not None]
    read_budget.keep_left([source for index, source in enumerate(sources) if downloads[index] is None], len(kept), total)
    sources, downloads = [sources[index] for index in kept], [downloads[index] for index in kept]
    where = {old: new for new, old in enumerate(kept)}   # the jobs shown early follow their site to its place in the read list
    shown = {(where[index], job): item for (index, job), item in shown.items() if index in where}
    report = {"generated_at": now, "sources": [], "jobs": [], "rested": len(rested), "unchanged": [source['company'] for source in same]}
    tally = feeds.coverage.Tally()
    hand = _hander(db, sources, downloads, shown, now, on_sorted)
    with title_queue.handing_to(hand):   # where the new locations are (Claude, once each) beside the titles the words miss (Claude sorts the new ones, once): src/sources/feed_places.py
        feed_places.triage_with_places([job for jobs, failure in downloads if not failure for job in jobs or []])
    textless = 0   # Why (14 Dec 2026, run 49170847465): fetched one at a time with no look at the clock, they held the scan past the app's stop and the jobs just sorted were never listed
    for index, (source, (jobs, failure)) in enumerate(zip(sources, downloads)):
        board = f'{source.get("ats", "greenhouse")}:{source.get("slug") or source["board"]}'
        try:
            if isinstance(failure, ats.Unchanged):   # the site's list is the one judged last time: nothing new, no miss
                with db:
                    feed_facts.still_same(db, board, now)
                report["unchanged"].append(source["company"])
                continue
            if failure:
                raise failure
            matched = []
            tally.feed()
            with db:
                for job in jobs:
                    in_place, hit = feeds.wanted_location(job), feeds.wanted_title(job["title"])
                    tally.add(job["title"], in_place, hit, excluded=feeds.excluded_title(job["title"]), location=job["location"],
                              dropped_by=feeds.dropped_by(job["title"]))
                    if hit and in_place:   # one shown early is taken as it is: recorded once, still "new"
                        matched.append(shown.get((index, str(job["id"]))) or _item(source, job, feeds.record(db, board, job, now)))
            # A board whose list has no description: fetch it for the jobs kept (a handful), so they can be scored.
            detail = (details if details is not None else feeds.ats.DETAILS).get(source.get("ats", "greenhouse"))
            for item in matched if detail else []:
                if not item["description"]:
                    if time_budget.over('score'):   # no score can start any more, so a text has no use in this run: describe.backfill fetches it in a later one
                        textless += 1
                        continue
                    try:
                        item["description"] = detail(source.get("slug") or source["board"], item["id"]) or ""
                    except Exception as error:  # one posting failing must not drop the others
                        print(f'Warning: {source["company"]} {item["id"]}: description not fetched: {type(error).__name__}')
            with db:
                feeds._after_check(db, board, bool(matched), now)
                if not fixtures:
                    feed_facts.keep(db, board, now, all(feed_facts.settled(job) for job in jobs), feed_facts.tag_of(asked.get(board)), jobs)
            feeds.run_counts.matched(matched)
            report["jobs"].extend(matched)
            report["sources"].append({"company": source["company"], "ok": True,
                                      "total": len(jobs), "matches": len(matched), "seconds": took.get(board)})
        except Exception as error:
            report["sources"].append({"company": source["company"], "ok": False, "ats": source.get("ats", "greenhouse"), "slug": source.get("slug") or source.get("board"),
                                      "error": f"{type(error).__name__}: {error}"})
    time_budget.later('descriptions', textless, 'job page' if textless == 1 else 'job pages')
    report["jobs"].sort(key=lambda j: ({"new": 0, "changed": 1, "seen": 2}[j["status"]], j["company"], j["title"]))
    report["funnel"] = tally.summary()
    # How much of the employer list still brings jobs (the "Your employers" meter, owner 7 Oct 2026): feeds read, and those with a match this run.
    read = [s for s in report["sources"] if s.get("ok")]
    report["funnel"]["employers"] = {"read": len(read), "matched": sum(1 for s in read if s.get("matches")), "unchanged": len(report["unchanged"])}
    if report["unchanged"]:   # said every run, so fewer employers read is never a mystery
        print(f'Employers unchanged since your last search: {len(report["unchanged"])} not read again ({len(same)} read under '
              f'{feed_facts.FRESH_HOURS} h ago, {len(report["unchanged"]) - len(same)} said their list is the same); their jobs stay listed.')
    return report

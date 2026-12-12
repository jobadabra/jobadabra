"""Which of the employer finder's lists, and whether its AI checks, worked in this process: a fixed word and one bit each, shared with the pool (src/contribute.py) for the
owner's source alert (jobadabra-web shared/source-alert.js FINDER_LISTS).

Why (12 Dec 2026, owner): the finder runs quietly inside Find jobs, so its warnings are shown to nobody; they go into the alert for a source that stopped working.
Invariants: only the finder's own process notes anything (begin); one good read makes the word "worked"; a read that ended because the finder's own time was up says nothing, and neither does an AI ended by the person's
own limit or key: only a failure that is not this run's counts. No address, country or error text is kept here.

Guarded by tests/unit/sources/test_finder_reads.py.
"""
import time

LISTS = {'hacker news': 'hn', 'whiteboards': 'whiteboards'}   # src/scout_candidates.py default_sources names -> the site's words; Wikidata's are noted where its service is asked
WIKIDATA, AI = 'wikidata', 'ai'
_run = {'on': False, 'end': None}   # on: this process is the finder; end: time.monotonic() at which its time is up, None: no limit
_worked = {}   # {word: True when any read of it worked, False when every one failed}


def begin(budget=0):
    """This process is the employer finder, with `budget` seconds (0: no limit). Until this is called nothing is noted: a search's own AI calls are not the finder's."""
    _worked.clear()
    _run.update(on=True, end=time.monotonic() + budget if budget else None)


def note(word, worked):
    """One read of a list (None: a list the site does not watch, nothing kept)."""
    if word is None or not _run['on'] or (not worked and _time_up()):
        return
    if worked:
        _worked[word] = True
    else:
        _worked.setdefault(word, False)


def _time_up():
    """True when the finder's own time ended the read (src/scout_core.py _reads_end; a timeout cut to the time left ends a moment before or after it)."""
    from . import scout_core
    return any(end is not None and end - time.monotonic() < 1 for end in (_run['end'], scout_core._reads_end[0]))


def shared():
    """[{list, failed}] for the pool, [] when nothing was read: a cached list is no read."""
    return [{'list': word, 'failed': not worked} for word, worked in sorted(_worked.items())]


def reset():
    """Back to a process that is not the finder (tests)."""
    _worked.clear()
    _run.update(on=False, end=None)

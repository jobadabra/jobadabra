"""Says in the run's log how many seconds into a search each stage was reached, and the computer's load at its start and end.

Why (owner's run of 22 Dec 2026, A196): employer sites read 0 of 2,527 and 28 s before them had no name; the load tells a slow computer from a slow stage.
Seconds count from the search's own start on the one clock (the Find jobs press), so a slow process start shows too."""
import os

from .. import time_budget


def load():
    """The last minute's load against the cores, or 'not measured' where the system gives none (Windows)."""
    try:
        return f'{os.getloadavg()[0]:.1f} on {os.cpu_count()} cores'
    except (AttributeError, OSError):
        return 'not measured'


def mark(stage, with_load=False):
    """One log line for `stage`; nothing where no search's clock runs (the stop handler is shared with other jobs)."""
    if time_budget.BEGAN is None:
        return
    said = f' (load {load()})' if with_load else ''
    print(f'Timing: +{time_budget.now() - time_budget.BEGAN:.0f} s {stage}{said}', flush=True)

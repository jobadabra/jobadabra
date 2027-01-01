"""Which of the scout's new-employer checks take long, and in which step: one log line each, step names and job systems only.

Why (31 Dec 2026): a run got through 46 of 500 checks in its 8 minutes, almost all in the first two, and its log could not say what the workers were waiting for.
Measure only: no limit, order or worker count changes here. No employer and no address in a line. Tests: tests/unit/engine/test_scout_slow_checks.py."""
import contextlib
import threading
import time
from collections import Counter

SLOW_S = 60
clock = time.monotonic   # tests set a fake clock

_local = threading.local()   # the check this worker is on
_lock = threading.Lock()
_open = {}   # id(check) -> check, until it ends or the run reports it as still running


def reset():
    """Forget the checks of an earlier run in this process."""
    with _lock:
        _open.clear()


@contextlib.contextmanager
def check():
    """One employer's check: its line when it ends after more than SLOW_S."""
    state = {'began': clock(), 'spent': Counter(), 'step': None}
    _local.state = state
    with _lock:
        _open[id(state)] = state
    try:
        yield
    finally:
        _local.state = None
        with _lock:
            unreported = _open.pop(id(state), None) is not None
        took = clock() - state['began']
        if unreported and took > SLOW_S:
            print(f'Scout: a new-employer check took {took:.0f} s: {_steps(state, took)}', flush=True)


def step(name, fn):
    """`fn` timed as one step of the check under way; `name` is the step's name, or made from the call's first argument. None stays None."""
    if fn is None:
        return None

    def timed(*args, **kwargs):
        state = getattr(_local, 'state', None)
        if state is None:
            return fn(*args, **kwargs)
        label, began = name(args[0]) if callable(name) else name, clock()
        state['step'] = (label, began)
        try:
            return fn(*args, **kwargs)
        finally:
            state['spent'][label] += clock() - began
            state['step'] = None
    return timed


def report_open():
    """At the run's end: the checks still running after SLOW_S, with the step each is in. A check the run stopped waiting for is the one that matters most."""
    with _lock:
        states = list(_open.values())
        _open.clear()
    for state in states:
        took = clock() - state['began']
        if took > SLOW_S:
            under_way = state['step']
            now_in = f'in {under_way[0]} for {clock() - under_way[1]:.0f} s' if under_way else 'between steps'
            print(f"Scout: a new-employer check is still running after {took:.0f} s, {now_in}; before: {_steps(state, under_way[1] - state['began'] if under_way else took)}",
                  flush=True)


def _steps(state, took):
    spent = dict(state['spent'])
    rest = took - sum(spent.values())
    if rest >= 1:
        spent['outside these steps'] = rest
    return ', '.join(f'{label} {seconds:.0f} s' for label, seconds in sorted(spent.items(), key=lambda item: -item[1]) if seconds >= 1) or 'no step took a second'

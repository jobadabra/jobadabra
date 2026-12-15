"""Where a cloud search spends its CPU: a thread looks at every other thread 20 times a second and counts the engine function each one is in, then says the
busiest once a minute. Only function names are counted, never data. On only where JOBADABRA_CPU_SAMPLES is set (src/hosted_run.py sets it).
Why (15 Dec 2026, run_8115f038): the cloud machine's half core was at its limit from 2 to 8 minutes in, and no log line said which code used it. Tests: tests/unit/engine/test_cpu_samples.py."""
import collections
import os
import sys
import threading
import time

EVERY = 0.05   # seconds between looks
SAY = 60       # seconds between log lines
TOP = 8        # functions named per line
# A thread whose innermost frame is one of these waits (network, a lock, a sleep), it does not use the CPU.
WAITING = frozenset({'recv', 'recv_into', 'read', 'readinto', 'readline', 'wait', 'select', 'poll', 'acquire', 'sleep', 'accept', 'connect',
                     '_wait_for_tstate_lock', 'do_handshake', 'getaddrinfo', 'create_connection', 'join', 'result', 'get', 'communicate'})
SRC = os.path.dirname(os.path.abspath(__file__))


def place(frame, root=SRC):
    """'feeds.py:wanted_location', the innermost frame of the engine's own code, with the library call it is in (' > re.search') when it is outside the engine; None when the thread waits."""
    leaf = frame
    if leaf.f_code.co_name in WAITING:
        return None
    while frame is not None and not frame.f_code.co_filename.startswith(root):
        frame = frame.f_back
    if frame is None:
        return None
    own = f'{os.path.relpath(frame.f_code.co_filename, root)}:{frame.f_code.co_name}'
    return own if leaf is frame else f'{own} > {os.path.basename(leaf.f_code.co_filename).removesuffix(".py")}.{leaf.f_code.co_name}'


class Sampler:
    def __init__(self, out=print, every=EVERY, say=SAY, root=SRC):
        self.out, self.every, self.say, self.root = out, every, say, root
        self.counts, self.looks, self.stop = collections.Counter(), 0, threading.Event()
        self.began = self.since = time.monotonic()
        self.cpu = time.process_time()

    def look(self):
        me = threading.get_ident()
        self.looks += 1
        for ident, frame in sys._current_frames().items():
            if ident != me and (where := place(frame, self.root)):
                self.counts[where] += 1

    def line(self):
        """One line: the minute's CPU seconds and the busiest functions as shares of the looks, then the counts start again."""
        now, cpu = time.monotonic(), time.process_time()
        top = ' · '.join(f'{round(100 * n / max(1, self.looks))}% {where}' for where, n in self.counts.most_common(TOP))
        self.out(f'CPU samples {int(self.since - self.began)}-{int(now - self.began)} s: {cpu - self.cpu:.1f} CPU s · {top or "nothing busy"}')
        self.counts, self.looks, self.since, self.cpu = collections.Counter(), 0, now, cpu

    def run(self):
        while not self.stop.wait(self.every):
            self.look()
            if time.monotonic() - self.since >= self.say:
                self.line()

    def start(self):
        threading.Thread(target=self.run, daemon=True, name='cpu-samples').start()
        return self

    def end(self):
        self.stop.set()
        if self.looks:
            self.line()


def start_if_asked(env=os.environ):
    """A started Sampler when JOBADABRA_CPU_SAMPLES is set, else None; it says its last line when the process ends."""
    if not env.get('JOBADABRA_CPU_SAMPLES'):
        return None
    import atexit
    sampler = Sampler(out=lambda text: print(text, flush=True)).start()
    atexit.register(sampler.end)
    return sampler

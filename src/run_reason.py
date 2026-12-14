"""Why a cloud search failed, in one masked line: runs the engine with its output passed on as it comes (the container's log keeps all of it) and
finds the line that ended it. src/hosted_run.py posts it with the run's result; the site keeps it on the run (hosted_runs.error) and the owner's alert says it.
Why (14 Dec 2026, run_e7866acb): a person's search died on "database is locked" and all we were told was "failed". Tests: tests/unit/engine/test_run_reason.py."""
import re
import subprocess
import sys
import threading
from collections import deque

TAIL = 200   # last lines kept to look for the crash: a traceback and the lines printed after it
LIMIT = 200   # characters of the reason, as the site keeps it (jobadabra-web shared/hosted.js reasonOf)


def masked(text):
    """`text` as one line without run tokens, keys, e-mails, home folders, web addresses and quoted words (an error can quote a job's title)."""
    from .crash_reporting import scrub
    text = re.sub(r'HR1\.[\w.-]+', '<secret>', str(text))
    text = re.sub(r'https?://\S+', '<address>', scrub(text, limit=2000))
    text = re.sub(r'"[^"]*"|\'[^\']*\'|“[^”]*”', '<text>', text)
    return ' '.join(text.split())[:LIMIT]


def reason_of(lines, code):
    """The exception line of the run's last traceback (the rule of desktop/lib/run-failure.js errorLineOf), masked; a run without one gives its exit code.
    Never another line with a failure word, as the app does: those can name a job, and this one leaves the container."""
    from .notion.cron_runs import CRASH_LINE
    lines = [str(line).rstrip() for line in lines]
    starts = [at for at, line in enumerate(lines) if line.startswith('Traceback ')]
    crash = next((line for line in lines[starts[-1] + 1:] if CRASH_LINE.match(line)), '') if starts else ''
    return masked(crash) if crash else f'exit {code}, no error line'


def watched(command, env, timeout):
    """Runs the engine, passing its output on line by line. -> (exit code, why it failed or ''). Past `timeout` seconds it is killed and the reason says so."""
    tail = deque(maxlen=TAIL)
    engine = subprocess.Popen(command, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf-8', errors='replace')

    def pass_on():
        with engine.stdout:
            for line in engine.stdout:
                tail.append(line)
                sys.stdout.write(line)
                sys.stdout.flush()
    reader = threading.Thread(target=pass_on, daemon=True)
    reader.start()
    late = False
    try:
        code = engine.wait(timeout)
    except subprocess.TimeoutExpired:
        late = True
        engine.kill()
        code = engine.wait()
    reader.join(5)   # not for ever: a browser the engine left behind can hold the pipe open
    if late:
        return code, f'stopped after {timeout / 60:.0f} min, its time limit'
    return code, '' if code == 0 else reason_of(list(tail), code)

"""The free trial in a GitHub (Always on) run: the same answer as the app, asked of the website (GET /api/trial/status, site/src/trial.js).

The run identifies as the app's install (JOBADABRA_TRIAL_KEY = JPF1.<install>.<token>, set by the app as a repo secret) and sends how many applications it
holds (Applied or later) and the app's first-run day (JOBADABRA_FIRST_RUN). Over the trial and not Pro, a run starts no new work (searches, scoring, kits);
tracking (mail, status, apply marks) goes on. An unreachable site never pauses anything. Guarded by tests/unit/ai/test_trial.py.
"""
import json
import os
import urllib.parse
import urllib.request

from .sources.ats import USER_AGENT
from . import notification_cards as cards
from .stores.rules import EMPLOYER_STAGES

APPLIED_OR_LATER = {'Applied', *EMPLOYER_STAGES}
# The kind of each run that starts new work -> what a skipped one did not do. Words: the owner's, 23 Dec 2026 (keys trial.skip.* in src/notification_catalogs).
SKIPS = {'scheduled': 'search', 'run': 'search', 'today': 'search', 'kits': 'kit', 'prepare': 'kit', 'rescore': 'score', 'score': 'score', 'scout': 'employers'}
NEW_WORK_MODES = tuple(SKIPS)
NOT_RUN = 'Not run'   # the run row's Status (desktop/lib/run-rows.js reads it)
SITE = 'https://www.jobadabra.top'


def applied_count(stages):
    """How many applications a {url: stage} map holds, as the app counts them (Applied or later)."""
    return sum(1 for stage in stages.values() if stage in APPLIED_OR_LATER)


def status(applied, urlopen=urllib.request.urlopen, env=None, claim=False):
    """The website's answer {ended, pro, ...}, or None when this run has no install key or the site did not answer (never pauses on a failure)."""
    env = os.environ if env is None else env
    key = env.get('JOBADABRA_TRIAL_KEY', '').strip()
    if not key:
        return None
    query = {'applied': applied, 'first': env.get('JOBADABRA_FIRST_RUN', '')}
    if claim:
        query['claim'] = 1   # asks to send the pause line: the website says yes once a day per install
    headers = {'x-api-key': key, 'User-Agent': USER_AGENT}   # Why (5 Nov 2026, hr 6/6 try 5): Cloudflare answers urllib's own agent with 403 1010 before our Worker sees the call
    if env.get('JOBADABRA_LICENSE_KEY'):
        headers['x-jp-license'] = env['JOBADABRA_LICENSE_KEY']
    base = env.get('JOBADABRA_SITE_URL', SITE).rstrip('/')
    try:
        request = urllib.request.Request(f'{base}/api/trial/status?{urllib.parse.urlencode(query)}', headers=headers)
        with urlopen(request, timeout=15) as response:
            body = json.load(response)
    except Exception:  # noqa: BLE001 - a site outage must not stop a person's search
        return None
    return body if isinstance(body, dict) and body.get('ok') else None


def paused(mode, stages, claim=False, **kwargs):
    """The answer when this run must start no new work (mode starts new work, the trial is over, not Pro), else None."""
    if mode not in NEW_WORK_MODES:
        return None
    answer = status(applied_count(stages), claim=claim, **kwargs)
    return answer if answer and answer.get('ended') else None


def job_name(job, stores):
    """"Role at Company" of a job named by its address or 8-hex code, from the store's own records; 'this job' when none says."""
    from .daily_helpers import _url_key, notion
    wanted = _url_key(job) if job and '/' in job else None
    try:
        for row in [*stores.applications.list(), *stores.matches.list()]:
            url = row.get('url') or ''
            if url and row.get('title') and ((wanted and _url_key(url) == wanted) or notion.job_code(url) == job):
                return f"{row['title']} at {row['company']}" if row.get('company') else row['title']
    except Exception:  # noqa: BLE001 - the name is a courtesy; the skip is told either way
        pass
    return 'this job'


def skip_words(mode, job=None, stores=None):
    """What this skipped run did not do, and where: a notification message (English on the log, the person's language on Telegram)."""
    kind = SKIPS[mode]
    values = {'place': cards.words('trial.place.github' if os.getenv('GITHUB_ACTIONS') else 'trial.place.computer')}
    if kind == 'kit':
        values['job'] = 'your top matches' if mode == 'kits' else job_name(job, stores)
    return cards.words(f'trial.skip.{kind}', values)


def stopped_code():
    """A skipped run's exit code: stopped on purpose, never 0 (the app reads 0 as done). On the person's GitHub a non-zero job is mailed to them as failed, so 0 there: the row says "Not run"."""
    from .ai.kit import JOB_STOPPED
    return 0 if os.getenv('GITHUB_ACTIONS') else JOB_STOPPED


def pause_run(args, stores, mode=None):
    """True when this run must stop here: the trial is over and the person is not Pro. Says so on the run's log, its history row ("Not run") and, with --send, on Telegram."""
    mode = mode or args.mode
    if mode not in NEW_WORK_MODES or not os.environ.get('JOBADABRA_TRIAL_KEY'):
        return False
    from . import run_log, telegram
    from .daily_helpers import url_stages
    answer = paused(mode, url_stages(stores), claim=bool(args.send))
    if not answer:
        return False
    words = skip_words(mode, getattr(args, 'job', None), stores)
    print(f'⚠️ {words}', flush=True)
    if (args.send or args.log_run) and not getattr(args, 'propose', False):
        run_log.not_run(stores, mode, str(words))
    if args.send and answer.get('notify'):   # once a day per install, decided by the website
        telegram.deliver(str(words), *telegram.credentials(), **cards.delivery(words))
    return True

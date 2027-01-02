"""Hosted Always on, the container's side: `python -m src hosted --site URL --token HR1...` (or `--serve` in the container) pulls the person's state from our Worker, runs one SQLite-store search with AI through our route, and posts the new matches back.
Spec private spec jobadabra-lab:docs/specs/2026-10-16-hosted-always-on.md §1-2. The run token is the only credential: it asks the Worker for the state (GET /api/hosted/state), is the AI key
(x-api-key on /api/ai), and posts the one result (POST /api/hosted/result). No Notion, Telegram or user key is ever here. Gmail is read only through the site's relay, with
the run token, while the person's "Read your Gmail" switch is on (src/ai/mail_cloud.py; owner, 15 Dec 2026: "Gmail through Truto only"): no Google or Truto credential
is ever here either. Guard: tests/unit/engine/test_hosted_run.py.
"""
import contextlib
import io
import json
import os
import shutil
import signal
import sqlite3
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

from . import hosted_database, hosted_kit, hosted_inputs, hosted_state, jobs_file, run_reason
from .build_stamp import build_of
from .sources.ats import USER_AGENT

SEARCH_ARGS = ['--mode', 'scheduled', '--enrich-max', '100', '--score-max', '60', '--auto-kit-max', '0', '--budget', '600']
MAX_MATCHES = 200
DEFAULT_CONFIG = Path(__file__).resolve().parents[1] / 'config'


# Why (5 Nov 2026, hr 6/6 try 4 and 6): the instance's image digest was the new one, yet the 500 had the old body. The Worker logs this on every run and, since try 6, compares it with the stamp the deploy built (src/build_stamp.py).
BUILD = build_of(Path(__file__).resolve().parent)   # src/build_stamp.py: the deploy prints the same stamp


def _call(url, token, method='GET', data=None):
    request = urllib.request.Request(url, data=data, method=method, headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json', 'User-Agent': USER_AGENT})   # Why (5 Nov 2026, hr 6/6 try 5): Cloudflare answers urllib's own agent with 403 1010 before our Worker sees the call
    with urllib.request.urlopen(request, timeout=120) as reply:
        return reply.read()


def pull_state(site, token, folder):
    """The person's state (a tar of config/, data/) from the Worker into `folder`; an empty folder when there is none yet. -> True when state arrived."""
    try:
        blob = _call(f'{site}/api/hosted/state', token)
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return False
        raise
    jobs_file.drop_old_logs(folder / 'data')   # a log an earlier run left here would be replayed onto the files this state brings
    with tarfile.open(fileobj=io.BytesIO(blob), mode='r:gz') as tar:
        tar.extractall(folder, filter='data')   # 'data': no absolute paths, no links out of the folder
    return True


def pull_config(site, token, folder, moved=None):
    """What the app pushed ({search, profile, cv, boards}) into config/search.json, profile.md, cv.md and the store's added boards. A moved account gives those
    keys from its rows (`moved`, hosted_inputs.given) and the upload is not read. -> True when there are search settings."""
    try:
        given = moved or json.loads(_call(f'{site}/api/hosted/config', token))
    except urllib.error.HTTPError as error:
        if error.code == 404:
            return False
        raise
    shutil.copytree(DEFAULT_CONFIG, folder / 'config', dirs_exist_ok=True)   # the engine's own files (preferences, schemas) under what the app pushed: a run never starts on a bare folder
    (folder / 'config' / 'search.json').write_text(json.dumps(given.get('search') or {}))
    (folder / 'config' / 'profile.md').write_text(given.get('profile') or '')
    (folder / 'config' / 'cv.md').write_text(given.get('cv') or '')
    _boards(folder, given.get('boards'))
    hosted_kit.take(folder, given.get('prepare'))
    return bool(given.get('search'))


def _boards(folder, sent):
    """The job boards the person added on their computer, into this run's store (src/sources/added_boards.py take); none sent: theirs are removed."""
    from .sources import added_boards
    from .stores import sqlite
    (folder / 'data').mkdir(parents=True, exist_ok=True)   # a first run has no state yet
    store = sqlite.open_store({'JOBADABRA_DATA_DIR': str(folder / 'data'), 'JOBADABRA_CONFIG_DIR': str(folder / 'config')})
    try:
        added_boards.take(sent, store.employers)
    finally:
        store.matches.db.close()


def push_state(site, token, folder):
    """Our copy of the state back to the Worker (which encrypts it at rest in R2): data/ (the stores), without the crawl's reports.
    The config is the app's to change (PUT /api/hosted/config), never ours."""
    _call(f'{site}/api/hosted/state', token, 'PUT', hosted_state.pack(folder))


def environment(folder, site, token, base=None, started=None):
    """The engine's environment for a hosted run: the SQLite store in `folder`, AI through the site with the run token, nothing else.
    `started` (epoch seconds, default now): the run's start, the clock every engine step's budget counts from (src/time_budget.py SEARCH_AT)."""
    env = dict(base if base is not None else os.environ)
    for name in [key for key in env if key.startswith(('NOTION_', 'TELEGRAM_', 'ANTHROPIC_', 'OPENAI_', 'JOBADABRA_TRIAL', 'JOBADABRA_AI', 'JOBADABRA_ANSWERS', 'JOBADABRA_ABOUT', 'JOBADABRA_LETTER'))]:
        del env[name]   # a hosted run holds no other credential, whatever the image or the host sets
    env.update({'JOBADABRA_STORE': 'sqlite', 'JOBADABRA_DISABLE': 'notion', 'JOBADABRA_CONFIG_DIR': str(folder / 'config'),
                'JOBADABRA_DATA_DIR': str(folder / 'data'), 'JOBADABRA_PROFILE_FILE': str(folder / 'config' / 'profile.md'),
                'JOBADABRA_AI_BASE_URL': f'{site}/api/ai', 'ANTHROPIC_API_KEY': token, 'JOBADABRA_TRIGGER': 'hosted',
                'JOBADABRA_EURES': '1'})   # Why (ap 4/6, 11 Nov 2026, owner: "We should replicate the entire functionality/settings on the Always on"; 10 Nov: "In the beta/stable releases it should be on"): the cloud run is the product, like the installed app (desktop/lib/eures-on.js); only source and CI stay off
    env['JOBADABRA_CPU_SAMPLES'] = '1'   # which engine code uses the cloud machine's CPU, once a minute (src/cpu_samples.py)
    # Why (5 Nov 2026, the first production test, run_8d5151c3): without the press's time the budget started after 372 s of setup and ended
    # past the 14-minute kill; the app gives every step its press's time the same way (desktop/lib/search-steps.js).
    # Why (owner, 13 Nov 2026, asked via AskUserQuestion: "Both ways", "By hand, right after merge (Recommended)"): the Always on LinkedIn trial; every GET asks the site first
    # (src/sources/linkedin_turn.py), which gives turns to the owner's install only, with its caps, so another account's run reads nothing from LinkedIn.
    env.update({'JOBADABRA_LINKEDIN_GUEST': '1', 'JOBADABRA_LINKEDIN_TURN': site, 'JOBADABRA_RUN_TOKEN': token})
    env['JOBADABRA_SEARCH_AT'] = str(started if started is not None else time.time())
    return env


# Why (owner, 14 Nov 2026, asked via AskUserQuestion: "Yes, both PRs (Recommended)"): a cloud-found job opened on the Mac with "This job has no saved description" and every
# fact "Not stated": only url, title, company, fit and reason travelled. The match's facts (its store columns' own words) and the posting the run read now go with it;
# the site keeps these named fields only, each capped (jobadabra-web shared/hosted.js POSTING_MAX).
FACTS = ('location', 'work_mode', 'posted', 'salary', 'contract', 'seniority', 'languages', 'apply_route')
POSTING = ('description', 'source', 'source_kind')


def fit_of(match):
    """A match's score, or None when it has none (not scored yet): never 0 in its place.
    Why (#4375, owner's screenshot): `fit or 0` posted every unscored match as fit 0, and the "new matches" mail and the app's job page drew it as a 0 score."""
    fit = match.get('fit')
    return None if fit is None or fit == '' else fit


def new_matches(before, after, postings=None):
    """The matches the run added (by url), best fit first and unscored ones after, as the result post carries them (fit None when not scored), each with its
    facts and, from `postings` (read_postings), its posting."""
    known = {m.get('url') for m in before}
    fresh = [m for m in after if m.get('url') not in known and m.get('url')]
    fresh.sort(key=lambda m: -(fit_of(m) if fit_of(m) is not None else -1))
    text = lambda v: ', '.join(map(str, v)) if isinstance(v, list) else str(v or '')   # languages is a list in the store, a string on the wire
    return [{'job': m['url'], 'title': m.get('title') or '', 'company': m.get('company') or '', 'url': m['url'], 'fit': fit_of(m),
             'line': (m.get('reason') or '')[:300],
             **{k: text(m.get(k)) for k in FACTS if m.get(k)}, **{k: v for k, v in ((postings or {}).get(m['url']) or {}).items() if k in POSTING and v}}
            for m in fresh[:MAX_MATCHES] if m.get('title')]


def postings(urls):
    """{url: {description, source, source_kind}} from this install's jobs file, for the urls it holds (run with the engine's environment)."""
    from . import store
    from .paths import jobs_db
    found = {}
    with store.connect(jobs_db()) as db:
        for url in urls:
            row = db.execute("""SELECT jobs.description, sources.name source, sources.kind source_kind FROM jobs LEFT JOIN sources ON sources.id=jobs.source_id
                                WHERE jobs.canonical_key IN (?, ?) OR jobs.url=?""", store.job_keys(url)).fetchone()
            if row:
                found[url] = {k: row[k] or '' for k in POSTING}
    return found


def read_postings(env, urls):
    """postings(urls) as the engine would read them with `env` (the run's own folder)."""
    code = 'import json, sys; from src import hosted_run; print(json.dumps(hosted_run.postings(json.load(sys.stdin))))'
    out = subprocess.run([sys.executable, '-c', code], env=env, input=json.dumps(list(urls)), capture_output=True, text=True, check=True)
    return json.loads(out.stdout.strip().splitlines()[-1])


def read_matches(env):
    """The store's matches (a list of records) as the engine would read them with `env`."""
    code = 'import json; from src import store_access; s = store_access.open_run(); print(json.dumps(s.matches.list(), default=str))'
    out = subprocess.run([sys.executable, '-c', code], env=env, capture_output=True, text=True, check=True)
    return json.loads(out.stdout.strip().splitlines()[-1])


def postings_or_none(env, urls):
    """read_postings, or {} when it fails: the postings are extras, so a failed read still posts the run's jobs (as before #4248) and says why."""
    try:
        return read_postings(env, urls)
    except (subprocess.SubprocessError, OSError, ValueError) as error:
        print(f'hosted run: postings not read, jobs sent without them: {type(error).__name__}: {error}', file=sys.stderr)
        return {}


WATCH_S = 13 * 60   # from the run's start: the runner Worker gives up at 14 min, and what a stopped search saved is still handed over


def run(site, token, folder, search=None):
    """One hosted run in `folder`. -> the result body that was posted. `search` is the engine process (a test swaps it)."""
    site, started = site.rstrip('/'), time.time()
    rows = hosted_database.Run(site, token, folder) if hosted_database.on() else None   # SEARCH_STORE=database: rows, not the state file (off)
    try:
        moved = None
        if rows and rows.moved():
            moved = hosted_inputs.given(rows.records)
        else:
            # Not moved, or its move is still filling: no row is touched, memory included (the agreed /api/store/run rule). Only a moved account's
            # search writes memory rows, so there are none to leave behind.
            rows = None
        if not (rows and rows.pull()):
            # No memory rows yet: the runs' own saved state (never a Mac upload) is read, and this run's save turns it into rows. None on a first run.
            pull_state(site, token, folder)
        if rows:
            rows.pull_records()   # before the config: what the person sent now wins over the account's older board rows
        configured = pull_config(site, token, folder, moved)
    except Exception as error:   # the run ends here: without this post it stayed "running" until its token expired, and nobody knew why
        with contextlib.suppress(OSError):   # a site that cannot be reached cannot be told either
            _call(f'{site}/api/hosted/result', token, 'POST', json.dumps({'status': 'failed', 'matches': [], 'error': run_reason.masked(f'{type(error).__name__}: {error}')}).encode())
        raise
    env = environment(folder, site, token, started=started)
    kit_env, kit_args = hosted_kit.of(folder)
    env.update(kit_env)
    status, matches, reason = 'failed', [], '' if configured else 'no search settings were pushed for this person'
    late = False   # stopped at its time limit
    profile = folder / 'config' / 'profile.md'
    from .ai.score import unfilled   # here: the start check answers without loading the AI steps
    # Why (31 Dec 2026): a Profile left with only headings was searched for in full, then scoring paused and no job got a score. The scorer's own rule decides now: nothing can be scored, so no crawl is paid for.
    if configured and profile.exists() and unfilled(profile.read_text()):
        configured, reason = False, 'no profile was sent for this person, so no job could be scored'
    if configured:
        try:
            before = read_matches(env)
            report = ['--insight'] if rows and rows.reports else []
            done, reason = (search(env), '') if search else run_reason.watched([sys.executable, '-m', 'src', 'daily', *SEARCH_ARGS, *report, *kit_args], env, max(60, WATCH_S - (time.time() - started)))
            late = run_reason.late(reason)
            if done == 0 or late:   # Why (23 Dec 2026, A228): a search stopped at its limit handed over none of the jobs it had saved
                after = read_matches(env)
                matches = new_matches(before, after, postings_or_none(env, [m.get('url') for m in after if m.get('url') not in {b.get('url') for b in before}]))
                status = 'failed' if late or (reason and not matches) else 'ok'   # jobs added and none scored is told as a failure; the state is kept, so the next search scores them
                try:   # its own: a refused save must not replace what the search said (1 Jan 2027, a 413 hid "stopped at its time limit")
                    rows.push() if rows else push_state(site, token, folder)
                except (OSError, ValueError, sqlite3.Error) as error:
                    unsaved = run_reason.masked(f'state not saved: {type(error).__name__}: {error}')
                    print(f'hosted run: {unsaved}', file=sys.stderr)
                    status, reason = 'failed', '; '.join(filter(None, [reason, unsaved]))   # the site shows a reason only for a failed run; its jobs still go
        except (subprocess.SubprocessError, OSError, ValueError, sqlite3.Error) as error:
            print(f'hosted run failed: {type(error).__name__}: {error}', file=sys.stderr)
            # a store read that crashed in its own process says why in its output, not in the error about that process
            reason = run_reason.reason_of(error.stderr.splitlines(), error.returncode) if getattr(error, 'stderr', None) else run_reason.masked(f'{type(error).__name__}: {error}')
    if configured and not late:   # a stopped run hands over at once: the pass may take MAIL_S, and the next run reads the mail
        read_mail(env, site)
    body = {'status': status, 'matches': matches, **({'error': reason} if status == 'failed' and reason else {})}
    _call(f'{site}/api/hosted/result', token, 'POST', json.dumps(body).encode())
    return body


MAIL_S = 5 * 60   # the Gmail pass's own cap, after the search (it reads at most a few dozen emails)


def read_mail(env, site, runner=subprocess.run):
    """The Gmail pass (src/ai/mail_cloud.py cloud), in its own process with the run's environment; it decides by itself whether the switch is on. Its decisions go to the
    site from that process; a failure is said in one line and never changes the search's result. -> True when it ended well.
    Its output is never kept here: the process prints counts and codes only, never a mail's text."""
    try:
        done = runner([sys.executable, '-m', 'src.ai.mail_cloud', 'cloud', '--site', site], env=env, capture_output=True, text=True, timeout=MAIL_S)
    except (subprocess.SubprocessError, OSError) as error:
        print(f'hosted run: the Gmail pass did not end ({type(error).__name__})', file=sys.stderr)
        return False
    if done.returncode:
        print(f'hosted run: the Gmail pass failed (exit {done.returncode})', file=sys.stderr)
    return done.returncode == 0


def serve(port=8080):
    """The container's mode (`--serve`): the Worker starts the container and POSTs /run {site, token}; the reply comes when the run is done, so the Worker's
    Queue consumer can wait for it (Cloudflare Containers are driven by requests, as tools/hosted-probe). One run at a time; GET / answers ok plus the build hash and start time for the start check."""
    import http.server
    lock = threading.Lock()
    started = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())   # an instance that survived a deploy shows an old time here

    class Handler(http.server.BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def reply(self, code, body):
            data = json.dumps(body).encode()
            self.send_response(code); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(data)

        def do_GET(self):
            self.reply(200, {'ok': True, 'build': BUILD, 'started': started, 'busy': lock.locked()})   # busy: the runner never restarts it mid-run

        def do_POST(self):
            try:
                given = json.loads(self.rfile.read(int(self.headers.get('Content-Length') or 0)) or b'{}')
            except ValueError:
                return self.reply(400, {'ok': False})
            token, site = str(given.get('token', '')), str(given.get('site', ''))
            if self.path != '/run' or not token.startswith('HR1.') or not (site.startswith('https://') or site.startswith('http://127.0.0.1:')):   # loopback http only for the e2e (tools/hosted-e2e)
                return self.reply(400, {'ok': False})
            if not lock.acquire(blocking=False):
                return self.reply(409, {'ok': False, 'error': 'a run is in progress'})
            try:
                with tempfile.TemporaryDirectory(prefix='jp-hosted-') as folder:
                    body = run(site, token, Path(folder))
                self.reply(200, {'ok': True, 'status': body['status'], 'matches': len(body['matches'])})
            except Exception as error:   # the Worker sees a failed run; the run token expires by itself
                reason = f'{type(error).__name__}: {error}'.replace(token, '[run token]')[:300]   # the run token is the only credential: never in an answer
                print(f'hosted run crashed: {reason}', file=sys.stderr)
                self.reply(500, {'ok': False, 'error': reason, 'build': BUILD})   # Why (5 Nov 2026, hr 6/6 try 3 and 4): the Worker saw only "500"; the reason was in a stderr nobody reads. `build` names the code that crashed (try 4: the new image answered with the old body)
            finally:
                lock.release()

    server = http.server.ThreadingHTTPServer(('0.0.0.0', port), Handler)
    # Why (5 Nov 2026, review and Gitar on #3222): a rollout's stop mid-run cut a search whose AI was already paid (a run is at most 14 min), and
    # waiting on the run lock missed a call accepted but still reading its body. Non-daemon handlers: server_close() joins every accepted call.
    server.daemon_threads = False
    # Why (5 Nov 2026, hr 6/6 try 6): as PID 1 in the container a default SIGTERM is never delivered, so Cloudflare's stop (sleepAfter, a new
    # rollout) was ignored ten times and old code kept answering after a deploy. shutdown() from the serving thread would deadlock: a thread does it.
    signal.signal(signal.SIGTERM, lambda *_: threading.Thread(target=server.shutdown, daemon=True).start())
    server.serve_forever()
    server.server_close()   # no new calls; each accepted call (a run included) answers the Worker before the process ends


def facts_of(match):
    """The store columns of an inbox match (FACTS), in the store's own shapes: languages back to a list."""
    found = {k: match[k] for k in FACTS if match.get(k)}
    if 'languages' in found:
        found['languages'] = [part.strip() for part in str(found['languages']).split(',') if part.strip()]
    return found


def keep_posting(url, match):
    """The posting of an inbox match into this Mac's jobs file (the drawer's Description tab and facts read it: src/desktop_jobs.py posting), through the one writer.
    Invariants: a row the Mac already holds for this url keeps what it stored (only its empty description, posted date and route are filled); a job the store
    calls the same as another site's posting is not written onto that posting (store.same_job keeps the first copy)."""
    from . import store
    from .paths import jobs_db
    from .stores.matches_sync import route_key
    route = route_key(match.get('apply_route'))
    with store.connect(jobs_db()) as db:
        row = db.execute('SELECT id FROM jobs WHERE canonical_key IN (?, ?) OR url=?', store.job_keys(url)).fetchone()
        if row:
            for column, value in (('description', match.get('description')), ('posted_at', match.get('posted')), ('apply_route', route)):
                if value:
                    db.execute(f"UPDATE jobs SET {column}=? WHERE id=? AND COALESCE({column}, '') = ''", (value, row['id']))
            return
        item = {'url': url, 'title': match['title'], 'company': match.get('company') or '',
                **{key: match[wire] for key, wire in (('location', 'location'), ('work_mode', 'work_mode'), ('description', 'description'), ('date_posted', 'posted')) if match.get(wire)}}
        job, _ = store.upsert_job(db, item, match.get('source') or 'Always on', '', match.get('source_kind') or 'job board')
        if route and (db.execute('SELECT url FROM jobs WHERE id=?', (job,)).fetchone() or {'url': ''})['url'] == url:
            db.execute('UPDATE jobs SET apply_route=? WHERE id=?', (route, job))


def merge(path):
    """The app's side (`--merge inbox.json`): matches that arrived while the Mac was off go into this Mac's own store as Open rows, unless the search already has the job.
    -> how many were added. The Mac's store stays the primary copy; the hosted copy is a cache (spec §2)."""
    from . import store_access
    stores = store_access.open_run()
    added, lines = 0, []
    for match in json.loads(Path(path).read_text()):
        url = match.get('url') or ''
        if not url or not match.get('title') or stores.matches.get(url):
            continue
        stores.matches.upsert({'url': url, 'title': match['title'], 'company': match.get('company') or '', 'fit': fit_of(match),
                               'reason': match.get('line') or '', 'status': 'Open', **facts_of(match)})
        # Why (Gitar on #4248): the app moves its inbox position past the whole batch once merge ends well (desktop/lib/hosted-search.js pullInbox), so a
        # job skipped here is lost and a crash blocks every later job: the match is always saved, and a posting that could not be written is said, not fatal.
        try:
            keep_posting(url, match)
        except (sqlite3.Error, OSError) as error:
            print(f'hosted merge: {url}: posting not saved: {type(error).__name__}: {error}', file=sys.stderr)
        added += 1
        clean = lambda text: str(text or '').replace('|', '/').replace('\n', ' ').strip()   # the log line's own separator
        fit = fit_of(match)   # the run card reads a line with no fit as unscored (desktop/renderer/new-jobs-card.js)
        lines.append(f"New job: {clean(match['title'])} | {clean(match.get('company'))} | {url}" + ('' if fit is None else f' | {int(fit)}'))
    if added:
        # The run card in Recent activity (spec §4b): what arrived while this Mac was off, one row of this Mac's own run history. Written directly: the AI ran on our
        # servers, so none of the run log's own words (cost, warnings) apply here.
        from datetime import datetime, timezone
        now = datetime.now(timezone.utc)
        stores.cron_runs.put({'kind': 'scheduled', 'where': 'cloud', 'status': 'OK', 'started_at': now.isoformat(timespec='seconds'), 'finished_at': now.isoformat(timespec='seconds'),
                              'progress': [], 'trigger': 'Always on', 'mode': 'scheduled', 'title': f"{now.astimezone().strftime('%Y-%m-%d %H:%M')} · Always on",
                              'summary': f"{added} new {'job' if added == 1 else 'jobs'} while you were away", 'report': '', 'result': '',
                              'log': '\n'.join(['Ran on our servers: no technical log is kept.', *lines]), 'stats': {'new_jobs': added}})   # the New job lines are the run card's items (renderer/new-jobs-card.js)
    return added


def main():
    args = sys.argv[1:]
    if '--merge' in args:
        print(f"hosted merge: {merge(args[args.index('--merge') + 1])} new matches added")
        return 0
    if '--serve' in args:
        serve()
        return 0
    site = args[args.index('--site') + 1] if '--site' in args else os.environ.get('HOSTED_SITE', 'https://www.jobadabra.top')
    token = args[args.index('--token') + 1] if '--token' in args else os.environ.get('HOSTED_RUN_TOKEN', '')
    if not token.startswith('HR1.'):
        print('hosted: a run token (HR1...) is needed: --token or HOSTED_RUN_TOKEN', file=sys.stderr)
        return 2
    with tempfile.TemporaryDirectory(prefix='jp-hosted-') as folder:
        body = run(site, token, Path(folder))
    print(f"hosted run {body['status']}: {len(body['matches'])} new matches")
    return 0 if body['status'] == 'ok' else 1


if __name__ == '__main__':
    sys.exit(main())

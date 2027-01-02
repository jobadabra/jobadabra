"""Matches on an employer's own page, where there is no board list to ask: the job's page answering 404 or 410 on two days closes the match.

Why (31 Dec 2026, a user, ref 41297806fac0650d): their example was a job on the employer's own careers site whose page answered 410. Only those two
answers count: a redirect, a refusal, a sign-in page, a timeout or any other error says nothing. What was asked is kept in the jobs database (table gone_pages): that file is what
Always on carries from one run to the next."""
import urllib.error
import urllib.request
from datetime import date, timedelta
from urllib.parse import urlsplit

from . import paths, store
from .sources import ats, describe
from .stores import base

PAGES = 10        # pages asked in one run, one request at a time
AGAIN_DAYS = 3    # a page that answered is left alone this long


class _Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None   # a redirect stays an answer of its own: where it leads is another page


def answers_gone(url, opener=None):
    """One plain read of the job's page: True when it says 404 or 410, False when it is served, 'refused' on a 401/403 or a bot check (kept as a refusal), None when nothing can be told."""
    try:
        words = describe.main_text(describe._get(url, opener or urllib.request.build_opener(_Stay).open))
        if len(words) < 3000 and describe.CHALLENGE.search(words[:3000]):   # a check served as a 200 is the site saying no
            raise describe.Refused('a bot check')
    except urllib.error.HTTPError as error:
        return True if error.code in (404, 410) else None
    except describe.Refused as error:
        describe.keep_refusal(url, error)
        return 'refused'
    except Exception:  # noqa: BLE001 — a timeout, a slow-down or an outage: nothing is closed on it
        return None
    return False


def _askable(url):
    """An employer's own web page: not a job board's (src/ledger_store.py asks the board), not a sign-in site's, not one that refused this week."""
    return url.startswith(('https://', 'http://')) and not ats.detect(url) and not describe.walled(url) and not describe.refused_lately(url)


def _due(rows, state, today):
    """The addresses to ask now, PAGES at most: those that answered gone on an earlier day, then the never asked (best fit first), then the longest left alone."""
    def rank(row):
        seen = state.get(row['url'])
        if not seen:
            return (1, -float(row.get('fit') or 0))
        if seen.get('gone'):
            return (0, 0) if seen['gone'] < today.isoformat() else None
        return (2, seen['asked']) if (today - date.fromisoformat(seen['asked'])).days >= AGAIN_DAYS else None
    ranked = [(rank(row), row) for row in rows]
    return [row for _, row in sorted((pair for pair in ranked if pair[0] is not None), key=lambda pair: pair[0])][:PAGES]


def _kept(db):
    """What earlier runs asked: {url: {'asked': day, 'gone': day or None}}."""
    db.execute('CREATE TABLE IF NOT EXISTS gone_pages (url TEXT PRIMARY KEY, asked TEXT NOT NULL, gone TEXT)')
    return {url: {'asked': asked, 'gone': gone} for url, asked, gone in db.execute('SELECT url, asked, gone FROM gone_pages')}


def _keep(db, state):
    db.execute('DELETE FROM gone_pages')
    db.executemany('INSERT INTO gone_pages (url, asked, gone) VALUES (?, ?, ?)', [(url, seen['asked'], seen['gone']) for url, seen in state.items()])
    db.commit()


def _refusing(db, today):
    """Sites that refused one of these reads lately. Kept here too: data/refused_hosts.json does not last from one Always on run to the next."""
    db.execute('CREATE TABLE IF NOT EXISTS gone_refusals (host TEXT PRIMARY KEY, day TEXT NOT NULL)')
    since = (today - timedelta(days=describe.REFUSED_DAYS)).isoformat()
    return {host for (host,) in db.execute('SELECT host FROM gone_refusals WHERE day > ?', (since,))}


def close(stores, dry_run=False, today=None, ask=answers_gone, busy=()):
    """Open matches nobody saved or applied to, on their own pages: status Closed once the page answered gone on two different days. Returns how many.
    A site that gives no clear answer is not asked again in this run."""
    today = today or date.today()
    stages = stores.applications.stages()
    rows = [{**row, 'url': url} for row in stores.matches.list('Open')
            if (url := (row.get('url') or '').strip()) and not stages.get(base.url_key(url)) and base.url_key(url) not in busy]
    if dry_run or not rows:
        return 0
    db = store.connect(paths.jobs_db())
    try:
        here = {row['url'] for row in rows}
        state = {url: seen for url, seen in _kept(db).items() if url in here}
        closed, silent = 0, _refusing(db, today)
        for row in _due([row for row in rows if _askable(row['url']) and urlsplit(row['url']).hostname not in silent], state, today):
            url, host = row['url'], urlsplit(row['url']).hostname
            if host in silent:
                continue
            gone, before = ask(url), state.get(url, {}).get('gone')
            if gone == 'refused':
                db.execute('INSERT OR REPLACE INTO gone_refusals (host, day) VALUES (?, ?)', (host, today.isoformat()))
                gone = None
            if gone is None:
                silent.add(host)
            if gone and before:
                print(f'Posting page gone twice, match closed: {url} · {row.get("title") or url}')
                stores.matches.set_status(url, 'Closed')
                state.pop(url, None)
                closed += 1
            else:
                state[url] = {'asked': today.isoformat(), 'gone': today.isoformat() if gone else (before if gone is None else None)}
        _keep(db, state)
        return closed
    finally:
        db.close()

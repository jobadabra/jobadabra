"""Matches on an employer's own page, where there is no board list to ask: the job's page answering 404 or 410 on two days closes the match.

Why (31 Dec 2026, a user, ref 41297806fac0650d): their example was a job on the employer's own careers site whose page answered 410. Only those two
answers count: a redirect, a refusal, a sign-in page, a timeout or any other error says nothing. What was asked is kept in data/gone_pages.json."""
import json
import urllib.error
import urllib.request
from datetime import date

from .paths import DATA
from .sources import ats, describe
from .stores import base

PAGES = 10        # pages asked in one run, one request at a time
AGAIN_DAYS = 3    # a page that answered is left alone this long


class _Stay(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None   # a redirect stays an answer of its own: where it leads is another page


def answers_gone(url, opener=None):
    """One plain read of the job's page: True when it says 404 or 410, False when it is served, None when nothing can be told. A 401/403 is kept as a refusal."""
    try:
        describe._get(url, opener or urllib.request.build_opener(_Stay).open)
    except urllib.error.HTTPError as error:
        return True if error.code in (404, 410) else None
    except describe.Refused as error:
        describe.keep_refusal(url, error)
        return None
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


def close(stores, dry_run=False, today=None, ask=answers_gone):
    """Open matches nobody saved or applied to, on their own pages: status Closed once the page answered gone on two different days. Returns how many."""
    today, path = today or date.today(), DATA / 'gone_pages.json'
    try:
        state = json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        state = {}
    stages = stores.applications.stages()
    rows = [{**row, 'url': url} for row in stores.matches.list('Open')
            if (url := (row.get('url') or '').strip()) and not stages.get(base.url_key(url))]
    state = {url: seen for url, seen in state.items() if url in {row['url'] for row in rows}}
    closed = 0
    for row in _due([row for row in rows if _askable(row['url'])], state, today):
        url = row['url']
        if dry_run:
            continue
        gone, before = ask(url), state.get(url, {}).get('gone')
        if gone and before:
            print(f'Posting page gone twice, match closed: {url} · {row.get("title") or url}')
            stores.matches.set_status(url, 'Closed')
            state.pop(url, None)
            closed += 1
        else:
            state[url] = {'asked': today.isoformat(), 'gone': today.isoformat() if gone else (before if gone is None else None)}
    if not dry_run:
        DATA.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(state), encoding='utf-8')
    return closed

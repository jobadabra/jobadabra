"""The run's store, light to import (the desktop commands and the scheduled search both use it): the active store opened once,
the Notion tracker only while that store is Notion, and the two reads every caller needs from it (application stages, the Profile).
Guarded by tests/unit/sources/test_daily_store.py and tests/unit/stores/test_desktop_store.py.
"""
import json
import os
from datetime import datetime, timezone
from .paths import CONFIG, ROOT, local_profile, write_whole
from .stores import open_stores


def run_stores(tracker):
    """The run's one store: the tracker's Notion when the engine holds one (JOBADABRA_STORE may still choose another), else the
    store the environment picks. And the Notion tracker for the steps only Notion has yet, None on any other store, so a person on
    this Mac's store never gets a second copy of their data in Notion."""
    stores = open_stores(tracker=tracker) if tracker else open_stores()
    return stores, (tracker if stores.name == 'notion' else None)


def url_stages(stores):
    """Job URL (as stored) -> Stage of every application, None for a row with no stage (as Tracker.url_stages read Notion: one query
    of the Applications database there too)."""
    return {record['url'].strip(): record['stage'] or None for record in stores.applications.list() if record.get('url')}


def run_stages(stores):
    """url_stages for a search run, after giving each match marked Applied its application row (src/stores/rules.py
    applied_matches), so the run's hidden set and every Applied count read the same applications. A failed write leaves the
    stages as read: the next run tries again."""
    from .stores import rules
    stages = url_stages(stores)
    try:
        return rules.applied_matches(stores, stages)
    except Exception as error:  # noqa: BLE001 — the search goes on; the match stays as it was
        print(f'Warning: matches marked Applied not added to your applications: {type(error).__name__}: {error}', flush=True)
        return stages


def profile_copy_path():
    """The Profile's last-good text, beside the search settings cache in the user's config folder."""
    return CONFIG / 'profile-copy.json'


def _profile_copy():
    try:
        copy = json.loads(profile_copy_path().read_text(encoding='utf-8'))
        text = copy.get('text')
        return (text if isinstance(text, str) else ''), (copy.get('saved_at') or '')[:10]
    except (OSError, ValueError, AttributeError):
        return '', ''


def _save_profile_copy(text):
    """Keep the last successful Notion Profile read with the search settings cache, never in the public example config."""
    # Why (1 Oct 2026, owner): the checkout's config directory holds public examples; applicant text must stay in the user's own config folder.
    if CONFIG == ROOT / 'config' and not os.getenv('JOBADABRA_ALLOW_REPO_CONFIG'):
        return
    CONFIG.mkdir(parents=True, exist_ok=True)
    write_whole(profile_copy_path(), json.dumps({'text': text, 'saved_at': datetime.now(timezone.utc).isoformat(timespec='seconds')}))


def profile_source(stores, run=None):
    """What reads the Profile for scoring, or None when there is none: this Mac's profile.md, else the store's Profile as the AI reads
    it (texts.plain: on Notion the page text the engine always scored against, so no job is scored again). Notion text also has a
    last-good copy in the same config cache as search settings, used only when that Notion read cannot connect."""
    local = local_profile()
    if local:
        return lambda: local
    try:
        text = stores.texts.plain('profile') or ''
    except Exception as error:
        from . import notion_outage
        # Why (owner's PR #27 brief, 2 Dec 2026): this Profile read was the uncaught failure that stopped every scheduled search before scoring.
        if stores.name != 'notion' or not notion_outage.is_unreachable(error):
            raise
        text, saved = _profile_copy()
        if text.strip():
            message = f'Profile from the last copy ({saved or "unknown date"}): {notion_outage.said(error)}'
        else:
            code = f' (HTTP {error.code})' if hasattr(error, 'code') else ''
            message = f'Profile could not be read from Notion{code}; scoring skipped because no last copy is available'
        print(f'Warning: {message}', flush=True)
        if run is not None:
            run.setdefault('warnings', []).append(message)
        return (lambda: text) if text.strip() else None
    if text.strip() and stores.name == 'notion':
        try:
            _save_profile_copy(text)
        except OSError as error:
            message = f'Profile copy not saved ({type(error).__name__})'
            print(f'Warning: {message}', flush=True)
            if run is not None:
                run.setdefault('warnings', []).append(message)
    return (lambda: text) if text.strip() else None


_ENGINE = []   # the Notion clients open_run made (one per command)


def open_run():
    """The run's one store, opened once from the environment (src/daily.py): Notion through the client the engine has always made
    (Tracker.from_env: its Job Tracker, its pacing; None when Notion is switched off) when there is one, else what open_stores picks."""
    from .notion import client as notion
    tracker = notion.Tracker.from_env()
    if tracker is not None:
        _ENGINE.append(tracker)   # notion_of hands out this client only: the one the engine had before the store
    return run_stores(tracker)[0]


def notion_of(stores):
    """The engine's Notion client behind the run's store (open_run), for a step whose own lane hasn't moved it onto the store yet;
    None on any other store, and when Tracker.from_env gave none (no token, JOBADABRA_DISABLE=notion): exactly when the engine had
    a tracker before. Every use carries a bridge marker naming its lane, and goes when that lane lands."""
    tracker = getattr(getattr(stores, 'applications', None), 'tracker', None) if stores is not None and stores.name == 'notion' else None
    return tracker if any(tracker is mine for mine in _ENGINE) else None


def notion_ready(stores):
    """Whether the run's store is Notion and the engine could read it: Tracker.from_env gave its client (a token, Notion not switched
    off), as the modes' "requires NOTION_TOKEN" has always asked."""
    return notion_of(stores) is not None

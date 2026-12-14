"""The last check on the site facts an install shares (src/contribute.py): the same shape the pool takes (jobadabra-web api/pool.js contribute), so nothing is sent that it would refuse.

Why (14 Dec 2026, Sentry APP-5H): facts come from five places and only some were checked here, so the pool refused one and the run printed a "Warning:" line. The person's own search
then read "finished with warnings" for something that cost them nothing. Pure. Tests: tests/unit/engine/test_site_facts_gate.py."""
import re
import urllib.parse

HOST = re.compile(r'[a-z0-9.-]+\.[a-z]{2,}')
URL = re.compile(r'https://[^\s#]{4,200}')
OTHER_BRACES = re.compile(r'\{(?!role\}|place\})')
NEEDS_BODY = {'layout': 'recipe', 'browser_read': 'read', 'route': 'route', 'board_host': 'board'}
KINDS = ('jobpage', 'browser', 'dead', 'layout', 'board', 'browser_read', 'route', 'board_host')


def _board_ok(fact, host):
    url = fact.get('url') or ''
    if not URL.fullmatch(url) or '{role}' not in url or OTHER_BRACES.search(url) or not (fact.get('board') or {}).get('countries'):
        return False
    try:
        found = urllib.parse.urlsplit(re.sub(r'\{(?:role|place)\}', 'x', url)).hostname or ''
    except ValueError:
        return False
    return found.removeprefix('www.') == host


def takes(fact):
    """Whether the pool takes this fact."""
    host, kind = fact.get('host'), fact.get('kind')
    if not isinstance(host, str) or not HOST.fullmatch(host) or len(host) > 100 or host.startswith('e2e') or kind not in KINDS:
        return False
    if kind == 'jobpage':
        return bool(URL.fullmatch(fact.get('url') or ''))
    if kind == 'board':
        return _board_ok(fact, host)
    if kind == 'board_host':   # a board the person added: its name and countries, never an address (src/sources/added_boards.py)
        return not fact.get('url') and bool((fact.get('board') or {}).get('countries'))
    return kind not in NEEDS_BODY or bool(fact.get(NEEDS_BODY[kind]))


def shareable(facts):
    """The facts the pool takes, each host and kind once, in order."""
    seen, out = set(), []
    for fact in facts:
        key = (fact.get('host'), fact.get('kind'))
        if key not in seen and takes(fact):
            seen.add(key)
            out.append(fact)
    return out

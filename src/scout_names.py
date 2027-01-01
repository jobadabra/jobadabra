"""The central scout's real employer names, only where today's name is the feed's address ('SAPITBusinessSysteme', 'tp-link-gmbh').

The job system itself gives the name: SmartRecruiters and Greenhouse with each job (the reader's `employer_name`), Personio on its jobs page's title, asked once
and then kept with the feed. Published as `name` beside `company`, which stays (src/employer_names.py). Tests: tests/unit/engine/test_scout_names.py."""
import html
import re
from collections import Counter

from .scout_core import clean_name
from .sources import ats

# Personio's page title around the company's name, as seen on its pages in English and German. Only a title with a name inside gives one: some pages say just
# 'Jobs bei ' (1 Jan 2027, two of four tried), which would have been published as the employer's name.
PERSONIO_TITLE = re.compile(r'^(?:(?:jobs (?:at|bei)|karriere bei|careers at)\s+(\S.*?)|(\S.*?)(?:\s*[|–-]\s*(?:jobs|karriere|careers)|\s+jobs))$', re.I)


def _plain(text):
    return re.sub(r'[^a-z0-9]', '', str(text or '').casefold())


def from_address(company, slug):
    """True when the feed's name is only its address."""
    return bool(_plain(company)) and _plain(company) == _plain(slug)


def _personio(slug, text):
    try:
        page = text(f'https://{slug}.jobs.personio.de/')
        found = re.search(r'<title[^>]*>(.*?)</title>', page.decode('utf-8', 'replace') if isinstance(page, bytes) else page, re.S | re.I)
    except Exception:  # noqa: BLE001 — a name is a nicety: never the feed's failure
        return ''
    said = PERSONIO_TITLE.match(html.unescape(found[1]).strip()) if found else None
    return (said[1] or said[2]) if said else ''


def of(system, slug, company, jobs, kept=None, text=None):
    """{'name': real name} for this feed's entry, or {}. `kept`: the name a former run found (a run with no answer keeps it)."""
    if not from_address(company, slug):
        return {}
    said = Counter(str(j.get('employer_name') or '').strip() for j in jobs if str(j.get('employer_name') or '').strip())
    name = said.most_common(1)[0][0] if said else kept or (_personio(slug, text or ats._get) if system == 'personio' and jobs else '')
    name = clean_name(name)
    return {'name': name} if name and name.casefold() != str(company).casefold() else {}


def line(feeds):
    """The run log's count, per job system: of the feeds named by their address, how many now have a real name."""
    addressed, named = Counter(), Counter()
    for feed in feeds:
        if from_address(feed.get('company'), feed.get('slug')):
            addressed[feed['ats']] += 1
            named[feed['ats']] += bool(feed.get('name'))
    each = ', '.join(f'{system} {named[system]} of {count}' for system, count in addressed.most_common())
    return f'Scout: names that are the address: {sum(named.values())} of {sum(addressed.values())} have a real name ({each})'

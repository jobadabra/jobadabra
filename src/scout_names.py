"""The central scout's real employer names, only where today's name is the feed's address ('SAPITBusinessSysteme', 'tp-link-gmbh').

The job system itself gives the name: SmartRecruiters and Greenhouse with each job (the reader's `employer_name`), Personio on its jobs page's title, asked once
and then kept with the feed. Published as `name` beside `company`, which stays (src/employer_names.py). Tests: tests/unit/engine/test_scout_names.py."""
import html
import re
import threading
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


def _title(slug, text, wait):
    """Personio's name, or '' when the page takes too long: the feed's own read must never be lost to it."""
    got = []
    asking = threading.Thread(target=lambda: got.append(_personio(slug, text)), daemon=True)
    asking.start()
    asking.join(wait)
    return got[0] if got else ''


def _personio(slug, text):
    try:
        page = text(f'https://{slug}.jobs.personio.de/')
        found = re.search(r'<title[^>]*>(.*?)</title>', page.decode('utf-8', 'replace') if isinstance(page, bytes) else page, re.S | re.I)
    except Exception:  # noqa: BLE001 — a name is a nicety: never the feed's failure
        return ''
    said = PERSONIO_TITLE.match(html.unescape(found[1]).strip()) if found else None
    return (said[1] or said[2]) if said else ''


def of(system, slug, company, jobs, kept=None, text=None, ask=True, wait=5):
    """{'name': real name} for this feed's entry, or {}. `kept`: the name a former run found (a run with no new answer keeps it). `ask`: there is time to ask Personio."""
    if not from_address(company, slug):
        return {}
    said = {str(j.get('employer_name') or '').strip().casefold(): str(j.get('employer_name') or '').strip() for j in jobs}
    said.pop('', None)
    if len(said) > 1:   # one feed, several employers: no one name is right for its jobs
        return {}
    name = clean_name(next(iter(said.values()), ''))
    if not name or name.casefold() == str(company).casefold():   # no answer, or only the address again
        name = clean_name(kept or (_title(slug, text or ats._get, wait) if system == 'personio' and jobs and ask else ''))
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

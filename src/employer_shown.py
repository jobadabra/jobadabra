"""The employer's real name to show for a job stored under its feed's board code ("ably30" is shown as "Ably (UK)"). For showing only.

The stored company never changes and nothing compares the shown name: skips, applications, duplicates and questions stay keyed by the code
(a name that changed as jobs arrived split one employer in two; 2 Jan 2027). The names come with the published employer list (`name`)."""
import re

from . import employer_index
from .sources import ats


def _feed(url, company, names):
    """The feed this job's link belongs to. Greenhouse also links a job to the employer's own site, with `gh_jid`: then the stored code says which."""
    found = ats.detect(url)
    if found:
        return (found[0], found[1].casefold())
    if re.search(r'[?&]gh_jid=\d', url or ''):
        held = [key for key, (code, _) in names.items() if key[0] == 'greenhouse' and code == company]
        return held[0] if len(held) == 1 else None
    return None


def shown(company, url, names):
    """The name to show, or '' to show the stored one: only where the job is stored under its own feed's code."""
    code, name = names.get(_feed(url, company, names), (None, ''))
    return name if code == company else ''


def names(feeds):
    """{(ats, slug): (the stored code, the real name or '')}. Feeds with no name are here too: they make a `gh_jid` link ambiguous."""
    return {(feed['ats'], feed['slug'].casefold()): (feed['company'], feed.get('name') or '') for feed in feeds}


def mark(rows, feeds=None):
    """Give each row its `company_shown`, where it has one. `company` stays as stored."""
    known = names(employer_index.cached_feeds() if feeds is None else feeds)
    for row in rows if any(name for _, name in known.values()) else []:
        name = shown(row.get('company'), row.get('url'), known)
        if name:
            row['company_shown'] = name
    return rows

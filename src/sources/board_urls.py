"""How a job board keeps a working search link and trims a proposed one (moved out of found_boards.py, 500-line rule; the link is structure, never a judgment).
Tests: tests/unit/sources/test_board_bare_link.py and test_found_boards.py (stored query followed by a failed proposal)."""
import urllib.parse


def _bare(url):
    """The proposed link with only the query parts that carry {role} or {place}, or None when it has nothing else: a filter the proposer added
    can empty every search (owner, 19 Oct 2026: Arbeitsagentur's "&branche=Medien" gave "Keine Ergebnisse" for Musiker in Berlin)."""
    parts = urllib.parse.urlsplit(url)
    pairs = urllib.parse.parse_qsl(parts.query, keep_blank_values=True)
    kept = [(key, value) for key, value in pairs if '{role}' in value or '{place}' in value]
    if len(kept) == len(pairs):
        return None
    return urllib.parse.urlunsplit(parts._replace(query=urllib.parse.urlencode(kept, safe='{}')))



def with_working(board, entry, read, history=None, planned=()):
    """Read an unambiguous working query first; adopt a replacement only after jobs return.
    read(board, proposed) preserves the base link when a per-install form answers for it.
    history is the cache snapshot before readers start; distinct planned queries keep their own addresses.
    Refusals and the existing read cut end this step; an empty read retains URL evidence.
    """
    from . import board_check, read_budget
    known = entry if history is None else history
    distinct = any(host == board['host'] and url != board['search_url'] for host, url in planned)
    # Why (#5056): one host cache cannot choose between distinct explicit queries; another item's result must not redirect this one.
    working = None if distinct else ((known.get('search_url') if known.get('jobs') else None) or known.get('working_url'))
    if not distinct and known.get('form_url') and known.get('form_for') == board['search_url']:
        working = board['search_url']
    if working:
        entry['working_url'] = working

    def at(url):
        chosen = {**board, 'search_url': known['form_url'] if known.get('form_url') and known.get('form_for') == url else url}
        if url != board['search_url'] and known.get('source_kind'):
            chosen['source_kind'] = known['source_kind']
        result = read(chosen, url)
        # Why (#5056): fallback readers must keep learned encoding and unresolved country evidence from this address.
        for field in ('charset', 'country_unsure'):
            if field in chosen:
                board[field] = chosen[field]
        return result

    used = working or board['search_url']
    result = at(used)
    # Why (21 Dec 2026, owner, p12): an untested path must not displace the query that already listed jobs.
    if (not result[0] and result[1] not in (*board_check.NOT_A_BOARD, 'browser')
            and used != board['search_url'] and not read_budget.past_cut()):
        used = board['search_url']
        print(f"Job boards: {board['name']}: kept address listed no jobs; testing its proposed address", flush=True)
        result = at(used)
    if result[0]:
        if used != board['search_url'] and known.get('source_kind'):
            board['source_kind'] = known['source_kind']
        # Why (#5056): the existing few-results section read belongs to the address that actually listed these jobs.
        board['search_url'] = used
        entry.update(search_url=used, working_url=used)
    return result

"""Which found job boards can hold this person's jobs, by country: a board tied to other countries is not read, and one tied to a single country is
asked only for the person's places there (or the whole board when only remote work brings them to it).
Why (14 Dec 2026, owner, a DevOps search in Chisinau): the field's boards come from anywhere (src/ai/board_ideas.py _field) and no step compared a board's
countries with the person's, so a UK and a Portuguese board were asked for jobs "in chisinau", 13 s of AI page reading included, and gave none.
The countries are what the AI said of the board; a word that is no country ("Europe", "Worldwide") ties it to none. When the AI tied it to the person's
country but its address is another country's, the AI is asked once from the board's own page (board_check.lists_country).
Remote counts only for the countries the person picked to work remotely from: "Anywhere" names no market (my_places.board_codes, owner, 14 Dec 2026).
Tests: tests/unit/sources/test_board_in_country.py."""
from .. import my_places, places, remote_scope
from ..country_codes import NAMES
from . import board_check, careers

ABROAD = ([], 'abroad', None)   # a read's answer for a board whose own page lists another country's jobs (found_boards.REPLACED says it)


def _countries(words):
    """The countries these words name, by one spelling each; empty when one of them is no country we know, so nothing is left out on a guess."""
    names = [remote_scope.pick_of(word) for word in words or []]
    return set() if not all(names) or remote_scope.EUROPE in names else set(names)


def _wanted(search, home=None):
    """(the countries of the person's places (home: already worked out by the caller), the countries they may work remotely from); the first empty while a place's country is not known."""
    return _countries(places.countries(search, limit=None) if home is None else home), {NAMES[code] for code in remote_scope.codes_of(my_places.remote_from(search))}


def _key(home, remote):
    return ', '.join(sorted(home | remote))


def fitting(boards, search, kept=None, home=None):
    """The boards that may hold jobs in the person's countries, in their order; the others are named in the log. kept: the board memory, with what a
    board's own page said (elsewhere). home: the countries of their places, when the caller asked for boards by them."""
    home, remote = _wanted(search, home)
    if not home:
        return list(boards)
    out, left = [], []
    for board in boards:
        tied, said = _countries(board.get('countries')), ((kept or {}).get(board['host']) or {}).get('country_said') or {}
        abroad = (tied and not tied & (home | remote)) or (said.get('for') == _key(home, remote) and said.get('answer') == 'another country')
        (left if abroad else out).append(board)
    if left:
        print(f"Job boards: {', '.join(board['name'] for board in left)} left out: jobs in other countries only, not {', '.join(sorted(home))}", flush=True)
    return out


def elsewhere(board, entry, fetch, search):
    """ABROAD when a board said to be the person's country's lists another country's jobs, else None (read it). Asked only when its address ends in the
    code of a country it was not said to serve; the answer is kept in the board's memory for these countries. No answer: the board is read by the free
    steps alone, and its jobs without a place get none (board['country_unsure'])."""
    tied, (home, remote) = _countries(board.get('countries')), _wanted(search)
    address = NAMES.get(board['host'].rsplit('.', 1)[-1].upper())
    if not (home and tied and address) or address in tied | home | remote or careers.READER is None:
        return None
    key, said = _key(home, remote), entry.get('country_said') or {}
    answer = said.get('answer') if said.get('for') == key else board_check.lists_country(board, fetch, key, ask=lambda topic, host, *rest: _ask(topic, f'{host} · {key}', *rest))
    if answer is None:
        board['country_unsure'] = True
        return None
    entry['country_said'] = {'for': key, 'answer': answer}
    return ABROAD if answer == 'another country' else None


def _ask(*question):
    from ..ai import decide
    return decide.one(*question)


def places_for(board, search, words):
    """Of the person's place words, the ones this board may hold: all for a board of no one country; for a tied one, the places in its countries (one
    whose country is not known stays), [''] (the whole board) when only remote work brings the person to it."""
    tied = _countries(board.get('countries'))
    if not tied:
        return words
    held = []
    for word in words:
        country = _countries(places.countries({'locations': {'top_tier': [word]}}, limit=None))
        if not country or country & tied:
            held.append(word)
    return held or ['']

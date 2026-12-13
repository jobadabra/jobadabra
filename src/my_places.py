"""One home for a person's places: the place lists, the Remote jobs word and the place words every step falls back to (owner, 11 Nov 2026).

Why (owner, 11 Nov 2026: "how we can fix this forever? How we can prevent fixing the location so many times?", asked via AskUserQuestion:
"One home + hold the number"): nine files each read the raw lists and decided "is this job in your places?" their own way, so each fix
landed in one of them and the next symptom came from another (#3792, #3808). A person's places have four parts:
- the towns and regions they named (`top_tier`);
- the whole country (`country_wide`): only their own pick, or their CV's or note's words (owner, 11 Nov 2026, "You, or CV/note words");
- cities abroad they would move to (`abroad`);
- Remote jobs: one list of words holding the mode (No = on-site or hybrid; "Remote only"; neither = both) and where from (Europe and countries, or Yes = anywhere; src/remote_scope.py).
The one question "is this job in my places?" is src/sources/feeds.py wanted_location: the AI's kept answer when it placed the location,
else these place words (owner, 11 Nov 2026, asked via AskUserQuestion: "Keep today's (Recommended)": a job naming your own town is listed
at once while the AI places the rest). Guard: tests/guards/rules/test_places_one_home.py (the files still reading the raw lists only shrink).
"""
from . import remote_scope
from .paths import place_regex

GROUPS = ('top_tier', 'country_wide', 'abroad')
# The words that say No (#3808): the app's desktop/renderer/remote-word.js says the same (tests/unit/sources/test_places_one_home.py).
NO_WORDS = ('no', 'non', 'nein', 'none', 'never', 'off', 'false', 'no remote')
COUNTRY_WORDS = ('country', 'my country')   # their own country, the older word (before 14 Dec 2026)
ANYWHERE_WORDS = ('yes', 'anywhere', 'worldwide')
ONLY_WORDS = ('remote only', 'only remote')   # beside the picks: remote jobs only, the places are hidden and not matched


def lists(search, groups=GROUPS):
    """{group: [place words as written]} for these groups of the search's places; a missing group is an empty list. Remote only: all empty, the app hides the places then
    (owner, 14 Dec 2026: "all the other fields should disappear"), so an on-site job in a hidden town never counts; home() still reads them."""
    if remote_mode(search) == 'remote':
        return {group: [] for group in groups}
    places = (search or {}).get('locations') or {}
    return {group: list(places.get(group) or []) for group in groups}


def words(search, groups=GROUPS):
    """The place words of these groups, in group order (the search's places as the person wrote them)."""
    return [word for group in groups for word in lists(search, groups)[group]]


def words_regex(search, groups=GROUPS):
    """The place words of these groups as one whole-word pattern (src/paths.py place_regex); the fallback while the AI has not placed a location."""
    return place_regex(words(search, groups))


def home(search):
    """The person's own place words (preferred, else the wider region), read whatever the remote mode."""
    places = (search or {}).get('locations') or {}
    return list(places.get('top_tier') or places.get('country_wide') or [])


def board_codes(search):
    """The country codes whose job sites are read because the person works "Remote only" from there (the Remote-from picks); [] when the places choose: any other mode, or remote from anywhere,
    which names no market.
    Why (14 Dec 2026, owner: "Yes, all 3"): the places are hidden under Remote only, yet someone in Zurich who picked the US still had Swiss boards read, whose jobs the search then dropped."""
    return remote_scope.codes_of(remote_from(search)) if remote_mode(search) == 'remote' else []


def board_places(search):
    """The place lists that choose WHICH sites are read (job boards, national services, portals, shared employer lists): the person's own, or the board_codes picks as whole countries.
    A choice of sites only: which jobs are kept is lists()' answer."""
    if board_codes(search):
        return {'top_tier': [], 'country_wide': sorted(remote_from(search), key=lambda pick: pick == remote_scope.EUROPE), 'abroad': []}
    return (search or {}).get('locations') or {}


def _remote_words(search):
    return [' '.join(str(value).split()).lower() for value in ((search or {}).get('remote_jobs') or [])]


def remote_word(search):
    """'no', 'from' (remote_from's picks), 'country' (the older Country while their country is not known yet) or 'yes' (anywhere): what the person's Remote jobs says, read the same way by
    every step (#3808). Missing or unknown words: 'yes'.
    The words saved before 14 Dec 2026 are the new choices as they are (No = on-site, Country = both from the home country, Yes = both from anywhere): no strategy or Notion page is rewritten."""
    said = _remote_words(search)
    if any(value in NO_WORDS for value in said):
        return 'no'
    if remote_from(search):
        return 'from'
    return 'country' if older_country(search) else 'yes'


def older_country(search):
    """True when Remote jobs holds the older word for their own country ("Country", "My country"), whatever else it says."""
    return any(value in COUNTRY_WORDS for value in _remote_words(search))


def remote_from(search):
    """Where the person works remotely from: "Europe" and countries by English name, in their order; [] for anywhere or no remote.
    The older Country is the picks the card draws for it, the countries of their own places: what the card shows is what the search does (14 Dec 2026)."""
    said = _remote_words(search)
    if any(value in NO_WORDS for value in said):
        return []
    own = remote_scope.home_countries(search) if older_country(search) else []
    return list(dict.fromkeys([*own, *(pick for pick in map(remote_scope.pick_of, said) if pick)]))


def remote_answered(search):
    """True when Remote jobs holds an answer: a mode, a place, or anywhere. False while nothing was said (the search then counts both, from anywhere)."""
    known = (*NO_WORDS, *COUNTRY_WORDS, *ONLY_WORDS, *ANYWHERE_WORDS)
    return any(value in known or remote_scope.pick_of(value) for value in _remote_words(search))


def remote_mode(search):
    """'remote' (remote jobs only), 'onsite' (no remote jobs) or 'both'."""
    word = remote_word(search)
    return 'onsite' if word == 'no' else 'remote' if any(value in ONLY_WORDS for value in _remote_words(search)) else 'both'

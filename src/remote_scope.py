"""Remote: from where? (owner, 14 Dec 2026: "Location should start with Remote: Yes/No... If Yes, then all the other fields should disappear and the user can just
choose "Europe" or "US" or to set some specific countries as a multi select... we should support the scenario where the user wants any job, both on-site and remote").
A pick is Europe or a country, by its English name; a job counts when someone living there may take it. Europe = anyone living in Europe, inside or outside the EU;
EMEA counts as Europe, and a bare "Worldwide" counts for every pick (owner, 14 Dec 2026: "Yes, count it"), the older "Country" setting included. The AI decides what a posting means
(src/ai/place_triage.py); these words are only the floor while it has not answered, plus the fact the code owns: which countries are European and which
share the EU's right to work. The saved words are read in src/my_places.py. Read by: feeds.py, geo.py, place_triage.py. Tests: tests/unit/sources/test_remote_from.py."""
import re

from .country_codes import NAMES

# The EU, the rest of the EEA and Switzerland: their people may work in the EU without a visa.
EU_FREE = frozenset('AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK IS LI NO CH'.split())
EUROPE_CC = EU_FREE | frozenset('GB UK AL AD BA BY FO GI IM MC MD ME MK RS RU SM UA VA XK'.split())
EUROPE, US, UK = 'Europe', 'United States', 'United Kingdom'
EU = 'European Union'   # the word the place AI answers as the country of a remote job open only to people who may work in the EU
_PICKS = {**{name.lower(): name for name in NAMES.values()}, **dict.fromkeys(('europe', 'emea', 'eu', 'european union', 'eea'), EUROPE),
          **dict.fromkeys(('us', 'usa', 'u.s.', 'the united states'), US), **dict.fromkeys(('uk', 'great britain'), UK)}
_SPELLINGS = {US: ['us', 'usa', r'u\.s\.(?:a\.)?', 'united states'], UK: ['uk', r'u\.k\.', 'united kingdom', 'great britain', '(?<!new )england', 'scotland', '(?<!new south )wales'],
              'Czechia': ['czechia', 'czech republic']}
_EUROPE_COUNTRIES = sorted({NAMES[cc] for cc in EUROPE_CC})


# Europe's countries in the order a reader that takes only a few asks them: the larger job markets first, then the others by name. Nothing of the person's is in it.
_MARKETS = 'DE GB FR IT ES NL PL CH SE BE AT IE PT RO CZ DK NO FI GR HU'.split()
_EUROPE_ORDER = [*_MARKETS, *sorted((cc for cc in EUROPE_CC - {'UK', *_MARKETS}), key=NAMES.get)]
_WITHDRAWN = frozenset('AN BU CS DD DY FX HV NH RH SU TP UK VD YD YU ZR'.split())   # the table's older second codes of a country (DD, YU)
_CODES = {name: cc for cc, name in NAMES.items() if cc not in _WITHDRAWN}


def codes_of(picks):
    """The country codes the picks stand for, each once: the countries named first, then Europe's."""
    return list(dict.fromkeys([*(_CODES[pick] for pick in picks if pick in _CODES), *(_EUROPE_ORDER if EUROPE in picks else [])]))


def pick_of(word):
    """The pick a saved word means: "Europe", a country's English name, or '' (the list's other words, and anything unknown)."""
    return _PICKS.get(' '.join(str(word or '').split()).lower(), '')


def _whole(words):
    return re.compile(r'(?<!\w)(?:' + '|'.join(sorted(words, key=len, reverse=True)) + r')(?!\w)', re.I)


def _spelled(countries):
    return [word for country in countries for word in _SPELLINGS.get(country) or [re.escape(country)]]


REMOTE = re.compile(r'remote|anywhere|worldwide|global|emea|europe|(?<!\w)(?:eu|eea)(?!\w)', re.I)
_REGIONS = ['europe', 'european union', 'european economic area', 'eu', 'eea', 'emea']
_EUROPE_WORDS = _whole([*_REGIONS, *_spelled(_EUROPE_COUNTRIES)])
_ANY_REGION = _whole([*_REGIONS, 'dach', 'nordics', 'benelux', 'latam', 'latin america', 'north america', 'south america', 'americas', 'apac', 'asia', 'africa', 'middle east'])
_ANY_COUNTRY = _whole(_spelled(sorted(set(NAMES.values()))))
_WORLDWIDE = re.compile(r'worldwide|anywhere|global', re.I)
_FILLER = re.compile(r'worldwide|anywhere|globally|global|remotely|remote|fully|100\s*%|in the world|work from|\W|_', re.I)


def worldwide(where):
    """True when a location says the whole world and nothing else ("Remote, Worldwide", "Anywhere"); a bare "Remote" does not."""
    return bool(_WORLDWIDE.search(where or '') and not _FILLER.sub('', where))


def says(where, picks):
    """True when a location's own words say a remote job is open to one of the picks: it names the country, for Europe any part of Europe, or the whole world.
    A bare "Remote" says nothing (False): the AI reads its posting."""
    if not REMOTE.search(where or ''):
        return False
    if picks and worldwide(where):
        return True
    if EUROPE in picks and _EUROPE_WORDS.search(where):
        return True
    countries = [pick for pick in picks if pick != EUROPE]
    return bool(countries and _whole(_spelled(countries)).search(where))


def could_be(where, picks):
    """True when a remote location may be open to one of the picks, so the AI is asked: not one that names only other countries."""
    return bool(REMOTE.search(where or '')) and bool(says(where, picks) or _ANY_REGION.search(where) or not _ANY_COUNTRY.search(where))


def holds(picks, cc):
    """True when this country code is one of the picks, or in Europe when Europe is."""
    return NAMES.get(cc) in picks or (EUROPE in picks and cc in EUROPE_CC)


def in_eu_free(country):
    """True for a country name (or EU) whose jobs need the right to work in the EU."""
    name = str(country or '').strip().lower()
    return name == EU.lower() or name in {NAMES[cc].lower() for cc in EU_FREE}


def home_countries(search):
    """The countries of the person's own places by English name, the first first: the kept map of places (src/geo.py), else the place words worked out before
    (src/places.py); no model call, [] when neither knows them. Read whatever the remote mode: a hidden place is still where they live."""
    from . import geo, my_places, places
    kept, home = geo.load(), my_places.home(search)
    codes = [(kept.get(geo.norm(place)) or {}).get('cc') for place in home]
    names = [NAMES[cc] for cc in codes if cc in NAMES]
    return list(dict.fromkeys(names)) if names else [name for name in map(pick_of, places.countries({'locations': {'top_tier': home}})) if name]


def home_outside_eu(search):
    """True when the person's home is known and no part of it is in the EU, the EEA or Switzerland."""
    home = home_countries(search)
    return bool(home) and not any(in_eu_free(country) for country in home)


def choice(search):
    """The Locations card's first question as the app draws it: {'mode': 'remote' | 'onsite' | 'both', 'from': picks, 'suggested': picks to start from}; from [] = anywhere.
    The older "Country" is drawn as the countries of their places, which the search reads too (my_places.remote_from); 'Country' itself while none is known."""
    from . import my_places
    home, mode = home_countries(search)[:1], my_places.remote_mode(search)
    unknown = ['Country'] if my_places.older_country(search) and mode != 'onsite' and not home else []
    codes = {name: cc for cc, name in NAMES.items()}
    return {'mode': mode, 'from': [*unknown, *my_places.remote_from(search)], 'suggested': [EUROPE] if home and codes.get(home[0]) in EUROPE_CC else home}

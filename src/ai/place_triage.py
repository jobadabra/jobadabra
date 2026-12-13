"""Which job locations are in the user's places, decided by AI (owner, 7 Oct 2026: "nothing hard-coded: around the globe there are thousands of
regions, places, cities; use AI to interpret locations"). Word patterns let "Wallisellen" (near Zürich) in as "Wallis" and "Klagenfurt" (Austria)
as "Genf". Now each distinct location a refresh meets is shown to Haiku with the places as the user wrote them (best places, anywhere in, abroad,
remote yes/no); it answers best place, in their places, or out. Each answer is kept per version of the places (data/place_triage.json), so a
location is asked about once; a change of places asks again.

What Haiku sees: location strings from job postings and the user's place words, nothing else (no CV, no profile, no title, no employer). Off
without AI or with JOBADABRA_DISABLE=place_triage, and for a location not decided yet: the place words as patterns, as before (sources/feeds.py).
"""
import hashlib
import json
import threading

from .. import my_places, remote_scope, work_rights
from ..paths import DATA
from .models import SMALL_MODEL
from . import batch_scope, providers, slots
from .providers.contract import detail, reason
from ..press import resume

MODEL = SMALL_MODEL
BATCH = 30   # one line of reasoning per location: 30 a call (7 Oct 2026: 60 at once misfiled Swiss towns)
VERSION = 4   # 4: several places in one location and remote limited to another region are out (#2228 follow-up, 27 Oct 2026); 3: nearest place and distance per location, visa asked apart (7 Oct 2026); a new version asks again
STORE = DATA / 'place_triage.json'
LOCK = threading.Lock()
SCHEMA = {'type': 'object', 'additionalProperties': False, 'required': ['locations'], 'properties': {'locations': {'type': 'array', 'items': {
    'type': 'object', 'additionalProperties': False, 'required': ['n', 'where', 'country', 'nearest', 'km', 'answer'],
    'properties': {'n': {'type': 'integer'},
                   'where': {'type': 'string', 'description': 'The town or area this location is, in English ("" when it names no place)'},
                   'country': {'type': 'string', 'description': 'Its country in English, "" when unknown'},
                   'nearest': {'type': 'string', 'description': 'Which of their places it is nearest to, as they wrote it, or "none"'},
                   'km': {'type': 'integer', 'description': 'Road distance to that place in km, -1 when unknown'},
                   'answer': {'type': 'string', 'enum': ['best', 'inside', 'out']}}}}}}
SYSTEM = """You decide where job postings are, for one job seeker. You get the places they accept, in their own words (their best places, \
places where anywhere is fine, cities abroad, whether remote jobs count), and a numbered list of job locations as postings write them, in any \
language or format ("1211 Genf, Genf, CH", "Biel/Bienne", "Klagenfurt, AT, 9020", "Remote - EMEA", "Fnac Lausanne (Manor) (1)"). For each \
location, first say where it is (town or area, country), which of their places it is nearest to and how far by road in km; then answer:
- "best": in one of their best places, or a suburb that is really part of that city's area (it touches the city; a separate town 15 km or \
more away is not part of it).
- "inside": not a best place, but inside a place where anywhere is fine for them (a region or country they listed there), or one of their \
cities abroad. When they listed no such place, nothing is "inside".
- "out": everything else, including a location naming only a country or an area wider than their places ("Switzerland" for someone who \
wants only Geneva), and remote jobs unless they accept remote work and the posting does not limit it to a region outside their places.
Being in the same country as their places does not make a town "inside". When unsure, answer "out".
When remote_jobs is "only_their_country", a remote job is "inside" only when it names their country or a region that holds their places, or is open worldwide or anywhere; a bare "Remote" is "out".
A location may list several places: it is in their places only when one listed place is theirs, or it says remote with no region at all or a \
region that holds their places. Other cities, and remote limits to other regions or countries, say where the job is based or who may take it: \
"out" for someone whose places are elsewhere, even when they accept remote work. Examples with other places: "Lima; Bogota; Quito", \
"Remote (Brazil)", "Remote - Canada only"; for someone in Canada the last is "inside" if Canada holds their places.
When remote_jobs is "only_from", remote jobs follow this rule instead of the ones above, wherever their places are: remote_from lists where they work \
remotely from, and a remote job is "inside" when someone living in one of those may take it: it names that place or a region that holds it. "Europe" in \
remote_from is anyone living in Europe, inside or outside the EU: Europe, EMEA, the EU, the EEA, any European country (Switzerland and the United Kingdom \
included). A remote job open worldwide or anywhere counts for every place in remote_from. A remote job limited to other parts of the world is \
"out", and so is a bare "Remote". For a remote job limited to the EU or EEA, answer "European Union" as its country.
When only_remote is true, they take remote jobs only: a job in a town, at an office or partly at an office is "out" wherever it is."""
VISA_SCHEMA = {'type': 'object', 'additionalProperties': False, 'required': ['visa'],
               'properties': {'visa': {'type': 'array', 'items': {'type': 'string'}, 'description': 'The countries, as given, where they need a visa'}}}
VISA_SYSTEM = """You get a job seeker's work rights in their own words (a permit, a citizenship, "EU") and a list of countries. Answer the \
countries where those work rights do not let them work without a visa or sponsorship. "European Union" in the list means jobs open only to people who may work in the EU: answer it \
unless their work rights let them work in an EU country. When they gave no work rights, answer an empty list."""


# Why (#3808, 11 Nov 2026): "None", "Nein" or "never" was No for Find jobs but "yes" here; both now read src/my_places.py, and so do the picked places ("from", 14 Dec 2026).
_TO_AI = {'no': 'no', 'country': 'only_their_country', 'from': 'only_from', 'yes': 'yes'}


def _skipped(search):
    """The regions whose remote jobs are skipped: not read once the person picked where from, which says itself what counts (the app hides the list then)."""
    return [] if my_places.remote_from(search) else search.get('remote_excluded_regions') or []


def places_words(search, preferences=None):
    """The places as the user wrote them (readable words, not patterns)."""
    from ..notion.search_settings import terms
    from ..places import plain_words
    places, picks = my_places.lists(search), my_places.remote_from(search)
    return {'best_places': plain_words(places['top_tier'])[:20], 'anywhere_in': plain_words(places['country_wide'])[:20],
            'cities_abroad': plain_words(places['abroad'])[:20], 'remote_jobs': _TO_AI[my_places.remote_word(search)],
            'remote_limited_to_regions_they_cannot_work_from': terms(_skipped(search))[:20],
            'work_rights': work_rights.words(preferences or {}, plain_words(places['top_tier']) + plain_words(places['country_wide']) or plain_words(my_places.home(search))),
            # Only when chosen: a search without them keeps its words, so its kept answers stay (_key)
            **({'remote_from': picks} if picks else {}), **({'only_remote': True} if my_places.remote_mode(search) == 'remote' else {})}


def _preferences():
    """The person's work rights (src/work_rights.py: Profile → Work eligibility, the one owner since #3850)."""
    return work_rights.load()


def _key(search):
    words = {**places_words(search, _preferences()), 'version': VERSION}
    return hashlib.sha1(json.dumps(words, ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:12]


def norm(location):
    from .. import geo
    return geo.norm(location)   # one key width for the map and the place answers (geo.KEY_WIDTH)


def _load():
    try:
        return json.loads(STORE.read_text())
    except (OSError, ValueError):
        return {}


batch_scope.watch('places_store', _load)


def known(search):
    """{location: 'best' | 'in' | 'out'} decided for these places so far (for readers side by side: as it was when they began, src/ai/batch_scope.py)."""
    return batch_scope.view('places_store', _load).get(_key(search)) or {}


def known_now(locations, search):
    """{location: 'best' | 'in' | 'out'} known without a model call: the kept answers, then the map from its cache and the shared pack (geo.resolve ask=False).
    Why (sf place PR a, 10 Nov 2026): a reader's jobs at these places go on at once; only the jobs at the others wait for the place call (src/sources/feed_places.py).
    A failure is the caller's (src/sources/feed_places.py _guarded): those jobs then wait for the call, as before."""
    from .. import geo
    decided = dict(known(search))
    rest = [n for n in dict.fromkeys(norm(loc) for loc in locations) if n and n not in decided]
    if rest:
        decided.update(geo.verdicts(rest, places_words(search, _preferences()), None, ask=False))
    return decided


def _keep(key, decided):
    with LOCK:
        data = _load()
        data[key] = {**(data.get(key) or {}), **decided}
        for old in list(data)[:-3]:   # the last few versions of the places only
            data.pop(old)
        STORE.parent.mkdir(parents=True, exist_ok=True)
        STORE.write_text(json.dumps(data, ensure_ascii=False))
    if batch_scope.active():   # this reader's own answers, for its next call
        batch_scope.view('places_store', _load).setdefault(key, {}).update(decided)


def _needs_visa(client, rights, countries):
    """The countries (lower case) of these where the work rights do not let the person work, asked of the AI."""
    from . import cost, engine
    response = client.messages.create(model=MODEL, max_tokens=1500, system=[{'type': 'text', 'text': VISA_SYSTEM}],
                                      messages=[{'role': 'user', 'content': f'Their work rights: {json.dumps(rights, ensure_ascii=False)}\n'
                                                                            f'Countries: {json.dumps(sorted(set(countries)), ensure_ascii=False)}'}],
                                      output_config=engine.structured(VISA_SCHEMA, MODEL, 'low'))
    cost.side(MODEL, response.usage)
    return {str(c).strip().lower() for c in json.loads(next(b.text for b in response.content if b.type == 'text')).get('visa') or []}


def _flag(country):
    """The mark a place answer carries: ':eu' for a job open only to people who may work in the EU (its own words in the app), ':visa' for a country."""
    return ':eu' if country.strip().lower() == remote_scope.EU.lower() else ':visa'


def _flag_rights(client, search, words, countries, decided):
    """Marks in `decided` the kept locations whose country ({location: country}) the person has no right to work in: asked of the AI from their work rights,
    else told from their home. A failed question is said and marks nothing: it is asked again with the next new places."""
    rights = words.get('work_rights') or []
    if countries and rights:
        try:
            needs = _needs_visa(client, rights, countries.values())
            for location, country in countries.items():
                if country.lower() in needs:
                    decided[location] += _flag(country)
        except Exception as error:  # noqa: BLE001 — placed without the visa answer; asked with the next new places
            print(f'Warning: visa needs were not checked ({reason(error)}); they are asked again with the next new places', flush=True)
            detail('visa needs', error)
    elif words.get('remote_from') and remote_scope.home_outside_eu(search):   # no rights given: the home says it (a search from Moldova)
        for location, country in countries.items():
            if country not in words['remote_from'] and remote_scope.in_eu_free(country) and remote_scope.REMOTE.search(location):   # a country they picked themselves is theirs to know
                decided[location] += ':eu'


def decide(locations, search, client=None, land=None):
    """Ask about the locations not decided yet for these places (a batch this refresh can finish), keep the answers; returns all known.
    land({location: 'best' | 'in'}): called as answers come (the map's, then each batch's) with the ones inside the person's places; an 'out' waits for
    the vague-location round, so it comes only with the return. The visa mark (':visa') comes with the return too: it only flags a listed job
    (digest.needs_sponsorship), never decides whether it is listed, and the return overwrites the early answer.
    With no land callback, answers return together as before; part 3/4 passes this callback for the search's last pass."""
    resume.ran('places')   # this process ran the step: its end-of-run count may say 0 (src/press/resume.py)
    from . import cost, engine
    from .. import time_budget as budget
    key, decided = _key(search), dict(known(search))
    ask = list(dict.fromkeys(n for n in (norm(loc) for loc in locations) if n and n not in decided))
    ask = ask[:budget.in_calls('place_rounds', len(ask), BATCH, engine.at_once(), stop='place_rounds')]
    if not ask:
        return decided
    words = places_words(search, _preferences())
    from .. import geo
    try:   # by country + distance first; a test's client is not asked for the map
        mapped = geo.verdicts(ask, words, client, ask=client is None)
    except Exception as error:  # noqa: BLE001 — the model decides these locations, as before
        print(f'Warning: the map of places was not used ({reason(error)}); the AI placed these locations instead', flush=True)
        detail('map of places', error)
        mapped = {}
    decided.update(mapped)
    final = (lambda got: {n: v for n, v in got.items() if v in ('best', 'in')}) if land else (lambda got: {})
    if final(mapped):
        land(final(mapped))
    ask = [n for n in ask if n not in mapped]
    if not ask:
        _keep(key, decided)
        return decided
    client = client or engine.client(action='place_triage')
    batches = [ask[start:start + BATCH] for start in range(0, len(ask), BATCH)]
    print(f'Places: asking {providers.who()} where {len(ask)} job location(s) are, in {len(batches)} batch(es) of up to {BATCH}', flush=True)
    from concurrent.futures import ThreadPoolExecutor
    from ..progress import Ticker
    ticker, lock, sorted_ = Ticker('Placing job locations with AI', len(ask), every=0), threading.Lock(), [0]

    places = {k: v for k, v in words.items() if k != 'work_rights'}   # the place question only (7 Oct 2026: "authorized to work in
    # Switzerland" in the same call made Swiss towns "inside" a Geneva search)
    countries = {}

    def one(batch):
        got = {}
        if budget.over('place_rounds', key=batch[0]):
            return
        listed = '\n'.join(f'{n}. {location}' for n, location in enumerate(batch, 1))
        response = client.messages.create(model=MODEL, max_tokens=4000, system=[{'type': 'text', 'text': SYSTEM}],
                                          messages=[{'role': 'user', 'content': f'Their places (JSON): {json.dumps(places, ensure_ascii=False)}\nThe job locations:\n{listed}'}],
                                          output_config=engine.structured(SCHEMA, MODEL, 'low'))
        cost.side(MODEL, response.usage)
        answer = json.loads(next(b.text for b in response.content if b.type == 'text'))
        with lock:
            for item in answer.get('locations') or []:
                n = item.get('n')
                if not isinstance(n, int) or not 1 <= n <= len(batch):
                    continue
                place = {'best': 'best', 'inside': 'in'}.get(item.get('answer'), 'out')
                decided[batch[n - 1]] = place
                if place != 'out' and item.get('country'):
                    countries[batch[n - 1]] = str(item['country']).strip()[:40]
            got = final({where: decided[where] for where in batch if where in decided})
            sorted_[0] += len(batch)
            ticker.tick(sorted_[0])
        if got:
            land(got)
    began = budget.now()
    with ThreadPoolExecutor(max_workers=max(1, min(len(batches), engine.at_once()))) as pool:
        list(pool.map(slots.carry(one), batches))   # the caller's slot level (src/ai/slots.py)
    _flag_rights(client, search, words, countries, decided)
    budget.record('place_rounds', budget.now() - began, -(-sorted_[0] // (BATCH * max(1, engine.at_once()))))
    _keep(key, decided)
    asked = [loc for loc in ask if loc in decided]
    print(f'Places: {providers.who()} placed {len(asked)} location(s); {sum(1 for loc in asked if decided[loc] != "out")} are in your places', flush=True)
    return decided


# A location that names no town of its own ("Switzerland", "Romandie", "Several locations", nothing) is "vague": the posting's own words say
# where the job is (owner, 7 Oct 2026: "universal, on any employer, feed, website or portal"; Manor's Geneva jobs said "Switzerland" in their
# address field and "Geneva | Part-time 45%" in their text). Asked as its own question, about the locations already answered "out", so the
# place question above stays as it is (a third answer in it made Haiku misfile Swiss towns, 7 Oct 2026). Stored on the location's answer:
# 'out:vague' (its postings are read) or 'out:clear' (a real place outside); plain 'out' = not asked yet.
VAGUE_BATCH = 60
VAGUE_SCHEMA = {'type': 'object', 'additionalProperties': False, 'required': ['vague'], 'properties': {'vague': {
    'type': 'array', 'items': {'type': 'integer'}, 'description': 'Numbers of the locations that name no town or city of their own'}}}
VAGUE_SYSTEM = """You get a numbered list of job locations as postings write them. Answer the numbers of the ones that name no town or city \
of their own: only a country ("Switzerland", "CH"), a large region or area ("Romandie", "Canton of Vaud", "Europe"), several places at once \
without one town ("Several locations"), or nothing usable. A location naming a town, a city district or an address is not one of them, \
even with its country ("Zug, Switzerland"); neither is a plain "Remote". You also get the job seeker's places: a country or region that \
cannot contain any of their places ("USA - Remote", "Canada" or "Poland" for someone who picked only a town in Moldova) is never one of them, \
however little else it says: it is a real place outside.
When remote_from is given, a plain "Remote" (in any language) that names no region is one of them, and so is a country or region that holds or lies in \
one of remote_from: the posting says who may take it."""


def cannot_hold_places(location, search):
    """True for a country-only location in a country none of the user's places is in (the map's answers, no model call): never "vague"."""
    from .. import geo
    return geo.cannot_hold(location, places_words(search))


def excluded_remote(location, search):
    """True for a location that says remote and names a region the user cannot work from (their own setting, remote_excluded_regions):
    a floor under the AI's answers, so a weak or missing one never keeps "USA - Remote" for a user who skipped it (21 Oct 2026)."""
    from ..paths import place_regex
    from ..sources.feeds import _REMOTE_SYNONYMS
    import re
    regions = [r for r in _skipped(search) if str(r).strip()]
    return bool(regions and re.search(_REMOTE_SYNONYMS, location or '', re.I) and place_regex(regions).search(location or ''))


def vague(locations, search, client=None):
    """Of these locations answered "out", ask which name no town of their own (a batch this refresh can finish); returns all known."""
    from . import cost, engine
    from .. import time_budget as budget
    from .. import geo
    key, decided = _key(search), dict(known(search))
    ask = list(dict.fromkeys(n for n in (norm(loc) for loc in locations) if decided.get(n) == 'out'))
    words = places_words(search)
    floor = [n for n in ask if excluded_remote(n, search) or geo.cannot_hold(n, words)]   # a real place outside, whatever the AI would say
    decided.update({n: 'out:clear' for n in floor})
    ask = [n for n in ask if n not in floor]
    if floor and not ask:
        _save(key, decided)
    ask = ask[:budget.in_calls('place_vague', len(ask), VAGUE_BATCH, engine.at_once(), stop='place_vague')]
    if not ask:
        return decided
    client = client or engine.client(action='place_vague')
    places = {k: v for k, v in places_words(search).items() if k in ('best_places', 'anywhere_in', 'cities_abroad') or k in ('remote_from', 'only_remote')}
    batches = [ask[start:start + VAGUE_BATCH] for start in range(0, len(ask), VAGUE_BATCH)]
    lock, done = threading.Lock(), [0]

    def one(batch):
        if budget.over('place_vague', key=batch[0]):
            return
        listed = '\n'.join(f'{n}. {location}' for n, location in enumerate(batch, 1))
        response = client.messages.create(model=MODEL, max_tokens=1500, system=[{'type': 'text', 'text': VAGUE_SYSTEM}],
                                          messages=[{'role': 'user', 'content': f'Their places (JSON): {json.dumps(places, ensure_ascii=False)}\nThe job locations:\n{listed}'}],
                                          output_config=engine.structured(VAGUE_SCHEMA, MODEL, 'low'))
        cost.side(MODEL, response.usage)
        numbers = {int(n) for n in json.loads(next(b.text for b in response.content if b.type == 'text')).get('vague') or [] if str(n).isdigit()}
        with lock:
            for n, location in enumerate(batch, 1):
                decided[location] = 'out:vague' if n in numbers else 'out:clear'
            done[0] += len(batch)
    began = budget.now()
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=max(1, min(len(batches), engine.at_once()))) as pool:
        list(pool.map(slots.carry(one), batches))   # the caller's slot level (src/ai/slots.py)
    budget.record('place_vague', budget.now() - began, -(-done[0] // (VAGUE_BATCH * max(1, engine.at_once()))))
    _save(key, decided)
    found = [loc for loc in ask if decided.get(loc) == 'out:vague']
    if found:
        print(f'Places: {len(found)} location(s) name no town of their own (e.g. {found[0]}); their postings say where the job is', flush=True)
    return decided


def _save(key, decided):
    _keep(key, decided)


READ_BATCH = 10   # postings: title, location and their first words
READ_STORE = DATA / 'place_reading.json'
READ_SCHEMA = {'type': 'object', 'additionalProperties': False, 'required': ['jobs'], 'properties': {'jobs': {'type': 'array', 'items': {
    'type': 'object', 'additionalProperties': False, 'required': ['n', 'where', 'nearest', 'km', 'answer'],
    'properties': {'n': {'type': 'integer'},
                   'where': {'type': 'string', 'description': 'Where the job is, from the posting, in English ("" when it does not say)'},
                   'nearest': {'type': 'string', 'description': 'Which of their places it is nearest to, as they wrote it, or "none"'},
                   'km': {'type': 'integer', 'description': 'Road distance to that place in km, -1 when unknown'},
                   'answer': {'type': 'string', 'enum': ['best', 'inside', 'out', 'unclear']}}}}}}
READ_SYSTEM = """You decide where jobs are, for one job seeker, from the postings themselves: their location field named no town, only a \
country or a wide area. You get the places they accept, in their own words, and numbered postings (title, location field, the start of the \
text). Find where the job is from the text: a store or site named, "at the Geneva site", an address, "Geneva | Part-time". A company's \
headquarters is not where the job is. For each posting say where it is, which of their places it is nearest to and how far by road in km; \
then answer "best" (in one of their best places, or a suburb really part of that city's area: it touches the city; a separate town 15 km or \
more away is not), "inside" (inside a place where anywhere is fine for them, or one of their cities abroad; when they listed none, nothing \
is "inside"), "out" (elsewhere), or "unclear" (the text does not say where). Being in the same country does not make a job "inside". \
A posting open as remote from anywhere inside a place where anywhere is fine for them is "inside"; the text's own words ("work from anywhere in <that place>") count. \
When remote_from is given, a fully remote job that someone living in one of remote_from may take is "inside" wherever their places are ("Europe" there is \
anyone living in Europe, inside or outside the EU: Europe, EMEA, the EU or a European country count), and one open worldwide or anywhere counts for every place in remote_from; one limited to other parts of the world is \
"out"; one that does not say from where is "unclear". When such a job takes only people who live in the EU or may already work there, answer \
"European Union" as where. When only_remote is true, a job done at an office, or partly at one, is "out"."""


def _text_hash(job):
    return hashlib.sha1(f"{job.get('title') or ''}\n{job.get('location') or ''}\n{job.get('description') or ''}".encode()).hexdigest()[:12]


def _load_read():
    try:
        return json.loads(READ_STORE.read_text())
    except (OSError, ValueError):
        return {}


def read_known(search):
    """{job url: {'hash', 'place', 'where'}} read for these places so far; place is 'best', 'in', 'out' or 'unclear'."""
    return _load_read().get(_key(search)) or {}


def read_verdict(job, known):
    """The answer for this job from its own words, or None when it has not been read (or its text changed since)."""
    entry = known.get(job.get('url') or '')
    return entry['place'] if entry and entry.get('hash') == _text_hash(job) else None


def _flag_eu_only(urls, found, search, client):
    """Marks ':eu' on the postings just read that take only people who may work in the EU, when the person may not: their work rights say it (the AI), else their home."""
    only = [url for url in urls if found.get(url, {}).get('place') in ('best', 'in') and found[url].get('where', '').strip().lower() == remote_scope.EU.lower()]
    if not only or not my_places.remote_from(search):
        return
    from ..press import stage
    needs = False
    with stage.guard('places: EU work rights') as caught:
        rights = places_words(search, _preferences())['work_rights']
        needs = bool(_needs_visa(client, rights, [remote_scope.EU])) if rights else remote_scope.home_outside_eu(search)
    if caught:   # listed without the flag, said
        print(f'Warning: EU work rights were not checked ({reason(caught.error)}); {len(only)} job(s) are listed without that flag', flush=True)
        detail('visa needs', caught.error)
    if needs:
        for url in only:
            found[url]['place'] += ':eu'


def read(jobs, search, client=None):
    """Read the postings whose location names no town (a batch this refresh can finish) and keep where each is; returns all known."""
    from . import cost, engine
    from .. import time_budget as budget
    key, found = _key(search), dict(read_known(search))
    todo = [job for job in jobs if job.get('url') and job.get('description') and read_verdict(job, found) is None]
    todo = list({job['url']: job for job in todo}.values())
    todo = todo[:budget.in_calls('place_reading', len(todo), READ_BATCH, engine.at_once(), noun='job(s) to read for their place', stop='place_reading')]
    if not todo:
        return found
    client = client or engine.client(action='place_reading')
    places = {k: v for k, v in places_words(search, _preferences()).items() if k != 'work_rights'}
    batches = [todo[start:start + READ_BATCH] for start in range(0, len(todo), READ_BATCH)]
    print(f'Places: reading {len(todo)} posting(s) whose location names no town, to find where each job is', flush=True)
    lock, done = threading.Lock(), [0]

    def one(batch):
        if budget.over('place_reading', key=batch[0].get('url') or batch[0].get('title')):
            return
        listed = '\n\n'.join(f"{n}. Title: {job['title']}\nLocation field: {job.get('location') or '(none)'}\nText: {' '.join(job['description'].split())[:1200]}"
                              for n, job in enumerate(batch, 1))
        response = client.messages.create(model=MODEL, max_tokens=3000, system=[{'type': 'text', 'text': READ_SYSTEM}],
                                          messages=[{'role': 'user', 'content': f'Their places (JSON): {json.dumps(places, ensure_ascii=False)}\nThe postings:\n{listed}'}],
                                          output_config=engine.structured(READ_SCHEMA, MODEL, 'low'))
        cost.side(MODEL, response.usage)
        answer = json.loads(next(b.text for b in response.content if b.type == 'text'))
        with lock:
            for item in answer.get('jobs') or []:
                n = item.get('n')
                if not isinstance(n, int) or not 1 <= n <= len(batch):
                    continue
                place = {'best': 'best', 'inside': 'in', 'out': 'out'}.get(item.get('answer'), 'unclear')
                found[batch[n - 1]['url']] = {'hash': _text_hash(batch[n - 1]), 'place': place, 'where': str(item.get('where') or '')[:80]}
            done[0] += len(batch)
    began = budget.now()
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max_workers=max(1, min(len(batches), engine.at_once()))) as pool:
        list(pool.map(slots.carry(one), batches))   # the caller's slot level (src/ai/slots.py)
    _flag_eu_only([job['url'] for job in todo], found, search, client)
    budget.record('place_reading', budget.now() - began, -(-done[0] // (READ_BATCH * max(1, engine.at_once()))))
    with LOCK:
        data = _load_read()
        data[key] = {**(data.get(key) or {}), **found}
        for old in list(data)[:-3]:
            data.pop(old)
        READ_STORE.parent.mkdir(parents=True, exist_ok=True)
        READ_STORE.write_text(json.dumps(data, ensure_ascii=False))
    now = [job for job in todo if read_verdict(job, found) is not None]
    print(f'Places: read {len(now)} posting(s); {sum(1 for job in now if read_verdict(job, found) in ("best", "in"))} are in your places', flush=True)
    return found

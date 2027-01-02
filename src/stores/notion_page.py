"""A Notion page read whole, for the move home (src/stores/move.py): what the store's own readers leave out comes too, and what cannot is named.

The store reads a job's page as the app wrote it: its sections. A person writes elsewhere on it too: above the first heading, a bookmark, two columns.
Here those come along (owner's rule, by the Coordinator, 1 Jan 2027): text outside a section goes to NOTES, a bookmark as its link, an equation as its text.
Then every word of the page is looked for in what was read; what is missing, pages inside a page too, comes along as notes (`left`), so nothing of the person stays only in Notion
(owner, 1 Jan 2027: "Let's keep the data in one place"). Comments are not read: Notion hands them out only to a connection that asked for them.
Nothing is written to Notion. Guard: tests/unit/stores/test_store_move_notion.py.
"""
import contextlib
import json
import re
import threading
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from . import base, notion_blocks

NOTES = 'Notes from Notion'
LINKS = ('bookmark', 'embed', 'link_preview')
FOLDS = ('column_list', 'column', 'synced_block')   # only hold other blocks
FILES = ('file', 'pdf', 'image', 'video', 'audio')
PAGES = ('child_page', 'child_database')   # a page of its own inside this one: read whole into the notes
COMPUTED = ('formula', 'rollup', 'last_edited_time', 'created_time', 'last_edited_by', 'created_by', 'unique_id', 'button')
SCHEMA = Path(__file__).resolve().parents[2] / 'config' / 'notion_schema.json'


def named(names, name):
    """`name`, or "name (2)", (3)… when `names` has it: the ending of a file stays."""
    stem, ending = (Path(name).stem, Path(name).suffix) if Path(name).suffix else (name, '')
    tries = (name if n == 1 else f'{stem} ({n}){ending}' for n in range(1, len(names) + 2))
    return next(found for found in tries if found not in names)


def _paragraph(text, link=None):
    part = {'type': 'text', 'text': {'content': text, **({'link': {'url': link}} if link else {})}}
    return {'type': 'paragraph', 'paragraph': {'rich_text': [part]}}


def _link(block_id):
    return f'[Open in Notion](https://www.notion.so/{block_id.replace("-", "")})'


def _value(prop):
    """What a column holds, as text; '' for an empty one and for what Notion works out itself."""
    kind = prop.get('type') or next((k for k in prop if k != 'id'), '')
    held = prop.get(kind)
    if kind in COMPUTED or kind == 'relation' or held is None or held is False or held in ('', []):
        return ''
    if kind in ('title', 'rich_text'):
        return notion_blocks.plain_text(held)
    if kind == 'date':
        return ' – '.join(filter(None, (held.get('start'), held.get('end'))))
    if isinstance(held, list):
        return ', '.join(str(each.get('name') or '') for each in held)
    return 'yes' if held is True else str(held.get('name') or '') if isinstance(held, dict) else str(held)


def values(page):
    """[(column, text)] of a table's row."""
    return [(column, text) for column, prop in (page.get('properties') or {}).items() if (text := _value(prop))]


def words(text):
    """The words of a text, its Markdown marks aside (a word half in bold is one word), links read with and without their address."""
    bare = re.sub(r'[\\*`]', '', text or '')
    return set(re.findall(r'\w+', bare)) | set(re.findall(r'\w+', re.sub(r'\[([^\]]*)\]\([^)]*\)', r'\1', bare)))


def files_seen(tracker):
    """{page id: the ids of the picture and file blocks read on it, or on a page inside it}."""
    return tracker.__dict__.setdefault('_files_seen', {})


# The skip below, off with False (every page is then read). It needs a typed block to move its PAGE's own last edit. Notion's documentation does not say so
# (https://developers.notion.com/reference/page only says "Date and time when this page was updated"), so it was tried on one made-up page (2 Jan 2027, the
# owner's yes): blank, last edited 12:27:49 and still so two minutes later; one line of text added and nothing else: 12:29:54. Seen through Notion's connector,
# not the public API, on one top-level paragraph; last_edited_by was not shown, so within the minute a page was made that half is still assumed.
SKIP_UNTOUCHED = True


def untouched(tracker):
    """{table: ids of the found jobs' or events' pages that only this app has ever written, at their creation} (note_untouched)."""
    return tracker.__dict__.setdefault('_untouched', {})


def note_untouched(tracker, entity, pages):
    """From a table's rows as Notion lists them; found jobs and events only, the tables this app never writes a body on. Why (2 Jan 2027, the owner's 5,552 found jobs, 3,077 of them never edited): what a person typed was asked for
    page by page, though this app creates these pages empty. Empty for certain only when made and last changed by this connection, at one and the same time:
    a person typing within that minute is the last editor, and a page imported or duplicated was not made by us. Anything missing: the page is read."""
    if not SKIP_UNTOUCHED or entity not in ('matches', 'events'):
        return
    if '_own_bot' not in tracker.__dict__:
        try:
            tracker._own_bot = tracker._request('GET', 'users/me').get('id')
        except urllib.error.HTTPError as error:
            if error.code not in (400, 403, 404):
                raise
            tracker._own_bot = None
    bot = tracker._own_bot
    untouched(tracker)[entity] = {page['id'] for page in pages if bot and (page.get('created_by') or {}).get('id') == bot == (page.get('last_edited_by') or {}).get('id')
                                  and page.get('created_time') and page.get('created_time') == page.get('last_edited_time')}


def beyond(tracker):
    """The ids of pages read with something on them that is kept elsewhere (a page or table inside, a synced copy): it can change while the page's own last edit stays."""
    return tracker.__dict__.setdefault('_beyond', set())


def one_reading(tracker):
    """-> a context manager: inside it, what a block holds is asked of Notion once on this thread. A record's contents and what was typed on its page are read from
    one answer. Why (2 Jan 2027, the owner's move): each run's page was read twice over, ~25 minutes more. Call this on one thread; the managers work on any."""
    kept = tracker.__dict__.get('_one_reading')
    if kept is None:
        kept, real = threading.local(), tracker._children

        def children(block_id):
            read = getattr(kept, 'blocks', None)
            if read is None:
                return real(block_id)
            if block_id not in read:
                read[block_id] = real(block_id)
            return list(read[block_id])
        tracker._one_reading, tracker._children = kept, children

    @contextlib.contextmanager
    def reading():
        kept.blocks = {}
        try:
            yield
        finally:
            del kept.blocks
    return reading


class Noted:
    """What the move needs of a Notion source, a mixin of NotionStores: what its pages showed while they were read, and how many may be asked for at once."""

    at_once = 4   # pages in flight (move_flight.py); the shared pace still holds them to Notion's limit

    def gone(self, page_id):
        """Whether Notion itself shows a page as archived or in the trash. A refusal raises, 404 too: Notion says that also of a page it no longer shares with us."""
        page = self.applications.tracker._request('GET', f'pages/{page_id}')
        return bool(page.get('archived') or page.get('in_trash'))

    def one_reading(self):
        """While a record's page is read for the move, each of its blocks is asked for once (one_reading above)."""
        return one_reading(self.applications.tracker)

    def files_seen(self):
        """The pictures and files read on pages so far (files_seen above)."""
        return files_seen(self.applications.tracker)

    def beyond(self):
        """Pages whose own last edit does not tell whether what was read from them changed (beyond above): known once they were read."""
        return beyond(self.applications.tracker)


class Page:
    """One page's blocks, each level asked of Notion once."""

    def __init__(self, tracker, page_id):
        self.tracker, self.page_id, self.read = tracker, page_id, {}
        self.root = page_id   # a page inside this one keeps it

    def under(self, block_id):
        if block_id not in self.read:
            self.read[block_id] = [b for b in self.tracker._children(block_id) if not b.get('archived') and not b.get('in_trash')]
        return self.read[block_id]

    def kids(self, block):
        inside = block.get('children') or (block.get(block['type']) or {}).get('children')
        return inside if inside is not None else self.under(block['id']) if block.get('has_children') else []

    def carried(self, blocks):
        """The blocks in the kinds Markdown has: a link for a bookmark, text for an equation, what a fold holds for the fold."""
        for block in blocks:
            kind = block['type']
            body = block.get(kind) or {}
            if kind in FOLDS:
                yield from self.carried(self.kids(block))
            elif kind in LINKS and body.get('url'):
                yield _paragraph(body['url'], body['url'])
            elif kind == 'equation':
                yield _paragraph(body.get('expression') or '')
            elif kind in FILES and body.get('type') == 'external':
                url = (body.get('external') or {}).get('url') or ''
                yield _paragraph(url, url)
            elif kind not in PAGES:
                yield block
            if body.get('caption'):
                yield {'type': 'paragraph', 'paragraph': {'rich_text': body['caption']}}

    def markdown(self, blocks):
        return notion_blocks.to_markdown(list(self.carried(blocks)), children=lambda block_id: list(self.carried(self.under(block_id))))

    def everything(self, blocks=None):
        """Every block of the page, whatever it lies in; not the pages inside it. A page that shows what is kept elsewhere is noted in `tracker.beyond`."""
        for block in self.under(self.page_id) if blocks is None else blocks:
            if block['type'] in FILES:
                files_seen(self.tracker).setdefault(self.root, set()).add(block['id'])
            if block['type'] in PAGES or (block.get('synced_block') or {}).get('synced_from'):
                beyond(self.tracker).add(self.root)
            yield block
            if block['type'] not in PAGES:
                yield from self.everything(self.kids(block))

    def _with_inner(self):
        for block in self.everything():
            yield block
            if block['type'] == 'child_page':
                with contextlib.suppress(urllib.error.HTTPError):   # not handed out: its notes hold a link
                    yield from Page(self.tracker, block['id'])._with_inner()

    def files(self):
        """[(name, bytes, type)] of the files kept in Notion, each name once. The address is signed anew at every read: only its path names a file."""
        found = {}
        for block in self._with_inner():
            body = block.get(block['type']) or {}
            url = (body.get('file') or {}).get('url') if block['type'] in FILES else None
            if url:
                with urllib.request.urlopen(url, timeout=60) as response:
                    data, kind = response.read(), response.headers.get_content_type()
                name = body.get('name') or urllib.parse.unquote(urllib.parse.urlsplit(url).path.rsplit('/', 1)[-1]) or 'file'
                if not any(there == data and base_name == name for base_name, there, _ in found.values()):
                    found[named(found, name)] = (name, data, kind)
        return [(name, data, kind) for name, (_, data, kind) in found.items()]

    def _inside(self, block):
        """A page or a table inside this one, whole, under its title; a link to it when Notion does not hand it out."""
        title, tracker = (block.get(block['type']) or {}).get('title') or '', self.tracker
        try:
            if block['type'] == 'child_page':
                inner = Page(tracker, block['id'])
                inner.root = self.root
                said = [text := inner.markdown(inner.under(block['id'])), *inner.left(text)]
            else:
                said = []
                for row in tracker.query_database(block['id']):
                    inner = Page(tracker, row['id'])
                    inner.root = self.root
                    said += ['- ' + ' · '.join(f'{name}: {value}' for name, value in values(row)), text := inner.markdown(inner.under(row['id'])), *inner.left(text)]
        except urllib.error.HTTPError as error:
            if error.code not in (400, 403, 404):
                raise
            said = [_link(block['id'])]
        return '\n\n'.join(filter(None, [f'### {title}'.strip(' #') and f'### {title}', *said]))

    def left(self, text, counts=lambda block: True):
        """What of the page `text` does not hold: pages inside it, and words in no block that was carried. -> [Markdown]: it goes to the notes (move.py)."""
        have, found = words(text), []
        for block in self.everything():
            kind = block['type']
            body = block.get(kind) or {}
            if not counts(block):
                continue
            if kind in PAGES:
                found.append(self._inside(block))
                continue
            said = ' '.join([notion_blocks.plain_text(body.get('rich_text')), notion_blocks.plain_text(body.get('caption')),
                             body.get('expression') or '', (body.get('url') or '') if kind in LINKS else '',
                             *(notion_blocks.plain_text(cell) for cell in body.get('cells') or [])])
            if kind == 'unsupported':
                found.append(_link(self.page_id))
            elif not words(said) <= have:
                found.append(said.strip())
        return found


def job_page(store, app_id):
    """(sections, files, left) of a job's page: `store` is the Notion Applications, whose own reading of its sections stands."""
    page, sections, notes, current = Page(store.tracker, app_id), {}, [], None

    def keep(name, markdown):
        if markdown.strip() or name not in sections:
            sections[named(sections, name)] = markdown
    parts = []
    for block in page.under(app_id):
        kind = block['type']
        text = notion_blocks.plain_text((block.get(kind) or {}).get('rich_text'))
        if kind == 'toggle' and text.startswith('📥 '):
            continue   # a logged message: read below, as base.LOGGED
        if kind in ('heading_1', 'heading_2'):
            current = None
            if (block[kind] or {}).get('is_toggleable'):
                parts.append((text, page.kids(block)))
            else:
                current = []
                parts.append((text, current))
        elif kind == 'child_database':
            current = None
        else:
            (notes if current is None else current).append(block)
    for name, blocks in parts:
        keep(name, notion_blocks.to_record(blocks) if name in base.RECORD_SECTIONS else
             notion_blocks.to_lines(blocks) if name == base.JOB_ANSWERS_SECTION else page.markdown(blocks))
    if page.markdown(notes).strip():
        keep(NOTES, page.markdown(notes))
    logged = [b for b in page.under(app_id) if b['type'] == 'toggle' and notion_blocks.plain_text(b['toggle'].get('rich_text')).startswith('📥 ')]
    if logged:
        keep(base.LOGGED, '\n\n'.join(base.entry_appended('', notion_blocks.plain_text(b['toggle'].get('rich_text')), page.markdown(page.kids(b))) for b in logged))
    return sections, page.files(), page.left('\n'.join([*sections, *sections.values()]))


def text_page(store, name):
    """(Markdown, left, files [(name, bytes, type)]) of the Profile, the answers or the form knowledge."""
    page_id = store._page(name)
    if not page_id:
        return '', [], []
    page = Page(store.tracker, page_id)
    markdown = page.markdown(page.under(page_id))
    return markdown, page.left(markdown), page.files()


def own_columns(stores, seen=None):
    """Columns a person added to one of our tables and filled in: {page id: ["column: value"]}. The store has no place for them: they go to the notes.
    `seen`: filled with {page id: last edit} as these words were read, so that the look after the move (move_since.py) counts an edit made from here on."""
    found, jobs = {}, {}
    for spec_name, entity in (('NOTION_APPLICATIONS_DB', 'applications'), ('NOTION_EVENTS_DB', 'events'), ('NOTION_MATCHES_DB', 'matches'),
                              ('NOTION_INTERVIEWS_DB', 'interviews'), ('NOTION_EMPLOYERS_DB', 'employers')):
        spec = json.loads(SCHEMA.read_text(encoding='utf-8'))['databases'][spec_name]
        ours = {*spec['columns'], *(spec.get('retired') or ())}
        for page in stores.applications.tracker.query_database(getattr(stores, entity).database_id):
            mine = [f'{column}: {value}' for column, value in values(page) if column not in ours]
            if seen is not None:
                seen[page['id']] = page.get('last_edited_time') or ''
            if entity == 'applications':
                jobs[page['id']] = dict(values(page))
            elif entity == 'events':
                mine += _own_title(dict(values(page)), page, jobs)
            if mine:
                found[page['id']] = mine
    return found


def _own_title(said, page, jobs):
    """["Event: …"] when an event's title is not the one the app builds from its fields (Notion's Events._title): the person wrote it, and no other store has a title."""
    title, kind = said.get('Event', ''), said.get('Kind', '')
    linked = (page['properties'].get('Application') or {}).get('relation') or [{}]
    job = jobs.get(linked[0].get('id'), {})
    built = {f'{kind} · {name}'[:200] for name in (job.get('Company'), job.get('Job'), 'application') if name}
    return [] if not title or title in built or title.startswith('Which job? · ') else [f'Event: {title}']


def _said(value):
    """Every word a record holds, whatever its fields hold them in."""
    if isinstance(value, dict):
        return '\n'.join(f'{name}\n{str(name).replace("_", " ").capitalize()}\n{_said(each)}' for name, each in value.items())   # the heading too, as the app writes it on the page
    return '\n'.join(map(_said, value)) if isinstance(value, (list, tuple)) else str('' if value is None else value)


class TypedByHand:
    """What people typed on the pages of our tables' rows (events, found jobs, employers, insights, runs), where no store reads it: it goes to the notes.
    The app writes on some of these pages too (a run's own notes). Notion says who last changed a block and whether that is a person or an app (any app: a
    workspace connected anew has another one), so those are told apart; when it does not say, they come too: too much is safe, too little is not."""

    def __init__(self, tracker):
        self.tracker, self.apps = tracker, {}

    def _by_app(self, block):
        who = (block.get('last_edited_by') or {}).get('id')
        if who and who not in self.apps:
            try:
                self.apps[who] = self.tracker._request('GET', f'users/{who}').get('type') == 'bot'
            except urllib.error.HTTPError as error:
                if error.code not in (400, 403, 404):
                    raise
                self.apps[who] = False   # this connection may not ask who it is
        return self.apps.get(who, False)

    def left(self, row):
        if any(row['id'] in ids for ids in untouched(self.tracker).values()):
            return []
        return Page(self.tracker, row['id']).left(_said(row), lambda block: not self._by_app(block))


def missing(tracker, page_id, text):
    """What a record's own page holds that `text` does not (an interview the person wrote beside)."""
    return Page(tracker, page_id).left(text)

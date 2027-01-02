"""Rows that stand for one thing, made one for a store that holds each once (src/stores/move.py). Notion lets a job, a found job or an employer be there twice.

Decided by the Coordinator (1 Jan 2027): nobody is asked. Of two rows of one job the furthest stage and the earliest "sent" win; notes, sections and files of both go to
the one that stays, what pointed at the other points at it, and the result names the jobs joined. Guard: tests/unit/stores/test_store_move.py."""
from ..notion import dedupe
from . import base
from .notion_page import named
from .sqlite_rows import file_name, numbered, same_place

# How far an application came. A stage not here (a person's own) counts as just above Saved.
STAGES = ('', 'Dismissed', 'Closed', 'Saved', 'Recruiter lead', 'Kit ready', 'Applying', 'Applied', 'Confirmation received', 'No response', 'Screening',
          'Interview scheduling', 'Interview scheduled', 'Interviewing', 'Withdrawn', 'Rejected', 'Offer')
BLANK = ('', None, False, [], {})


def _far(row):
    return STAGES.index(row['stage'] or '') if (row['stage'] or '') in STAGES else STAGES.index('Saved') + 0.5


def _grouped(rows, key):
    groups = {}
    for row in rows:
        groups.setdefault(key(row), []).append(row)
    return groups


def _filled(best_first):
    """The first row, its empty fields from the next ones."""
    row = dict(best_first[0])
    for other in best_first[1:]:
        row.update({name: value for name, value in other.items() if row.get(name) in BLANK and value not in BLANK})
    return row


def one_job(rows):
    """The one row for several of the same job."""
    best = sorted(sorted(rows, key=lambda r: str(r['updated_at'] or ''), reverse=True), key=_far, reverse=True)
    row = _filled(best)
    for name in ('applied_on', 'created_at'):
        row[name] = min((r[name] for r in rows if r[name]), default=row[name])
    row['notes'] = '\n\n'.join(dict.fromkeys(str(r['notes']).strip() for r in best if str(r['notes'] or '').strip()))
    return row


def jobs(rows):
    """-> (rows, each job once; {kept id: [ids it was made of, its own first]}; [{title, company, rows}] of the joined)."""
    out, made_of, joined = [], {}, []
    for same in _grouped(rows, base.row_key).values():
        row = one_job(same) if len(same) > 1 else same[0]
        out.append(row)
        made_of[row['id']] = [row['id'], *(r['id'] for r in same if r['id'] != row['id'])]
        if len(same) > 1:
            joined.append({'title': row['title'], 'company': row['company'], 'rows': len(same)})
    return out, made_of, joined


def _add_file(files, name, data, kind):
    """Under the name every store will keep it (sqlite_rows.kept_name), or the move never compares equal. The same file under the same name: once."""
    taken = {same_place(each): each for each in files}
    clean = file_name(name)
    free, number = clean, 1
    while (other := taken.get(same_place(free))) is not None:
        if other == free and files[other][0] == data:
            return
        number += 1
        free = numbered(clean, number)
    files[free] = (data, kind)


def parts(pages):
    """(sections, files) of several pages of one job: the same once, another under the same name as "name (2)"."""
    sections, files = {}, {}
    for page_sections, page_files in pages:
        for name, markdown in page_sections.items():
            if sections.get(name) != markdown and not (name in sections and not markdown.strip()):
                sections[named(sections, name)] = markdown
        for name, data, kind in page_files:
            _add_file(files, name, data, kind)
    return sections, [(name, data, kind) for name, (data, kind) in files.items()]


def matches(rows):
    """Each found job once: the further status, then the newest score, as the workspace's own clean-up keeps them (src/notion/dedupe.py)."""
    best = lambda r: (dedupe.STATUS_RANK.get(r['status'], 0), str(r['scored'] or ''), str(r['last_update'] or ''))
    return [_filled(sorted(same, key=best, reverse=True)) for same in _grouped(rows, base.row_key).values()]


def employers(rows):
    """Each employer once: the watched one, its empty fields from the others."""
    return [_filled(sorted(same, key=lambda r: bool(r['active']), reverse=True)) for same in _grouped(rows, lambda r: r['name'].casefold()).values()]

"""The Profile's "Notes from Notion" block: kept on the page for the person, left out of what the AI reads.

Why (2 Jan 2027): a move puts what no field holds, from every Notion page, under this heading of the Profile (src/stores/move.py). The AI never read it in Notion; read as
the Profile, a recruiter's salary figure or an interview remark could answer a form. Invariant: only reading leaves it out, nothing is removed or rewritten.
The app's side: desktop/lib/notes-aside.js. Guard: tests/unit/stores/test_profile_notes.py.
"""
import re

TITLE = 'Notes from Notion'   # src/stores/notion_page.py NOTES


def without_notes(markdown):
    """`markdown` without the block: from its heading to the next heading of the same or a higher level."""
    if TITLE not in (markdown or ''):
        return markdown
    kept, inside = [], False
    for line in markdown.split('\n'):
        heading = re.match(r'(#{1,2})\s+(.*)', line)
        if heading:
            inside = heading[1] == '##' and heading[2].strip() == TITLE
        if not inside:
            kept.append(line)
    return '\n'.join(kept)


def headings_under(note):
    """A note's own headings, put below the block's: one of them at its level would end the block early."""
    return re.sub(r'^#{1,2}(?=\s)', '###', note, flags=re.M)

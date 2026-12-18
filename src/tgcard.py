"""One look for every Telegram message Jobadabra sends (Telegram HTML).

    <emoji> <b>Title</b>            a bold title, one emoji at most
    plain subtitle · counts         what the message is about, plain text with " · "

    <b>Heading</b>                  blocks separated by one blank line: a bold heading,
    plain lines under it            then plain lines; "Label: value" for facts

No italics for content, no emoji per line, no scores in emoji. Build with card()/block().
"""
import re
from html import escape


def block(heading, *lines):
    """A bold heading and plain lines. `heading` and `lines` are already-escaped HTML; empty lines are dropped."""
    return '\n'.join([f'<b>{heading}</b>' if heading else '', *[l for l in lines if l]]).strip('\n')


def fact(label, value):
    """'Label: value' with the label in bold ('' when there is no value)."""
    return f'<b>{escape(label)}:</b> {escape(str(value))}' if value not in (None, '') else ''


def card(title, subtitle='', blocks=(), emoji='', footer=''):
    """title/subtitle are plain text (escaped here); blocks and footer are HTML built with block()."""
    head = f"{emoji + ' ' if emoji else ''}<b>{escape(title)}</b>" + (f'\n{escape(subtitle)}' if subtitle else '')
    return '\n\n'.join([head, *[b for b in blocks if b], *([footer] if footer else [])])


def dot(*parts):
    """Join the non-empty parts with ' · '."""
    return ' · '.join(str(p) for p in parts if p not in (None, ''))


# The words of one item line, the same rules as desktop/lib/tg-text.js (owner, 19 Dec 2026, via coordinator 27: every message "reads clean and scans in 2-3 seconds").
TITLE_MAX = 48
_SEPARATOR = r'\s+[-–—|·]\s+|,\s+|\s+\('
_MACHINE = re.compile(r'^[\w.-]*[._][\w.-]*\d[\w.-]*$|^[\w-]+(\.[\w-]+){2,}$')


def short_title(title, most=TITLE_MAX):
    """A title for one line: whole when it fits; else its tail dropped at the last separator that makes it fit; else cut at a word with '…'."""
    text = re.sub(r'\s+', ' ', str(title or '')).strip()
    if len(text) <= most:
        return text
    pieces = re.split(f'(?={_SEPARATOR})', text)
    for keep in range(len(pieces) - 1, 0, -1):
        head = ''.join(pieces[:keep]).strip()
        if 8 <= len(head) <= most:
            return head
    cut = text[:most - 1]
    space = cut.rfind(' ')
    return re.sub(r'[\s,;:(\-–—|·]+$', '', cut[:space] if space > most / 2 else cut) + '…'


def company(name):
    """A company as a person reads it: a lower-case board slug gets its capital; a system's id is no name (''). Names with their own capitals stay."""
    text = re.sub(r'\s+', ' ', str(name or '')).strip()
    if not text or (' ' not in text and _MACHINE.match(text)):
        return ''
    return text[0].upper() + text[1:] if text == text.lower() and text[0].isalpha() else text


def places(text):
    """'Amsterdam, Netherlands; Berlin, Germany; Remote' -> 'Amsterdam +2'; one place stays whole."""
    seen = list(dict.fromkeys(part.strip() for part in str(text or '').split(';') if part.strip()))
    if len(seen) < 2:
        return seen[0] if seen else ''
    return f"{seen[0].split(',')[0].strip()} +{len(seen) - 1}"

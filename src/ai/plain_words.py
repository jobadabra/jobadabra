"""What the AI wrote for a person to read or send, without the marks it copied from the stored Markdown it was given (a letter, a form's answers, a review).
Why (2 Jan 2027, the first moved account): a text moved from Notion keeps a backslash before its special characters ("C1 \\[language\\]") and its addresses as links
("[a@b.c](mailto:a@b.c)"). The prompts keep that text, as each score is tied to it, so the AI may copy a mark into a letter; nothing after it took it out.
Only a piece that stands in the given text is undone: a path, a regular expression or a formula someone wrote stays as it is. Guarded by tests/unit/ai/test_plain_words.py."""
import re

ESCAPED = re.compile(r'\\([\\*`\[\]#>|+.)▸-])')
STORED = re.compile(r'(?:[^\\]|\\[\\*`\[\]#>|+.)▸-])+')   # every backslash in it is the store's own: "C:\Users" as typed is not
LINK = re.compile(r'\\.|\[((?:\\.|[^\[\]\\])*)\]\(([^)\s]*)\)')   # an escaped bracket first: it opens no link ("\[language\], [a@b.c](mailto:a@b.c)")
NAMES = ('field', 'question')   # the form's own words: they find the field again
EDGES = '.,;:!?()"\''   # what a sentence puts round a copied piece


def _unescaped(text):
    return ESCAPED.sub(r'\1', text)


def _address(text):
    return re.sub(r'/$', '', re.sub(r'^(?:mailto:|tel:|https?://)', '', text, flags=re.I)).lower()


def words(text):
    """A stored text's words, by the app's rule (asWords, desktop/lib/store/markdown-page.js): a linked address is the address, a link with a name stays as written."""
    return _unescaped(LINK.sub(lambda link: link[1] if link[1] is not None and _address(_unescaped(link[1])) == _address(link[2]) else link[0], text))


def _marked(source):
    """{piece of the stored text: its words} for each link of an address and each word with a mark."""
    links = {link[0] for link in LINK.finditer(source) if link[1] is not None}
    pieces = links | {word.strip(EDGES) for word in LINK.sub(lambda link: ' ' if link[0] in links else link[0], source).split() if '\\' in word}
    return {piece: words(piece) for piece in pieces if re.search(r'\w', piece) and STORED.fullmatch(piece) and words(piece) != piece}


def clean(value, *sources):
    """An AI answer (dicts, lists, strings) with every marked piece it copied from `sources`, the stored texts it was given, as words. The form's own names stay."""
    marked = {}
    for source in sources:
        marked.update(_marked(source or ''))
    if not marked:
        return value
    copied = re.compile(r'(?<![\w\\])(?:' + '|'.join(re.escape(piece) for piece in sorted(marked, key=len, reverse=True)) + r')(?![\w\\])')

    def walk(item):
        if isinstance(item, str):
            return copied.sub(lambda found: marked[found[0]], item)
        if isinstance(item, list):
            return [walk(each) for each in item]
        if isinstance(item, dict):
            return {key: each if key in NAMES else walk(each) for key, each in item.items()}
        return item
    return walk(value)

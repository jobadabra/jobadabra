"""Removing a row by its name from a SQLite table: the person's "Remove this board" (desktop/lib/job-boards-handlers.js). Apart from sqlite.py, which is at its 500-line cap."""
import re


class ByName:
    """For a table whose rows have a name_key column (employers)."""

    def remove(self, name):
        """Deletes the row of this name, compared without case; no such row: nothing happens."""
        with self.db:
            self.db.execute(f'DELETE FROM {self.table} WHERE name_key = ?', (name.casefold(),))


def file_name(name, limit=120):
    """A job file's name that every system can write. Why (31 Dec 2026, Sentry APP-7M): a CV named after a job title with | ? " < > * could not be written on Windows. The extension is kept."""
    clean = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', '-', str(name or '')).strip().rstrip('. ')
    if len(clean) > limit:
        stem, dot, ending = clean.rpartition('.')
        clean = f'{stem[:limit - len(ending) - 1].rstrip()}.{ending}' if dot and len(ending) <= 8 else clean[:limit].rstrip('. ')
    if re.fullmatch(r'(?i)(con|prn|aux|nul|com\d|lpt\d)(\..*)?', clean):   # Windows' own device names, with or without an extension
        clean = f'_{clean}'
    return clean or 'file'

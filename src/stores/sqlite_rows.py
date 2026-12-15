"""Removing a row by its name from a SQLite table: the person's "Remove this board" (desktop/lib/job-boards-handlers.js). Apart from sqlite.py, which is at its 500-line cap."""


class ByName:
    """For a table whose rows have a name_key column (employers)."""

    def remove(self, name):
        """Deletes the row of this name, compared without case; no such row: nothing happens."""
        with self.db:
            self.db.execute(f'DELETE FROM {self.table} WHERE name_key = ?', (name.casefold(),))

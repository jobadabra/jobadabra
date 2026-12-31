"""The local database's own random id, made once and kept inside it: the upload to our servers takes a new, empty database for another store (desktop/lib/store-push.js)."""
import uuid


def database_id(db):
    """This database's id: the same after a copy or a backup of the file, another for a database made anew."""
    with db:
        db.execute('CREATE TABLE IF NOT EXISTS store_identity (key INTEGER PRIMARY KEY CHECK (key = 1), id TEXT NOT NULL)')
        db.execute('INSERT OR IGNORE INTO store_identity (key, id) VALUES (1, ?)', (uuid.uuid4().hex,))
    return db.execute('SELECT id FROM store_identity').fetchone()[0]

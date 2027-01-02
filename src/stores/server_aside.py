"""The changes the account would not take (src/stores/server.py Sync): kept, named by job and by what was changed, sent again or dropped when the person says.
Only the person drops one, and only while the account can be read, so the row comes back as the account holds it. Guard: tests/unit/stores/test_store_server_aside.py.
"""
import json
import uuid

JOINED = '\x1f'
# The site's `why` for a refusal that is our own fault (a shape or a size it never takes): reported, without content. Anything else is ordinary.
OURS = {'invalid': 'invalid', 'not kept': 'not-kept', 'file route': 'file-route', 'too large': 'too-large'}


# The site's limits (ONE-DATABASE-API.md, Limits): a record, and a file.
RECORD_MAX, FILE_MAX = 1_000_000, 10_000_000
TEXT_FIELDS = ('markdown', 'notes')


class Aside:
    def _put_aside(self, row, op, answer):
        """Keeps a refused change. What was last seen of the row goes back to what the account holds, so a later, smaller edit is sent as a change of that
        and not of the refused value (a text keeps it: collect() would send the refused file again at every write)."""
        table, key = row['tbl'], row['key']
        _, _, seen = self._seen(table, key)
        was = op.get('was') or {}
        new = op.get('base') == 0 and not any(was.values())
        theirs = None if new or seen is None else {**{name: value for name, value in seen.items() if name not in op.get('set', {}) or name in was}, **was}
        if table != 'texts':
            self.db.execute('UPDATE sync_seen SET data = ? WHERE tbl = ? AND key = ?',
                            (None if theirs is None else json.dumps(theirs, ensure_ascii=False), table, key))
        self.db.execute('INSERT INTO sync_aside (op, answer) VALUES (?, ?)', (json.dumps({**op, '_at': [table, key], '_was': theirs}), json.dumps(answer)))

    def _take_theirs(self, row, op):
        """The account held a newer value: it wins, with no question. What was to be sent goes to a file, and the next reading brings the account's row."""
        (self.folder / f'newer-{uuid.uuid4().hex[:8]}.json').write_text(json.dumps(op, ensure_ascii=False), encoding='utf-8')
        if row['tbl'] != 'texts':
            self.db.execute('UPDATE sync_seen SET data = NULL WHERE tbl = ? AND key = ?', (row['tbl'], row['key']))
        self._set_mark('upto', 0)

    def _went(self, row, op):
        """A change of a row got through: an older refusal of the same fields has nothing left to say."""
        for found in self.db.execute('SELECT seq, op FROM sync_aside').fetchall():
            old = json.loads(found['op'])
            if old.get('_at') == [row['tbl'], row['key']] and set(old.get('set') or {}) <= set(op.get('set') or {}):
                self.db.execute('DELETE FROM sync_aside WHERE seq = ?', (found['seq'],))

    def state(self):
        """For the screen: what still waits to be sent, how much was refused, and why nothing goes if it does not."""
        def count(table):
            return self.db.execute(f'SELECT COUNT(*) FROM {table}').fetchone()[0]
        return {'waiting': count('sync_queue') + count('sync_files_waiting'), 'refused': count('sync_aside'),
                'signed_out': bool(self._mark('out', False)), 'not_here': self.not_here}

    def _job_of(self, table, key):
        """-> 'Title · Company' of the job a change belongs to, '' for a change of no job."""
        if table == 'matches':
            found = self.db.execute('SELECT data FROM matches WHERE url_key = ?', (key,)).fetchone()
            record = json.loads(found['data']) if found else None
        else:
            app_id = key.split(JOINED)[0]
            if table in ('events', 'interviews'):
                app_id = (self._current(table, key) or {}).get('app_id') or ''
            record = self.stores.applications.by_id(app_id)
        return ' · '.join(filter(None, [(record or {}).get('title'), (record or {}).get('company')]))

    def refused(self):
        """-> [{id, table, job, fields, name, why, ours}]: which changes the account did not take. `ours`: the code to report, '' when it is ordinary."""
        out = []
        for row in self.db.execute('SELECT seq, op, answer FROM sync_aside ORDER BY seq').fetchall():
            op, answer = json.loads(row['op']), json.loads(row['answer'])
            table, key = op.get('_at') or [op.get('table'), op.get('app_id', '')]
            why = answer.get('why') or answer.get('status') or ''
            if why == 'invalid' and len(row['op'].encode('utf-8')) > RECORD_MAX:
                why = 'too large'
            name = op.get('name') or (key.split(JOINED, 1)[1] if table == 'sections' else key if table in ('texts', 'settings') else '')
            limit = (FILE_MAX if table == 'files' else RECORD_MAX) // 1_000_000 if why == 'too large' else 0
            text = '\n\n'.join(value for field, value in (op.get('set') or {}).items() if field in TEXT_FIELDS and isinstance(value, str) and value)
            out.append({'id': row['seq'], 'table': table, 'job': self._job_of(table, key), 'fields': sorted(op.get('set') or {}), 'name': name,
                        'why': why, 'limit': limit, 'text': text, 'ours': '' if table == 'files' else OURS.get(why, '')})
        return out

    def _aside(self, seq):
        found = self.db.execute('SELECT op FROM sync_aside WHERE seq = ?', (seq,)).fetchone()
        return json.loads(found['op']) if found else None

    def retry(self, seq):
        """Sends what the row holds now (the person may have made it smaller). -> whether the account has taken everything that was waiting."""
        op = self._aside(seq)
        if op is None:
            return True
        with self.db:
            self.db.execute('DELETE FROM sync_aside WHERE seq = ?', (seq,))
            if '_at' not in op:
                self.db.execute('INSERT OR IGNORE INTO sync_files_waiting (app_id, name) VALUES (?, ?)', (op['app_id'], op['name']))
            elif op['_at'][0] == 'texts':
                self.db.execute('UPDATE sync_seen SET data = ? WHERE tbl = ? AND key = ?',
                                (None if op['_was'] is None else json.dumps(op['_was'], ensure_ascii=False), *op['_at']))
            else:
                self.db.execute('INSERT INTO sync_dirty (tbl, key) VALUES (?, ?)', op['_at'])
        return not self.flush()

    def drop(self, seq):
        """Forgets a refused change: the row here becomes what the account holds. -> False when the account cannot be read now (nothing is dropped)."""
        op = self._aside(seq)
        if op is None:
            return True
        if not self.refresh():
            return False
        if '_at' not in op:   # a file: it stays on this computer and is not sent
            self._forget_aside(seq)
            return True
        table, key = op['_at']
        with self.db:
            self.db.execute('DELETE FROM sync_seen WHERE tbl = ? AND key = ?', (table, key))
            self._set_mark('upto', 0)
        if not self.refresh():
            return False
        if self._seen(table, key)[2] is None and table != 'texts':
            with self._unnoted():
                self._apply(table, key, None)   # the account never had it
        self._forget_aside(seq)   # last: not reached in between, it is still on the list to be dropped again
        return True

    def _forget_aside(self, seq):
        with self.db:
            self.db.execute('DELETE FROM sync_aside WHERE seq = ?', (seq,))

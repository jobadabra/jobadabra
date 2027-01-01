"""The cloud search on the account database (SEARCH_STORE=database): two searches through rows do what two searches with the state file do, and a run stopped
in the middle leaves nothing half-written. A made-up store that follows ONE-DATABASE-API.md "The server's own work"."""
import http.server
import json
import os
import sqlite3
import tempfile
import threading
import unittest
from contextlib import closing
from pathlib import Path
from unittest import mock

from src import digest, hosted_database, hosted_rows, hosted_run, store
from src.ai import enrich, place_triage, score
from src.ai.place_triage import norm
from src.sources import added_boards, describe
from src.stores import matches_sync

NOW = '2027-01-01T10:00:00+00:00'
SEARCH = json.loads(next(hosted_run.DEFAULT_CONFIG.glob('search*.json')).read_text())


def job(n, **more):
    return {'url': f'https://example.test/jobs/{n}', 'title': f'Site Reliability Engineer {n}', 'company': f'Example {n}', 'location': 'Geneva',
            'description': f'Run the platform of team {n}.', **more}


MOVED_ROWS = [{'table': 'texts', 'id': 'profile', 'rev': 1, 'data': {'markdown': 'A person who runs platforms.'}},
              {'table': 'settings', 'id': 'search', 'rev': 1, 'data': SEARCH}]


class FakeSite(http.server.BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, code, body=b''):
        self.send_response(code)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        site = self.server
        if self.path.endswith('/config'):
            return self.reply(200, json.dumps({'search': SEARCH, 'profile': 'A person who runs platforms.', 'cv': ''}).encode())
        return self.reply(200, site.state) if site.state else self.reply(404)

    def do_PUT(self):
        self.server.state = self.rfile.read(int(self.headers['Content-Length']))
        self.reply(200)

    def do_POST(self):
        site, body = self.server, json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        if self.path.endswith('/result'):
            site.posted.append(body)
            return self.reply(200, b'{"ok": true}')
        if self.path.endswith('/memory'):
            if 'ops' not in body:
                rows = [{'table': t, 'kind': k, 'key': key, 'data': data} for (t, k, key), data in sorted(site.memory.items())]
                at = int(body.get('after') or 0)
                return self.reply(200, json.dumps({'rows': rows[at:at + 50], **({'next': str(at + 50)} if at + 50 < len(rows) else {})}).encode())
            if getattr(site, 'memory_refused', False):
                return self.reply(403, b'{"error": "no consent"}')
            if site.bodies_left is not None:
                if not site.bodies_left:
                    return self.reply(403, b'{"error": "no consent"}')
                site.bodies_left -= 1
            held = site.held.setdefault(body['save'], [])
            held.extend(body['ops'])
            if body.get('commit'):   # all or nothing
                for op in site.held.pop(body['save']):
                    place = (op['table'], op['kind'], op['key'])
                    site.memory.pop(place, None) if op.get('delete') else site.memory.__setitem__(place, op['data'])
            return self.reply(200, b'{"ok": true}')
        ops = body.get('ops', [])
        if 'save' in body:   # one save: applied on its commit, all or nothing
            if site.bodies_left is not None and ops:
                if not site.bodies_left:
                    return self.reply(403, b'{"error": "no consent"}')
                site.bodies_left -= 1
            site.held.setdefault(body['save'], []).extend(ops)
            ops = site.held.pop(body['save']) if body.get('commit') else []
        for op in ops:   # /api/store/run: a link or a name is one record
            name = op.get('urlKey') or op['set'].get('name', '').casefold() or op['id']
            rows = site.records.setdefault(op['table'], {})
            row_id = op['id'] or name
            rows[row_id] = (rows.get(row_id, (0, {}))[0] + 1, {**rows.get(row_id, (0, {}))[1], **op['set']})
        changes = [{'table': t, 'id': i, 'rev': rev, 'deleted': False, 'data': data} for t, rows in site.records.items() for i, (rev, data) in rows.items()]
        self.reply(200, json.dumps({'changes': changes + MOVED_ROWS if 'since' in body else [], 'rev': 1, 'more': False, **({'moved': True} if 'since' in body else {})}).encode())


def searcher(found, scored):
    """A search with fakes for the network and the AI: writes what it found, asks a score only for jobs with none, lists the new ones and a new employer."""
    def search(env):
        with mock.patch.dict(os.environ, env):
            db = store.connect(Path(env['JOBADABRA_DATA_DIR']) / 'jobs.sqlite')
            stores = hosted_database._open(Path(env['JOBADABRA_DATA_DIR']).parent)
            for item in found:
                store.upsert_job(db, item, 'Example board', now=NOW)
            db.executescript(score.SCORES_TABLE)
            candidates = [{**dict(row), 'description': row['description']} for row in db.execute('SELECT * FROM jobs ORDER BY id')]
            for one in score.pending_jobs(db, candidates, 'A person who runs platforms.', 60, scope='new'):
                scored.append(one['url'])
                db.execute('INSERT INTO scores (job_id, scorer_version, input_hash, model, created_at, data_json) VALUES (?, 1, ?, ?, ?, ?)',
                           (one['id'], 'h', 'fake', NOW, json.dumps({'score': 80})))
                stores.matches.upsert({'url': one['url'], 'title': one['title'], 'company': '', 'fit': 80, 'reason': 'fits', 'status': 'Open'})
                stores.employers.add({'name': f"Employer of {one['title']}"})
            db.commit()
            db.close()
            stores.matches.db.close()
        return 0
    return search


class Rows(unittest.TestCase):
    def setUp(self):
        self.server = http.server.HTTPServer(('127.0.0.1', 0), FakeSite)
        self.server.state, self.server.posted, self.server.memory, self.server.held, self.server.records, self.server.bodies_left = None, [], {}, {}, {}, None
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)
        self.site = f'http://127.0.0.1:{self.server.server_port}'

    def run_once(self, found, database, scored):
        with mock.patch.dict(os.environ, {'SEARCH_STORE': 'database' if database else ''}):
            body = hosted_run.run(self.site, 'HR1.r.t', Path(tempfile.mkdtemp()), search=searcher(found, scored))
        return body['status'], sorted((m['url'], m.get('description', ''), m.get('source', '')) for m in body['matches'])

    def two_searches(self, database):
        self.server.state, self.server.memory, self.server.records = None, {}, {}
        scored = []
        first = self.run_once([job(1), job(2)], database, scored)
        second = self.run_once([job(2), job(3)], database, scored)
        return first, second, scored

    def test_two_searches_through_rows_find_score_and_mail_what_two_with_the_file_do(self):
        with_file, with_rows = self.two_searches(False), self.two_searches(True)
        self.assertEqual(with_rows, with_file)
        self.assertEqual(with_rows[1], ('ok', [(job(3)['url'], job(3)['description'], 'Example board')]))   # the second search mails only the new job
        self.assertEqual(len(with_rows[2]), 3)   # and no job is paid for twice
        self.assertIsNone(self.server.state)   # no state file in database mode
        self.assertEqual(len([k for k in self.server.memory if k[0] == hosted_rows.SEEN]), 3)

    def test_a_match_carries_its_posting_text_until_it_is_dismissed_and_old(self):
        self.two_searches(True)
        matches = self.server.records['matches']
        self.assertEqual(sorted(data['posting_text'] for _, data in matches.values()), sorted(job(n)['description'] for n in (1, 2, 3)))
        row_id = sorted(matches)[0]
        rev, data = matches[row_id]
        matches[row_id] = (rev, {**data, 'status': 'Dismissed', 'last_update': '2000-01-01T00:00:00+00:00'})   # the person's dismissal, long ago
        self.run_once([job(3)], True, [])
        self.assertEqual(matches[row_id][1]['posting_text'], '')
        self.assertEqual([data['posting_text'] == '' for _, data in matches.values()].count(True), 1)

    def test_an_application_already_in_the_memory_does_not_stop_the_next_run(self):
        self.server.records = {'applications': {'a1': (1, {'url': job(1)['url'], 'stage': 'Applied', 'title': 'Role 1', 'company': 'Example'})}}
        self.assertEqual(self.run_once([job(1), job(2)], True, [])[0], 'ok')
        self.assertEqual(self.run_once([job(2)], True, [])[0], 'ok')

    def test_a_first_run_with_an_old_state_file_keeps_one_application_and_sends_what_the_account_lacks(self):
        folder = Path(tempfile.mkdtemp())
        records = {'applications': {'a1': (1, {'url': job(1)['url'], 'stage': 'Applied', 'title': 'Role 1', 'company': 'Example'})}}
        hosted_database.take_records(folder, records)   # the state file: this application, and a match and an employer the account never got
        stores = hosted_database._open(folder)
        stores.matches.upsert({'url': job(2)['url'], 'title': 'Role 2', 'company': 'Example', 'fit': 80, 'status': 'Open'})
        stores.employers.add({'name': 'Old Employer'})
        stores.matches.db.close()
        before = hosted_database.take_records(folder, records)
        ops = {op['table']: op for op in hosted_database.record_ops(folder, before, records)}
        with closing(sqlite3.connect(folder / 'data' / 'tracker.sqlite')) as db:
            self.assertEqual(db.execute('SELECT stage FROM applications').fetchall(), [('Applied',)])
        self.assertEqual((ops['matches']['base'], ops['matches']['set']['title'], ops['matches']['set']['fit']), (0, 'Role 2', 80))
        self.assertEqual((ops['employers']['base'], ops['employers']['set']['name']), (0, 'Old Employer'))

    def test_a_read_that_says_more_and_stands_still_stops_with_an_error(self):
        with self.assertRaisesRegex(RuntimeError, 'did not move past 7'):
            hosted_database.read_records('https://example.test', 'HR1.r.t', lambda url, token, body: {'changes': [], 'rev': 7, 'more': True})

    def test_a_memory_read_whose_cursor_stands_still_stops_with_an_error(self):
        pages = iter([{'rows': [], 'next': 'a'}, {'rows': [], 'next': 'a'}])   # a third ask would end the iterator, not the test run
        with self.assertRaisesRegex(RuntimeError, 'did not move past a'):
            hosted_database.read_memory('https://example.test', 'HR1.r.t', lambda url, token, body: next(pages))

    def test_a_memory_save_refused_after_the_records_is_made_good_by_the_next_run(self):
        self.server.memory_refused = True
        status, mailed = self.run_once([job(1), job(2)], True, [])
        self.assertEqual((status, len(mailed)), ('failed', 2))   # the jobs still go with the failed result
        self.assertEqual((len(self.server.records['matches']), self.server.memory), (2, {}))
        self.server.memory_refused = False
        status, mailed = self.run_once([job(1), job(2)], True, [])
        self.assertEqual((status, mailed), ('ok', []))   # not mailed twice
        self.assertTrue(self.server.memory)
        self.assertEqual((len(self.server.records['matches']), len(self.server.records['employers'])), (2, 2))

    def test_a_board_the_person_removed_stays_out_of_the_search_though_the_account_still_holds_its_row(self):
        self.server.records = {'employers': {'b1': (1, {'name': 'Old board', 'kind': added_boards.KIND, 'origin': added_boards.ORIGIN, 'active': True,
                                                        'careers_url': 'https://boards.example.test/jobs', 'feed': 'https://boards.example.test/jobs'})}}
        searched = []

        def search(env):
            stores = hosted_database._open(Path(env['JOBADABRA_DATA_DIR']).parent)
            searched.extend(row['name'] for row in stores.employers.list())
            stores.matches.db.close()
            return 0
        with mock.patch.dict(os.environ, {'SEARCH_STORE': 'database'}):
            hosted_run.run(self.site, 'HR1.r.t', Path(tempfile.mkdtemp()), search=search)
        self.assertEqual(searched, [])

    def test_seeing_a_job_again_does_not_rewrite_it(self):
        folder = Path(tempfile.mkdtemp())

        def seen_at(when):
            db = store.connect(folder / 'data' / 'jobs.sqlite')
            store.upsert_job(db, job(1), 'Example board', now=when)
            db.commit()
            db.close()
            return hosted_rows.dump(folder, hosted_rows.datetime.fromisoformat(NOW))
        first, second = seen_at(NOW), seen_at('2027-01-02T10:00:00+00:00')
        self.assertNotIn(hosted_rows.SEEN, [op['table'] for op in hosted_rows.changes(first, second)])
        again = Path(tempfile.mkdtemp())
        hosted_rows.build(again, second)
        self.assertEqual(hosted_rows.dump(again, hosted_rows.datetime.fromisoformat(NOW)), second)   # and the date comes back

    def test_a_save_stopped_in_the_middle_leaves_the_memory_as_it_was(self):
        self.run_once([job(1)], True, [])
        before = dict(self.server.memory)
        self.server.bodies_left = 1   # the second memory body is refused: the yes was taken back
        status, _ = self.run_once([job(n) for n in range(2, 260)], True, [])
        self.assertEqual(status, 'failed')
        self.assertEqual(self.server.memory, before)

    def test_without_the_scored_texts_the_job_list_and_its_records_are_the_same_and_nothing_is_read_again(self):
        folder = Path(tempfile.mkdtemp())
        db = store.connect(folder / 'data' / 'jobs.sqlite')
        db.executescript(score.SCORES_TABLE)
        db.executescript(enrich.ENRICHMENT_TABLE)
        for n, location, fit, read in ((1, 'Geneva', 80, True), (2, 'Switzerland', 80, True), (3, 'Geneva', None, False), (4, 'Vaud', 80, True),
                                       (5, 'Lyon', 80, True), (6, 'Geneva', 80, False), (7, 'Geneva', 40, False)):
            found, _ = store.upsert_job(db, job(n, location=location), 'Example board', now=NOW)
            if fit:
                db.execute('INSERT INTO scores VALUES (?, 1, ?, ?, ?, ?)', (found, 'h', 'fake', NOW, json.dumps({'score': fit, 'reason': 'fits'})))
            if read:
                db.execute('INSERT INTO enrichments VALUES (?, ?, ?, ?, ?, ?)', (found, enrich.EXTRACTOR_VERSION, 'h', 'fake', NOW, '{}'))
        db.commit()
        with mock.patch.object(place_triage, 'STORE', folder / 'data' / place_triage.STORE.name):   # written as a search writes it
            place_triage._keep('search', {norm('Geneva'): 'in', norm('Switzerland'): 'out:vague', norm('Vaud'): 'out', norm('Lyon'): 'out:clear'})
        again = Path(tempfile.mkdtemp())
        hosted_rows.build(again, hosted_rows.dump(folder, hosted_rows.datetime.fromisoformat(NOW)))
        trimmed = store.connect(again / 'data' / 'jobs.sqlite')
        texts = {row['url'][-1]: bool(row['description']) for row in trimmed.execute('SELECT url, description FROM jobs')}
        # kept: a place read from the text (2), not scored yet (3), a plain 'out' nobody has asked about yet (4), a good fit still to be read (6)
        self.assertEqual(texts, {'1': False, '2': True, '3': True, '4': True, '5': False, '6': True, '7': False})

        def records(database):
            fits = score.load(database)
            listed = [dict(j, fit=fits[j['id']]) for j in digest.eligible_jobs(database, set())[0] if j['id'] in fits]
            return [{k: v for k, v in matches_sync.record(j, 'Open').items() if k not in ('scored', 'first_seen')} for j in listed]
        self.assertEqual(records(trimmed), records(db))
        asked = []
        describe.backfill(trimmed, fetcher=lambda url: asked.append(url) or '', now=hosted_rows.datetime.fromisoformat(NOW))
        self.assertEqual(asked, [])

    def test_a_search_that_dies_writes_nothing(self):
        self.run_once([job(1)], True, [])
        before = dict(self.server.memory), json.dumps(self.server.records, sort_keys=True)

        def dies(env):
            searcher([job(2)], [])(env)
            raise OSError('the search process was lost')
        with mock.patch.dict(os.environ, {'SEARCH_STORE': 'database'}):
            body = hosted_run.run(self.site, 'HR1.r.t', Path(tempfile.mkdtemp()), search=dies)
        self.assertEqual(body['status'], 'failed')
        self.assertEqual((dict(self.server.memory), json.dumps(self.server.records, sort_keys=True)), before)

    def test_closed_jobs_lose_their_text_and_are_forgotten_after_the_age_limit(self):
        folder = Path(tempfile.mkdtemp())
        db = store.connect(folder / 'data' / 'jobs.sqlite')
        long_ago = '2026-01-01T00:00:00+00:00'
        for n, seen in ((1, NOW), (2, long_ago), (3, NOW), (4, long_ago), (5, long_ago)):   # 4 is open, 5 was brought by the person
            store.upsert_job(db, job(n), 'Example board', now=seen)
        db.execute("UPDATE jobs SET state=? WHERE url IN (?, ?)", (store.NOT_OPEN[0], job(1)['url'], job(2)['url']))
        db.execute("UPDATE jobs SET notes='imported' WHERE url=?", (job(5)['url'],))
        db.commit()
        db.close()
        now = hosted_rows.datetime.fromisoformat(NOW)
        kept = {data['jobs']['url']: data['jobs']['description'] for (table, _, _), data in hosted_rows.dump(folder, now).items() if table == hosted_rows.SEEN}
        self.assertEqual(kept, {job(1)['url']: None, job(3)['url']: job(3)['description'], job(5)['url']: job(5)['description']})

    def test_the_old_state_file_becomes_rows_on_the_first_database_run(self):
        scored = []
        self.run_once([job(1)], False, scored)
        status, mailed = self.run_once([job(1), job(2)], True, scored)
        self.assertEqual((status, mailed, len(scored)), ('ok', [(job(2)['url'], job(2)['description'], 'Example board')], 2))
        self.assertTrue(self.server.memory)


if __name__ == '__main__':
    unittest.main()

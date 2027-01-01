"""python -m src.stores call: the desktop's one way into the active store."""
import base64
import io
import json
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from src.stores import __main__ as cli
from src.stores import memory, sqlite, sqlite_rows


class StoreCliTests(unittest.TestCase):
    def run_cli(self, *argv, stores=None):
        out = io.StringIO()
        with mock.patch.object(cli, 'open_stores', return_value=stores or memory.open_store()), \
                mock.patch.dict(os.environ, {'JOBADABRA_STORE': 'memory'}):
            code = cli.main(list(argv), out=out)
        return code, json.loads(out.getvalue())

    def test_a_method_runs_on_the_active_store_and_answers_json(self):
        stores = memory.open_store()
        code, answer = self.run_cli('call', 'applications', 'set_stage',
                                    json.dumps({'job': {'url': 'https://x.example/1'}, 'stage': 'Saved'}), stores=stores)
        self.assertEqual((code, answer['result'][1]), (0, 'created'))
        code, answer = self.run_cli('call', 'applications', 'stages', stores=stores)
        self.assertEqual(answer['result'], {'https://x.example/1': 'Saved'})

    def test_only_a_call_marked_as_the_persons_own_runs_as_theirs(self):
        for extra, expected in (((), 0), (('--person',), 1)):
            stores = memory.open_store()
            with mock.patch.object(stores, 'by_person', wraps=stores.by_person) as said:
                code, _ = self.run_cli('call', 'applications', 'set_stage',
                                       json.dumps({'job': {'url': 'https://x.example/1'}, 'stage': 'Saved'}), *extra, stores=stores)
            self.assertEqual((code, said.call_count), (0, expected), extra)

    def test_the_server_copys_read_gives_every_record_its_one_normalised_link(self):
        stores = memory.open_store()
        self.run_cli('call', 'applications', 'set_stage',
                     json.dumps({'job': {'url': 'HTTPS://X.example/1/?utm_source=a'}, 'stage': 'Saved'}), stores=stores)
        code, answer = self.run_cli('call', 'server_copy', 'read', stores=stores)
        self.assertEqual((code, [row['url_key'] for row in answer['result']['applications']], answer['result']['matches']),
                         (0, ['https://x.example/1'], []))
        self.assertEqual(answer['result']['store'], 'memory::')   # which store it was read from

    def test_the_server_copys_keys_spell_a_link_as_its_record_has_it(self):
        urls = ['HTTPS://X.example/1/?utm_source=a', 'https://x.example/1']
        code, answer = self.run_cli('call', 'server_copy', 'keys', json.dumps({'urls': urls}), stores=memory.open_store())
        self.assertEqual((code, answer['result']), (0, {url: 'https://x.example/1' for url in urls}))

    def test_moves_bytes_private_and_unknown_methods_are_refused(self):
        for entity, method in (('applications', 'put'), ('applications', 'attach'),
                               ('applications', '_get'), ('applications', 'rows'), ('nosuch', 'list')):
            code, answer = self.run_cli('call', entity, method)
            self.assertEqual(code, 2, f'{entity}.{method}')
            self.assertIn('not callable', answer['error'])

    def test_a_jobs_files_come_as_base64_on_every_store(self):
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder, True)
        for stores in (memory.open_store(), sqlite.open_store({'JOBADABRA_DATA_DIR': str(folder)})):
            app = stores.applications.create({'url': 'https://x.example/files', 'title': 'SRE', 'company': 'Acme'}, 'Saved')
            stores.applications.attach(app['id'], 'reply.png', b'\x89PNG-bytes', 'image/png')
            code, answer = self.run_cli('call', 'applications', 'files', json.dumps({'app_id': app['id']}), stores=stores)
            self.assertEqual(code, 0, type(stores.applications).__module__)
            [shot] = answer['result']
            self.assertEqual((shot['name'], shot['content_type'], shot['size'], shot['too_large']), ('reply.png', 'image/png', 10, False))
            self.assertEqual(base64.b64decode(shot['data']), b'\x89PNG-bytes')

    def test_a_file_named_after_a_job_title_is_written_under_a_name_windows_takes(self):
        """Sentry APP-7M: "CV · Acme · Dev | Remote?.pdf" raised OSError on Windows, and the job did not keep the CV."""
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder, True)
        stores = sqlite.open_store({'JOBADABRA_DATA_DIR': str(folder)})
        app = stores.applications.create({'url': 'https://x.example/bad-name', 'title': 'SRE', 'company': 'Acme'}, 'Saved')
        for name in ('CV · Acme · Dev | Remote? "EU" <m-w-d>*\t.pdf', 'CV · ' + 'Senior Engineer ' * 30 + '.pdf'):
            stores.applications.attach(app['id'], name, b'%PDF', 'application/pdf')
        names = [name for name, _, _ in stores.applications.files(app['id'])]
        self.assertEqual(len(names), 2)
        self.assertEqual([sqlite_rows.file_name(n) for n in ('con', 'NUL.pdf', 'Com1.txt', 'note. ', '', 'Console.pdf')], ['_con', '_NUL.pdf', '_Com1.txt', 'note', 'file', 'Console.pdf'])
        for name in names:
            self.assertFalse(set(name) & set('<>:"/\\|?*\t'), name)
            self.assertTrue(name.startswith('CV · ') and name.endswith('.pdf') and len(name) <= 120, name)

    def test_two_files_whose_names_clean_to_the_same_one_are_both_kept(self):
        """#5558: "report?final.pdf" was written as report-final.pdf, over the other file of that name."""
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder, True)
        stores = sqlite.open_store({'JOBADABRA_DATA_DIR': str(folder)})
        app = stores.applications.create({'url': 'https://x.example/same-name', 'title': 'SRE', 'company': 'Acme'}, 'Saved')
        for name, data in (('report-final.pdf', b'one'), ('report?final.pdf', b'two'), ('report:final.pdf', b'three'), ('report?final.pdf', b'two again'), ('Report-final.pdf', b'four')):
            stores.applications.attach(app['id'], name, data, 'application/pdf')
        self.assertEqual([(name, data) for name, data, _ in stores.applications.files(app['id'])],
                         [('report-final.pdf', b'one'), ('report-final (2).pdf', b'two again'), ('report-final (3).pdf', b'three'), ('Report-final (4).pdf', b'four')])

    def test_the_same_bytes_under_another_name_leave_the_first_name_its_file(self):
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder, True)
        stores = sqlite.open_store({'JOBADABRA_DATA_DIR': str(folder)})
        app = stores.applications.create({'url': 'https://x.example/twin', 'title': 'SRE', 'company': 'Acme'}, 'Saved')
        for name, data in (('report-final.pdf', b'x'), ('report?final.pdf', b'x'), ('report-final.pdf', b'new')):
            stores.applications.attach(app['id'], name, data, 'application/pdf')
        self.assertEqual([(name, data) for name, data, _ in stores.applications.files(app['id'])], [('report-final.pdf', b'new')])

    def test_the_name_is_picked_and_written_while_no_one_else_can_write(self):
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder, True)
        stores = sqlite.open_store({'JOBADABRA_DATA_DIR': str(folder)})
        app = stores.applications.create({'url': 'https://x.example/locked', 'title': 'SRE', 'company': 'Acme'}, 'Saved')
        seen, pick = [], sqlite_rows.kept_name

        def watched(*args):
            seen.append(stores.applications.db.in_transaction)
            return pick(*args)
        with mock.patch.object(sqlite_rows, 'kept_name', watched):
            stores.applications.attach(app['id'], 'a.pdf', b'x', 'application/pdf')
        self.assertEqual(seen, [True])

    def test_a_file_kept_before_names_were_remembered_is_replaced_by_its_own_name_only(self):
        folder = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, folder, True)
        stores = sqlite.open_store({'JOBADABRA_DATA_DIR': str(folder)})
        app = stores.applications.create({'url': 'https://x.example/old-name', 'title': 'SRE', 'company': 'Acme'}, 'Saved')
        stores.applications.attach(app['id'], 'cv.pdf', b'one', 'application/pdf')
        with stores.applications.db:
            stores.applications.db.execute("UPDATE files SET original = ''")   # a row from before the column
        stores.applications.attach(app['id'], 'cv.pdf', b'two', 'application/pdf')
        self.assertEqual([(name, data) for name, data, _ in stores.applications.files(app['id'])], [('cv.pdf', b'two')])

    def test_a_file_the_app_made_is_attached_from_its_folder_only(self):
        """The desktop keeps a tailored CV on the job (lib/store/files.js attachToJob): the bytes come from a file in the app's folder."""
        app_dir = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, app_dir, True)
        data = app_dir / 'data'
        (app_dir / 'cv' / 'tailored').mkdir(parents=True)
        pdf = app_dir / 'cv' / 'tailored' / 'abc.pdf'
        pdf.write_bytes(b'%PDF-tailored')
        stores = sqlite.open_store({'JOBADABRA_DATA_DIR': str(data)})
        app = stores.applications.create({'url': 'https://x.example/cv', 'title': 'SRE', 'company': 'Acme'}, 'Saved')
        kwargs = {'app_id': app['id'], 'name': 'CV · Acme · SRE.pdf', 'content_type': 'application/pdf', 'path': str(pdf)}
        with mock.patch.dict(os.environ, {'JOBADABRA_DATA_DIR': str(data)}):
            code, _ = self.run_cli('call', 'applications', 'attach', json.dumps(kwargs), stores=stores)
            self.assertEqual(code, 0)
            self.assertEqual(stores.applications.files(app['id']), [('CV · Acme · SRE.pdf', b'%PDF-tailored', 'application/pdf')])
            outside = Path(tempfile.mkdtemp()) / 'secret.txt'
            outside.write_text('not the app\'s')
            self.addCleanup(shutil.rmtree, outside.parent, True)
            for path in (str(outside), str(app_dir / 'cv' / '..' / '..' / outside.name), str(app_dir / 'cv')):   # outside, climbing out, a folder
                code, answer = self.run_cli('call', 'applications', 'attach', json.dumps({**kwargs, 'path': path}), stores=stores)
                self.assertEqual(code, 2, path)
            link = app_dir / 'cv' / 'tailored' / 'escape.pdf'   # a symlink inside the folder to a file outside it: refused after resolution
            link.symlink_to(outside)
            fifo = app_dir / 'cv' / 'tailored' / 'pipe'
            if hasattr(os, 'mkfifo'):                            # Unix only
                os.mkfifo(fifo)                                  # not a regular file
            for path in (link, fifo) if fifo.exists() else (link,):
                code, answer = self.run_cli('call', 'applications', 'attach', json.dumps({**kwargs, 'path': str(path)}), stores=stores)
                self.assertEqual(code, 2, path)
            with mock.patch.object(cli, 'FILE_CAP', 4):          # too big
                code, answer = self.run_cli('call', 'applications', 'attach', json.dumps(kwargs), stores=stores)
            self.assertEqual(code, 2)
            self.assertIn('too large', answer['error'])
            code, answer = self.run_cli('call', 'applications', 'attach', json.dumps({**kwargs, 'data': 'AAAA'}), stores=stores)
            self.assertIn('not callable', answer['error'], 'raw bytes stay refused')
        with mock.patch.dict(os.environ, {}, clear=True):
            code, _ = self.run_cli('call', 'applications', 'attach', json.dumps(kwargs), stores=stores)
        self.assertEqual(code, 2, 'without the app folder nothing is read')

    def test_a_file_over_the_cap_is_listed_without_its_bytes(self):
        stores = memory.open_store()
        app = stores.applications.create({'url': 'https://x.example/big'}, 'Saved')
        stores.applications.attach(app['id'], 'small.png', b'ok', 'image/png')
        stores.applications.attach(app['id'], 'call.m4a', b'x' * 40, '')
        with mock.patch.object(cli, 'FILE_CAP', 10):
            code, answer = self.run_cli('call', 'applications', 'files', json.dumps({'app_id': app['id']}), stores=stores)
        small, big = answer['result']
        self.assertEqual((small['too_large'], base64.b64decode(small['data'])), (False, b'ok'))
        self.assertEqual((big['too_large'], big['data'], big['size'], big['content_type']), (True, None, 40, 'application/octet-stream'))
        with mock.patch.object(cli, 'TOTAL_CAP', 1):   # the job's total: past it, the rest come without bytes too
            _, answer = self.run_cli('call', 'applications', 'files', json.dumps({'app_id': app['id']}), stores=stores)
        self.assertEqual([f['too_large'] for f in answer['result']], [True, True])

    def test_an_error_in_the_method_is_said_not_swallowed(self):
        code, answer = self.run_cli('call', 'applications', 'update', json.dumps({'app_id': 'missing', 'fields': {}}))
        self.assertEqual(code, 1)
        self.assertIn('KeyError', answer['error'])


if __name__ == '__main__':
    unittest.main()

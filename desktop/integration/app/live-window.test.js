// Guard: safety — the live page in its own window is the same form in the same session (owner, 21 Dec 2026: "opening in a new/separate window. But preserving the state"): the site is asked for the page
// once, a step the page keeps only in memory is still there, typing in the window lands in that form, only one place shows the picture, and Back to the panel gives it back.
// A throwaway Electron (live-window-main.js), hidden windows, a fictional local form in an offscreen one. Nothing is sent and nothing real is reached.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {needsElectron} from '../../test/needs-electron.js';

const desktop = fileURLToPath(new URL('../..', import.meta.url)), TEST_MS = 90000;   // a hang guard: the whole run takes ~4 s
// Step 2 exists only in the page's memory: a page opened again would show step 1.
const FORM = `<!doctype html><style>body{margin:0}input{width:400px;height:40px;display:block}</style><div id="app"><label for="step1">Step one</label><input id="step1"></div>
<script>setTimeout(() => { document.getElementById('app').innerHTML = '<input id="city" aria-label="City" value="Zurich "><input id="pay" aria-label="Salary" value="72000">'; document.title = 'step 2'; }, 0)</script>`;

test('the own window shows and edits the same held form, loaded once, and gives it back', {...needsElectron, timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-live-window-')), out = path.join(folder, 'answer.json');
  t.after(() => fs.rmSync(folder, {recursive: true, force: true, maxRetries: 5, retryDelay: 200}));
  fs.writeFileSync(path.join(folder, 'drawer.html'), '<!doctype html><title>drawer</title>');
  let loads = 0;
  const server = http.createServer((req, res) => { if (req.url === '/apply') loads += 1; res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(req.url === '/apply' ? FORM : ''); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  onHang(() => server.close()); t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/apply`;
  at('the app windows');
  const run = spawn(path.join(desktop, 'node_modules', '.bin', 'electron'), [path.join(desktop, 'integration', 'app', 'live-window-main.js')], {cwd: desktop, env: {...process.env, JP_LIVE_DIR: folder, JP_LIVE_OUT: out, JP_LIVE_URL: url}});
  onHang(() => run.kill());
  let said = '';
  run.stderr.on('data', data => { said += data; });
  await new Promise(resolve => run.on('close', resolve));
  assert.ok(fs.existsSync(out), `the probe wrote no answer: ${said.slice(-600)}`);
  const answer = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(answer.error, undefined, answer.error);
  assert.deepEqual([loads, answer.title, answer.closed, answer.back, answer.picturesInDrawerMeanwhile], [1, 'Northwind · Engineer', true, [{session: 's1', open: false}], 0], 'one load of the page, one place with the picture');
  assert.deepEqual(answer.rows.map(([label]) => label), ['City', 'Salary']);
  assert.equal(answer.page[0], 'step 2');
  assert.match(answer.page[1], /x+y$/, 'typed in the own window, standing in the same form');
}));

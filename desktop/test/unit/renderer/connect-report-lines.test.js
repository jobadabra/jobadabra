// Every key or token row of Settings that can say "it did not work" has its connection's Report button (renderer/pages/connect-report.js LINES).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = file => fs.readFileSync(new URL(`../../../renderer/${file}`, import.meta.url), 'utf8');

test('each connection key row is wired to Report', () => {
  const lines = read('pages/connect-report.js').split('const LINES = {')[1].split('};')[0];
  const rows = [...read('index.html').matchAll(/data-secret="([A-Z_]+)"/g)].map(found => found[1]).filter(name => !/SERPAPI|BRAVE/.test(name));   // search keys: saved, nothing is connected
  assert.ok(rows.length >= 6);
  assert.deepEqual(rows.filter(name => !lines.includes(`${name}:`)), []);
});

// Why (owner, 28 Dec 2026): Cancel sign-in left a red "Cancelled." with Report, the next wait showed Report as if it had failed, and the buttons sat on the dialog's edge.
test('the Notion prompt: a wait and a cancel are no error, a failure is a pop-up with Report, and the buttons are in the footer bar', () => {
  const page = read('pages/notion-connect.js'), lines = read('pages/connect-report.js').split('const LINES = {')[1].split('};')[0];
  assert.doesNotMatch(lines, /'notion-connect-message'/, 'no Report button under the prompt\'s own line');
  assert.match(page, /waitingNotion'\), 'waiting'\)/);
  assert.match(read('pages/connections.js'), /waitingNotion'\), 'waiting'\)/);
  const said = page.split('async function sayNotConnected')[1].split('\n}')[0];
  assert.ok(said.indexOf('if (result.cancelled) return;') > 0 && said.indexOf('if (result.cancelled) return;') < said.indexOf('toastMessage('), 'a cancel returns before the pop-up');
  assert.match(said, /action: await reportStep\('notion'\)/);
  const dialog = read('index.html').split('<dialog id="notion-connect-dialog"')[1].split('</dialog>')[0];
  assert.match(dialog, /<div class="dialog-foot">\s*<button class="link" id="notion-connect-token"[\s\S]+?id="notion-connect-later"[\s\S]+?id="notion-connect-go"[\s\S]+?<\/div>\s*<\/form>/);
});

test('the Notion prompt shows one line of text at a time under its rule, and its token link opens the field that takes it', () => {
  assert.match(read('components.css'), /#notion-connect-note:has\(\+ #notion-connect-message:not\(:empty\)\) \{ display: none; \}/);
  assert.match(read('app.js'), /openToken: \(\) => \{[^}]*setting-developer[^}]*openSetting\('developer'\)/);
  assert.match(read('index.html').split('id="setting-developer"')[1].split('</details>')[0], /id="set-notion"/);
});

// Guard: safety — without it, the answer path (Continue filling on a held form, now also for Full automation) could press a form's Submit outside the Mac's one gate.
// Owner, 19 Dec 2026, asked in session fa ("Yes, carry on (Recommended)"): a Full automation question answered in place goes on with the item's own stamp; its Submit stays
// background-apply-store.js reserve's. This reads the code: the answer's two steps never press or click, and the extension's one press runs only on a granted permit.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
// The body of one top-level function, from its declaration to the next line that starts a new top-level declaration.
const body = (source, name) => {
  const start = source.indexOf(`async function ${name}(`);
  assert.ok(start >= 0, `${name} is in the file`);
  const rest = source.slice(start + 1), next = rest.search(/\n(?:export |async function |function |const |let |\/\*\*)/);
  return source.slice(start, start + 1 + (next < 0 ? rest.length : next));
};
const PRESS = /pressOnce|\.click\(|submit\(|reserve\(|requestSubmit|dispatchEvent/;

test('the answer path writes and judges only: no press, click, Submit or reservation', () => {
  const extension = read('extension/background-apply.js');
  for (const name of ['answerHeld', 'goOnAfterAnswer']) assert.doesNotMatch(body(extension, name), PRESS, name);
  const app = read('desktop/lib/held-answer.js');
  assert.doesNotMatch(body(app, 'answerHeld'), PRESS, 'lib/held-answer.js');
  assert.doesNotMatch(app, /^import .*(submit|press|reserve)/m, 'held-answer.js imports nothing that presses');
});

test("the extension's one automatic press runs only on the app's granted permit", () => {
  const extension = read('extension/background-apply.js');
  const calls = [...extension.matchAll(/^(.*)\bpressOnce\(tab/gm)].map(match => match[1]).filter(lead => !/function\s*$/.test(lead));   // calls, not its declaration
  assert.equal(calls.length, 1, 'one call of pressOnce');
  const at = extension.indexOf('return pressOnce(tab'), before = extension.slice(Math.max(0, at - 400), at);
  assert.match(before, /if \(!permit\.submit\)/, 'refused unless the permit says submit');
});

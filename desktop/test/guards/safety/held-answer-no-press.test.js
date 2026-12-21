// Guard: safety — without it, the answer path (Continue filling on a held form, now also for Full automation) could press a form's Submit outside the Mac's one gate.
// Owner, 19 Dec 2026, asked in session fa ("Yes, carry on (Recommended)"): a Full automation question answered in place goes on with the item's own stamp; its Submit stays
// background-apply-store.js reserve's. This reads the code: the answer's two steps never press or click, and the extension's one press runs only on a granted permit.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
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
  for (const name of ['answerHeld', 'tickHeld', 'pickHeld', 'goOnAfterAnswer']) assert.doesNotMatch(body(extension, name), PRESS, name);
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

// Owner, 19 Dec 2026, asked via AskUserQuestion: "Tick in the drawer". Without this, a fill, an AI or Full automation could tick an agreement for the person.
test("an agreement is ticked only by the person's press in the drawer: one way in, one checkbox, no other press", () => {
  const using = word => execFileSync('git', ['grep', '-l', '--untracked', word, '--', 'extension', 'app-core/src', 'desktop/lib', 'desktop/ready-fill', 'desktop/renderer', 'desktop/main.js'], {cwd: root, encoding: 'utf8'}).trim().split('\n').map(file => file.replaceAll('\\', '/')).sort();
  assert.deepEqual(using('__jobadabraTickAsk'), ['extension/background-apply.js', 'extension/page/tick-ask.js']);
  assert.match(body(read('extension/background-apply.js'), 'tickHeld'), /__jobadabraTickAsk\(/);
  assert.deepEqual(using('__jobadabraPickAsk'), ['extension/background-apply.js', 'extension/page/tick-ask.js'], 'the picks of a several-choice question: the same one way in');
  assert.equal([...read('extension/background-apply.js').matchAll(/\bpickHeld\(session, \{/g)].length, 1, 'called from answerHeld only');
  assert.equal([...read('extension/background-apply.js').matchAll(/\btickHeld\(session, \{/g)].length, 1, 'called from answerHeld only');
  assert.deepEqual(using('lib/held-answer.js'), ['desktop/lib/session-handlers.js', ...using('lib/held-answer.js').filter(file => file !== 'desktop/lib/session-handlers.js' && !/^import .*held-answer\.js/m.test(read(file)))].sort(), 'the app calls it from the window\'s own message only');
  assert.deepEqual(using('pilot.sessionAnswerHeld'), ['desktop/renderer/pages/held-answer-press.js']);
  assert.deepEqual(using('tick: wanted'), ['desktop/renderer/pages/asked-list.js'], 'made from the change of the person\'s own box');
  const page = read('extension/page/tick-ask.js');
  // A163 (22 Dec 2026, owner: "can't we just tick a checkbox, that will tick it on the headless browser?"): a second way in, for an agreement the form asks as options: the one option the person pressed.
  assert.deepEqual(using('__jobadabraChooseAsk'), ['extension/background-apply.js', 'extension/page/tick-ask.js'], 'the option of an agreement: the same one way in');
  assert.equal([...read('extension/background-apply.js').matchAll(/\bchooseHeld\(session, \{/g)].length, 1, 'called from answerHeld only');
  assert.deepEqual([...page.matchAll(/__jobadabraPress\((\w+)\)|\.click\(|submit\(|dispatchEvent|\.checked = /g)].map(match => match[0]), ['__jobadabraPress(box)', '__jobadabraPress(option)']);
  assert.match(page, /matches\('input\[type=checkbox\]'\)/);
});

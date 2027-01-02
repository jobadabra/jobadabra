// Guard: data. "Moving your data" (renderer/move-data.js) says "done" only when the move said so, moves nothing before Start, and is offered only when the app says it can.
import assert from 'node:assert/strict';
import {beforeEach, test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {document} = globalThis;
const {mountMove, moveRuns, viewOf} = await import('../../../renderer/move-data.js');

const dialogs = () => [...document.body.children].filter(node => node.className.includes('move-dialog'));
const words = view => view.body.map(node => node.textContent).join(' ');
const press = (root, label) => [...root.querySelectorAll('button')].find(node => node.textContent === label).click();
const turn = () => new Promise(resolve => setImmediate(resolve));
/** An app that offers the move; `answer` is what the move ends with. */
function app(answer, {offered = true, now, back = false, ask = false, agree = async () => ({ok: true})} = {}) {
  const seen = {starts: 0};
  seen.pilot = {moveData: async () => ({offered, back, ask, now}), moveDataAgree: agree, moveDataStart: () => { seen.starts++; return new Promise((resolve, reject) => { seen.end = () => (answer instanceof Error ? reject(answer) : resolve(answer)); }); }, onMoveData: tell => { seen.tell = tell; }};
  return seen;
}
beforeEach(() => {
  document.body.replaceChildren();
  for (const id of ['hosted-move', 'hosted-move-line']) { const node = document.createElement('div'); node.id = id; document.body.append(node); }
});
const row = () => document.getElementById('hosted-move'), line = () => document.getElementById('hosted-move-line').textContent;

test('no button unless the app offers the move', async () => {
  for (const pilot of [app({}, {offered: false}).pilot, {}, {moveData: async () => { throw new Error('x'); }}]) assert.equal(await mountMove(pilot), null);
  assert.equal(row().children.length, 0);
});

test('nothing moves before Start; then the row shows how far it is, and done is said only after the answer', async () => {
  const seen = app({ok: true});
  await mountMove(seen.pilot);
  press(row(), 'Move from Notion to our servers');
  assert.equal(seen.starts, 0);
  const [dialog] = dialogs();
  assert.match(dialog.textContent, /All your data moves to our servers.*recorded calls.*Stop Jobadabra everywhere else first/s);
  press(dialog, 'Start moving');
  seen.tell({state: 'copying', story: {percent: 8, step: 0, part: 'applications', verb: 'moving', done: 120, total: 340}});
  assert.match(dialog.textContent, /Applications: 120 of 340/);
  assert.equal(line(), 'Moving to our servers: 8%');
  seen.tell({state: 'checking', story: {percent: 99, step: 3, part: 'files', verb: 'moving', done: 9, total: 9}});
  assert.doesNotMatch(dialog.textContent, /now keeps your data/);
  assert.equal(seen.starts, 1);
  seen.end(); await turn();
  assert.match(dialog.textContent, /now keeps your data on our servers/);
  assert.equal(row().children.length, 0);
  seen.tell({state: 'copying'});   // a late word changes nothing
  assert.match(dialog.textContent, /now keeps your data/);
});

test('a move our server has not confirmed is not called done: the window and the row say what is waited for', async () => {
  const seen = app({ok: true, unconfirmed: true});
  await mountMove(seen.pilot);
  press(row(), 'Move from Notion to our servers');
  const [dialog] = dialogs();
  press(dialog, 'Start moving');
  seen.end(); await turn();
  assert.match(dialog.textContent, /Waiting for our servers.*have not confirmed the move yet/s);
  assert.doesNotMatch(dialog.textContent, /Your data is on our servers/);
  assert.match(line(), /have not confirmed the move yet/);
});

test('a sign-in changed while a move runs draws nothing anew: one window, which the answer reaches', async () => {
  const seen = app({ok: true});
  await mountMove(seen.pilot);
  press(row(), 'Move from Notion to our servers');
  press(dialogs()[0], 'Start moving');
  seen.pilot.moveData = async () => ({offered: true, now: {state: 'copying'}});   // as the app answers while it runs
  document.dispatchEvent(new Event('signin-changed')); await turn();
  seen.tell({state: 'checking'});   // the check begins after the change
  seen.end(); await turn(); await turn();
  assert.equal(dialogs().length, 1);
  assert.doesNotMatch(dialogs()[0].textContent, /Checking that everything arrived/);
});

test('the page asks again when it opens, but not while a move runs: from Start to its answer, and for one already running when the window loads', async () => {
  const one = app({ok: true});
  await mountMove(one.pilot);
  assert.equal(moveRuns(one.pilot), false);
  press(row(), 'Move from Notion to our servers');
  press(dialogs()[0], 'Start moving');
  assert.equal(moveRuns(one.pilot), true);
  one.end(); await turn(); await turn();
  assert.equal(moveRuns(one.pilot), false);
  const running = app({ok: true}, {now: {state: 'copying', step: null}});
  await mountMove(running.pilot);
  assert.equal(moveRuns(running.pilot), true);
});

test('once our server has confirmed, nothing says it is still waited for', async () => {
  const seen = app({ok: true, unconfirmed: true});
  await mountMove(seen.pilot);
  press(row(), 'Move from Notion to our servers');
  press(dialogs()[0], 'Start moving');
  seen.end(); await turn();
  seen.pilot.moveData = async () => ({offered: false});
  seen.tell({confirmed: true}); await turn(); await turn();
  assert.match(dialogs()[0].textContent, /now keeps your data on our servers/);
  assert.equal(line(), '');
});

test('the way there says each stop for what it is, and offers no second try where one cannot help', () => {
  const said = reason => viewOf({state: 'stopped', reason});
  for (const [reason, expected, retry] of [['offline', /no internet connection/, true], ['busy', /too many requests/, true], ['differs', /kept changing/, true], ['consent', /your yes again/, true],
    ['signed out', /is signed out/, true], ['other', /another computer of yours is moving/, false], ['moved', /already moved your data/, false], ['notion ids', /Notion setup is missing/, false], ['stopped', /still on Notion and nothing was lost/, true]]) {
    assert.match(words(said(reason)), expected, reason);
    assert.equal(said(reason).foot.some(([key]) => key === 'retry'), retry, reason);
  }
  assert.match(words(viewOf({state: 'checking'})), /You can quit Jobadabra if you need to/);
  assert.doesNotMatch(words(viewOf({state: 'checking', back: true})), /You can quit/);
  assert.match(words(viewOf({state: 'cancelled', back: true})), /The move is cancelled/);   // no `backCancelled` sentence exists
});

test('the way back refused to a computer signed in under a day ago says when it can be done', () => {
  assert.match(words(viewOf({state: 'stopped', back: true, reason: 'new device'})), /signed in less than a day ago.*Try again tomorrow/);
});

test('stopped for the yes: "Try again" puts the question first', async () => {
  const asked = [], seen = app({ok: false, reason: 'consent'});
  await mountMove(seen.pilot, undefined, async () => { asked.push(1); return false; });
  press(row(), 'Move from Notion to our servers'); await turn();
  const [dialog] = dialogs();
  tick(dialog); press(dialog, 'Start moving'); await turn();
  seen.end(); await turn();
  press(dialog, 'Try again'); await turn();
  assert.deepEqual([asked.length, seen.starts], [1, 1]);
});

test('without a yes to everything the question comes first; "Not now" opens nothing, and a yes our site did not keep starts nothing', async () => {
  let said = false, kept = false;
  const asked = [], seen = app({ok: true}, {ask: true, agree: async () => ({ok: kept})});
  await mountMove(seen.pilot, undefined, async words => { asked.push(words); return said; });
  press(row(), 'Move from Notion to our servers'); await turn();
  assert.equal(dialogs().length, 0);
  assert.match([...asked[0].lines, ...asked[0].text].join(' '), /health or a criminal record.*Recorded calls.*our servers can read it.*30 days/);
  said = true;
  press(row(), 'Move from Notion to our servers'); await turn();
  const [dialog] = dialogs();
  press(dialog, 'Start moving'); await turn();
  assert.equal(seen.starts, 0);
  assert.match(dialog.textContent, /still on Notion and nothing was lost/);
  kept = true;
  press(dialog, 'Try again'); await turn();
  assert.equal(seen.starts, 1);
});

test('the way back: the same window in its own words, and a stop says the data is still on our servers', async () => {
  const seen = app({ok: false}, {back: true});
  await mountMove(seen.pilot);
  press(row(), 'Move back to this computer');
  const [dialog] = dialogs();
  assert.match(dialog.textContent, /comes back to this computer.*only on this computer.*keep a backup/s);
  press(dialog, 'Start moving');
  seen.tell({state: 'copying', story: {percent: 1, step: 0, part: 'applications', verb: 'moving', done: 1, total: 2}});
  assert.match(dialog.textContent, /Copying from our servers/);
  assert.match(line(), /^Moving back to this computer: \d+%$/);
  seen.end(); await turn();
  assert.match(dialog.textContent, /still on our servers and nothing was lost/);
  assert.doesNotMatch(dialog.textContent, /Notion/);
});

test('a stop, an error or no answer says: still on Notion, with Try again', async () => {
  for (const answer of [{ok: false, files: ['cv/big.pdf']}, new Error('gone'), undefined]) {
    row().replaceChildren();
    const seen = app(answer), popup = await mountMove(seen.pilot);
    popup.open({state: 'start'});
    press(popup.dialog, 'Start moving'); seen.end(); await turn();
    assert.match(popup.dialog.textContent, /still on Notion and nothing was lost/);
    assert.equal(/cv\/big\.pdf/.test(popup.dialog.textContent), !!answer?.files);
    press(popup.dialog, 'Try again');
    assert.equal(seen.starts, 2);
  }
});

test('the check shows itself when the window was closed, and can\'t be closed while the app is paused', async () => {
  const seen = app({ok: true}, {now: {state: 'copying'}});
  await mountMove(seen.pilot);
  assert.equal(dialogs().length, 0);
  seen.tell({state: 'checking'});
  const [dialog] = dialogs();
  assert.equal(dialog.open, true);
  assert.equal(viewOf({state: 'checking'}).foot.length, 0);
  dialog.close();
  assert.equal(dialog.open, true, 'a close that gets through opens it again');
});

test('a half-done move says what to do, in the line; a refused one has its own words in the window', async () => {
  for (const [notice, words] of [['signedOut', /^Sign in again to finish the move/], ['otherAccount', /^This move began with another account/], ['refusedMove', /Press Move back to this computer, then Start moving\.$/]]) {
    document.getElementById('hosted-move-line').textContent = ''; row().replaceChildren(); dialogs().forEach(node => node.remove());
    const pilot = {moveData: async () => ({offered: notice === 'refusedMove', back: true, now: {state: 'start'}, notice}), onMoveData: () => {}};
    await mountMove(pilot);
    assert.match(line(), words, notice);
    if (notice !== 'refusedMove') continue;
    press(row(), 'Move back to this computer');
    assert.match(dialogs()[0].textContent, /All your data is already on this computer.*unfinished copy on our servers is removed/);
    assert.doesNotMatch(dialogs()[0].textContent, /until you delete it/);
  }
});

test('asked for the yes again: the button asks the question, and a yes goes to the app', async () => {
  let yes = false, kept = 0, waiting = true;
  const pilot = {moveData: async () => ({offered: true, back: true, now: {state: 'start'}, notice: waiting ? 'consentAgain' : ''}), moveDataAgree: async () => { kept++; waiting = false; return {ok: true}; }, onMoveData: () => {}};
  await mountMove(pilot, undefined, async () => yes);
  assert.match(line(), /^We need your yes again/);
  press(row(), 'Go on with the move'); await turn();
  assert.equal(kept, 0);
  yes = true;
  press(row(), 'Go on with the move'); await turn(); await turn();
  assert.equal(kept, 1);
  assert.equal([...row().querySelectorAll('button')].map(node => node.textContent).join(), 'Move back to this computer');
});

test('a stop says which: another account, an empty copy, and on the way back the sign-in and the yes', () => {
  assert.match(words(viewOf({state: 'stopped', reason: 'account'})), /began with another account/);
  assert.match(words(viewOf({state: 'stopped', reason: 'empty'})), /the copy was empty and your data is not/);
  assert.match(words(viewOf({state: 'stopped', back: true, reason: 'signed out'})), /Sign in again to finish/);
  assert.match(words(viewOf({state: 'stopped', back: true, reason: 'consent'})), /your yes again/);
  assert.match(words(viewOf({state: 'stopped', reason: 'signed out'})), /still on Notion and nothing was lost/);
});

const startOf = dialog => [...dialog.querySelectorAll('button')].find(node => node.textContent === 'Start moving');
const tick = (dialog, on = true) => { const box = dialog.querySelector('input'); box.checked = on; box.dispatch('change'); };

test('the move there waits for the tick that Jobadabra is stopped everywhere else; the way back asks for none', async () => {
  const seen = app({ok: true});
  await mountMove(seen.pilot);
  press(row(), 'Move from Notion to our servers');
  const [dialog] = dialogs();
  assert.match(dialog.textContent, /could send an application twice.*Jobadabra is stopped everywhere else/s);
  assert.equal(startOf(dialog).disabled, true);
  tick(dialog); assert.equal(startOf(dialog).disabled, false);
  tick(dialog, false); assert.equal(startOf(dialog).disabled, true);
  document.body.replaceChildren(...[...document.body.children].filter(node => !node.className.includes('move-dialog')));
  await mountMove(app({ok: true}, {back: true}).pilot);
  press(row(), 'Move back to this computer');
  assert.equal(dialogs().at(-1).querySelector('input'), null);
});

// Removing Jobadabra in Notion takes away the access the look for what was sent needs, so the words that say "remove it" wait for that look.
test('until Notion was read for what was sent, nobody is told to remove Jobadabra there', async () => {
  app({});   // the row's two elements
  await mountMove({moveData: async () => ({offered: false, notionChanged: 0, sentSeen: false})});
  assert.equal(line(), 'Nothing in Notion has changed since your move.');
});

test('after the move: nothing changed, entries newer, or not checked, which is never told as nothing changed', async () => {
  for (const [notionChanged, sentence] of [[0, /Nothing in Notion has changed since your move/], [3, /^3 entries in Notion are newer/], [null, /We couldn’t check Notion/], [undefined, /^$/]]) {
    document.getElementById('hosted-move-line').textContent = '';
    await mountMove({moveData: async () => ({offered: false, ...(notionChanged !== undefined && {notionChanged, sentSeen: true})})});
    assert.match(line(), sentence, String(notionChanged));
  }
});

test('a stopped move asks for the tick again before it goes on, also after a restart and after closing the window', async () => {
  const retryOf = dialog => [...dialog.querySelectorAll('button')].find(node => node.textContent === 'Try again');
  const seen = app({ok: false}, {now: {state: 'stopped'}});   // as a restart leaves it (lib/move-data-handlers.js)
  await mountMove(seen.pilot);
  press(row(), 'Go on with the move');
  const [dialog] = dialogs();
  assert.deepEqual([retryOf(dialog).disabled, dialog.querySelector('input').checked], [true, false]);
  tick(dialog);
  press(row(), 'Go on with the move');   // opened afresh: asked again
  assert.equal(retryOf(dialog).disabled, true);
  tick(dialog); retryOf(dialog).click(); await turn();
  seen.end(); await turn();   // it stops again
  assert.deepEqual([seen.starts, retryOf(dialog).disabled, dialog.querySelector('input').checked], [1, true, false]);
});

test('a move stopped while copying can be cancelled; a cancel that fails says so and keeps both buttons', async () => {
  const labels = dialog => [...dialog.querySelectorAll('button')].map(node => node.textContent);
  let ok = false;
  const seen = app({ok: false}, {now: {state: 'stopped', cancel: true}});
  seen.pilot.moveDataCancel = async () => ({ok});
  await mountMove(seen.pilot);
  press(row(), 'Go on with the move');
  const [dialog] = dialogs();
  assert.deepEqual(labels(dialog).slice(-3), ['Close', 'Cancel the move', 'Try again']);
  press(dialog, 'Cancel the move'); await turn();
  assert.match(dialog.textContent, /The move could not be cancelled\. Try again\./);
  assert.ok(labels(dialog).includes('Cancel the move'));
  ok = true;
  press(dialog, 'Cancel the move'); await turn();
  assert.match(dialog.textContent, /The move is cancelled\. Your data is still in Notion\./);
  assert.ok(!labels(dialog).includes('Try again'));
  assert.equal(row().textContent, 'Move from Notion to our servers');
  assert.ok(!labels(dialogs()[0]).includes('Cancel the move'));
});

test('no cancel unless the app says this stopped move can be cancelled, nor on the way back', () => {
  const keys = view => view.foot.map(([key]) => key);
  assert.ok(!keys(viewOf({state: 'stopped'})).includes('cancelMove'));
  assert.ok(!keys(viewOf({state: 'stopped', back: true, cancel: true})).includes('cancelMove'));
  assert.ok(!keys(viewOf({state: 'copying', cancel: true})).includes('cancelMove'));
});

test('a record our servers would not take is named, with its word or its size when that is the reason', () => {
  const stopped = (first) => words(viewOf({state: 'stopped', reason: 'refused', records: [first]}));
  const word = {record: 'Acme · SRE', field: 'stage', word: 'Call (2nd)', long: false}, long = {record: 'Acme · SRE', word: '', long: true}, unknown = {record: 'Acme · SRE', word: '', long: false};
  assert.match(stopped(word), /the word “Call \(2nd\)” for Acme · SRE/);
  assert.match(stopped(long), /Acme · SRE holds more text/);
  assert.match(stopped(unknown), /still on Notion and nothing was lost\. Try again to go on from here.*Acme · SRE/s);
});

test('from this computer the window never names Notion, and asks for no other place to be stopped', () => {
  for (const now of [{state: 'start'}, {state: 'stopped', reason: 'differs'}, {state: 'stopped', reason: 'offline', cancel: true}, {state: 'done'}, {state: 'cancelled'}]) {
    const view = viewOf({...now, local: true});
    assert.doesNotMatch(words(view), /Notion/, now.state);
    assert.ok(!view.tick, now.state);
  }
});

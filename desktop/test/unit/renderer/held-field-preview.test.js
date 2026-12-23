// An owned field shortcut opens the existing live preview through the real renderer over fictional IPC.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();
const doc = globalThis.document, find = doc.getElementById.bind(doc), focused = [], scrolled = [];
const element = Object.getPrototypeOf(doc.createElement('div'));
Object.defineProperty(element, 'outerHTML', {configurable: true, get() { return `${this.tagName}|${this.className}|${this.textContent}`; }});   // drawActions compares the buttons by their markup
element.focus = function (options) { focused.push({name: this.className, options}); };
element.scrollIntoView = function (options) { scrolled.push({name: this.className, options}); };
doc.getElementById = id => {
  const old = find(id);
  if (old) return old;
  const node = doc.createElement('div');
  node.id = id;
  doc.body.append(node);
  return node;
};
const calls = [], keeps = [];   // keeps: whether each opening was told to keep the place Open in form scrolled to (A134)
let focusResult = {taken: true, went: 'live', found: true};
let pageResult = {open: true};
globalThis.window.pilot = new Proxy({
  state: async () => ({settings: {}}),
  reviewFocus: async (id, label) => { calls.push(['focus', id, label]); return focusResult; },
  liveOpen: async (id, options) => { calls.push(['open', id]); keeps.push(options?.keepPlace === true); return {ok: true}; },
  liveInput: async (id, message) => calls.push(['input', id, message]),
  livePage: async id => { calls.push(['page', id]); return pageResult; },
  sessionFillAgain: async () => assert.fail('the field shortcut must not trigger recovery'),
  sessionReopen: async () => assert.fail('a held form must never be reopened in Chrome'),
}, {get: (all, key) => all[key] || (async () => null)});
const {renderLive, closeLive, liveEvent} = await import('../../../renderer/pages/session-live.js');
await import('../../quiet-menu.js');
const {showInForm} = await import('../../../renderer/pages/session-needs.js');
const item = {id: 'held', kind: 'form', url: 'https://jobs.example.test/held', company: 'Northwind', background: {mode: 'fill', state: 'needs_user_handoff'}};

test('Open in form shows the held view and focuses its screen without opening or reloading a tab', async t => {
  t.after(closeLive);
  renderLive(item, {});
  assert.equal(doc.querySelector('.live-view').classList.contains('is-watching'), false);
  await Promise.resolve();
  calls.length = 0;

  await showInForm(item, 'Work location');
  await showInForm(item, 'Team location');
  assert.deepEqual(calls, [['focus', 'held', 'Work location'], ['open', 'held'], ['focus', 'held', 'Team location']]);
  assert.deepEqual(keeps.slice(-1), [true], 'the opening that follows a found field keeps its place');
  assert.equal(doc.querySelector('.live-view').classList.contains('is-watching'), true);
  assert.deepEqual(focused.at(-1), {name: 'live-screen', options: {preventScroll: true}});
  assert.deepEqual(scrolled.at(-1).options, {block: 'nearest', inline: 'nearest'});
});

// A field the page shows empty and no question names: the footer keeps the one way to it, under the same name as the rows' (owner, 23 Dec 2026).
test('Finish in live preview opens and expands the preview without a second Watch live press', async t => {
  t.after(closeLive);
  calls.length = 0;
  renderLive(item, {});
  liveEvent({session: item.id, message: {kind: 'needs', fields: 2, filled: 1, left: [{label: 'Work location', x: 0, y: 0, w: 1, h: 1}]}});
  assert.deepEqual([...doc.querySelector('.live-view').querySelectorAll('button')].filter(button => button.textContent === 'Watch live'), [], 'one way to the page: the main button');
  assert.equal(doc.querySelector('.live-view').hidden, true, 'no box of words where the picture would be: the band says the state (owner, 21 Dec 2026)');
  const show = [...doc.getElementById('ss-actions').querySelectorAll('button')].find(button => button.textContent === 'Finish in live preview');
  assert.ok(show);
  calls.length = 0;
  show.click();
  await Promise.resolve();
  const preview = doc.querySelector('.live-view');
  assert.equal(preview.classList.contains('is-watching'), true);
  assert.equal(preview.classList.contains('is-expanded'), true);
  assert.deepEqual(calls, [['open', 'held']]);
});

test('a card that asks in the drawer names on its banner only the fields it does not ask, and never the page\'s own Submit', async t => {
  t.after(closeLive);
  const asks = {...item, id: 'asks', background: {...item.background, reason: 'incomplete_or_uncertain', readyAt: 1, pending: ['Work location']}}, banner = () => doc.querySelector('.live-left');
  const needs = labels => liveEvent({session: asks.id, message: {kind: 'needs', fields: 4, filled: 4 - labels.length, left: labels.map(label => ({label, x: 0, y: 0, w: 1, h: 1}))}});
  renderLive(asks, {});
  assert.ok([...doc.getElementById('ss-question').querySelectorAll('.status-corner button')].some(button => button.textContent === 'Watch live'), 'the main button is an answer, so the page keeps its own');
  needs(['Work location']);
  assert.equal(banner().hidden, true, 'the drawer lists it already');
  needs(['Work location', 'Portfolio']);
  assert.deepEqual([banner().hidden, banner().textContent], [false, 'Also open on the page: 2 Portfolio']);
});

// A259 (23 Dec 2026, met live on 0.9.104): "2 questions left. Finish them here." stood over no question at all.
test('the band says "here" only while every question left has its row below, and a page with nothing left clears it', t => {
  t.after(closeLive);
  const words = () => doc.getElementById('ss-question').textContent;
  const at = (id, pending, left) => { const row = {...item, id, background: {...item.background, reason: 'incomplete_or_uncertain', readyAt: 1, pending}}; renderLive(row, {}); liveEvent({session: id, message: {kind: 'needs', fields: 8, filled: 8 - left.length, left: left.map(label => ({label, x: 0, y: 0, w: 1, h: 1}))}}); };
  at('no-row', [], ['Country*', 'Location (City)*']);
  assert.match(words(), /2 questions left/);
  assert.doesNotMatch(words(), /Finish (it|them) here/);
  at('one-row', ['Country'], ['Country', 'Location (City)*']);
  assert.doesNotMatch(words(), /Finish (it|them) here/, 'one of the two has no row');
  at('all-rows', ['Country', 'Location (City)'], ['Country', 'Location (City)']);
  assert.match(words(), /Finish them here/);
  at('no-row', [], []);
  assert.doesNotMatch(words(), /questions? left/);
});

test('an absent held tab brings the recovery controls into view without reopening a form', async t => {
  let initialCheck;
  pageResult = new Promise(resolve => { initialCheck = resolve; });
  t.after(() => { initialCheck({open: true}); closeLive(); pageResult = {open: true}; focusResult = {taken: true, went: 'live', found: true}; });
  renderLive(item, {again: () => assert.fail('the field shortcut must not fill again'), open: () => assert.fail('the field shortcut must not open a browser')});
  calls.length = 0;
  focusResult = {taken: false, went: 'live', unavailable: true};
  pageResult = {open: false};

  await showInForm(item, 'Work location');
  assert.deepEqual(calls, [['focus', 'held', 'Work location'], ['page', 'held']]);
  assert.match(doc.getElementById('toasts').textContent, /Form tab not found/);
  assert.equal(doc.getElementById('ss-actions').querySelector('button.primary').textContent, 'Continue');
  assert.match(focused.at(-1).name, /primary/);
  assert.deepEqual(scrolled.at(-1).options, {block: 'nearest', inline: 'nearest'});
  initialCheck({open: true});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(doc.getElementById('ss-actions').querySelector('button.primary').textContent, 'Continue', 'the older check cannot undo the more recent absence');
});

test('a tab closed in a running browser is rechecked after a failed reveal', async t => {
  t.after(() => { closeLive(); pageResult = {open: true}; focusResult = {taken: true, went: 'live', found: true}; });
  renderLive(item, {});
  await Promise.resolve();
  calls.length = 0;
  focusResult = {taken: false, went: 'live'};
  pageResult = {open: false};

  await showInForm(item, 'Work location');
  assert.deepEqual(calls, [['focus', 'held', 'Work location'], ['page', 'held']]);
  assert.match(doc.getElementById('toasts').textContent, /Form tab not found/);
  assert.equal(doc.getElementById('ss-actions').querySelector('button.primary').textContent, 'Continue');
  assert.match(focused.at(-1).name, /primary/);
});

test('an inconclusive tab check preserves the live card and does not offer recovery', async t => {
  t.after(() => { closeLive(); pageResult = {open: true}; focusResult = {taken: true, went: 'live', found: true}; });
  renderLive(item, {});
  await Promise.resolve();
  calls.length = 0;
  focusResult = {taken: false, went: 'live', unavailable: true};
  pageResult = {open: null};

  await showInForm(item, 'Work location');
  assert.deepEqual(calls, [['focus', 'held', 'Work location'], ['page', 'held']]);
  assert.notEqual(doc.getElementById('ss-actions').querySelector('button.primary')?.textContent, 'Continue');
  assert.ok(doc.querySelector('.live-view'));
});


test('the watched field forwards clipboard text once and leaves native paste shortcuts available', async t => {
  t.after(closeLive);
  const notices = [];
  renderLive(item, {toast: (...args) => notices.push(args)});
  await showInForm(item, 'Work location');
  const screen = doc.querySelector('.live-screen');
  calls.length = 0;
  const cancelKey = () => assert.fail('the shortcut must reach native paste');
  for (const modifier of [{metaKey: true}, {ctrlKey: true}, {shiftKey: true, key: 'Insert'}]) {
    screen.dispatch('keydown', {key: 'v', ...modifier, preventDefault: cancelKey});
    screen.dispatch('keyup', {key: 'v', ...modifier, preventDefault: cancelKey});
  }
  for (const text of ['Alpha\nBeta', '1250', 'USD 1,250 / year']) {
    screen.dispatch('paste', {clipboardData: {getData: kind => kind === 'text/plain' ? text : ''}});
  }
  assert.deepEqual(calls, ['Alpha\nBeta', '1250', 'USD 1,250 / year'].map(text => ['input', 'held', {t: 'paste', text}]));
  liveEvent({session: 'another-session', message: {kind: 'paste-rejected', reason: 'number'}});
  assert.equal(notices.length, 0);
  liveEvent({session: 'held', message: {kind: 'paste-rejected', reason: 'number'}});
  assert.deepEqual(notices.map(([title, body]) => [title, body]), [
    ["Couldn't paste", 'Paste a plain number without currency or grouping separators.'],
  ]);
});

test('a row\'s Answer takes the focus once: used up by its drawer\'s first draw, also when that draw asks nothing', async t => {
  t.after(closeLive);
  const {shared} = await import('../../../renderer/pages/shared.js');
  const asking = {...item, id: 'asking', background: {...item.background, reason: 'incomplete_or_uncertain', pending: ['Salary']}};
  const press = () => { shared.focusAsk = {id: asking.id, question: 'Salary'}; focused.length = 0; };
  press();
  renderLive(asking, {});
  assert.equal(focused.length > 0, true, 'the drawer that asks it focuses its box');
  closeLive();
  press();
  renderLive({...asking, background: {...asking.background, pending: []}}, {});   // answered meanwhile: the drawer asks nothing
  closeLive();
  renderLive(asking, {});   // opened again later, not from Answer
  assert.deepEqual(focused, [], 'a later open never takes the focus');
});

// Codex review on #4971: the run goes on, and the drawer is drawn again, before the write of one field has answered.
test('answers typed in the other boxes stay while one field is written, and after a bot check', async t => {
  const form = {...item, id: 'drafts', background: {...item.background, reason: 'incomplete_or_uncertain', pending: ['Salary', 'Notice period', 'Start date']}};
  const at = (state, reason, pending) => ({...form, background: {...form.background, state, reason, pending}});
  const row = question => [...doc.getElementById('ss-question').querySelectorAll('li')].find(one => one.textContent.includes(question));
  const boxes = question => row(question)?.querySelector('.ss-ask-input')?.value;
  const typeIn = (question, value) => { const input = row(question).querySelector('.ss-ask-input'); input.value = value; input.dispatch('input', {target: input}); };
  let written;
  globalThis.window.pilot.sessionAnswerHeld = () => new Promise(resolve => { written = resolve; });
  t.after(() => { closeLive(); delete globalThis.window.pilot.sessionAnswerHeld; });
  renderLive(form, {});
  for (const [question, value] of [['Salary', '85000'], ['Notice period', '1 month'], ['Start date', '1 March']]) typeIn(question, value);
  row('Salary').querySelector('button').click();
  await Promise.resolve();

  renderLive(at('filling', '', ['Salary', 'Notice period', 'Start date']), {});   // the write has not answered yet
  assert.equal(boxes('Notice period'), '1 month', 'kept while the field is being written');
  written({ok: false, error: 'stand-in refusal'});
  await new Promise(resolve => setImmediate(resolve));
  renderLive(at('needs_user_handoff', 'captcha_shown', ['Notice period', 'Start date']), {});
  renderLive(at('needs_user_handoff', 'incomplete_or_uncertain', ['Notice period', 'Start date']), {});
  assert.deepEqual(['Notice period', 'Start date'].map(boxes), ['1 month', '1 March'], 'kept through a card that asks nothing');
});

// Claude review on #5006: the keep question of a later question asked about the earlier answers again, and saved them twice.
test('a form that asks something new later keeps each answer once, with no question to the person (A112, 22 Dec 2026)', async t => {
  const form = {...item, id: 'later', background: {...item.background, reason: 'incomplete_or_uncertain', pending: ['Salary']}}, saved = [], pilot = globalThis.window.pilot;
  Object.assign(pilot, {sessionAnswerHeld: async () => ({ok: true, written: []}), keepAnswer: async (question, value) => { saved.push([question, value]); return {ok: true}; }});
  t.after(() => { closeLive(); delete pilot.sessionAnswerHeld; delete pilot.keepAnswer; });
  const settle = async () => { for (let n = 0; n < 5; n++) await new Promise(resolve => setImmediate(resolve)); };
  const answer = async (question, value) => {
    const row = [...doc.getElementById('ss-question').querySelectorAll('li')].find(one => one.textContent.includes(question)), input = row.querySelector('.ss-ask-input');
    input.value = value; input.dispatch('input', {target: input});
    row.querySelector('button').click();
    await settle();
    assert.equal([...doc.querySelectorAll('button')].some(one => one.textContent === 'Save for next time'), false, 'no question');
  };
  renderLive(form, {});
  await answer('Salary', '85000');
  renderLive({...form, background: {...form.background, pending: ['Notice period']}}, {});
  await answer('Notice period', '1 month');
  assert.deepEqual(saved, [['Salary', '85000'], ['Notice period', '1 month']]);
});

// Codex review on #5006: these two open forms take no answer from the app (answers-in-page.js), yet the drawer drew answer boxes and its one button only put the cursor in a box.
for (const [name, held] of [['a form stopped part-way', {state: 'needs_user_handoff', reason: 'stopped'}], ['a ready form with a required field emptied since', {state: 'ready_for_review', readyAt: 1}]]) {
  // Why-changed: Finish the form in the footer — owner, 23 Dec 2026, on the pictures, via coordinator 27, "Yes, build it (Recommended)": each question has its own "Finish in live preview", and the footer is Send, off until nothing is left (none in Full automation, which sends by itself).
  test(`${name} names its open questions without a box, each with the way to its field, and Send waits`, async t => {
    t.after(closeLive);
    const open = {...item, id: `names-${held.state}`, background: {mode: 'fill', ...held, pending: ['Salary', 'Notice period']}}, list = () => doc.querySelector('.ss-asked');
    renderLive(open, {});
    for (const facts of [false, true]) {   // before the page's own facts are read, and after
      if (facts) liveEvent({session: open.id, message: {kind: 'needs', fields: 4, filled: 2, left: ['Salary', 'Notice period'].map(label => ({label, x: 0, y: 0, w: 1, h: 1}))}});
      assert.deepEqual([...list().querySelectorAll('.ss-need-title')].map(node => node.textContent), ['Salary', 'Notice period']);
      assert.deepEqual([...list().querySelectorAll('input')], [], 'no box that nothing reads');
      assert.deepEqual([...doc.getElementById('ss-actions').querySelectorAll('button')].map(button => button.textContent), ['Send']);
      assert.deepEqual([...list().querySelectorAll('button')].map(button => button.textContent), ['Finish in live preview', 'Finish in live preview']);
    }
    const shown = [];
    renderLive(open, {showInPage: label => shown.push(label)});
    calls.length = 0;
    doc.getElementById('ss-actions').querySelector('button').click();
    list().querySelectorAll('button')[1].click();
    await Promise.resolve();
    assert.deepEqual([calls, shown], [[], ['Notice period']], 'Send does nothing yet; the row goes to its field');
  });
}

test('an answer typed while the page took answers is still there when it takes them again', t => {
  t.after(closeLive);
  const asking = {...item, id: 'typed', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', pending: ['Salary', 'Notice period']}}, box = () => doc.querySelector('.ss-asked').querySelector('.ss-ask-input');
  renderLive(asking, {});
  box().value = '95000';
  for (const run of box().listeners.input) run({target: box()});
  renderLive({...asking, background: {...asking.background, reason: 'stopped'}}, {});
  assert.equal(box(), null);
  renderLive(asking, {});
  assert.equal(box().value, '95000');
});

test('when only the page can take what is left, its row has the one button (Full automation too, which has no Send)', async t => {
  t.after(closeLive);
  const ask = {label: 'Languages', type: 'checkbox-group', options: ['English', 'French', 'German'], multiple: true};
  const open = {...item, id: 'several', background: {mode: 'auto', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', pending: ['Languages'], asks: [ask], choices: [ask]}};
  const shown = [];
  renderLive(open, {showInPage: label => shown.push(label)});
  assert.equal(doc.getElementById('ss-actions').querySelector('button'), null);
  calls.length = 0;
  const [go, ...more] = doc.querySelector('.ss-asked').querySelectorAll('button');
  assert.deepEqual([go.textContent, more.length], ['Finish in live preview', 0]);
  go.click();
  await Promise.resolve();
  assert.deepEqual([shown, calls], [['Languages'], []], 'nothing is written and nothing goes on');
});

// Issue #5016: the drawer drew the agreement's box, but its write refused every tick, so the box reset and the person had to open the form to agree.
test('ticking an agreement in the drawer writes it to the held page, and the box stays ticked (#5016)', async t => {
  t.after(closeLive);
  const words = 'I certify that everything here is accurate.', sent = [];
  globalThis.window.pilot.sessionAnswerHeld = async (id, answers, more) => { sent.push([id, answers, more]); return {ok: true, written: answers.map(each => ({label: each.label, ok: true}))}; };
  t.after(() => { delete globalThis.window.pilot.sessionAnswerHeld; });
  const ask = {key: 'certify-1', label: 'I certify', type: 'checkbox', options: [], multiple: false, agreement: true, text: words, links: []};
  const held = {...item, id: 'agree', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', manual: ['I certify'], asks: [ask]}};
  doc.getElementById('ss-actions').replaceChildren();
  renderLive(held, {});
  const box = [...doc.querySelectorAll('input')].find(node => node.type === 'checkbox' && node.ariaLabel === 'I certify');
  assert.ok(box, 'the drawer draws the agreement\'s box');
  box.checked = true;
  for (const run of box.listeners?.change || []) await run({target: box});
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(sent, [['agree', [{label: 'I certify', tick: true, key: 'certify-1', text: words}], false]], 'the tick of exactly the text read goes to the page; nothing else is asked, so the run goes on');
  assert.equal(box.checked, true, 'the page took it: the box stays ticked');
});

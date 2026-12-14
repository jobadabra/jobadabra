// What a click on a toast does (owner, 14 Dec 2026: he pressed "Switched to Claude Code" to close it and it ran Undo, back to Gemini: "this is a bad ux"):
// the toast itself and its × only close it; only the words that name the step ("Undo ›", "Open ›") run it. Every toast, the "Why dismiss?" one too.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();
const doc = globalThis.document, found = doc.getElementById.bind(doc);
doc.getElementById = id => {
  let node = found(id);
  if (!node) {
    node = doc.createElement('div'); node.id = id; doc.body.append(node);
    if (id.startsWith('nav-')) { const dot = doc.createElement('span'); dot.className = 'nav-dot'; node.append(dot); }
  }
  return node;
};
const views = [], reasons = [];
globalThis.window.pilot = new Proxy({
  pageView: async view => { views.push(view); },
  dismissReason: async reason => { reasons.push(reason); },
}, {get: (all, key) => all[key] || (async () => null)});
const {toastMessage} = await import('../../../renderer/pages/startup.js');
const {askWhy} = await import('../../../renderer/pages/dismiss-reason.js');
const toasts = () => doc.getElementById('toasts').querySelectorAll('.toast').length;
// A real click goes up through the parents until one stops it; tiny-dom's own click() stays on the node.
const press = (toast, part) => {
  let going = true;
  const target = part ? toast.querySelector(part) : toast;
  for (let node = target; node && going; node = node.parentNode) node.dispatch?.('click', {target, stopPropagation() { going = false; }});
};

test('"Switched to Claude Code · Undo": the toast, its title and its × close it without Undo; "Undo ›" runs Undo once', () => {
  for (const [part, runs] of [['', 0], ['b', 0], ['.toast-close', 0], ['.toast-next', 1]]) {
    let undone = 0;
    const toast = toastMessage({title: 'Switched to Claude Code', body: '', action: {label: 'Undo', run: () => { undone++; }}, tone: 'good'});
    press(toast, part);
    assert.equal(undone, runs, `a press on ${part || 'the toast'}`);
    assert.equal(toasts(), 0, `and it is closed (${part || 'the toast'})`);
  }
});

test('a toast about a place says where it leads, and only those words go there', () => {
  for (const [part, opens] of [['', []], ['.toast-close', []], ['.toast-next', ['sessions']]]) {
    views.length = 0;
    const toast = toastMessage('Applying started', '1 application queued.', {view: 'sessions'}, 'good');
    press(toast, part);
    assert.deepEqual(views, opens, `a press on ${part || 'the toast'}`);
    assert.equal(toasts(), 0);
  }
});

test('a toast that only informs has × and no words to press', () => {
  const toast = toastMessage('Copied', 'On the clipboard.', null, 'good');
  assert.ok(toast.querySelector('.toast-close'));
  assert.equal(toast.querySelector('.toast-next'), null);
  press(toast, '.toast-close');
  assert.equal(toasts(), 0);
});

test('"Why dismiss?" closes the same way, and only a reason is sent', () => {
  for (const [part, sent] of [['', 0], ['b', 0], ['.toast-close', 0], ['.why-chip', 1]]) {
    reasons.length = 0;
    press(askWhy({fit: 80}), part);
    assert.equal(reasons.length, sent, `a press on ${part || 'the toast'}`);
    assert.equal(toasts(), 0);
  }
});

test('no notice says "Click to…": in a toast a click closes it, in any language', async () => {
  const {completionText} = await import('../../../i18n/completion-notices.js');
  for (const locale of ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru']) {
    for (const key of ['failedBody', 'look', 'fewMore', 'gmailDisconnected', 'gmailWhy']) assert.doesNotMatch(completionText(locale, key), /click|klick|cliqu|clic\b|apas|нажм/i, `${locale} ${key}`);
  }
});

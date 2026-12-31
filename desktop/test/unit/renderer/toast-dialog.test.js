// The pop-ups live inside an open modal dialog (startup.js overDialog). A dialog can leave the page before its close event, or with none, and it
// takes them with it: every later notice then threw on a null #toasts (Sentry JOBADABRA-APP-7G, a Windows tester, 0.9.119, connectExtension).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const realInterval = globalThis.setInterval;
globalThis.setInterval = (...args) => realInterval(...args).unref();
const doc = globalThis.document;
// As a browser does and tiny-dom does not: appending moves the node out of its old parent, and parentElement names the new one.
const Element = Object.getPrototypeOf(doc.body), append = Element.append;
Element.append = function (...items) {
  for (const item of items) if (item?.parentNode && item.parentNode !== this) item.parentNode.children = item.parentNode.children.filter(c => c !== item);
  append.apply(this, items);
};
Object.defineProperty(Element, 'parentElement', {get() { return this.parentNode; }});
const node = (tag, id) => { const made = doc.createElement(tag); made.id = id; doc.body.append(made); return made; };
const box = node('div', 'toasts');
// The pages startup.js imports wire their own nodes as they load: each is made on demand. Never #toasts, which the page has once.
const found = doc.getElementById.bind(doc);
doc.getElementById = id => found(id) || (id === 'toasts' ? null : node('div', id));
globalThis.window.pilot = new Proxy({}, {get: () => async () => null});
const {toastMessage} = await import('../../../renderer/pages/startup.js');
const {askWhy} = await import('../../../renderer/pages/dismiss-reason.js');
const titles = () => doc.getElementById('toasts')?.querySelectorAll('.toast b').map(b => b.textContent);
const ask = () => { const dialog = node('dialog', 'ask'); dialog.showModal(); return dialog; };

// The ways a dialog goes: replaced by a newer one (pages/topup-dialog.js, ai-switch-guard.js: remove() alone), or close() and remove() at once
// (own-popup.js), where a browser sends `close` later, so what runs first finds the pop-ups gone.
const GOES = {
  'removed with no close': dialog => dialog.remove(),
  'closed and removed, close event still to come': dialog => { dialog.open = false; dialog.remove(); },
};
for (const [name, go] of Object.entries(GOES)) {
  test(`a notice after a dialog was ${name} is shown in the window`, () => {
    for (const old of [...box.children]) old.remove();
    const dialog = ask();
    toastMessage('Said over the dialog', 'body', null, 'info');
    assert.equal(box.parentNode, dialog, 'over the open dialog');
    go(dialog);
    toastMessage('Connecting the extension', 'body', {card: 'extension'}, 'info');
    assert.equal(box.parentNode, doc.body);
    assert.deepEqual(titles(), ['Said over the dialog', 'Connecting the extension']);
  });
}

test('"Why dismiss?" after such a dialog is shown too', () => {
  const dialog = ask();
  toastMessage('Said over the dialog', 'body', null, 'info');
  dialog.remove();
  askWhy({fit: 80});
  assert.equal(box.parentNode, doc.body);
});

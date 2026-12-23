/* global document, KeyboardEvent */
// The main button of the session drawer never leaves it, and ⋯ stays beside it, at every drawer width and in every language (owner, 21 Dec 2026: "button to wide. Overflows"), layer 2: the app's real demo window.
// Root cause: the button's name was the form's whole question ("Answer How do you use AI in your day-to-day work? …"), it cannot wrap, and nothing in the drawer's footer limited its width.
// The demo has no hidden page, so a held form is drawn by the drawer's own renderLive and measured at once, before main answers that the page is gone.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
let seen, presses;

before(() => {
  if (needsElectron.skip) return;
  const {result} = probeWindow({timeout: 180000, env: {JOBADABRA_SHOT_WIDTH: '640'}, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('sessions');
    (await kit.until(() => [...document.querySelectorAll('#ap-needs-sections .ss-row')].find(one => one.textContent.includes('Acme Robotics')), 'a session')).click();
    await kit.until(() => !document.getElementById('ss-drawer-layer').hidden && document.querySelector('#ss-more button'), 'the drawer with its menu');
    const [{renderLive}, {setLocale}] = await Promise.all([import('./pages/session-live.js'), import('../i18n/index.js')]);
    const asks = {long: 'How do you use AI in your day-to-day work? What are some of the underappreciated benefits you have found, and where did it fail you, with one example of each from the last twelve months at your company?',
      short: 'Expected annual salary (GBP) *', word: 'W'.repeat(27)};
    const drawer = document.getElementById('ss-drawer'), out = [];
    for (const language of ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru']) {
      setLocale(language);
      for (const width of ['', '360px']) {
        drawer.style.width = width;
        for (const [name, question] of Object.entries(asks)) {
          renderLive({id: `${name}-${language}-${width}`, kind: 'form', url: 'https://jobs.example/held', title: 'Engineer', company: 'Example Co', status: 'input',
            background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyAt: 1, dueAt: 0, pending: [question]}}, {});
          const button = document.querySelector('#ss-actions button.primary'), box = button.getBoundingClientRect(), more = document.querySelector('#ss-more button').getBoundingClientRect(), edge = drawer.getBoundingClientRect();
          out.push({language, width, name, label: button.innerText.trim(), off: button.getAttribute('aria-disabled'), why: button.getAttribute('aria-description'), drawer: Math.round(edge.width),
            inside: box.right <= more.left && more.right <= edge.right && box.left >= edge.left, oneLine: Math.abs((box.top + box.bottom) - (more.top + more.bottom)) < 4});
        }
      }
    }
    // Send while a question is open, pressed every way a person can: a mouse click, the focus with Enter, Space and ⌘Enter, and a copy of the button kept from before a redraw.
    setLocale('en');
    drawer.style.width = '';
    let sending = 0;
    document.addEventListener('ready-sending', () => { sending++; });   // session-live.js says it on every press that sends (positive control: test/unit/renderer/one-place.test.js)
    const item = {id: 'pressed', kind: 'form', url: 'https://jobs.example/held', title: 'Engineer', company: 'Example Co', status: 'input',
      background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyAt: 1, dueAt: 0, pending: [asks.short]}};
    renderLive(item, {});
    const send = document.querySelector('#ss-actions button.primary'), title = () => document.querySelector('.status-title').innerText, was = title();
    const box = send.getBoundingClientRect(), hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    send.focus();
    const focused = document.activeElement === send;
    hit.click();
    for (const [key, metaKey] of [['Enter', false], [' ', false], ['Enter', true]]) for (const type of ['keydown', 'keyup']) send.dispatchEvent(new KeyboardEvent(type, {key, metaKey, bubbles: true, cancelable: true}));
    send.click();   // what the browser does with Enter or Space on a focused button
    renderLive({...item, id: 'pressed-2'}, {});
    send.click();
    return {out, presses: {onSend: send.contains(hit), focused, sending, same: was === '1 question left', title: title()}};
  }});
  seen = result.out;
  presses = result.presses;
});

test('the drawer\'s main button stays inside it with ⋯ on the same line, whatever the question, the width and the language', live, () => {
  assert.equal(seen.length, 42);
  assert.deepEqual(seen.filter(one => !one.inside || !one.oneLine), []);
});

// Why-changed: the footer said Answer beside the question's own box — owner, 23 Dec 2026, on the pictures, via coordinator 27, "Yes, build it (Recommended)": it is Send, off until nothing is left.
test('while a question is left the footer is Send, off, with its reason for a screen reader', live, () => {
  const of = name => seen.find(one => one.language === 'en' && one.name === name);
  assert.deepEqual([of('long').label, of('short').label], ['Send', 'Send']);
  assert.deepEqual([of('long').off, of('long').why], ['true', 'Send comes after.']);
});

test('Send cannot be pressed by mouse, keyboard or an old copy while a question is open', live, () => {
  assert.deepEqual(presses, {onSend: true, focused: true, sending: 0, same: true, title: '1 question left'});
});

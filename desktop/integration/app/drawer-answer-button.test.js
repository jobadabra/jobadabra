/* global document */
// The main button of the session drawer never leaves it, and ⋯ stays beside it, at every drawer width and in every language (owner, 21 Dec 2026: "button to wide. Overflows"), layer 2: the app's real demo window.
// Root cause: the button's name was the form's whole question ("Answer How do you use AI in your day-to-day work? …"), it cannot wrap, and nothing in the drawer's footer limited its width.
// The demo has no hidden page, so a held form is drawn by the drawer's own renderLive and measured at once, before main answers that the page is gone.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
let seen;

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
          out.push({language, width, name, label: button.innerText.trim(), said: button.getAttribute('aria-label') || '', drawer: Math.round(edge.width),
            inside: box.right <= more.left && more.right <= edge.right && box.left >= edge.left, oneLine: Math.abs((box.top + box.bottom) - (more.top + more.bottom)) < 4});
        }
      }
    }
    return out;
  }});
  seen = result;
});

test('the drawer\'s main button stays inside it with ⋯ on the same line, whatever the question, the width and the language', live, () => {
  assert.equal(seen.length, 42);
  assert.deepEqual(seen.filter(one => !one.inside || !one.oneLine), []);
});

test('a long question is named above the button, which says only Answer; a short one keeps its name, and a screen reader hears the whole question', live, () => {
  const of = name => seen.find(one => one.language === 'en' && one.name === name);
  assert.deepEqual([of('long').label, of('short').label], ['Answer', 'Answer Expected annual salary']);
  assert.match(of('long').said, /^Answer How do you use AI .* at your company$/);
  assert.equal(of('short').said, '');
});

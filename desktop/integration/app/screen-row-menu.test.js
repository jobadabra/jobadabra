/* global document, KeyboardEvent */
// Applying's rows carry the application's ⋯ and the drawer's footer is one line in every state (owner, 21 Dec 2026: "let's add this action menu in the main list."; "the buttons placements and the
// action menu is very chaotic"), and an application being cancelled says so on its row and in its drawer with nothing to press ("doesn't show any loading/progress state"). Layer 2: the real demo window.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const NOW = new Date().toISOString(), HANDED = 'needs_user_handoff';   // words-ok: our own state id
const CASES = [['answer', 'Granite Pay', {reason: 'incomplete_or_uncertain', missing: ['Expected salary']}], ['kept', 'Iris Cloud', {reason: 'stopped', stopSource: 'user', kept: true}],
  ['empty', 'Juniper Works', {reason: 'stopped', stopSource: 'user', kept: false}], ['captcha', 'Aurora Grid', {reason: 'captcha_runtime'}], ['sign', 'Boreal Labs', {reason: 'sign_in_required'}],
  ['ready', 'Kestrel Data', {state: 'ready_for_review', readyAt: Date.now()}], ['unsure', 'Harbor Mobility', {reason: 'submission_outcome_unknown'}]];   // words-ok: our own reason ids
const SESSIONS = CASES.map(([id, company, background]) => ({id, kind: 'form', url: `https://jobs.row-menu.example/${id}`, title: 'Platform Engineer', company, status: 'input', stuck: '', events: [], note: '', question: '', startedAt: NOW, endedAt: null,
  background: {mode: 'fill', state: HANDED, readyAt: 0, dueAt: 0, manualOverride: true, ...background}}));
let seen;

before(() => {
  if (needsElectron.skip) return;
  seen = probeWindow({files: {'sessions.json': SESSIONS}, timeout: 240000, env: {JOBADABRA_SHOT_WIDTH: '640'}, script: async kit => {
    await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
    await kit.go('sessions');
    document.querySelector('[data-applying-tab=needs]').click();
    const row = id => document.querySelector(`#ap-needs-sections .ss-row[data-key="${id}"]`), byId = id => document.getElementById(id);
    await kit.until(() => row('answer') && row('unsure'), 'the rows');
    const sessions = await import('./pages/sessions.js'), {openSession, renderSessionPage} = await import('./pages/session-log.js');
    const items = () => [...document.querySelectorAll('.ui-menu:not(.is-picture) > button, .ui-menu:not(.is-picture) > hr')].map(node => (node.tagName === 'HR' ? '-' : node.textContent.trim()));
    const shut = () => document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}));
    const menuOf = button => { button.click(); const said = items(), icons = [...document.querySelectorAll('.ui-menu:not(.is-picture) > button')].every(one => one.querySelector('svg')); shut(); return {said, icons}; };
    const iconRow = () => { const nodes = [...byId('ss-more').children]; return {said: nodes.map(node => (node.tagName === 'BUTTON' ? node.getAttribute('aria-label') : '-')), tips: nodes.every(node => node.tagName !== 'BUTTON' || (node.title && node.querySelector('svg') && !node.textContent.trim()))}; };
    const out = {states: {}, width: document.documentElement.clientWidth};
    const {shared} = await import('./pages/shared.js');
    for (const id of ['answer', 'kept', 'empty', 'captcha', 'sign', 'ready', 'unsure']) {
      document.querySelector('[data-applying-tab=needs]').click();
      const mine = row(id)?.querySelector('.ss-row-more');
      const inRow = mine && {...menuOf(mine), drawer: !byId('ss-drawer-layer').hidden, right: Math.round(mine.getBoundingClientRect().right)};
      await openSession(id);
      await kit.until(() => shared.openSessionId === id && byId('ss-more').querySelector('button'), `the drawer of ${id}`);
      const boxes = [...byId('ss-actions').children, ...byId('ss-more').querySelectorAll('button')].map(node => node.getBoundingClientRect());
      out.states[id] = {inRow, drawer: iconRow(), tags: [...byId('ss-actions').children].map(node => node.tagName), main: byId('ss-actions').querySelectorAll('.primary').length,
        oneLine: boxes.every(box => Math.abs((box.top + box.bottom) - (boxes[0].top + boxes[0].bottom)) < 6)};
      byId('ss-drawer-close').click();
    }
    out.list = menuOf(byId('ss-list-more').querySelector('button'));
    // The keyboard: the row's ⋯ opens on its first entry, and Esc closes the menu only.
    row('answer').querySelector('.ss-row-more').focus(); document.activeElement.click();
    out.keyboard = [document.activeElement.textContent.trim(), document.querySelector('.ss-row-do') !== null]; shut();
    // Cancelling: the app tells the window with `cancelling` on the session (lib/terminals.js setCancelling); the store answers seconds later.
    await openSession('answer');
    const state = () => ({title: byId('ss-next-title').textContent, foot: document.querySelector('.ss-drawer-foot').inert, body: document.querySelector('.ss-drawer-body').inert, buttons: [...byId('ss-actions').querySelectorAll('button')].map(one => [one.textContent, one.disabled]),
      row: [...row('answer').querySelectorAll('button')].map(one => [one.textContent.trim(), one.disabled]), close: !byId('ss-drawer-close').disabled});
    const item = sessions.sessionList.find(one => one.id === 'answer');
    out.before = state();
    item.cancelling = true; renderSessionPage(); out.during = state();
    item.cancelling = false; renderSessionPage(); out.refused = state();
    byId('ss-drawer-close').click();
    out.severe = kit.severe('sessions');
    return out;
  }}).result;
});

test('the drawer\'s icons are the row\'s ⋯ entries in every state, each with a tooltip, without View job (its link is on top), and the row\'s opens without the drawer', live, () => {
  for (const [id, {inRow, drawer}] of Object.entries(seen.states)) {
    // The demo has no hidden page: its drawer learns the page is closed, its rows are never told (pages/held-pages.js), so only what needs an open page may differ here (a closed form has no way to the person's browser, owner, 21 Dec 2026); the unit test compares them with the same facts.
    // The lines: without View job its group's line goes too (icon-actions.test.js).
    const here = said => said.filter(one => !['Show in a window', 'Show it', '-'].includes(one) && !one.startsWith('Open in my browser'));
    if (inRow) assert.deepEqual([here(inRow.said), inRow.drawer], [['View job', ...here(drawer.said)], false], id);
    assert.equal(drawer.tips, true, id);
    assert.doesNotMatch(drawer.said.join(' '), /Stop the extension|Cancel all|Close this session|Skip/, id);
  }
  assert.equal(Object.values(seen.states).filter(one => one.inRow).length >= 6, true, 'the rows were found');
  assert.deepEqual(seen.states.answer.drawer.said.slice(-3), ['-', 'Cancel application', 'Dismiss job']);
  assert.ok(seen.states.answer.inRow.right <= seen.width);
});

test('the footer is one line in every state: buttons only, at most two and one of them the main one, then the icons', live, () => {
  for (const [id, {tags, main, oneLine}] of Object.entries(seen.states)) {
    assert.ok(tags.length >= 1 && tags.length <= 2 && tags.every(tag => tag === 'BUTTON') && oneLine, `${id}: ${tags}`);
    assert.equal(main, id === 'unsure' ? 0 : 1, `${id}: was it sent? has two equal answers`);
  }
});

test('what acts on every application is in the ⋯ at the top of the list', live, () => {
  assert.match(seen.list.said.join('|'), /^Stop the extension\|-\|Cancel all/);
  assert.equal(seen.keyboard[0], 'View job');
});

test('cancelling: from the first moment the row and the drawer say so and nothing in them can be pressed; a refusal puts both back', live, () => {
  assert.equal(seen.during.title, 'Cancelling…');
  assert.deepEqual([seen.during.foot, seen.during.body, seen.during.close], [true, true, true], 'only the drawer\'s own close still works');
  assert.deepEqual(seen.during.buttons, [['Cancelling…', true]]);
  assert.deepEqual(seen.during.row, [['Cancelling…', true], ['', true]]);
  assert.deepEqual(seen.refused, seen.before);
  assert.deepEqual(seen.severe, []);
});

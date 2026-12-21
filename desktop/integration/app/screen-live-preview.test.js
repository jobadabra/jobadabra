/* global document */
// The live preview opens only on request (owner, 5 Nov 2026: the preview "should not show by default, only on request"; spec 2026-11-05-applying-redesign, decision 4), layer 2:
// the app's demo window with fictional hidden-browser sessions. Drawing a filling or a handed-over card asks main for no picture (no "live view asked" in the app log);
// Watch live asks once; a page that is gone says why and offers no Try again (here the demo app's own answer, "no hidden browser"; the real closed answer is
// test/unit/ready-fill/live-view-handlers.test.js and its states test/unit/renderer/live-view-state.test.js). The picture itself: the apply suite's Background step presses Watch live.
// Why (owner, 18 Dec 2026: "Too many times the tab/session is getting lost"; "Ship + hide list (Recommended)" on the render): a page found gone turns the card into "This form was
// closed" with one main button, Continue (renderer/live-card.js closedCard), instead of a stage note inside the live view.
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
const NOW = new Date().toISOString();
const session = (id, company, background) => ({id, kind: 'form', url: `https://jobs.e2e.test/apply/${id}`, title: 'Platform Engineer', company, location: '', workMode: '', stage: '', stuck: '',
  inChrome: true, claudeId: '', asked: false, transcript: '', events: [], outcome: '', status: 'running', note: 'Filling started', question: '', answered: false, startedAt: NOW, endedAt: null,
  exitCode: null, needsYouSince: NOW, background: {mode: 'fill', reason: '', readyAt: 0, dueAt: 0, manualOverride: false, ...background}});
let probe;

before(() => {
  if (needsElectron.skip) return;
  probe = probeWindow({settings: {apply: {mode: 'fill', chosenAt: NOW}}, timeout: 180000,
    files: {'sessions.json': [session('live-filling', 'E2E Filling Co', {state: 'filling'}), session('live-stopped', 'E2E Stopped Co', {state: 'needs_user_handoff', reason: 'stopped', manualOverride: true}),
      session('live-asks', 'E2E Asks Co', {state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyAt: 1, pending: ['What is your notice period?', 'Do you need a visa?']})]},
    script: async kit => {
      await kit.until(() => document.querySelector('.nav[data-view=focus]:not([hidden])'), 'the menu');
      await kit.go('sessions');
      const stage = name => document.querySelector(`[data-applying-tab=${name}]`).click();
      const open = async (company, tab) => {
        stage(tab);
        const row = await kit.until(() => [...document.querySelectorAll('#ss-grid .ss-row')].find(one => one.textContent.includes(company)), `the ${company} session`);
        row.click();
        return kit.until(() => document.querySelector('.live-view')?.dataset.stage && document.getElementById('ss-next-title')?.innerText.trim() ? document.querySelector('.live-view') : null, `the ${company} card`);
      };
      const read = view => ({stage: view.dataset.stage, watching: view.classList.contains('is-watching'), text: view.innerText.replace(/\s+/g, ' ').trim(),
        buttons: [...view.querySelectorAll('button')].filter(button => button.offsetParent).map(button => button.innerText.trim() || button.ariaLabel)});
      const drawer = () => { const node = document.getElementById('ss-drawer'); return {title: document.getElementById('ss-next-title')?.innerText.trim() || '', text: (node?.innerText || '').replace(/\s+/g, ' ').trim(),
        buttons: [...(node?.querySelectorAll('button') || [])].filter(button => button.offsetParent).map(button => button.innerText.trim() || button.ariaLabel),
        words: [...(node?.querySelectorAll('button') || [])].filter(button => button.offsetParent).map(button => button.innerText.trim()).filter(Boolean)}; };
      stage('needs');
      const stopped = await kit.until(async () => {
        const row = await kit.until(() => [...document.querySelectorAll('#ss-grid .ss-row')].find(one => one.textContent.includes('E2E Stopped Co')), 'the E2E Stopped Co session');
        row.click();
        return /This form was closed/.test(document.getElementById('ss-next-title')?.innerText || '') ? drawer() : null;
      }, 'the stopped card to say its form was closed');
      const cards = [document.getElementById('ss-drawer')?.innerText || ''];
      const filling = read(await open('E2E Filling Co', 'filling'));
      cards.push(document.getElementById('ss-drawer')?.innerText || '');
      [...document.querySelectorAll('.live-view button')].find(button => button.innerText.trim() === 'Watch live').click();
      const pressed = read(await kit.until(() => { const view = document.querySelector('.live-view'); return /no hidden browser/.test(view?.innerText || '') ? view : null; }, 'the answer to Watch live'));
      // A closed form's questions (owner, 19 Dec 2026, the drawer render; Claude review on #4903): what the person typed survives the drawer drawing again.
      stage('needs');
      const asksRow = () => [...document.querySelectorAll('#ss-grid .ss-row')].find(one => one.textContent.includes('E2E Asks Co'));
      (await kit.until(asksRow, 'the E2E Asks Co session')).click();
      const box = await kit.until(() => document.querySelectorAll('.ss-asked .ss-ask-input')[0], 'the first answer box');
      box.value = '1 month'; box.dispatchEvent(new Event('input', {bubbles: true}));
      asksRow().click();
      const asks = await kit.until(() => { const boxes = [...document.querySelectorAll('.ss-asked .ss-ask-input')]; return boxes.length === 2 && /The form closed/.test(document.getElementById('ss-next-title')?.innerText || '') ? {values: boxes.map(one => one.value), ...drawer(), row: asksRow().innerText} : null; }, 'the drawn-again questions');
      // The list refreshes while the person types: the cursor stays in the box (ar, 20 Dec 2026: every redraw took the box out and put it back, which drops the cursor).
      const typing = document.querySelector('.ss-asked .ss-ask-input'), {refreshSessions} = await import('./pages/sessions.js');
      typing.focus();
      const had = document.activeElement === typing, note = document.querySelector('#ss-question > .rich-p');
      await refreshSessions();
      const cursor = {had, redrawn: document.querySelector('#ss-question > .rich-p') !== note, kept: document.activeElement === typing};
      return {stopped, filling, pressed, asks, cursor, read: cards.map(text => /The page is hidden|This form was closed/.test(text)), tryAgain: [...cards, pressed.text].some(text => /try again/i.test(text))};
    }});
});

test('a hidden application\'s card streams nothing until Watch live, and Watch live asks once', live, () => {
  const {filling, pressed} = probe.result;
  assert.deepEqual([filling.stage, filling.watching], ['off', false]);
  assert.match(filling.text, /The page is hidden.*only when you ask/);
  assert.ok(filling.buttons.includes('Watch live'), JSON.stringify(filling.buttons));
  assert.ok(!filling.buttons.includes('Hide the live page'), 'the Live strip shows only while watching');
  const asked = probe.log.filter(line => line.includes('live view asked'));
  assert.equal(asked.length, 1, `exactly the one press asked for a picture, drawing two cards asked none: ${asked.join(' | ')}`);
  assert.match(asked[0], /live-filling/);
  assert.equal(pressed.stage, 'off', 'the demo app\'s refusal leaves the note with Watch live, not a broken picture');
});

test('a page that is gone says why and offers Continue, no Watch live and no Try again', live, () => {
  const {stopped, tryAgain, read} = probe.result;
  assert.deepEqual(read, [true, true], 'positive control: the Try again read sees each card\'s words, not only its header');
  assert.equal(stopped.title, 'This form was closed');
  assert.ok(stopped.buttons.includes('Continue') && !stopped.buttons.includes('Open in my browser'), JSON.stringify(stopped.buttons));
  assert.deepEqual(stopped.buttons.filter(text => /watch live|try again/i.test(text)), []);
  assert.equal(tryAgain, false, 'no card says Try again');
});

test('a closed form asks each open question once, with Continue as its one main button, and what was typed survives a redraw', live, () => {
  const {asks} = probe.result;
  assert.deepEqual(asks.values, ['1 month', ''], 'the typed answer is still in its box after the drawer drew again');
  assert.deepEqual(probe.result.cursor, {had: true, redrawn: true, kept: true}, 'the drawer was drawn again and the cursor is still in the box');
  assert.ok(asks.buttons.includes('Continue'), JSON.stringify(asks.buttons));
  assert.deepEqual(asks.buttons.filter(text => /Continue filling|Later/.test(text)), []);
  // Why-changed (owner, 21 Dec 2026: "instead of putting all the buttons in the actions menu. Let's use icons"): it waited in the drawer's menu.
  assert.deepEqual([asks.buttons.includes('Cancel application'), asks.words.includes('Cancel application')], [true, false], 'Cancel is an icon with its name in the label, never a second button with words');
  assert.match(asks.title, /The form closed · 2 left/);
  for (const question of ['What is your notice period?', 'Do you need a visa?']) assert.equal(asks.text.split(question).length - 1, 1, `"${question}" shows once in the whole drawer`);
  assert.match(asks.row, /2 questions, first: “What is your notice period\?”/, 'the row counts the questions and names the first (owner, 20 Dec 2026, the rows render)');
});

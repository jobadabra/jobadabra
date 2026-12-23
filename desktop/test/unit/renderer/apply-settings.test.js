// Settings → Apply (owner, 26 Oct 2026, hybrid fill step 2): the model (modes, answers, Full automation checks with defaults), the tab's markup with every
// applying setting in one place, and its ⌘K entries. The gate and the first-Apply dialog's wiring: test/guards/safety/apply-choice-gate.test.js.
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import path from 'node:path';
import {test} from 'node:test';
import {AUTO_DEFAULTS, MODES, applyChosen, applyOf, applyPatch, modeBuilt} from '../../../renderer/apply-settings-model.js';

const here = path.resolve(import.meta.dirname, '../../..');
const html = readScreenSource(path.join(here, 'renderer/index.html'), 'utf8');
const page = name => { const at = html.indexOf(`data-settings-page="${name}"`); return html.slice(at, html.indexOf('data-settings-page="', at + 10)); };

test('nothing saved: Standard automation, facts only, the owner\'s defaults, not chosen', () => {
  assert.deepEqual(applyOf({}), {mode: 'check', answers: 'facts', auto: {waitMin: 0}, chosenAt: '', autoConfirmedAt: '', linkedinConfirmedAt: '', allowIneligible: false});
  assert.deepEqual(AUTO_DEFAULTS, applyOf(undefined).auto);
  assert.equal(applyChosen({}), false);
  assert.equal(applyChosen({apply: {mode: 'check'}}), false, 'a mode saved from Settings without Confirm is not the choice');
});

test('a change keeps the rest; numbers stay in range; Confirm stamps the choice', () => {
  const now = new Date('2026-10-26T10:00:00Z');
  const one = applyPatch({}, {mode: 'check', auto: {waitMin: '500'}});
  assert.equal(one.apply.mode, 'check');
  assert.equal(one.apply.auto.waitMin, 120, 'clamped');
  assert.equal(one.apply.chosenAt, '');
  const two = applyPatch({apply: one.apply}, {auto: {waitMin: 'x'}}, {chosen: true, now});
  assert.equal(two.apply.mode, 'check');
  assert.equal(two.apply.auto.waitMin, 0, 'not a number: the default (no wait)');
  assert.equal(two.apply.chosenAt, now.toISOString());
  assert.equal(two.apply.allowIneligible, false, 'unrelated saves preserve the safe default');
  assert.equal(applyChosen(two), true);
  assert.equal(applyOf({apply: {mode: 'nonsense', answers: 'nonsense'}}).mode, 'check');
});

test('marked-ineligible opt-in is explicit, default-off, and preserved by unrelated settings changes', () => {
  assert.equal(applyOf({apply: {allowIneligible: true}}).allowIneligible, true);
  assert.equal(applyOf({apply: {allowIneligible: 'true'}}).allowIneligible, false, 'only boolean true opts in');
  const enabled = applyPatch({}, {allowIneligible: true});
  assert.equal(enabled.apply.allowIneligible, true);
  assert.equal(applyPatch({apply: enabled.apply}, {answers: 'ai'}).apply.allowIneligible, true);
  assert.equal(applyPatch({apply: enabled.apply}, {allowIneligible: false}).apply.allowIneligible, false);
});

test('three modes; only a built one can be the saved mode, the others are Coming soon', () => {
  assert.deepEqual(MODES.map(mode => mode.id), ['check', 'fill', 'auto']);
  assert.deepEqual(MODES.map(mode => mode.title), ['Standard automation', 'Background automation', 'Full automation']);
  assert.deepEqual(MODES.map(mode => mode.text), [
    'Fills in a visible browser; you review and submit.',
    'Fills in a hidden browser; you review and submit when ready.',
    'Fills and submits in a hidden browser when your checks pass.',
  ]);
  assert.deepEqual(MODES.filter(mode => modeBuilt(mode.id)).map(mode => mode.id), ['check', 'fill', 'auto'], 'Full automation is built (switch, 29 Oct 2026); it runs only once confirmed');
  assert.equal(applyPatch({}, {mode: 'fill'}).apply.mode, 'fill', 'Background automation is built (spec 2026-10-27, step B)');
  assert.equal(applyPatch({}, {mode: 'auto'}).apply.mode, 'auto', 'the window saves the pick; save() asks the confirmation first');
  const settings = readScreenSource(path.join(here, 'renderer/pages/apply-settings.js'), 'utf8');
  assert.match(settings, /disabled: [^,]*!modeBuilt\(mode\.id\)/, 'every surface draws an unbuilt mode disabled (modeCards)');
  assert.match(settings, /\['Coming soon', 'neutral'\]/);
  assert.doesNotMatch(settings + html, /MODE_TODAY|apply-mode-today|todayLine/, 'no "until then" line: an unbuilt mode cannot be picked');
});

test('every applying setting is on the Apply tab, and nowhere else', () => {
  const apply = page('apply');
  for (const id of ['setting-apply-mode', 'setting-apply-answers', 'setting-apply-ineligible', 'setting-consent', 'setting-claude', 'setting-apply-auto', 'apply-confirm-bar']) assert.ok(apply.includes(`id="${id}"`), id);
  assert.match(apply, /id="allow-ineligible"[^>]*aria-describedby="allow-ineligible-note"/);
  // Owner, 19 Dec 2026: "make the tick to be a switch like the ones above": Consent boxes uses the shared switch row, its text beside the switch, no "Tick" label.
  const consent = apply.slice(apply.indexOf('id="setting-consent"'), apply.indexOf('id="setting-claude"'));
  assert.match(consent, /<label class="switch-row">\s*<span class="switch"><input type="checkbox" id="consent-tick" aria-describedby="consent-tick-note">/);
  // Why-changed: the setting now also accepts certifications and agreements (owner, 23 Dec 2026: "All, never ask"), and its text must say so plainly, arbitration included.
  assert.match(consent, /id="consent-tick-note">Accept every consent, declaration and agreement in an application for you/);
  assert.match(consent, /contracts such as arbitration, where you give up the right to go to court/);
  assert.match(consent, /Never newsletters or marketing; signatures stay yours\./);
  assert.doesNotMatch(consent, />Tick</);
  assert.match(apply, /Apply to jobs marked not eligible/);
  assert.match(apply, /Include jobs even when the application kit says you are not eligible\./);
  assert.ok(!page('automation').includes('setting-claude'));
  assert.ok(!page('advanced').includes('setting-consent'));
  const settings = html.slice(html.indexOf('data-view="settings"'), html.indexOf('data-settings-page="logs"'));
  assert.equal((settings.match(/data-assistant-mode="full"/g) || []).length, 1, 'one accounts choice in Settings (the setup wizard asks the same setting)');
});

test('⌘K lists the Apply page and each of its cards (read from the page by nav.js)', () => {
  assert.match(html, /<button data-settings-go="apply"><i data-icon="send"><\/i>Apply<\/button>/);
  const nav = readScreenSource(path.join(here, 'renderer/pages/nav.js'), 'utf8');
  assert.match(nav, /querySelectorAll\('\[data-settings-go\]'\)/);
  assert.match(nav, /querySelectorAll\('\[data-settings-page\] \.setting\[id\]'\)/);
  for (const id of ['setting-apply-mode', 'setting-apply-answers', 'setting-apply-auto']) {
    assert.match(page('apply'), new RegExp(`class="setting panel" id="${id}"[^>]*>\\s*<div class="summary-head"><i data-icon="\\w+"></i><h3>`), `${id} has the heading ⌘K names it by`);
  }
});

// One pop-up for every Settings save (renderer/setting-save.js): "Saved", or "Not saved" with the reason and the control put back. Stand-in bridge, no app.
// Why (13 Dec 2026, owner): "Can we use toast notifications … whenever I do save some settings in settings" · "I don't like this in-line messages.. Use toast notifications instead".
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {beforeEach, test} from 'node:test';
import {install} from '../../tiny-dom.js';
import {DESKTOP, callArgs, jsFiles} from '../../toast-scan.js';

const body = install();
const make = (tag, props = {}) => { const node = Object.assign(globalThis.document.createElement(tag), props); body.append(node); return node; };
const {bindSettingToast, bindSwitch, saveSetting, settingDone, settingRefused, settingSaved} = await import('../../../renderer/setting-save.js');
let toasts = [], gone = 0;
beforeEach(() => { toasts = []; gone = 0; bindSettingToast(toast => { toasts.push(toast); return {remove: () => { gone++; }}; }); });
const PLACE = {card: 'apply-mode'};

test('a save that works says Saved once; the next one replaces it', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  assert.deepEqual(await saveSetting(async () => ({theme: 'dark'}), {target: PLACE}), {theme: 'dark'});
  assert.deepEqual([toasts[0].title, toasts[0].tone, toasts[0].target], ['Saved ✓', 'good', PLACE]);
  settingSaved({body: 'Find jobs: every day', target: PLACE});
  assert.equal(gone, 1, 'no stack of Saved pop-ups');
  assert.equal(toasts[1].body, 'Find jobs: every day');
  t.mock.timers.tick(3000);
  assert.equal(gone, 2, 'it closes by itself');
});

test('a refused or thrown save says why, and the control goes back', async () => {
  let back = 0;
  assert.equal(await saveSetting(async () => ({ok: false, error: 'The disk is full.'}), {target: PLACE, back: () => { back++; }}), null);
  assert.deepEqual([toasts[0].title, toasts[0].body, toasts[0].tone, back], ['Not saved', 'The disk is full.', 'warn', 1]);
  assert.equal(await saveSetting(async () => { throw new Error("Error invoking remote method 'saveSettings': Error: no space left"); }, {target: PLACE, back: () => { back++; }}), null);
  assert.deepEqual([toasts[1].body, back], ['no space left', 2], 'without the bridge\'s own words');
  await saveSetting(async () => ({ok: false}), {target: PLACE});
  assert.match(toasts[2].body, /Could not save it just now/, 'never an empty reason');
});

test('a reason that has a next step carries it', () => {
  const action = {label: 'Add your address', run: () => {}};
  settingRefused('Add your e-mail address first.', {target: PLACE, action});
  assert.equal(toasts[0].action, action);
});

test('a switch that is refused goes back on screen (Consent boxes, Filling)', async () => {
  const box = make('input', {id: 'consent-tick', checked: false}), dropdowns = make('input', {id: 'fill-dropdowns', checked: false});
  let answer = async () => { throw new Error('no space left'); };
  globalThis.window.pilot = {state: async () => ({settings: {}}), saveSettings: () => answer()};
  await (await import('../../../renderer/pages/consent-setting.js')).init();
  await (await import('../../../renderer/pages/fill-settings.js')).init();
  for (const control of [box, dropdowns]) {
    control.checked = false; control.dispatch('change');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual([control.checked, toasts.at(-1).title], [true, 'Not saved'], control.id);
  }
  answer = async () => ({});
  box.checked = false; box.dispatch('change');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([box.checked, toasts.at(-1).title], [false, 'Saved ✓']);
});

test('two rapid refused changes leave the switch at its original saved value', async () => {
  const box = make('input', {type: 'checkbox', checked: false}), writes = [];
  const first = Promise.withResolvers(), second = Promise.withResolvers();
  bindSwitch(box, on => { writes.push(on); return on ? first.promise : second.promise; }, {target: PLACE});
  box.checked = true; box.dispatch('change');
  box.checked = false; box.dispatch('change');
  first.reject(new Error('first write failed'));
  await new Promise(resolve => setImmediate(resolve));
  second.reject(new Error('second write failed'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(writes, [true, false]);
  assert.equal(box.checked, false);
  assert.deepEqual(toasts.map(toast => toast.body), ['first write failed', 'second write failed']);
});

test('rapid changes save in order and a refusal restores the last accepted change', async () => {
  const box = make('input', {type: 'checkbox', checked: false}), writes = [], completed = [];
  const first = Promise.withResolvers(), second = Promise.withResolvers();
  bindSwitch(box, on => { writes.push(on); return on ? first.promise : second.promise; }, {target: PLACE, done: answer => completed.push(answer)});
  box.checked = true; box.dispatch('change');
  box.checked = false; box.dispatch('change');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(writes, [true], 'the second bridge write waits for the first');
  first.resolve({on: true});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(writes, [true, false]);
  assert.equal(box.checked, false, 'the pending choice remains visible');
  second.resolve({ok: false, error: 'refused'});
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([box.checked, completed], [true, [{on: true}]]);
});

// A new Settings switch that saves without a word is the bug the owner saw; the pages that save a setting go through the one path.
test('the Settings pages save through the one path', () => {
  const read = file => fs.readFileSync(new URL(`../../../renderer/pages/${file}`, import.meta.url), 'utf8');
  const silent = ['consent-setting', 'fill-settings', 'theme', 'text-size', 'telemetry', 'report-form', 'pool', 'connections', 'apply-settings'].flatMap(name => read(`${name}.js`).split('\n')
    .filter(line => /pilot\.(saveSettings|setAutomation|setTheme|setTextSize|telemetrySet|testerLogsSet|reportFormSet|poolShareSet)\(/.test(line) && !/saveSetting\(|bindSwitch\(|write:|'welcome-/.test(line)).map(line => `${name}.js: ${line.trim().slice(0, 120)}`));
  assert.deepEqual(silent, []);
});

test('every Settings save names the card or tab its pop-up opens', () => {
  const missing = [];
  for (const file of jsFiles('renderer').filter(name => !name.endsWith('setting-save.js'))) {
    const source = fs.readFileSync(path.join(DESKTOP, file), 'utf8');
    for (const call of source.matchAll(/(?<![\w.])(?:settingSaved|settingRefused|settingMailed|settingDone|saveSetting|bindSwitch)\(/g)) {
      const args = callArgs(source, call.index + call[0].length);
      if (!/\btarget\b/.test(args)) missing.push(`${file}: ${call[0]}${args.slice(0, 80)}`);
    }
  }
  assert.deepEqual(missing, []);
});

// Why (13 Dec 2026, owner): "everywhere in setings, or profile... When we change something and there is no a specific "Save" button... we show toast notifications."
test('a change with no Save button answers with a pop-up, on every Settings and Profile page', () => {
  const AT_ONCE = {experience: ['experienceRemove', 'experienceRemoveAdded', 'linkedinDisconnect', 'saveContactField'], 'experience-grow': ['experienceAnswer', 'experienceAddSkills'],
    'experience-profile': ['undoCvGaps'], 'details-facts': ['undoDetailsTidy'], employers: ['employerActive'], settings: ['credentialDelete', 'credentialAssign'],
    connections: ['telegramDisconnect', 'googleDisconnect', 'telegramCloudOff', 'cloudOff'], 'gmail-imap': ['gmailDisconnect'], hosted: ['hostedOn', 'hostedOff', 'hostedDelete'], license: ['licenseRemove']};
  const silent = [];
  for (const [page, calls] of Object.entries(AT_ONCE)) {
    const lines = fs.readFileSync(path.join(DESKTOP, `renderer/pages/${page}.js`), 'utf8').split('\n');
    for (const call of calls) lines.forEach((line, i) => {
      if (line.includes(`pilot.${call}(`) && !/setting(Saved|Refused|Done)\(|saveSetting\(/.test(lines.slice(i, i + 12).join('\n'))) silent.push(`${page}.js:${i + 1} ${call}`);
    });
  }
  assert.deepEqual(silent, []);
});

test('a longer result (Disconnected …) stays for the pop-up\'s usual time; a failed one says why', () => {
  settingDone({ok: true}, {done: 'Google disconnected.', target: PLACE});
  assert.deepEqual([toasts[0].title, toasts[0].tone], ['Google disconnected.', 'good']);
  settingDone({ok: false, error: 'no connection'}, {done: 'Google disconnected.', target: PLACE});
  assert.deepEqual([toasts[1].body, toasts[1].tone], ['no connection', 'warn']);
  assert.doesNotMatch(toasts[1].title, /saved/i, 'a disconnect is no save');
});

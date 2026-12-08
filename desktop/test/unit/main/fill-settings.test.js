// Settings → Apply → Filling: the app keeps the extension's fill switches, answers them on POST /extension/fill-settings, and keeps a person's old Chrome values once (lib/fill-settings.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {carryFillSettings, fillSettingsOf, fillSettingsRoute} from '../../../lib/fill-settings.js';
import {switchOn, FILL_SWITCHES} from '../../../renderer/pages/fill-settings.js';

const memory = (saved = {}) => ({saved, settings: () => ({...saved}), saveSettings(patch) { Object.assign(saved, patch); return {...saved}; }});

test('nothing saved: eligibility, drop-downs and consents on, test mode off', () => {
  assert.deepEqual(fillSettingsOf({}, {dev: true}), {checkEligibility: true, clickDropdowns: true, acceptConsents: true, testMode: false});
  assert.deepEqual(fillSettingsOf({checkEligibility: false, clickDropdowns: false, acceptConsents: false, testMode: true}, {dev: true}),
    {checkEligibility: false, clickDropdowns: false, acceptConsents: false, testMode: true});
});

test('test mode is a dev build\'s only: an installed build answers false whatever is saved', () => {
  assert.equal(fillSettingsOf({testMode: true}, {dev: false}).testMode, false);
});

test('the old Chrome values are kept only where the app has none, so no setting flips', () => {
  const storage = memory({acceptConsents: true});
  assert.deepEqual(carryFillSettings(storage, {acceptConsents: false, checkEligibility: false, clickDropdowns: 'no', other: true}), ['checkEligibility']);
  assert.deepEqual(storage.saved, {acceptConsents: true, checkEligibility: false});
  assert.deepEqual(carryFillSettings(storage, {checkEligibility: true}), [], 'a second carry changes nothing');
});

test('the route keeps a carry, then answers the saved values; demo mode writes nothing', () => {
  const storage = memory();
  assert.deepEqual(fillSettingsRoute(storage, {dev: true})({carry: {clickDropdowns: false, testMode: true}}),
    {ok: true, checkEligibility: true, clickDropdowns: false, acceptConsents: true, testMode: true});
  const demo = memory();
  assert.equal(fillSettingsRoute(demo, {demo: true})({carry: {checkEligibility: false}}).checkEligibility, true);
  assert.deepEqual(demo.saved, {});
});

test('the window\'s switches read the same defaults and sit in Settings → Apply', () => {
  assert.equal(switchOn({}, 'checkEligibility'), true);
  assert.equal(switchOn({}, 'clickDropdowns'), true);
  assert.equal(switchOn({}, 'testMode'), false);
  const html = readFileSync(new URL('../../../renderer/index.html', import.meta.url), 'utf8');
  const apply = html.slice(html.indexOf('data-settings-page="apply"'), html.indexOf('id="setting-consent"'));
  for (const id of Object.values(FILL_SWITCHES)) assert.match(apply, new RegExp(`id="${id}"`), id);
  assert.match(apply, /<label class="switch-row" data-dev-only hidden>\s*<span class="switch"><input type="checkbox" id="fill-test-mode"/, 'test mode shows in a dev build only');
});

// The "turn on a feature" pop-up in the window (renderer/pages/discovery-popup.js): never over another pop-up, the setup, the tour, a running task or an application;
// every feature the app may ask about has its door and words here, Built-in AI excepted on purpose; the pop-up is counted by its name.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {isQuiet} from '../../../renderer/discovery-quiet.js';
import {FEATURES} from '../../../lib/discovery-config.js';

const read = file => fs.readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
const calm = {dialogOpen: false, setupShown: false, tourShown: false, running: false, applying: false};

test('only on a quiet screen: never during a run, an application, another pop-up, the setup or the tour', () => {
  assert.equal(isQuiet(calm), true);
  for (const busy of ['dialogOpen', 'setupShown', 'tourShown', 'running', 'applying']) assert.equal(isQuiet({...calm, [busy]: true}), false, busy);
});

test('each feature the settings can name has its door and words here; Built-in AI has none on purpose', () => {
  const source = read('renderer/pages/discovery-popup.js');
  for (const feature of FEATURES.filter(name => name !== 'built_in_ai')) assert.match(source, new RegExp(`\\n  ${feature}: \\{glyph: '[a-z]+'`), feature);
  assert.doesNotMatch(source, /\n {2}built_in_ai:/, 'the fallback the AI settings offer when the person\'s own AI cannot run: no pop-up');
  assert.match(source, /box\.dataset\.popup = `discover-/, 'counted by its name (renderer/popup-events.js)');
  assert.match(source, /later\.dataset\.action = 'not-now'; yes\.dataset\.action = 'accept'/);
});

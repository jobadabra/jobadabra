// J: a long dropdown on a form our server left open, and on an account form, keeps every choice.
// Why (31 Dec 2026): the server named 60 choices and the Mac kept 30 of them, and an account form's select was cut at 40, so a country late in the alphabet was not there to choose.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {recordFillForm, resolveFillAnswers} from '../../extension/fill-tab-inputs.js';
import {chooseOption} from '../../extension/account-act.js';
import {accountSketch} from '../lib/account-judge.js';
import {openOf as onTheMac} from '../lib/ready-handoff.js';
import {openOf as onTheServer} from '../ready-fill/stand-in.mjs';

const NAMES = [...Array.from({length: 246}, (_, i) => `Country ${String(i).padStart(3, '0')}`), 'Niger', 'Nigeria', 'Switzerland', 'United Kingdom of Great Britain and Northern Ireland, including the Crown Dependencies', 'Zimbabwe'];

test('J: an open question keeps every choice, long ones whole, from the server to the Mac', () => {
  const run = {trace: [{label: 'Country', type: 'select', required: true, outcome: 'left'}], debug: {form: [{label: 'Country', type: 'select', options: NAMES}]}};
  const named = onTheServer(run);
  assert.deepEqual(named[0].options, NAMES);
  assert.deepEqual(onTheMac({open: named}, [])[0].options, NAMES);
});

// The record the server reads is the extension's own (extension/fill-tab-inputs.js), written on both of its ways: as the form is read for the AI, and after a fill from the kit.
test('J: the extension\'s own record of the form keeps every choice, so the kept form has them all', async () => {
  const read = [{field: 'country', label: 'Country', type: 'select', required: true, filled: false, options: NAMES}];
  globalThis.chrome ||= {storage: {local: {get: async () => ({}), set: async () => {}}}};
  const kit = {};
  await recordFillForm({tab: {id: 1}, debug: kit, inPage: async () => read});
  const asked = {};
  await resolveFillAnswers({tab: {id: 1, url: 'https://jobs.example.test/1'}, config: {}, useAI: true, me: {}, debug: asked, step: () => {}, inPage: async () => null,
    readForm: async () => read, openQuestions: async () => ({fromKit: new Map(), contact: new Set(), open: []}), answers: [], offers: []});
  for (const debug of [kit, asked]) {
    const kept = onTheMac({open: onTheServer({trace: [{label: 'Country', type: 'select', required: true, outcome: 'left'}], debug})}, []);
    assert.deepEqual(kept[0].options, NAMES);
  }
});

test('J: an account form\'s select keeps every choice, long ones whole, for the AI', () => {
  const sketch = accountSketch({url: 'https://jobs.example.test/register', controls: [{type: 'select-one', label: 'Country', options: NAMES}]});
  assert.deepEqual(sketch.controls[0].options, NAMES);   // long ones whole too
});

test('J: a choice whose name was cut for the AI is still the one picked on the page', () => {
  const long = `${'Kingdom of a very long name, '.repeat(6)}and its islands`;   // past the 150 the sketch keeps
  const listed = accountSketch({url: 'https://jobs.example.test/register', controls: [{type: 'select-one', label: 'Country', options: ['Niger', long]}]}).controls[0].options[1];
  const menu = {labels: [{innerText: 'Country'}], getClientRects: () => [1], getAttribute: () => null, dispatchEvent: () => {}, options: [{text: 'Niger', value: 'n'}, {text: long, value: 'k'}]};
  const held = globalThis.document;
  globalThis.document = {querySelectorAll: () => [menu]};
  try {
    assert.equal(chooseOption('Country', listed.trim()), 'chosen');
    assert.equal(menu.value, 'k');
  } finally { globalThis.document = held; }
});

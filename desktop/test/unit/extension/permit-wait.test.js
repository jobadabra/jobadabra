// Guard: safety — a work-permit answer is a legal statement: it is asked again only for the country the form now names, and an answer the person gave is never written over (A157).
// Why (22 Dec 2026, met live on 0.9.93): Nebius lists Amsterdam, London and Zurich; while its Location was unanswered the sponsorship question stayed held, and nothing asked it again.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {permitWait} from '../../../../extension/permit-wait.js';

const ROW = {field: 'sponsor', label: 'Will you need sponsorship?', type: 'select', options: ['Yes', 'No']};
const HELD = [{field: 'sponsor', value: '', use: 'kind', waits_on: 'location'}];
const ANSWER = {Zurich: 'No', London: 'Yes'};

function page({location = '', sponsor = '', typing = false} = {}) {
  const shown = {location, sponsor}, asked = [], filled = [], kept = {}, held = {};
  const wait = permitWait({
    read: async (_tab, ids) => Object.fromEntries(ids.map(id => [id, shown[id] || ''])),
    ask: async (_tab, body) => { asked.push(body); const value = ANSWER[body.filled_fields[0].value]; return {answers: [{field: 'sponsor', value: value || '', use: value ? 'fill' : 'kind', computed: value ? 'work_table' : undefined}]}; },
    fill: async (_tab, label, value) => { filled.push([label, value]); shown.sponsor = value; return {ok: true}; },
    clear: async (_tab, id) => { shown[id] = ''; return true; },
    replace: async () => false,
    hold: async (_tab, id, on) => { held[id] = on; },
    typing: async () => typing,
    store: {get: async key => kept[key], set: async (key, value) => { kept[key] = value; }},
  });
  return {shown, asked, filled, held, wait, note: () => wait.note({id: 1}, HELD, [ROW], {location: 'Location'})};
}

test('Location open: held. Zurich picked: No. London picked after: Yes, over our own answer only', async () => {
  const at = page();
  await at.note();
  await at.wait.again({id: 1});
  assert.deepEqual([at.asked.length, at.filled.length], [0, 0]);
  at.shown.location = 'Zurich';
  await at.wait.again({id: 1});
  await at.wait.again({id: 1});   // the same place is not asked twice
  at.shown.location = 'London';
  await at.wait.again({id: 1});
  assert.deepEqual(at.filled, [[ROW.label, 'No'], [ROW.label, 'Yes']]);
  assert.equal(at.asked.length, 2);
  assert.deepEqual(at.asked[0], {fields: [ROW], filled_fields: [{field: 'location', label: 'Location', value: 'Zurich'}]});
});

test('the person\'s own answer stays, before or after the place is chosen', async () => {
  const first = page({sponsor: 'Yes'});
  await first.note();
  first.shown.location = 'Zurich';
  await first.wait.again({id: 1});
  assert.deepEqual([first.asked.length, first.filled.length], [0, 0]);
  const later = page();
  await later.note();
  later.shown.location = 'Zurich';
  await later.wait.again({id: 1});
  later.shown.sponsor = 'Yes';   // they changed our No
  later.shown.location = 'London';
  await later.wait.again({id: 1});
  assert.deepEqual(later.filled, [[ROW.label, 'No']]);
});

test('nothing is written while the person is typing; a place the table has no answer for leaves the question theirs', async () => {
  const busy = page({location: 'Zurich', typing: true});
  await busy.note();
  await busy.wait.again({id: 1});
  assert.deepEqual([busy.asked.length, busy.filled.length], [0, 0]);
  const other = page({location: 'Toronto'});
  await other.note();
  await other.wait.again({id: 1});
  assert.deepEqual(other.filled, []);
});

// The row says "Pick Location first, then Jobadabra answers this for you." only while Location is empty: once it has a value, answer or no answer (the AI busy, a country the table
// does not know), the question is an ordinary open one (owner, 22 Dec 2026).
test('the line goes away once the place is picked, whether or not an answer came', () => {
  const window = {};
  new Function('window', 'document', 'location', readFileSync(new URL('../../../../extension/page/review-payload.js', import.meta.url), 'utf8'))(window, {all: () => [], querySelectorAll: () => [], querySelector: () => null, title: '', documentElement: {getAttribute: () => null}}, {href: 'https://jobs.example.test/apply'});
  const why = placeFilled => {
    const list = [{label: 'Location', required: true, filled: placeFilled}, {label: ROW.label, required: true, filled: false, waits: 'Location'}];
    return window.__jobadabraReviewPayload({list, count: {}, manual: []}, [], {agree: /x^/, find: () => null}).why.find(one => one.label === ROW.label);
  };
  globalThis.D = {all: () => []};
  try {
    assert.equal(why(false).waits, 'Location');
    assert.equal(why(true).waits, undefined);
  } finally { delete globalThis.D; }
});

test('a new place the table cannot answer empties our old country\'s answer, never the person\'s', async () => {
  const at = page({location: 'Zurich'});
  await at.note();
  await at.wait.again({id: 1});
  at.shown.location = 'Toronto';
  await at.wait.again({id: 1});
  assert.equal(at.shown.sponsor, '');
});

test('our old answer is marked stale before the new place is asked about, and stays marked while no answer comes', async () => {
  const at = page({location: 'Zurich'});
  await at.note();
  await at.wait.again({id: 1});
  const busy = permitWait({read: async () => ({location: 'London', sponsor: 'No'}), ask: async () => null, fill: async () => ({ok: true}), clear: async () => true, replace: async () => true,
    hold: async (_tab, id, on) => { at.held[id] = on; }, typing: async () => false,
    store: {get: async () => [{row: ROW, on: 'location', onLabel: 'Location', seen: 'Zurich', ours: 'No', url: ''}], set: async () => {}}});
  await busy.again({id: 1});
  assert.equal(at.held.sponsor, true);
});

test('another page in the tab drops the held questions: coming back does not wake them', async () => {
  const at = page({location: 'Zurich'});
  await at.note();
  await at.wait.again({id: 1, url: 'https://jobs.example.test/another'});
  await at.wait.again({id: 1});
  assert.deepEqual([at.asked.length, at.filled.length], [0, 0]);
});

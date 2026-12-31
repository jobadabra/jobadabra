// A menu that never answers costs that menu, not the ones after it, and a menu given up on is said as such (31 Dec 2026, a person's Ashby form: "the pick never reached it" hid which it was).
// Made-up page and a fake Chrome; the clock is mocked, so the 8 s deadlines pass at once.
import assert from 'node:assert/strict';
import {mock, test} from 'node:test';
import {clickCombos, forgetGivenUp, gaveUpOn} from '../../../../extension/flow.js';
import {applyCombos, menuCause} from '../../../../extension/menu-reason.js';

// menus: [{label, hangs}]; a hanging menu's press is never answered by Chrome, any other is picked by its press.
function fakePage(menus) {
  const armed = menus.map((menu, i) => ({...menu, id: i + 1}));
  const left = () => armed.filter(menu => !menu.picked);
  const window = {
    __jobadabraArmedCount: () => left().length,
    __jobadabraNextCombo: skip => { const menu = left().find(one => ![].concat(skip).includes(one.id)); return menu ? {id: menu.id, label: menu.label, x: menu.id, y: 1} : null; },
  };
  const chrome = {
    storage: {local: {get: async () => ({}), set: async () => {}, remove: async () => {}}, session: {get: async () => ({}), set: async () => {}, remove: async () => {}}},
    debugger: {attach: async () => {}, detach: async () => {}, onDetach: {addListener() {}}, sendCommand: (target, method, params) => {
      const menu = armed.find(one => one.id === params?.x);
      if (menu?.hangs) return new Promise(() => {});
      if (menu && params.type === 'mouseReleased') menu.picked = true;
      return Promise.resolve({});
    }},
    scripting: {executeScript: async ({func, args = []}) => [{result: func(...args)}]},
    tabs: {get: async () => ({url: 'https://forms.example.test/apply#jobpilotto-fill'}), sendMessage: async () => {}},
    runtime: {sendMessage: async () => {}, getManifest: () => ({version: '0'}), id: 'x'},
  };
  return {window, chrome};
}

async function onPage(menus, work) {
  const saved = {window: globalThis.window, document: globalThis.document, chrome: globalThis.chrome};
  const {window, chrome} = fakePage(menus);
  Object.assign(globalThis, {window, chrome, document: {querySelector: () => null, querySelectorAll: () => []}});
  mock.timers.enable({apis: ['setTimeout', 'Date'], now: 1_000_000});
  try { return await work(); } finally { mock.timers.reset(); Object.assign(globalThis, saved); }
}
// Runs the clock until the promise settles.
async function passed(promise) {
  let done = false;
  const settled = promise.finally(() => { done = true; });
  settled.catch(() => {});
  for (let i = 0; i < 20000 && !done; i++) { await new Promise(resolve => setImmediate(resolve)); mock.timers.tick(100); }
  assert.ok(done, 'the pass never ended');
  return settled;
}
const rows = labels => labels.map(label => ({label, reason: 'dropdown that opens only on a real click', outcome: 'left'}));
const picked = results => Object.fromEntries(results.map(one => [one.label, one.picked]));

test('a menu that never answers is given up on and the menus after it are still picked', () => onPage([{label: 'Slow', hangs: true}, {label: 'Location'}, {label: 'Country'}], async () => {
  forgetGivenUp(7);
  const results = await passed(clickCombos(7));
  assert.deepEqual(picked(results), {Slow: false, Location: true, Country: true});
  assert.deepEqual(gaveUpOn(7), ['Slow']);
}));

test('a later pass does not wait on it again, and says so instead of "the pick never reached it"', () => onPage([{label: 'Slow', hangs: true}], async () => {
  forgetGivenUp(8);
  await passed(clickCombos(8));
  const before = Date.now(), results = await passed(clickCombos(8)), trace = rows(['Slow']);
  applyCombos(trace, results);
  assert.ok(Date.now() - before < 5000, 'no second wait');
  assert.match(trace[0].reason, /^dropdown given up on, it did not answer/);
  assert.equal(menuCause(trace[0].reason), 'menu_given_up');
}));

test('stalls in one pass never cost more than one whole menu\'s limit', () => onPage(Array.from({length: 40}, (unused, i) => ({label: `Slow ${i}`, hangs: true})), async () => {
  forgetGivenUp(9);
  const before = Date.now(), results = await passed(clickCombos(9));
  assert.ok(results.length > 2 && results.length < 40, `${results.length} menus tried`);
  assert.ok(Date.now() - before <= 180_000, `${Date.now() - before} ms in all`);
}));

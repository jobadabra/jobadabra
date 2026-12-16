// A page the AI calls a form, counted before its script drew the fields, keeps its kind once the fields are there (extension/fill-flow-read.js correctPage, formDrawn).
// Why (16 Dec 2026, the owner's Ashby-hosted application, Duna): the count was read before the AI's 10-15 s judgment; the form was drawn meanwhile, "a form with no fields"
// forgot the right kind, the next judgment called the form a posting, and the run ended "no form" again and again.
import assert from 'node:assert/strict';
import {test} from 'node:test';

const EMPTY = {fields: 0, files: 0, textareas: 0, passwords: 0, choices: 0, buttons: 2, nodes: 40};
const DRAWN = {...EMPTY, fields: 3, buttons: 3, nodes: 90};

// The page's reads, one answer per look (the last one repeats); every other call of the browser answers nothing.
function browser(shapes) {
  let look = 0;
  // Any depth: chrome.storage.onChanged.addListener(...), chrome.tabs.get(...) answer nothing.
  const anything = () => new Proxy(() => Promise.resolve(undefined), {get: (_target, key) => (key === 'then' ? undefined : anything())});
  globalThis.chrome = new Proxy({scripting: {executeScript: () => Promise.resolve([{result: shapes[Math.min(look++, shapes.length - 1)]}])}},
    {get: (all, key) => all[key] || anything()});
  globalThis.fetch = () => Promise.resolve({ok: true, json: async () => ({ok: true})});
}

// Runs the correction step for a page counted empty that the AI called a form. -> what was forgotten.
async function correct(shapes) {
  browser(shapes);
  const {correctPage} = await import('../../extension/fill-flow-read.js');
  const forgotten = [];
  const step = {tab: {id: 7, url: 'https://jobs.example/acme/1/application'}, gen: 1, counts: EMPTY, asked: {kind: 'form', role: 'form', by: 'ai', rung: 2},
    flow: {askKind: async () => null, late: () => false, forgetKind: async (_tab, _kind, why) => { forgotten.push(why); }, sayStep: () => {}, formDrawn: {waitMs: 300, everyMs: 20}}};
  await correctPage(step).catch(() => {});   // what comes after the correction (the account step, the panel) reads a real browser; only the correction is checked here
  return {forgotten, step};
}

test('a form drawn after the first count keeps its kind, and the fill goes on with the fields it now has', async () => {
  const {forgotten, step} = await correct([EMPTY, DRAWN]);
  assert.deepEqual(forgotten, []);
  assert.equal(step.counts.fields, 3);
});

test('a page that never draws a field is still called empty (positive control)', async () => {
  const {forgotten} = await correct([EMPTY]);
  assert.deepEqual(forgotten, ['a form with no fields']);
});

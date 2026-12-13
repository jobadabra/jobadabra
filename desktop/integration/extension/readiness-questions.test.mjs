/* global window */
// Check apply readiness asks about every required question a form shows (extension/page/asked-fields.js questions, read by extension/triage-look.js), and a robot-check frame the page keeps hidden is not shown to
// the judges as a check (extension/account-fill.js accountSketch, extension/page-reads.js). Why (13 Dec 2026, two live fills): a form with six required menus was promised as "can be applied automatically" from its
// text boxes alone, and a form with an invisible check came back to the person as a bot check. Real Chrome on a hand-made page; no network, no AI, nothing is sent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {functionSource} from '../../e2e/ladder-capture.mjs';
import {READER_FILES} from '../../../extension/judge-sketch.js';
import {shapeOfPage} from '../../../extension/page-reads.js';

const menu = (id, label, inside = '') => `<div class="field"><label for="${id}">${label}</label><div><button type="button" id="${id}" role="combobox" aria-haspopup="listbox" aria-expanded="false" style="min-width:160px;min-height:24px">${inside}</button></div></div>`;
const form = fields => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Apply</title><style>.starred::after{content:" *"}</style></head><body><h1>Apply</h1><form onsubmit="return false">
<div class="field"><label for="first">First name *</label><input id="first" required></div>${fields}<button type="submit">Send application</button></form></body></html>`;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

/** The page with `fields`: its questions as the readiness check reads them, the judge's sketch and the page counts. */
async function read(fields) {
  const page = await browser.newPage();
  await page.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: route.request().resourceType() === 'document' && route.request().frame().parentFrame() ? '<p>frame</p>' : form(fields)}));
  await page.goto('https://jobs.example.com/apply');
  for (const file of READER_FILES) await page.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
  const questions = await page.evaluate(() => window.__jobadabraAsked.questions().map(row => [row.label, row.pick]));
  const sketch = await page.evaluate(functionSource('account-fill.js', 'export function accountSketch')), counts = await page.evaluate(`(${shapeOfPage})()`);
  await page.close();
  return {questions, sketch, counts};
}

test('menus, a Yes/No pair, options and a title starred by the page\'s style are required questions answered by choosing; one tick is not', async () => {
  const {questions} = await read(`${menu('place', 'Do you live near the office?<span> * (required)</span>')}${menu('hint', 'Worked here before? *', '<span>Select</span>')}${menu('code', 'Country code', 'Switzerland +41')}
    <div class="field"><label class="field-title">Do you need a visa? *</label><div><button type="button" aria-pressed="false">Yes</button><button type="button" aria-pressed="false">No</button></div></div>
    <fieldset><legend>Notice period *</legend><label><input type="radio" name="np"> One month</label><label><input type="radio" name="np"> Three months</label></fieldset>
    <div class="field"><label class="starred" for="heard">Where did you hear about us?</label><input id="heard" role="combobox"></div>
    <div class="field"><input id="terms" type="checkbox"><label for="terms">I accept the privacy policy *</label></div>
    <div class="field"><label for="nick">Nickname</label><input id="nick"></div>`);
  const picks = Object.fromEntries(questions);
  const named = start => Object.entries(picks).filter(([label]) => label.startsWith(start)).map(([, pick]) => pick);
  for (const label of ['Do you live near the office?', 'Worked here before?', 'Do you need a visa?', 'Notice period', 'Where did you hear about us?']) assert.deepEqual(named(label), [true], label);
  assert.deepEqual(named('I accept the privacy policy'), [false], 'a consent the fill can tick');
  assert.deepEqual([named('Nickname'), named('Country code')], [[], []], 'an optional question is not asked');
});

test('a robot-check frame the page hides is no check; one it shows still is', async () => {
  const frame = visibility => `<div style="visibility:${visibility}"><iframe src="https://check.example.net/box" width="256" height="60"></iframe></div>`;
  const hidden = await read(frame('hidden')), shown = await read(frame('visible'));
  assert.deepEqual([hidden.sketch.frames, hidden.counts.frames, hidden.counts.formFrames, hidden.counts.frameHosts], [[], 0, 0, []]);
  assert.deepEqual([shown.sketch.frames, shown.counts.frames, shown.counts.formFrames, shown.counts.frameHosts], [['check.example.net'], 1, 1, ['check.example.net']]);
});

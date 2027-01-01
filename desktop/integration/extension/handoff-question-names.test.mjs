// Guard: data — a kept answer must be matched by its question when the page renames its ids on every load; without it the person's answer is asked again (A152, A143).
// Real Chrome on a made-up page, the extension's own page scripts loaded; no network, nothing is sent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';
import {handoffOf} from '../../ready-fill/live.mjs';
import {answersFromSnapshot, matchAnswers} from '../../lib/ready-handoff.js';

const QUESTION = 'How much AI infrastructure experience do you have?';
// The question is a label tied to no control (its `for` names nothing); the group's names change at each load, only the part after "_" stays.
const page = load => `<!doctype html><title>Apply</title><form>
<div class="field-entry"><label class="heading" for="nothing">${QUESTION}</label>
<label><input type="radio" name="${load}_879aeb66" checked> Integrated and supported</label><label><input type="radio" name="${load}_879aeb66"> Used a little</label></div>
<div class="field-entry"><label class="heading" for="nothing-2">How did you first find out about this position?</label><input id="${load}_src" role="combobox" placeholder="Start typing..." value="Career page"></div></form>`;

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function read(load) {
  const tab = await browser.newPage();
  await tab.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: page(load)}));
  await tab.goto('https://jobs.example.com/apply');
  for (const file of PAGE_FILES) await tab.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
  const handoff = await handoffOf(await tab.context().newCDPSession(tab));
  await tab.close();
  return handoff.snapshot.fields;
}

test('a choice and a search box are kept under their question, and found again when the page renames its ids', async () => {
  const first = answersFromSnapshot(await read('f86ae079')), second = await read('0c5be2d1');
  assert.deepEqual(first.map(each => each.label), [QUESTION, 'How did you first find out about this position?']);
  const found = matchAnswers(first.map(each => ({field: each.field, label: each.label, answer: each.answer})), second.filter(each => each.type === 'radio' || each.id).map(each => ({field: each.type === 'radio' ? each.name : each.id, label: each.type === 'radio' ? QUESTION : each.label})));
  assert.equal(found.answers[0]?.value, 'Integrated and supported', 'matched by its question, not by its id');
});

// Why (31 Dec 2026): a measured run judges its forms from this snapshot, and it did not say which fields the page requires.
test('the snapshot says which fields the page requires, and says nothing on the others', async () => {
  const tab = await browser.newPage();
  await tab.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: '<!doctype html><form><label>Name <input id="n" required></label><label>Note <input id="o"></label><label>City * <input id="s"></label><label>Phone <input id="k" class="field required"></label><fieldset role="radiogroup" aria-required="true"><legend>Remote?</legend><label><input type="radio" name="r" id="y"> Yes</label><label><input type="radio" name="r" id="no"> No</label></fieldset></form>'}));
  await tab.goto('https://jobs.example.com/apply');
  for (const file of PAGE_FILES) await tab.addScriptTag({content: fs.readFileSync(new URL(`../../../extension/${file}`, import.meta.url), 'utf8')});
  const {snapshot} = await handoffOf(await tab.context().newCDPSession(tab));
  await tab.close();
  assert.deepEqual(snapshot.fields.filter(each => each.id).map(each => [each.id, each.required === true]), [['n', true], ['o', false], ['s', true], ['k', true], ['y', true], ['no', true]]);
});

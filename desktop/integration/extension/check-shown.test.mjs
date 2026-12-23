// "Solve the check" and "Finish the form" in the drawer bring the held page to the very thing left, with our panel off it (A202, A208; owner, 22 Dec 2026: "we implemented 'Solve the check' inside the drawer").
// Real: the hidden browser's own reveal (extension/background-session.mjs), panel-form.js and panel-yield.js on a long page in a headless Chromium. Stood in: chrome's tabs and script injection, our card.
/* global window, document */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {askedItems} from '../../renderer/asked-items.js';
import {createBackgroundSession} from '../../../extension/background-session.mjs';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';

const URL_ = 'https://jobs.example.test/apply#jobpilotto-fill=held';
const TERMS = 'I agree to the terms';
// A film from another site stands above the form; the check is a frame of another site at the form's end, where our card would lie over it, as over the consent above it.
const PAGE = check => `<!doctype html><body style="margin:0;height:3000px"><iframe id="film" src="https://films.example.test/" style="width:640px;height:360px"></iframe>
  <form style="position:absolute;top:900px;left:300px"><label>First name <input id="first" name="first"></label><label>Email <input id="email" name="email"></label>
  <p style="margin:900px 0 0 300px"><label><input id="terms" type="checkbox" required> ${TERMS}</label></p>${check}</form>
  <div id="jobadabra-review-host" style="position:fixed;right:18px;bottom:18px;z-index:2147483646"></div><script>
    document.getElementById('jobadabra-review-host').attachShadow({mode: 'open'}).innerHTML = '<div class="card" style="width:560px;height:640px;background:#fff"></div>';</script></body>`;
const CHECK = '<iframe id="check" src="https://checks.example.test/" style="width:300px;height:70px"></iframe>';
const source = name => fs.readFileSync(new URL(`../../../extension/${name}`, import.meta.url), 'utf8');

const PAGE_FILES = ['page/deep-dom.js', 'page/skeleton.js', 'page/required-mark.js', 'page/typed-check.js', 'page/read-back.js', 'page/label-before.js', 'page/coverage.js', 'page/option-groups.js', 'page/open-asks.js', 'page/review-payload.js'];

const TEST_MS = 30000, TEST_CAP = {timeout: TEST_MS + CLOSE_MS + 5000};
test('the drawer\'s press brings the check, or the field left, into view and folds the panel off it', TEST_CAP, clocked(TEST_MS, async () => {
  at('starting Chromium');
  const browser = await chromium.launch();
  onHang(() => browser.close());
  try {
    const page = await browser.newPage({viewport: {width: 1000, height: 700}});
    let html = PAGE(CHECK), stored = {};
    await page.route('**/*', route => route.fulfill({contentType: 'text/html', body: new URL(route.request().url()).host === 'jobs.example.test' ? html : '<p>another site</p>'}));
    const tab = {id: 2, windowId: 1, url: URL_};
    const run = createBackgroundSession({parseMark: url => new URL(url).hash.match(/jobpilotto-fill=([^&]+)/)?.[1] || '', chrome: {
      storage: {local: {get: async key => ({[key]: stored[key]}), set: async value => { stored = {...stored, ...value}; }}},
      tabs: {query: async () => [], get: async () => tab}, windows: {create: async () => ({id: 1, tabs: [tab]}), get: async () => ({id: 1}), update: async () => ({id: 1})},
      scripting: {executeScript: async ({func, args = []}) => [{documentId: 'top', result: await page.evaluate(`(${func})(...${JSON.stringify(args)})`)}]}}});
    await run.start({session: 'held', url: URL_, mode: 'fill'});
    const open = async () => {
      await page.goto('about:blank');   // the same address with a # would keep the page as the case before left it
      await page.goto(URL_);
      for (const name of [...PAGE_FILES, 'panel-form.js', 'panel-yield.js']) await page.addScriptTag({content: source(name)});
      await page.evaluate(() => { const card = document.getElementById('jobadabra-review-host').shadowRoot.querySelector('.card'); window.__jobadabraPanelYields({card, fold: () => { card.hidden = true; }}); });
    };
    const seen = id => page.evaluate(wanted => {
      const box = document.getElementById(wanted).getBoundingClientRect(), card = document.getElementById('jobadabra-review-host').shadowRoot.querySelector('.card');
      return {inView: box.top >= 0 && box.bottom <= window.innerHeight, cardOpen: !card.hidden};
    }, id);
    at('the check');
    await open();
    assert.deepEqual(await seen('check'), {inView: false, cardOpen: true}, 'the page starts at its top, our card open');
    await run.reveal('held', '', 'check');
    assert.deepEqual(await seen('check'), {inView: true, cardOpen: false});
    assert.equal((await seen('film')).inView, false, 'another site\'s frame outside the form is not taken for the check');
    at('the field left');
    await open();
    assert.deepEqual(await seen('terms'), {inView: false, cardOpen: true});
    assert.equal((await run.reveal('held', TERMS)).found, true);
    await page.waitForFunction(() => { const box = document.getElementById('terms').getBoundingClientRect(); return box.top >= 0 && box.bottom <= window.innerHeight; });
    assert.equal((await seen('terms')).cardOpen, false, 'the panel is off the box');
    // Why (27, 23 Dec 2026): a label finds neither of two fields with one name, nor one with none; the page's own key, its turn among the unnamed, or the letter's mark does.
    at('fields a label cannot tell apart');
    const far = (id, extra = '') => `<p style="margin:900px 0 0"><input data-at="${id}" ${extra}></p>`;
    html = PAGE('').replace('</form>', `<fieldset><legend>Job 1</legend><label style="display:block;margin-top:900px">Employer <input id="one" required></label></fieldset><fieldset><legend>Job 2</legend><label style="display:block;margin-top:900px">Employer <input id="two" required></label></fieldset>${far('blank', 'required')}${far('blank2', 'required')}${far('letter', 'data-jobadabra-letter="1"')}</form>`);
    await open();
    const inView = id => page.waitForFunction(wanted => { const box = document.querySelector(`#${wanted}, [data-at=${wanted}]`).getBoundingClientRect(); return box.top >= 0 && box.bottom <= window.innerHeight + 1; }, id);
    const report = await page.evaluate(() => { const list = window.__jobadabraPanelForm.fields(), open = list.filter(field => field.required && !field.filled); return {pending: open.map(field => field.label || 'A required field'), asks: window.__jobadabraOpenAsks(list, () => false)}; });
    const items = askedItems(report), named = label => items.filter(each => each.label === label);
    assert.deepEqual([named('Employer').length, named('A required field').map(each => [each.kind, each.place])], [2, [['page', {unnamed: 1}], ['page', {unnamed: 2}]]]);
    for (const [item, id] of [[named('Employer')[1], 'two'], [named('Employer')[0], 'one'], [named('A required field')[1], 'blank2'], [named('A required field')[0], 'blank'], [{label: 'Cover letter', place: {letter: true}}, 'letter']]) {
      assert.deepEqual(await run.reveal('held', item.label, '', item.place), {ok: true, found: true}, id);
      await inView(id);
    }
    assert.equal((await run.reveal('held', 'Employer')).found, false, 'the label alone is never a guess between two');
    assert.equal((await run.reveal('held', TERMS, '', {key: 'gone-1'})).found, true, 'a field the page drew anew is found by its label');
    assert.deepEqual(await run.reveal('held', 'Not on this form', '', {key: 'gone-1'}), {ok: true, found: false}, 'nowhere: the view opens all the same and the app says so');
    at('a page with no check');
    html = PAGE('').replace(/<iframe id="film".*?<\/iframe>/, '');
    await open();
    assert.equal(await run.reveal('held', '', 'check'), true, 'the page is still shown');
    assert.equal(await page.evaluate(() => window.scrollY), 0, 'and stays where it is');
  } finally { await browser.close(); }
}));

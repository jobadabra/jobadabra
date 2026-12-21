// Guard: data — a Yes/No answered with the page's own buttons is kept and comes back after a restart, with no AI and with the person's own change first.
// Why (21 Dec 2026, seen live on 0.9.78): the kept form read only inputs, menus and text areas, so a form that stood ready came back with its Yes/No question open.
// A real Chromium (headless, never a window), the extension's own page scripts and the recorded shape of such a form (desktop/e2e/recorded/ashby-yes-no-buttons-1). Stood in: the AI's answers.
/* global window, document */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';
import {handoffOf} from '../../ready-fill/live.mjs';
import {createKeptForms} from '../../lib/kept-forms.js';
import {lineOf, nextStep} from '../../renderer/next-step.js';
import {pipelineStage} from '../../renderer/pipeline-stage.js';
import {recheckKept} from '../../../app-core/src/kept-recheck.js';

const TEST_MS = 60000;   // a hang guard: the browser starts in ~1 s, the page is local
const root = new URL('../../../', import.meta.url), FORM = fs.readFileSync(new URL('desktop/e2e/recorded/ashby-yes-no-buttons-1/form.html', root), 'utf8');
const WORK = 'Are you authorized to work in the country where the job is located?', VISA = 'Will you now or in the future require sponsorship for employment visa status in this country?';
const OFFICE = 'Are you able to work from our US office three days per week?';

// The two ways our fill presses such a button: its own click, or a real press where the site refuses a script's click.
for (const [how, realOnly] of [['the fill\'s own click', false], ['a real press', true]]) test(`a Yes/No answered by ${how} comes back after a restart; what the person pressed wins`, {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async () => {
  const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(FORM); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  onHang(() => server.close());
  const browser = await chromium.launch({headless: true}), folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-kept-choices-'));
  onHang(() => browser.close());
  const url = `http://127.0.0.1:${server.address().port}/apply`, job = `${url}/job`, kept = createKeptForms(folder);
  const context = await browser.newContext();
  const open = async () => {
    const page = await context.newPage();
    await page.goto(url);
    await page.evaluate(only => {
      window.__jobadabraNoGuard = true;   // as the extension sets it (extension/fill-one.js)
      if (only) window.addEventListener('click', event => { if (!event.isTrusted && event.target.closest('[aria-pressed]')) { event.stopImmediatePropagation(); event.preventDefault(); } }, true);
    }, realOnly);
    for (const file of PAGE_FILES) await page.evaluate(fs.readFileSync(new URL(`extension/${file}`, root), 'utf8'));
    return {page, cdp: await context.newCDPSession(page), asked: await page.evaluate(() => window.__jobadabraDescribeForm())};
  };
  // As the extension does it: the fill's own click, then a real press where the page says it was refused (extension/press-real.js).
  const fill = async (page, answers) => {
    await page.evaluate(given => window.__jobadabraExtensionFill(given, {}, null, '', false).then(() => true), answers);
    await page.evaluate(() => { document.documentElement.setAttribute('data-jobadabra-driving', '1'); });
    let pressed = 0;
    for (let spots = await page.evaluate(() => window.__jobadabraPressSpots()); spots.length; spots = await page.evaluate(() => window.__jobadabraPressSpots())) {
      await page.mouse.click(spots[0].x, spots[0].y);
      assert.equal(await page.evaluate(field => window.__jobadabraPressedNow(field), spots[0].field), true, spots[0].field);
      pressed += 1;
    }
    await page.evaluate(() => document.documentElement.removeAttribute('data-jobadabra-driving'));
    assert.equal(pressed, realOnly ? 2 : 0, 'positive control: pressed the way this test means');
  };
  const shown = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.ashby-application-form-input-yesno')].map(group => [group.parentElement.querySelector('label').textContent, group.querySelector('[aria-pressed=true]')?.textContent || ''])));

  try {
    at('the first fill');
    const first = await open(), of = label => first.asked.find(row => row.label === label).field;
    await fill(first.page, [[WORK, 'Yes', 'settled'], [VISA, 'No', 'settled']].map(([label, value, declares]) => ({field: of(label), value, declares, source: 'the AI', use: 'fill', confidence: 'high', category: 'knockout'})));
    assert.deepEqual(await shown(first.page), {[WORK]: 'Yes', [VISA]: 'No', [OFFICE]: ''}, 'positive control: the fill pressed them');
    kept.save('s1', job, await handoffOf(first.cdp));

    at('the same form after a restart');
    const second = await open(), back = kept.answersFor(`${url}#jobpilotto-fill=s1`, second.asked, job);
    const settled = recheckKept(back, second.asked, true), choices = settled.answers.filter(each => each.field.startsWith('aria:'));
    assert.deepEqual(choices.map(each => [each.value, each.use]), [['Yes', 'fill'], ['No', 'fill']], 'both answers, to be filled, none asked again');
    assert.ok(settled.rest.some(row => row.label === OFFICE), 'only the question nobody answered is open');
    await fill(second.page, choices.map(each => ({...each, source: 'the earlier fill'})));
    assert.deepEqual(await shown(second.page), {[WORK]: 'Yes', [VISA]: 'No', [OFFICE]: ''}, 'the page stands as it did');

    at('the person changes one by hand');
    await second.page.locator('.ashby-application-form-field-entry', {hasText: VISA}).getByRole('button', {name: 'Yes'}).click();
    kept.save('s1', job, await handoffOf(second.cdp), {byPerson: true});
    const theirs = kept.read('s1').answers.filter(each => each.field.startsWith('aria:')).map(each => [each.label, each.answer.value, each.answer.mine === true]);
    assert.deepEqual(theirs.sort(), [[WORK, 'Yes', false], [VISA, 'Yes', true]].sort(), 'their press is theirs, our own stays ours');
    assert.equal(kept.notTheirs('s1'), '', 'the page is proven to hold it, so the one Submit gate is not stopped by it');

    at('the site resets the group the person chose in, then the person clears one themselves');
    const visa = second.page.locator('.ashby-application-form-field-entry', {hasText: VISA}), visaKept = () => kept.read('s1').answers.find(each => each.label === VISA)?.answer.value;
    const release = () => visa.locator('[aria-pressed]').evaluateAll(all => all.forEach(button => button.setAttribute('aria-pressed', 'false')));
    await release();
    kept.save('s1', job, await handoffOf(second.cdp), {byPerson: true});
    assert.equal(visaKept(), 'Yes', 'a reset by the site takes nothing away');
    await visa.getByRole('button', {name: 'Yes'}).click();
    await visa.locator('[aria-pressed]').first().evaluate((_, label) => {   // a site whose second press takes the choice back
      const entry = [...document.querySelectorAll('.ashby-application-form-field-entry')].find(each => each.textContent.includes(label));
      const group = entry.querySelector('[data-jobadabra-group]');   // and names the group itself, so it carries no mark of ours
      delete group.dataset.jobadabraGroup; group.id = 'visa-choice';
      entry.addEventListener('click', () => entry.querySelectorAll('[aria-pressed]').forEach(button => button.setAttribute('aria-pressed', 'false')));
    }, VISA);
    await visa.getByRole('button', {name: 'Yes'}).click();
    const cleared = (await handoffOf(second.cdp)).snapshot.fields.find(row => row.type === 'choice' && row.label === VISA);
    assert.deepEqual([cleared.field ?? cleared.id, cleared.value, cleared.emptied], ['aria:visa-choice', '', true], 'their own press took it back');

    at('a page that lost its choices takes nothing away');
    const third = await open();
    kept.save('s1', job, await handoffOf(third.cdp), {byPerson: true});
    assert.equal(kept.read('s1').answers.filter(each => each.field.startsWith('aria:')).length, 2);

    at('a form kept by 0.9.78, whose copy has no such answer');
    await first.page.getByRole('textbox').first().fill('Alex Doe');   // a copy with no answer at all is not kept
    const whole = await handoffOf(first.cdp);
    kept.save('old', job, {...whole, snapshot: {...whole.snapshot, fields: whole.snapshot.fields.filter(row => row.type !== 'choice')}});
    const fourth = await open(), older = kept.answersFor(`${url}#jobpilotto-fill=old`, fourth.asked, job);
    const open4 = recheckKept(older, fourth.asked, true).rest.filter(row => row.label === WORK);
    assert.equal(open4.length, 1, 'the question is asked again, never lost in silence');
    const row = {id: 'old', kind: 'form', status: 'running', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyAt: 1, readyToSendAt: 1, missing: open4.map(each => each.label)}};
    assert.deepEqual([pipelineStage(row), lineOf(nextStep(row))], ['needs', `1 question: “${WORK}”`], 'left unanswered, it is in Needs you by its name');
  } finally { await browser.close(); server.close(); }
}));

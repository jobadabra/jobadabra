// Guard: safety — a form that stood ready with "No" to "Are you authorized to work in the country where the job is located?", an answer that came from another job, stops being ready when it comes back:
// the question is open, the other answer is only suggested, and nothing is typed over in silence.
// Why (A86, 21 Dec 2026, met live on 0.9.82): a job in Berlin stood at "No", sure, from an answer saved on a form for a job in London, and every reopen typed it again.
// A real Chromium (headless, never a window), the extension's page scripts and panel, the recorded shape of such a form, the app's answer call and kept form. Stood in: the AI's two replies.
/* global window */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {PAGE_FILES} from '../../../extension/page-files.js';
import worker from '../../../app-core/src/index.js';
import {handoffOf} from '../../ready-fill/live.mjs';
import {createKeptForms} from '../../lib/kept-forms.js';
import {lineOf, nextStep} from '../../renderer/next-step.js';
import {pipelineStage} from '../../renderer/pipeline-stage.js';

const TEST_MS = 60000;   // a hang guard: the browser starts in ~1 s, the page is local
const root = new URL('../../../', import.meta.url), FORM = fs.readFileSync(new URL('desktop/e2e/recorded/ashby-yes-no-buttons-1/form.html', root), 'utf8');
const PANEL = ['panel-form.js', 'page/open-asks.js', 'page/review-payload.js'];
const WORK = 'Are you authorized to work in the country where the job is located?', ZONE = 'EU / EEA + Switzerland: yes, freely', APPLY = 'https://jobs.example.test/apply', JOB = `${APPLY}/job`;
const reply = body => ({stop_reason: 'end_turn', usage: {billing: 'subscription'}, content: [{type: 'text', text: JSON.stringify(body)}]});

test('a ready form whose "No" came from another job comes back open, with the other answer suggested', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async () => {
  const browser = await chromium.launch({headless: true}), context = await browser.newContext();
  onHang(() => browser.close());
  await context.route('**/*', route => route.fulfill({contentType: 'text/html; charset=utf-8', body: FORM}));
  const kept = createKeptForms(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-permit-')), {permit: label => label === WORK});
  const open = async () => {
    const page = await context.newPage();
    await page.goto(APPLY);
    await page.evaluate(() => { window.__jobadabraNoGuard = true; });   // as the extension sets it (extension/fill-one.js)
    for (const file of [...PAGE_FILES, ...PANEL]) await page.addScriptTag({content: fs.readFileSync(new URL(`extension/${file}`, root), 'utf8')});
    return {page, cdp: await context.newCDPSession(page), asked: await page.evaluate(() => window.__jobadabraDescribeForm())};
  };
  const fill = (page, answers, theirs = null) => page.evaluate(([given, own]) => window.__jobadabraExtensionFill(given, {}, null, '', false, own).then(() => true), [answers, theirs]);
  const report = page => page.evaluate(() => { const panel = window.__jobadabraPanelForm; return window.__jobadabraReviewPayload({list: panel.fields()}, [], {agree: panel.AGREE, find: panel.find}); });
  const pressed = page => page.locator('.ashby-application-form-field-entry', {hasText: WORK}).locator('[aria-pressed=true]').allTextContents();
  try {
    at('the form as the older build left it: filled "No" and settled');
    const first = await open(), field = first.asked.find(row => row.label === WORK).field;
    await fill(first.page, [{field, value: 'No', declares: 'settled', source: 'the AI', use: 'fill', confidence: 'high', category: 'knockout'}]);
    assert.deepEqual(await pressed(first.page), ['No'], 'positive control');
    const before = await report(first.page);
    assert.deepEqual([before.filled.includes(WORK), before.ours.includes(WORK)], [true, true], 'what our fill pressed is ours, never "by you"');
    kept.save('s1', JOB, await handoffOf(first.cdp));

    at('it comes back: the answer call reads the question again, and the table answers it');
    const second = await open(), calls = [];
    const aiClient = {messages: {create: async request => {
      calls.push('form');
      return reply({eligible: true, eligibility_note: '', pay_asks: [], start_asks: [], permit_asks: [{field, asks: 'work_right', countries: ['DE'], searched: true, yes: 'Yes', no: 'No'}], answers: [{field, note: '', value: 'Yes', confidence: 'high', category: 'knockout', use: 'fill', fact: 'work_permit', link_box: 'none', declares: 'none', source: ZONE}]});
    }}};
    const env = {EXTENSION_TOKEN: 'fictional', aiClient, PROFILE_TEXT: `- ${ZONE}`, WORK_TABLE: {nationality: [], rows: [{codes: ['DE'], status: 'yes, freely'}]}, ANSWERS_TEXT: '', KNOWLEDGE_TEXT: '', store: {findJob: async () => ({id: 'j', title: 'Engineer', company: 'Acme', location: 'Berlin, Germany', url: JOB}), kit: async () => null},
      nightAnswers: (url, fields) => kept.answersFor(url, fields, JOB), onKeptChecked: (url, checked) => kept.markChecked(url, checked, JOB)};
    const response = await worker.fetch(new Request('https://bot.test/extension/answer', {method: 'POST', headers: {Authorization: 'Bearer fictional', 'content-type': 'application/json'},
      body: JSON.stringify({url: `${APPLY}#jobpilotto-fill=s1`, fields: second.asked.filter(row => row.label === WORK)})}), env, {});
    const {answers} = await response.json();
    assert.deepEqual(calls, ['form'], 'the table answers: no second reading');
    await fill(second.page, answers.map(each => ({...each, source: 'the AI'})), kept.theirsFor(JOB)?.values);

    at('what the person sees');
    assert.deepEqual(await pressed(second.page), [], 'neither the old answer nor the new one is typed');
    const after = await report(second.page), offered = after.proposals.find(each => each.label === WORK);
    assert.ok(after.pending.includes(WORK), JSON.stringify(after.pending));
    assert.equal(offered?.value, 'Yes', 'the other answer is offered');
    const row = {id: 's1', kind: 'form', status: 'running', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyAt: 1, readyToSendAt: 1, missing: after.missing.filter(label => label === WORK)}};
    assert.deepEqual([pipelineStage(row), lineOf(nextStep(row))], ['needs', `1 question: “${WORK}”`], 'Needs you, no longer Ready to send');
  } finally { await browser.close(); }
}));

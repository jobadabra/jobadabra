/* global document */
// The letter goes to a form once (the real extension, a made-up employer and applicant, no network). Guard: data — a form that keeps its
// buttons after an upload must get the letter as the file the person approved, and no empty or second text box.
// Why (23 Dec 2026, A224): a later fill pass no longer counted the file it had attached and pressed "Enter manually" after it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {startRealExtension} from '../../e2e/lib/real-extension.mjs';
import {capOf, CLOSE_MS, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {pollUntil} from '../../e2e/lib/wait-on-state.mjs';

const TEST_MS = 120000, CAP = {timeout: TEST_MS + CLOSE_MS + 5000}, URL_ = 'https://jobs.example.com/letter-file-first/apply';
const FORM = fs.readFileSync(new URL('../../e2e/recorded/letter-box-behind-button-1/form.html', import.meta.url), 'utf8');

test('a letter attached as a file opens no text box, on any fill pass', CAP, clocked(TEST_MS, async () => {
  const answer = {
    '/extension/page-kind': () => ({ok: true, kind: 'form', role: 'form', by: 'ai', confidence: 0.99}),
    '/extension/answer': () => ({ok: true, eligible: true, answers: []}),
    '/extension/kit': () => ({job: {company: 'Example', role: 'Engineer', url: URL_, key: 'x'}, kit: {answers: [], cover_letter: 'Example letter.', check_before_sending: [], eligible: true}}),
  };
  const run = await startRealExtension({letter: true, allowAllSites: true, offline: true, answer});
  onHang(() => run.close());
  try {
    await run.context.route('https://jobs.example.com/**', route => route.fulfill({contentType: 'text/html', body: FORM}));
    await run.page.goto(`${URL_}#jobpilotto-fill`, {waitUntil: 'domcontentloaded'});
    const {value: record} = await pollUntil(async () => run.requests.find(request => request.route === '/extension/run' && request.body.includes('"trace"')), found => !!found, {capMs: capOf(60000), log: () => {}, what: 'the fill record'});
    await run.page.waitForTimeout(3000);   // a later pass presses after the record is sent
    const given = await run.page.evaluate(() => ({file: document.querySelector('#cover_letter').files[0]?.name || '', box: !!document.querySelector('#cover_letter_text')}));
    assert.deepEqual(given, {file: 'letter.pdf', box: false}, record?.body.slice(0, 600) || 'no fill record');
  } finally { await run.close(); }
}));

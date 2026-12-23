/* global document */
// What the form held at Send reaches the fill's own row, in the real extension: an answer the person changed after the fill, on a form that empties itself at the press (A211, 22 Dec 2026); so does its change to how that answer came about (lib/answer-chain.js). Made-up employer and applicant.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {startRealExtension} from '../../e2e/lib/real-extension.mjs';
import {capOf, CLOSE_MS, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {pollUntil} from '../../e2e/lib/wait-on-state.mjs';
import {answerChainRoute, answerChainsFor} from '../../lib/answer-chain.js';

const TEST_MS = 60000, JOB = 'https://jobs.example.test/apply/1';
const FORM = `<!doctype html><title>ML Engineer</title><body><h1>Apply: ML Engineer</h1><form onsubmit="event.preventDefault(); this.reset()">
  <label>First name <input id="first_name" name="first_name" required></label><label>Last name <input id="last_name" name="last_name" required></label>
  <input type="hidden" name="csrf" value="hidden-token"><textarea name="g-recaptcha-response" style="display:none">captcha-token</textarea>
  <label>Email <input id="email" name="email" type="email" required></label><button type="submit">Submit application</button></form>`;

test('an answer changed before Submit is the one kept with the fill', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async () => {
  const app = await startRealExtension({allowAllSites: true, onCleanup: onHang});
  const chains = () => app.requests.filter(each => each.route === '/extension/answer-chain' && each.body).map(each => JSON.parse(each.body));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-chain-')), storage = {path: name => path.join(dir, name)};
  const runs = () => app.requests.filter(each => each.route === '/extension/run' && each.body).map(each => JSON.parse(each.body));   // the stand-in app answers each with the row 'e2e-run'
  try {
    await app.context.route('https://jobs.example.test/**', route => route.fulfill({status: 200, contentType: 'text/html', body: FORM}));
    const page = await app.context.newPage();
    await page.goto(`${JOB}#jobpilotto-fill=sent-answers`);
    await pollUntil(async () => runs().some(run => !run.update), yes => yes, {capMs: capOf(40000), log: () => {}});
    await pollUntil(() => page.evaluate(() => document.documentElement.dataset.jobpilottoFill || ''), seen => /"state":"done"/.test(seen), {capMs: capOf(20000), log: () => {}});
    await page.getByRole('textbox', {name: 'First name'}).fill('Robin');
    await page.getByRole('button', {name: 'Submit application'}).click();
    const {value: sent} = await pollUntil(async () => runs().find(run => run.held), run => !!run, {capMs: capOf(20000), log: () => {}});
    assert.equal(sent.update, 'e2e-run');
    assert.equal(sent.held.find(each => /first name/i.test(each.label))?.value, 'Robin');
    assert.doesNotMatch(JSON.stringify(sent), /hidden-token|captcha-token/);
    // How the answer came about, put through the app's own route: the saved detail won, and the person's change is linked to it.
    const {value: told} = await pollUntil(async () => chains(), all => all.some(each => each.held), {capMs: capOf(20000), log: () => {}});
    assert.doesNotMatch(JSON.stringify(told), /hidden-token|captcha-token/);
    for (const each of told) answerChainRoute(storage)(each);
    const first = Object.values(answerChainsFor(storage).read(told[0].url).fields).find(each => /first name/i.test(each.question));
    assert.deepEqual([first.won.place, first.outcome, first.corrected?.value], ['your details', 'filled', 'Robin']);
    await app.assertIsolated();
  } finally { await app.close(); fs.rmSync(dir, {recursive: true, force: true}); }
}));

// Guard: safety — the practice check job (practice/cases/practice-check) in Jobadabra's own browser, as the practice app runs it: with the practice host map that browser loads the practice server
// and no other address, our extension fills the form beside the made-up check, code never passes the check, and the person's own press in the live view does. A made-up person; nothing presses Submit.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {createPageBrowser} from '../../lib/page-browser/index.js';
import {allPracticeJobs} from '../../practice/jobs.js';
import {loadCases, startPractice} from '../../practice/server.js';
import {createStandIn} from '../../ready-fill/stand-in.mjs';
import {needsElectron} from '../../test/needs-electron.js';
import {PDF, PERSON, own, until} from './page-browser-site.js';

const read = (browser, expression) => browser.cdp.send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true}).then(answer => answer?.result?.value);

test('the practice check job: practice server only, filled beside the check, passed only by the person\'s press', needsElectron, async () => {
  const job = allPracticeJobs().find(each => each.name === 'practice-check'), folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-own-practice-')), notes = [];
  const server = await startPractice({cases: loadCases([job.name], job.dir)});
  const kept = {JOBADABRA_E2E: process.env.JOBADABRA_E2E, ARGS: process.env.JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS};
  Object.assign(process.env, {JOBADABRA_E2E: '1', JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS: JSON.stringify([`--host-resolver-rules=${server.hostRules()}`, '--ignore-certificate-errors'])});   // as practice/launch.mjs hands it
  const standIn = await createStandIn({contact: PERSON, jobs: [{id: 'practice', url: job.url, title: job.title, company: job.company, kit: {answers: []}, cv: PDF}]}, {answer: () => ({answers: [], usd: 0}), pageKind: () => ({role: 'form', kind: 'form'}), log: (...line) => notes.push(JSON.stringify(line).slice(0, 300))});
  const browser = createPageBrowser({folder: path.join(folder, 'browser'), ...own(), log: (...line) => notes.push(JSON.stringify(line).slice(0, 300))});
  const evidence = what => () => `${what}\n${notes.slice(-25).join('\n')}`;
  try {
    await browser.open({url: `${job.url}#jobpilotto-fill=practice`, port: standIn.port, token: 'night', live: true, site: true});
    await until(async () => (await read(browser, 'document.getElementById("email")?.value')) === PERSON.email, evidence('the filled form'));
    assert.equal(await read(browser, 'document.querySelector("[name=practice-captcha-response]").value'), '', 'code never passes the check');
    // A real employer's name does not resolve here: the practice map sends every other name nowhere.
    assert.equal(await read(browser, 'fetch("https://www.example.org/").then(() => "reached", () => "refused")'), 'refused');
    // The person's own press on the box, through the live view, once the fill is over (the fill overlay holds a person's presses while the extension types: panel-overlay.js).
    await until(async () => (await read(browser, '!document.getElementById("jobadabra-fill-overlay")')) === true, evidence('the fill overlay lifted'));
    await read(browser, 'document.querySelector("#check iframe").scrollIntoView({block: "center"})');
    const box = await read(browser, 'JSON.stringify(document.querySelector("#check iframe").getBoundingClientRect())').then(JSON.parse);
    const at = {x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2)};
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await browser.cdp.send('Input.dispatchMouseEvent', {type, ...at, button: 'left', clickCount: 1});
    await until(async () => (await read(browser, 'document.querySelector("[name=practice-captcha-response]").value')) === 'practice-pass', evidence('the person\'s press passing the check'));
    assert.equal(server.caught().length, 0, 'nothing pressed Submit');
    assert.equal(server.strangers(), 0, 'no other host was asked of the practice server');
  } finally {
    await browser.close(); standIn.close?.(); await server.close();
    for (const [name, value] of [['JOBADABRA_E2E', kept.JOBADABRA_E2E], ['JOBADABRA_E2E_BACKGROUND_BROWSER_ARGS', kept.ARGS]]) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
    fs.rmSync(folder, {recursive: true, force: true, maxRetries: 5});
  }
});

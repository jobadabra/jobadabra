// Integration test (extension layer): a Jobs-check read of a posting whose Apply opens the form on another page always ends in a report, never silence.
// Why (8 Nov 2026, owner: "we fixed this type of bugs tens of times. Why it's still there?"; picked "Local test first"): 4 of 4 XING reads on the owner's run ended
// with no report at the 150 s cap; Apply moved the tab and extension/triage-look.js returned null ("the page it moved to reports"), and nothing proved that page ever did.
// Real: the extension as the app copies it for its hidden browser (desktop/ready-fill/extension-copy.mjs, owned), the storage the app writes (extension-storage.mjs), a real
// headless Chromium, the fixture site's three ways an Apply press moves (same tab, a new tab by link, a new tab by script). Stood in: the app (poll, page kind, every other route
// answered {ok: true} and logged). The page-kind stand-in answers from the fixture's own truth (the posting is a posting, the form a form), as the AI does on these pages.
// Nothing here reaches the owner's app, profile or a real site: every host maps to the local fixture server, the app is a loopback stand-in.
/* global globalThis */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {after, before, test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CHAIN, LATE, SCRIPTED, SIGNUP, hostRules, startForms} from '../../e2e/lib/forms.mjs';
import {OPENS} from '../../e2e/lib/scripted-opens.mjs';
import {EXTENSION_DIR} from '../../e2e/lib/extension.mjs';
import {OWNED_WORKER} from '../../e2e/lib/own-worker.mjs';
import {at, capOf, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {pollUntil} from '../../e2e/lib/wait-on-state.mjs';
import {copyForNight} from '../../ready-fill/extension-copy.mjs';
import {setExtensionStorage} from '../../ready-fill/extension-storage.mjs';
import {POST_CORS} from '../../lib/server-http.js';
import {sessionTabUrl} from '../../lib/session-tab.js';

const READ_MS = 45000;   // hang guard only: a read that reports at all does so in seconds (the owner's direct forms: 3-20 s); the owner's hang was 150 s
const pathOf = url => { try { return new URL(url).pathname.replace(/(.)\/$/, '$1'); } catch { return ''; } };
const FORM_PATHS = new Set([LATE.formPath, CHAIN.formPath, SCRIPTED.formPath]);
// The button the page-kind AI names on each fixture page that is not the form (lib/forms.mjs *_PAGES), as it does on a real posting (its applyButton).
const BUTTONS = {[LATE.path]: 'Apply', [CHAIN.path]: 'Apply', [CHAIN.stepPath]: 'To apply', [SCRIPTED.path]: 'Apply now'};
const SHAPES = [
  {name: 'Apply opens the form in the same tab', url: LATE.url},
  {name: 'Apply opens a new tab by its link', url: CHAIN.url},
  {name: 'Apply opens the form by script (window.open)', url: SCRIPTED.url},
  ...Object.keys(OPENS).filter(how => !['plain', 'dialogCheck'].includes(how)).map(how => ({name: `Apply opens the form by script (${how})`, url: `${SCRIPTED.url}?open=${how}`})),
];

let forms, app, context, worker, dir;
const asked = [];   // every route the extension asked the stand-in app, in order: the evidence a red prints
const reports = new Map(), steps = new Map(), waiters = new Map();
const looks = new Map();   // page -> how often it was asked afresh (a look after a press)
let pending = [], over = [];   // over: reads the app stopped waiting for (a timeout, Cancel)

/** The page-kind answer for one ask, from the fixture's truth. */
function kindOf(sent) {
  if (['headings', 'buttons', 'controls', 'frames'].every(part => !sent[part]?.length)) return {error: 'empty page'};   // as the app answers it, with no AI (lib/ladder/rung2-sketch.js askSketch)
  const form = FORM_PATHS.has(pathOf(sent.url));
  if (pathOf(sent.url) === SIGNUP.accountPath) return {role: 'account', kind: 'other', accountStep: 'sign_in', botCheck: false, by: 'ai'};
  const fresh = !form && sent.fresh === true && (looks.set(sent.url, (looks.get(sent.url) || 0) + 1), looks.get(sent.url));
  if (fresh > 1) return {role: 'no-form', kind: 'other', applyButton: '', botCheck: /dialogCheck/.test(sent.url), by: 'ai'};   // after the dialog's button
  if (fresh) return {role: 'no-form', kind: 'posting', applyButton: 'Continue without an account', applyRoute: 'manual', botCheck: false, by: 'ai'};   // the look after a press that brought no form: the dialog's own way on
  return form ? {role: 'form', kind: 'form', botCheck: false, by: 'ai'} : {role: 'no-form', kind: 'posting', applyButton: BUTTONS[pathOf(sent.url)] || '', botCheck: false, by: 'ai'};
}

/** The stand-in app: hands out each queued read once on a poll, keeps every step and report by session, answers page kind from the fixture's truth. */
function startApp() {
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      let sent = {};
      try { sent = body ? JSON.parse(body) : {}; } catch { sent = {}; }
      const route = new URL(req.url, 'http://x').pathname;
      asked.push(`${route}${sent.action ? ` ${sent.action}` : ''}${sent.step ? ` ${sent.step}` : ''}${sent.url ? ` ${pathOf(sent.url)}` : ''}`);
      const json = value => { res.writeHead(200, {'content-type': 'application/json', ...POST_CORS}); res.end(JSON.stringify(value)); };
      if (req.method === 'OPTIONS') { res.writeHead(204, POST_CORS); res.end(); return; }   // the extension's preflight, answered as the app's server does (lib/server-http.js)
      if (route === '/extension/background-apply' && sent.action === 'poll') { const jobs = pending, closes = over; pending = []; over = []; return json({ok: true, jobs, closes}); }
      if (route === '/extension/background-apply' && sent.action === 'triage-step') { (steps.get(sent.session) || steps.set(sent.session, []).get(sent.session)).push(sent.step); return json({ok: true}); }
      if (route === '/extension/background-apply' && sent.action === 'triage-read') { reports.set(sent.session, sent); waiters.get(sent.session)?.(sent); return json({ok: true}); }
      if (route === '/extension/page-kind') { if (!/moved=never/.test(sent.url)) json(kindOf(sent)); return; }   // moved=never: an answer that never comes
      return json({ok: true});
    });
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({port: server.address().port, close: () => new Promise(done => { server.close(done); server.closeAllConnections?.(); })})));
}

/** A headless Chromium with one extension copy and every host on the local fixtures; Chrome's pop-up blocker stays on, as in the app and for a person. */
const launch = (profile, extension) => chromium.launchPersistentContext(profile, {
  headless: false, ignoreHTTPSErrors: true, ignoreDefaultArgs: ['--disable-extensions', '--disable-popup-blocking'],
  args: ['--headless=new', `--disable-extensions-except=${extension}`, `--load-extension=${extension}`, `--host-resolver-rules=${hostRules(forms.port)}`, '--ignore-certificate-errors', '--no-first-run', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
});

before(async () => {
  forms = await startForms();
  app = await startApp();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-triage-moves-'));
  const extension = path.join(dir, 'extension');
  copyForNight(app.port, EXTENSION_DIR, extension, {owned: true});   // the app's own copy for its hidden browser (lib/background-browser.js)
  context = await launch(path.join(dir, 'profile'), extension);
  worker = context.serviceWorkers().find(each => OWNED_WORKER.test(each.url())) || await context.waitForEvent('serviceworker', {predicate: each => OWNED_WORKER.test(each.url()), timeout: 30000});
  await setExtensionStorage(worker, {workerUrl: `http://127.0.0.1:${app.port}`, token: 'stand-in-token', backgroundOwner: 'stand-in-owner'});
  console.log(`owned flag in the copied worker: ${await worker.evaluate(() => typeof globalThis.__jobadabraBackgroundOwned)}`);
});

after(async () => {
  await context?.close();
  await app?.close();
  await forms?.close();
  if (dir) fs.rmSync(dir, {recursive: true, force: true});
});

// A hang closes what the file opened, so the red names the stage instead of node's bare timeout (e2e-harness rule 1/7; Gitar on #3615).
const closeOnHang = () => { onHang(() => context?.close()); onHang(() => app?.close()); onHang(() => forms?.close()); };
/** The report of a read, or null at the cap; the cap's timer is cleared when the race settles so a passed test leaves nothing running (Gitar on #3615). */
async function reportOf(reported) {
  let cap;
  const none = new Promise(resolve => { cap = setTimeout(() => resolve(null), capOf(READ_MS)); });
  try { return await Promise.race([reported, none]); } finally { clearTimeout(cap); }
}

for (const [index, shape] of SHAPES.entries()) {
  test(`a read where ${shape.name} ends in a report`, {timeout: READ_MS + 30000}, clocked(READ_MS + 15000, async () => {
    closeOnHang();
    const session = `tr0000000${index}`;   // the reader's own id shape (lib/triage-reader.js: tr + 8)
    const reported = new Promise(resolve => waiters.set(session, resolve));
    pending.push({session, url: sessionTabUrl(shape.url, session), mode: 'read'});
    at('the poll that hands the read over');
    await worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
    at('the read\'s report');
    const from = asked.length;
    const report = await reportOf(reported);
    assert.ok(report, `no report within ${READ_MS / 1000} s (the owner's hang). Steps told: ${JSON.stringify(steps.get(session) || [])}. The extension asked the app: ${JSON.stringify(asked.slice(from - 2))}`);
    assert.equal(report.unreadable === true ? report.why : 'read', 'read', `the read ended unreadable (${report.why}); steps ${JSON.stringify(steps.get(session) || [])}`);
    assert.equal(report.look?.role, 'form', `the report is not the form Apply opened: ${JSON.stringify(report)}`);
  }));
}

// The twin's hidden browser on 8 Nov 2026 held 4 old sessions handed to the person (28 Oct, 5 Nov: modes fill and auto, manualRequired, their tabs long gone) and none of its 11 reads opened a window.
test('a read still opens beside old sessions handed to the person', {timeout: READ_MS + 30000}, clocked(READ_MS + 15000, async () => {
  closeOnHang();
  await worker.evaluate(rows => globalThis.chrome.storage.local.set({backgroundApplySessions: rows}), Object.fromEntries(['a1b2c3d4-0001', 'a1b2c3d4-0002', 'a1b2c3d4-0003', 'a1b2c3d4-0004'].map((id, i) => [id,
    {session: id, mode: i < 2 ? 'auto' : 'fill', window: 900 + i, tab: 175744000 + i, url: sessionTabUrl(LATE.url, id), manualRequired: true, manualReason: 'needs_user', startedAt: Date.UTC(2026, 10, 5) + i}])));
  const session = 'tr0000000s';
  const reported = new Promise(resolve => waiters.set(session, resolve));
  pending.push({session, url: sessionTabUrl(LATE.url, session), mode: 'read'});
  at('the poll that hands the read over');
  await worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
  at('the read\'s report');
  const from = asked.length;
  const report = await reportOf(reported);
  assert.ok(report, `no report within ${READ_MS / 1000} s beside old sessions. Steps told: ${JSON.stringify(steps.get(session) || [])}. The extension asked the app: ${JSON.stringify(asked.slice(from - 2))}`);
  assert.equal(report.look?.role, 'form', `the report is not the form Apply opened: ${JSON.stringify(report)}`);
}));

// Why (13 Dec 2026, live): "Continue without an account" opened a "make sure you're human" step, and the job was said to have no form. The check is named, and nothing is pressed after it.
test('a check that the visitor is human behind the start route is the read\'s reason, and nothing is pressed after it', {timeout: READ_MS + 30000}, clocked(READ_MS + 15000, async () => {
  closeOnHang();
  const session = 'tr0000000c', url = `${SCRIPTED.url}?open=dialogCheck`, reported = new Promise(resolve => waiters.set(session, resolve));
  looks.clear();
  pending.push({session, url: sessionTabUrl(url, session), mode: 'read'});
  at('the poll that hands the read over');
  await worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
  at('the read\'s report');
  const report = await reportOf(reported);
  assert.deepEqual([report?.simple, report?.why], [false, 'captcha'], JSON.stringify(report));   // words-ok: the read's own reason id
  assert.equal([...looks.values()].reduce((sum, n) => sum + n, 0), 2, 'one look after each press, not more');
}));

// The person's own browser presses with the same code: the extension as they install it (not the app's hidden copy), Chrome's pop-up blocker on, a tab the app opened for a session.
test('in the person\'s browser every way of opening the form leads this tab to it', {timeout: 240000}, clocked(220000, async () => {
  const extension = path.join(dir, 'extension-own');
  copyForNight(app.port, EXTENSION_DIR, extension, {owned: false});
  const own = await launch(path.join(dir, 'profile-own'), extension);
  onHang(() => own.close());
  try {
    const background = own.serviceWorkers()[0] || await own.waitForEvent('serviceworker', {timeout: 30000});
    await setExtensionStorage(background, {workerUrl: `http://127.0.0.1:${app.port}`, token: 'stand-in-token'});
    const ended = {};
    for (const [index, how] of Object.keys(OPENS).filter(each => each !== 'dialogCheck').entries()) {
      at(`the form by ${how}`);
      looks.clear();
      const page = await own.newPage();
      await page.goto(sessionTabUrl(`${SCRIPTED.url}?open=${how}`, `own0000${index}`), {waitUntil: 'domcontentloaded'});
      ended[how] = await page.waitForURL(url => url.pathname === SCRIPTED.formPath, {timeout: capOf(30000)}).then(() => 'form', () => 'still the posting');
      await page.close();
    }
    assert.deepEqual(ended, Object.fromEntries(Object.keys(ended).map(how => [how, 'form'])));
  } finally { await own.close(); }
}));

// Why (13 Dec 2026, live): a posting sent on to an address with its own #part lost the app's mark; the extension never knew the tab, and the read sat 30 s at "opened", twice, without a report.
for (const [index, [to, expected]] of [['form', {role: 'form'}], ['gone', {unreadable: true, why: 'posting_gone'}], ['signin', {unreadable: undefined, why: 'login'}]].entries()) {
  test(`a posting the site sends on to an address with its own #part is read (${to})`, {timeout: READ_MS + 30000}, clocked(READ_MS + 15000, async () => {
    closeOnHang();
    const session = `tr0000000m${index}`.slice(-10), reported = new Promise(resolve => waiters.set(session, resolve));
    pending.push({session, url: sessionTabUrl(`${SCRIPTED.url}?moved=${to}`, session), mode: 'read'});
    at('the poll that hands the read over');
    await worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
    at('the read\'s report');
    const report = await reportOf(reported);
    assert.ok(report, `no report. Steps told: ${JSON.stringify(steps.get(session) || [])}`);
    assert.deepEqual(to === 'form' ? {role: report.look?.role} : {unreadable: report.unreadable, why: report.why}, expected, JSON.stringify(report));
    at('the read\'s tab closed');
    const landed = page => page.url().includes('#from=');   // the tab's address names no session any more
    await pollUntil(() => context.pages().filter(landed).map(page => page.url()), open => open.length === 0, {capMs: capOf(10000), tickMs: 100});   // closed right after the report
    assert.deepEqual(context.pages().filter(landed).map(page => page.url()), [], 'the tab of a read that ended stays open');
  }));
}

// Why (18 + 19 Dec 2026, owner's app.log): a EURES posting is drawn by its own script; the read judged it half a second after the load, while it was empty, and said "Couldn't read" 4 of 4 times.
test('a posting drawn seconds after its load is read through to the form on the employer\'s own page; one that stays empty says so', {timeout: 2 * READ_MS}, clocked(2 * READ_MS - 10000, async () => {
  closeOnHang();
  const ended = {};
  for (const [index, drawn] of ['4000', 'never'].entries()) {
    const session = `tr0000000d${index}`.slice(-10), reported = new Promise(resolve => waiters.set(session, resolve)), from = asked.length;
    pending.push({session, url: sessionTabUrl(`${SCRIPTED.url}?drawn=${drawn}`, session), mode: 'read'});
    at(`the report of the posting drawn after: ${drawn}`);
    await worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
    const report = await reportOf(reported);
    ended[drawn] = {role: report?.look?.role, why: report?.why, steps: steps.get(session)};
    if (drawn === 'never') assert.deepEqual(asked.slice(from).filter(line => line.startsWith('/extension/page-kind')), [], 'an empty page costs no AI question');
  }
  assert.deepEqual(ended, {4000: {role: 'form', why: '', steps: ['opened', 'looking', 'pressing', 'looking']}, never: {role: undefined, why: 'blank', steps: ['opened', 'looking']}});
}));

test('a read the app stopped waiting for closes its tab, also where a redirect took the mark', {timeout: 60000}, clocked(50000, async () => {
  closeOnHang();
  const session = 'tr0000000t', landed = page => page.url().includes('moved=never');
  pending.push({session, url: sessionTabUrl(`${SCRIPTED.url}?moved=silent`, session), mode: 'read'});
  await worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
  at('the page the redirect leads to');
  await pollUntil(() => steps.get(session) || [], told => told.includes('looking'), {capMs: capOf(10000), tickMs: 100});
  const open = context.pages().filter(landed);
  assert.equal(open.length, 1, 'the read waits on its page');
  over = [{session}];
  at('the app gives the read up');
  const closed = open[0].waitForEvent('close', {timeout: capOf(10000)});   // throws, naming the event, when the tab stays
  await worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
  await closed;
}));

test('a page the person opened is never taken for the app\'s, also when its site redirects the same way', {timeout: READ_MS + 30000}, clocked(READ_MS + 15000, async () => {
  closeOnHang();
  const page = await context.newPage(), from = asked.length;
  at('the person\'s page, sent on by its site');
  await page.goto(`${SCRIPTED.url}?moved=signin`, {waitUntil: 'load', timeout: capOf(10000)});
  assert.match(page.url(), /#from=/);
  const id = await worker.evaluate(async () => (await globalThis.chrome.tabs.query({})).find(tab => /#from=/.test(tab.url))?.id);
  assert.ok(id);
  // The app's own read takes the same redirect after it: once that one has reported, a wrong claim of the person's tab would have been made too.
  const session = 'tr0000000p', reported = new Promise(resolve => waiters.set(session, resolve));
  pending.push({session, url: sessionTabUrl(`${SCRIPTED.url}?moved=form`, session), mode: 'read'});
  at('the app\'s own read by the same redirect');
  await worker.evaluate(() => globalThis.__jobPilottoBackgroundSessions.poll());
  assert.equal((await reportOf(reported))?.look?.role, 'form');
  const kept = await worker.evaluate(() => globalThis.chrome.storage.session.get(null));
  // The person's page is the sign-in page and the read's is the form, so an ask names whose page was looked at.
  assert.deepEqual(asked.slice(from).filter(line => line.endsWith(SIGNUP.accountPath)), [], 'the person\'s page was looked at');
  assert.deepEqual([kept[`armed:${id}`], kept[`session:${id}`], page.isClosed()], [undefined, undefined, false]);
  await page.close();
}));

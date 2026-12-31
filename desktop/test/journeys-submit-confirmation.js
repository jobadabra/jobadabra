// The pages after a tab's own Submit (extension/submit-watch.js afterOwnSubmit): the outcome the app judges, never a new job or a new fill.
// Replays the owner's case (10 Dec 2026, Proton on Greenhouse, Standard mode): the person pressed Submit on the app's tab, the site redirected to its
// /confirmation page and the address kept #jobpilotto-fill=<session>; a new fill read the "Thank you for applying." page and the job stayed New.
// Real: submit-watch.js, tab-identity.js, tab-pages.js, flow.js. Stood in: Chrome's storage, tabs and scripting, and the app's /extension/confirmation answer. No site, no app, no owner data.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';

const store = {}, local = {workerUrl: 'http://app.test', token: 't'};
let landed = null;   // the page the tab shows now: {url, reading}
const fakeChrome = {
  runtime: {getManifest: () => ({version: 'scenario'}), sendMessage: async () => {}, onMessage: {addListener() {}}},
  storage: {
    local: {get: async keys => Object.fromEntries([].concat(keys).filter(key => key in local).map(key => [key, local[key]])), set: async items => Object.assign(local, items), remove: async () => {}},
    session: {get: async keys => Object.fromEntries([].concat(keys).filter(key => key in store).map(key => [key, store[key]])), set: async items => { Object.assign(store, items); }, remove: async keys => { for (const key of [].concat(keys)) delete store[key]; }},
  },
  tabs: {get: async id => (id === 7 && landed ? {id, url: landed.url, status: 'complete'} : null)},
  // The check read (check-over.js drawnOver) answers from `landed.check()`; every other read gets the page.
  scripting: {executeScript: async ({func} = {}) => [{result: func?.name === 'drawnOver' ? !!landed?.check?.() : landed?.reading || null}]},
};
/** The extension's modules, loaded under the fake Chrome, which lives only for this test (journeys.test.js runs other scenarios in the same process). */
async function extension(t) {
  const saved = globalThis.chrome;
  globalThis.chrome = fakeChrome;
  t.after(() => { if (saved === undefined) delete globalThis.chrome; else globalThis.chrome = saved; });
  const [watch, identity, pages] = await Promise.all(['submit-watch.js', 'tab-identity.js', 'tab-pages.js'].map(file => import(`../../extension/${file}`)));
  return {...watch, ...identity, ...pages};
}

const SESSION = 'fc7b4029', POSTING = 'https://job-boards.example.test/acme/jobs/4897535101';
const FORM = {url: `${POSTING}#jobpilotto-fill=${SESSION}`, reading: {title: 'Job Application for SRE', headings: ['Apply for this job'], text: 'First name Last name Email Resume Submit application', inputs: 9}};
const CONFIRMATION = {url: `${POSTING}/confirmation#jobpilotto-fill=${SESSION}`, reading: {title: 'Thank you', headings: ['Thank you for applying.'], text: 'Your application has been received.', inputs: 0}};

/** The tab the app opened for one job (its posting and session bound), then the person's own Submit press on it, as messages-learning.js stores it. */
function personSubmitted(now, {pageKey, pageFingerprint}) {
  for (const key of Object.keys(store)) delete store[key];
  Object.assign(store, {'armed:7': true, 'job:7': POSTING, 'from:7': POSTING, 'session:7': SESSION});
  landed = FORM;
  store['submit:7'] = {at: now, url: pageKey(FORM.url), fingerprint: pageFingerprint(FORM.reading), calls: 0};
}
/** background.js's fill-mark listener on the redirected page, line for line: the job is reset only when the page is not this tab's Submit outcome. */
async function markedPageLoads(url, {afterOwnSubmit, startJob, stripMark}) {
  if (!(await afterOwnSubmit(7, url))) await startJob(7, stripMark(url));
}

test("J-submit: the site's redirect to its confirmation keeps the job, starts no fill, and the app's confirmation marks that job Applied (owner, 10 Dec 2026)", async t => {
  const ext = await extension(t), {afterOwnSubmit, createSubmitWatch, jobOf} = ext;
  let now = 1_000_000;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { now += ms; queueMicrotask(callback); return 0; });
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    asked.push({path: new URL(url).pathname, body: JSON.parse(init?.body || '{}')});
    return new Response(JSON.stringify({ok: true, confirmation: true}), {status: 200, headers: {'content-type': 'application/json'}});
  });
  personSubmitted(now, ext);
  landed = CONFIRMATION;   // Greenhouse moved the tab to /confirmation; the mark came along
  assert.equal(await afterOwnSubmit(7, CONFIRMATION.url), 'judging', 'the redirected page is the Submit\'s outcome while the app judges it: no fill, no "Starting…"');
  await markedPageLoads(CONFIRMATION.url, ext);
  assert.equal(await jobOf({id: 7, url: CONFIRMATION.url}), POSTING, 'the job is still the posting, not the confirmation page');
  const ends = [];
  const watch = createSubmitWatch({note: async () => {}, ended: async (tabId, confirmed) => { ends.push([tabId, confirmed]); }});
  await watch.watchSubmission(7);
  const confirmation = asked.filter(call => call.path === '/extension/confirmation');
  assert.equal(confirmation.length, 1, `the app was asked once whether the page confirms: ${JSON.stringify(asked.map(call => call.path))}`);
  assert.equal(confirmation[0].body.job, POSTING, 'the app is told the job the tab was opened for, so that job (not another) becomes Applied');
  assert.equal(confirmation[0].body.session, SESSION, 'and the session, so a lost job address never loses the job (lib/server-pages.js confirmedJob)');
  assert.deepEqual(ends, [[7, true]], 'the confirmed Submit ends the Apply: the dim lifts');
  assert.equal(await afterOwnSubmit(7, CONFIRMATION.url), 'confirmed', 'and no fill starts on this page afterwards');
  assert.equal(await afterOwnSubmit(7, FORM.url), 'confirmed', 'nor on the posting the tab goes back to (restartFromPosting)');
});

test('J-submit: a page the AI says is no confirmation (a middle step) is handed back to the fill', async t => {
  const ext = await extension(t), {afterOwnSubmit, createSubmitWatch} = ext;
  let now = 2_000_000;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { now += ms; queueMicrotask(callback); return 0; });
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ok: true, confirmation: false}), {status: 200, headers: {'content-type': 'application/json'}}));
  personSubmitted(now, ext);
  landed = {url: `${POSTING}/step-2#jobpilotto-fill=${SESSION}`, reading: {title: 'Step 2', headings: ['Your experience'], text: 'Years of experience', inputs: 4}};
  const ends = [];
  await createSubmitWatch({note: async () => {}, ended: async (tabId, confirmed) => { ends.push([tabId, confirmed, await afterOwnSubmit(tabId, landed.url)]); }}).watchSubmission(7);
  assert.deepEqual(ends, [[7, false, '']], 'the watch hands the page to the fill, which nothing holds back any more');
  assert.equal(await afterOwnSubmit(7, landed.url), '', 'and nothing holds the fill back any more');
});

test('J-submit: a middle step that keeps its address (its content changed in place), judged no confirmation, also goes back to the fill (Gitar on #4573)', async t => {
  let now = 3_000_000;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { now += ms; queueMicrotask(callback); return 0; });
  const ext = await extension(t), {afterOwnSubmit, createSubmitWatch} = ext;
  let asks = 0;
  t.mock.method(globalThis, 'fetch', async url => { if (new URL(url).pathname === '/extension/confirmation') asks += 1; return new Response(JSON.stringify({ok: true, confirmation: false}), {status: 200, headers: {'content-type': 'application/json'}}); });
  personSubmitted(now, ext);
  landed = {url: FORM.url, reading: {title: FORM.reading.title, headings: ['Your experience'], text: 'Years of experience', inputs: 4}};
  const ends = [];
  await createSubmitWatch({note: async () => {}, ended: async (tabId, confirmed) => { ends.push([tabId, confirmed, await afterOwnSubmit(tabId, landed.url)]); }}).watchSubmission(7);
  assert.equal(asks, 1, 'the AI was asked once about the changed page');
  assert.deepEqual(ends, [[7, false, '']], 'the watch hands the page to the fill when it ends, the hold already lifted');
  assert.equal(await afterOwnSubmit(7, landed.url), '');
});

test('J-submit: the app opening this tab for another application (a different session in the mark) is a new job: the old Submit holds nothing back', async t => {
  const now = 4_000_000;
  t.mock.method(Date, 'now', () => now);
  const ext = await extension(t), {afterOwnSubmit} = ext;
  personSubmitted(now, ext);
  store['judged:7'] = store['submit:7'].at;
  const other = 'https://job-boards.example.test/acme/jobs/1111#jobpilotto-fill=0a1b2c3d';
  assert.equal(await afterOwnSubmit(7, other), '');
  await markedPageLoads(other, ext);
  assert.equal(store['judged:7'], undefined, 'the new job starts with no Submit of its own');
  assert.equal(await afterOwnSubmit(7, `${other.split('#')[0]}#jobpilotto-fill`), '');
});

test('J-submit: background.js resets the job and spins "Starting…" only on a page that is not this tab\'s Submit outcome (the lines markedPageLoads replays)', () => {
  const source = fs.readFileSync(new URL('../../extension/background.js', import.meta.url), 'utf8');
  assert.match(source, /if \(!\(await afterOwnSubmit\(tabId, tab\.url\)\)\) await startJob\(tabId, stripMark\(tab\.url\)\);/);
  assert.match(source, /info\.status === 'loading' && !\(await afterOwnSubmit\(tabId, tab\.url\)\)\) noteStart\(/);
  assert.match(source, /createSubmitWatch\(\{note, ended:/);
});

// A63/A65 + review on #5087: a Send whose page did not change is read by the AI too; the watch must reach the app (a helper out of scope once threw before it asked), and a word it gets is for the hand-over.
test('J-submit: a Send that leaves the page unchanged is asked to the app once, and the watch ends without throwing', async t => {
  let now = 5_000_000;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { now += ms; queueMicrotask(callback); return 0; });
  const ext = await extension(t), {createSubmitWatch} = ext;
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => { asked.push({path: new URL(url).pathname, body: JSON.parse(init?.body || '{}')}); return new Response(JSON.stringify({ok: true, confirmation: false, after: 'form'}), {status: 200, headers: {'content-type': 'application/json'}}); });
  personSubmitted(now, ext);
  landed = FORM;   // the same form, the same fingerprint: nothing changed after the press
  await createSubmitWatch({note: async () => {}, ended: async () => {}}).watchSubmission(7);
  assert.equal(asked.filter(call => call.path === '/extension/confirmation').length, 1, `the app read the unchanged page once: ${JSON.stringify(asked.map(call => call.path))}`);
  assert.equal(store['submit:7'].closed, true, 'the watch is over: the same press is never watched again');
});

// A88 (live, 21 Dec 2026): the refusal appeared about 30 s after the verdict "unknown" and was never read. One later look reads it.
test('J-submit: a refusal that appears after the first verdict is read once more and reported', async t => {
  let now = 6_000_000, refused = false;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { now += ms; if (now > 6_050_000 && !refused) { refused = true; landed = {url: FORM.url, reading: {...FORM.reading, text: "We couldn't submit your application. Your application submission was flagged as possible spam."}}; } queueMicrotask(callback); return 0; });
  const ext = await extension(t), {createSubmitWatch} = ext;
  const asked = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => { asked.push({path: new URL(url).pathname, body: JSON.parse(init?.body || '{}')}); return new Response(JSON.stringify({ok: true, confirmation: false, after: refused ? 'spam' : ''}), {status: 200, headers: {'content-type': 'application/json'}}); });
  personSubmitted(now, ext);
  landed = FORM;
  await createSubmitWatch({note: async () => {}, ended: async () => {}}).watchSubmission(7);
  for (let i = 0; i < 2000 && asked.filter(call => call.path === '/extension/confirmation').length < 2; i++) await new Promise(resolve => setImmediate(resolve));
  const reads = asked.filter(call => call.path === '/extension/confirmation');
  assert.equal(reads.length, 2, `the first read and one later look: ${reads.length}`);
  assert.match(reads[1].body.text, /flagged as possible spam/);
});

// Review on #5105: after an automatic Send the hand-over marks the session as the person's, and the later read must still happen (it only reads).
test('J-submit: after an automatic Send is handed over, a late refusal is still read', async t => {
  let now = 7_000_000, refused = false;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { now += ms; if (now > 7_050_000 && !refused) { refused = true; landed = {url: FORM.url, reading: {...FORM.reading, text: "We couldn't submit your application."}}; } queueMicrotask(callback); return 0; });
  const ext = await extension(t), {createSubmitWatch} = ext;
  const row = {mode: 'auto', attempt: 'a1', manualRequired: false, revealedAt: 1};
  const reads = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = new URL(url).pathname;
    if (path === '/extension/confirmation') { reads.push(JSON.parse(init.body)); row.manualRequired = true; }   // from the hand-over on, the session is the person's
    return new Response(JSON.stringify({ok: true, confirmation: false, after: refused ? 'refused' : ''}), {status: 200, headers: {'content-type': 'application/json'}});
  });
  personSubmitted(now, ext);
  Object.assign(local, {backgroundOwner: 'owned-browser', backgroundApplySessions: {[SESSION]: row}});
  t.after(() => { delete local.backgroundOwner; delete local.backgroundApplySessions; });
  store['submit:7'] = {...store['submit:7'], automation: true, attempt: 'a1'};
  landed = FORM;
  await createSubmitWatch({note: async () => {}, ended: async () => {}}).watchSubmission(7);
  for (let i = 0; i < 2000 && reads.length < 2; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads.length, 2, `the first read and the later one: ${reads.length}`);
  assert.match(reads[1].text, /couldn't submit/);
});

// A169 (owner, live, 22 Dec 2026: "Missing entry for required field: Data Consent", then "Was it sent?" 24 s later): the site's own refusal is told at once, with the names, and a page that shows an error but did send is still marked.
test('J-submit: a refusal naming a field is told at once, the hand-over is a question again, and a confirmation that follows is still read', async t => {
  let now = 8_000_000, sent = false;
  const start = now, asked = [], told = [];
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { now += ms; if (now > start + 30_000 && !sent) { sent = true; landed = CONFIRMATION; } queueMicrotask(callback); return 0; });
  const ext = await extension(t), {createSubmitWatch} = ext;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const path = new URL(url).pathname, body = JSON.parse(init?.body || '{}');
    if (path === '/extension/confirmation') asked.push({at: now, text: body.text});
    if (path === '/extension/background-apply') told.push({at: now, ...body});
    return new Response(JSON.stringify(sent ? {ok: true, confirmation: true} : {ok: true, confirmation: false, after: 'form', missing: ['Data Consent']}), {status: 200, headers: {'content-type': 'application/json'}});
  });
  personSubmitted(now, ext);
  Object.assign(local, {backgroundOwner: 'owned-browser', backgroundApplySessions: {[SESSION]: {mode: 'auto', attempt: 'a1', manualRequired: false, revealedAt: 1}}});
  t.after(() => { delete local.backgroundOwner; delete local.backgroundApplySessions; });
  store['submit:7'] = {...store['submit:7'], automation: true, attempt: 'a1'};
  landed = {url: FORM.url, reading: {...FORM.reading, text: 'Your form needs corrections. Missing entry for required field: Data Consent'}};
  await createSubmitWatch({note: async () => {}, ended: async () => {}}).watchSubmission(7);
  const manual = told.filter(each => each.action === 'manual');
  assert.deepEqual(manual.map(each => [each.reason, each.afterPress, each.missing]), [['submission_outcome_unknown', 'form', ['Data Consent']]]);
  assert.ok(manual[0].at - start <= 5000, `told within seconds: ${manual[0].at - start} ms`);
  const row = local.backgroundApplySessions[SESSION];
  assert.deepEqual([row.attempt, row.manualReason], ['', 'incomplete_or_uncertain'], "the person's answer may lift it");
  for (let i = 0; i < 2000 && asked.length < 2; i++) await new Promise(resolve => setImmediate(resolve));
  for (let i = 0; i < 50; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(asked.length, 2, 'the later confirmation is read');
  assert.equal(told.filter(each => each.action === 'manual').length, 1, 'and nothing takes the refusal back');
});

// A128 (owner, 22 Dec 2026: "collect enough data/logs/evidences so that we can answer this question programtically"): the form is still there and nothing left the page, so it was not sent. Said only at the end of the long look.
test('J-submit: a Send that kept the form open and sent nothing is told as not sent, only at the end; anything that left the page keeps it unknown', async t => {
  let now = 9_000_000, statuses = [];
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { now += ms; queueMicrotask(callback); return 0; });
  const ext = await extension(t), {createSubmitWatch} = ext, pageRead = fakeChrome.scripting.executeScript;
  fakeChrome.webNavigation = {getAllFrames: async () => [{frameId: 0}]};
  const askedFrom = [];
  fakeChrome.scripting.executeScript = async given => { if (given.func?.name !== 'frameTraffic') return pageRead(given); askedFrom.push([given.args[0], given.args[2]]); return [{result: {fresh: false, listed: 3, statuses, page: 200}}]; };
  t.after(() => { delete fakeChrome.webNavigation; fakeChrome.scripting.executeScript = pageRead; delete local.backgroundOwner; delete local.backgroundApplySessions; });
  let told = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init?.body || '{}');
    if (body.reason === 'submission_outcome_unknown') told.push({after: body.afterPress || '', at: now});
    return new Response(JSON.stringify({ok: true, confirmation: false, after: 'form'}), {status: 200, headers: {'content-type': 'application/json'}});
  });
  for (const [left, words] of [[[], ['form', 'unsent']], [[200], ['form']]]) {
    statuses = left; told = [];
    personSubmitted(now, ext);
    const pressAt = now;
    store['submit:7'].clickedAt = pressAt - 40_000;   // the worker heard of the click 40 s later
    Object.assign(local, {backgroundOwner: 'owned-browser', backgroundApplySessions: {[SESSION]: {mode: 'fill', revealedAt: 1}}});
    await createSubmitWatch({note: async () => {}, ended: async () => {}}).watchSubmission(7);
    for (let i = 0; i < 3000; i++) await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(told.map(one => one.after), words, `left the page: ${left.join(' ') || 'nothing'}`);
    assert.deepEqual(askedFrom.at(-1), [pressAt - 40_000, 2000], 'counted from the click in the page, not from when the worker heard of it, and then with a short lead: older requests of the page are not the press');
    if (!left.length) assert.ok(told[1].at - pressAt >= ext.LATE_CONFIRMATION_MS, 'never before the long look ended: a request still under way is not listed yet');
  }
});

// Review on #5105: after the person's own Send, a redirect to a page that is no confirmation is nobody else's to read; and a later "unknown" replaces the earlier word.
test('J-submit: a redirect after the person\'s Send is read once more, and a later unknown replaces "the form is still there"', async t => {
  let now = 8_000_000, moved = false;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { now += ms; if (now > 8_050_000 && !moved) { moved = true; landed = {url: `${POSTING}/error`, reading: {title: 'Error', headings: ['Something went wrong'], text: 'Something went wrong.', inputs: 0}}; } queueMicrotask(callback); return 0; });
  const ext = await extension(t), {createSubmitWatch} = ext;
  const reports = [], reads = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init?.body || '{}'), confirmation = new URL(url).pathname === '/extension/confirmation';
    if (confirmation) reads.push(body);
    else if (body.action === 'manual') reports.push(body);
    return new Response(JSON.stringify({ok: true, confirmation: false, after: moved ? '' : 'form'}), {status: 200, headers: {'content-type': 'application/json'}});
  });
  personSubmitted(now, ext);
  Object.assign(local, {backgroundOwner: 'owned-browser', backgroundApplySessions: {[SESSION]: {mode: 'fill', manualRequired: false, revealedAt: 1}}});
  t.after(() => { delete local.backgroundOwner; delete local.backgroundApplySessions; });
  await createSubmitWatch({note: async () => {}, ended: async () => {}}).watchSubmission(7);
  for (let i = 0; i < 2000 && reports.length < 2; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads.length, 2, `the first read and the redirected page: ${reads.length}`);
  assert.deepEqual(reports.map(report => report.afterPress), ['form', undefined]);
  assert.ok(reports[1].readAt > reports[0].readAt, 'the later read is timed, so it replaces the word');
});

test('J-submit: while a check stands over the page nothing is said about the press; once it is gone the page is read as usual (owner, 21 Dec 2026)', async t => {
  const ext = await extension(t), {createSubmitWatch} = ext;
  let now = 4_000_000;
  const pressed = now, asked = [];
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { now += ms; queueMicrotask(callback); return 0; });
  t.mock.method(globalThis, 'fetch', async url => { asked.push({path: new URL(url).pathname, after: now - pressed}); return new Response(JSON.stringify({ok: true, confirmation: false}), {status: 200, headers: {'content-type': 'application/json'}}); });
  personSubmitted(now, ext);
  landed = {...FORM, check: () => now - pressed < 60_000};   // the person takes a minute over the check
  await createSubmitWatch({note: async () => {}}).watchSubmission(7);
  const reads = asked.filter(call => call.path === '/extension/confirmation');
  assert.equal(reads.length, 2, 'read once while held, once after');
  assert.ok(reads[0].after >= 20_000 && reads[0].after < 30_000, `the held page is read at the usual time: ${reads[0].after} ms`);
  assert.ok(reads[1].after >= 79_000, `no verdict while the check was open, then the page's 20 s again: ${reads[1].after} ms`);
});

test('J-submit: a check solved late: the fill stays held all that time, and the confirmation it leads to is read at once, a widget over it or not (review on #5103)', async t => {
  const ext = await extension(t), {createSubmitWatch, afterOwnSubmit} = ext;
  let now = 5_000_000;
  const pressed = now, asked = [], held = [];
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { now += ms; queueMicrotask(callback); return 0; });
  t.mock.method(globalThis, 'fetch', async url => { asked.push({path: new URL(url).pathname, after: now - pressed}); return new Response(JSON.stringify({ok: true, confirmation: true}), {status: 200, headers: {'content-type': 'application/json'}}); });
  personSubmitted(now, ext);
  landed = {...FORM, check: () => {
    held.push(afterOwnSubmit(7, FORM.url));
    if (now - pressed >= 40_000) landed = {...CONFIRMATION, check: () => true};   // solved at 40 s: the site moves on, with a chat widget over its thank-you page
    return true;
  }};
  await createSubmitWatch({note: async () => {}}).watchSubmission(7);
  assert.deepEqual([...new Set(await Promise.all(held))], ['judging'], 'no new fill on the tab while its press is held');
  const reads = asked.filter(call => call.path === '/extension/confirmation');
  assert.equal(reads.length, 1);
  assert.ok(reads[0].after < 50_000, `the confirmation is not held by what lies over it: ${reads[0].after} ms`);
});

test('J-submit: a second press while the first is being looked at is never overwritten by it (review on #5103)', async t => {
  const ext = await extension(t), {createSubmitWatch} = ext;
  let now = 6_000_000;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { now += ms; queueMicrotask(callback); return 0; });
  personSubmitted(now, ext);
  const second = {...store['submit:7'], at: now + 500};
  landed = {...FORM, check: () => { store['submit:7'] = second; return true; }};   // pressed again between the watch's read and its write
  await createSubmitWatch({note: async () => {}}).watchSubmission(7);
  assert.deepEqual(store['submit:7'], second);
});

test('J-submit: a widget already over the page at the press holds nothing: the press is judged at the usual time (review on #5103)', async t => {
  const ext = await extension(t), {createSubmitWatch} = ext;
  let now = 7_000_000;
  const pressed = now;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { now += ms; queueMicrotask(callback); return 0; });
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ok: true, confirmation: false}), {status: 200, headers: {'content-type': 'application/json'}}));
  personSubmitted(now, ext);
  store['submit:7'].overAtPress = true;
  landed = {...FORM, check: () => true};
  await createSubmitWatch({note: async () => {}}).watchSubmission(7);
  assert.ok(now - pressed < 30_000, `no hold: the watch ended ${now - pressed} ms after the press`);
});

// A step's Continue, then the person's Submit while the Continue's watch is between reading the page and writing its press down (CI run 52931667368: the final confirmation was never asked).
test("J-submit: the person's Submit pressed while the Continue's watch is busy is not overwritten by it, and its confirmation marks the job", async t => {
  let now = 6_000_000;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { now += ms; queueMicrotask(callback); return 0; });
  const ext = await extension(t), {createSubmitWatch, pageKey, pageFingerprint} = ext;
  const step = {url: FORM.url, reading: {title: 'Step 2', headings: ['How to reach you'], text: 'Phone', inputs: 3}};
  const filled = {url: FORM.url, reading: {...step.reading, text: 'Phone filled in'}}, thanks = {url: FORM.url, reading: CONFIRMATION.reading};
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const confirmation = /application has been received/.test(init?.body || '');
    if (new URL(url).pathname === '/extension/confirmation') sent.push(confirmation);
    return new Response(JSON.stringify({ok: true, confirmation}), {status: 200, headers: {'content-type': 'application/json'}});
  });
  personSubmitted(now, ext);   // the Continue
  landed = step;
  let watch = null, second = null, firstFilled = 0;
  const read = fakeChrome.scripting.executeScript;
  t.after(() => { fakeChrome.scripting.executeScript = read; });
  fakeChrome.scripting.executeScript = async options => {
    const answer = await read(options);
    if (options?.func?.name === 'drawnOver') return answer;
    if (sent.length === 1 && landed === step) landed = filled;   // the fill writes into step 2 after the first ask
    else if (landed === filled && !second && now - (firstFilled ||= now) >= 2000) {   // the watch is about to ask again: the person presses Submit, the page thanks them
      store['submit:7'] = {at: now, url: pageKey(FORM.url), fingerprint: pageFingerprint(filled.reading), calls: 0};
      landed = thanks;
      second = watch.watchSubmission(7);
    }
    return answer;
  };
  const marked = [];
  watch = createSubmitWatch({note: async () => {}, ended: async (tabId, confirmed) => { if (confirmed) marked.push(tabId); }});
  await watch.watchSubmission(7);
  await second;
  assert.deepEqual([marked, sent], [[7], [false, true]], `the confirmation after the person's Submit marks the job (asks: ${JSON.stringify(sent)})`);
});

test('J-submit: a confirmation shown in place whose one read failed is read once more', async t => {
  let now = 7_000_000;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { now += ms; queueMicrotask(callback); return 0; });
  const ext = await extension(t), {createSubmitWatch} = ext;
  let asks = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    if (new URL(url).pathname !== '/extension/confirmation') return new Response('{"ok":true}', {status: 200, headers: {'content-type': 'application/json'}});
    asks += 1;
    return new Response(JSON.stringify(asks === 1 ? {ok: true, confirmation: false, error: 'the AI is busy'} : {ok: true, confirmation: true}), {status: 200, headers: {'content-type': 'application/json'}});
  });
  personSubmitted(now, ext);
  landed = {url: FORM.url, reading: CONFIRMATION.reading};
  const marked = [];
  await createSubmitWatch({note: async () => {}, ended: async (tabId, confirmed) => { if (confirmed) marked.push(tabId); }}).watchSubmission(7);
  assert.deepEqual([asks, marked], [2, [7]]);
});

test('J-submit: the reverse: a newer press on a step, or a failed read of a step, never marks the job, and reads stay at two', async t => {
  let now = 8_000_000;
  t.mock.method(Date, 'now', () => now);
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { now += ms; queueMicrotask(callback); return 0; });
  const ext = await extension(t), {createSubmitWatch, pageKey, pageFingerprint} = ext;
  const step = {url: FORM.url, reading: {title: 'Step 2', headings: ['How to reach you'], text: 'Phone', inputs: 3}};
  let asks = 0, first = {ok: true, confirmation: false};
  t.mock.method(globalThis, 'fetch', async url => {
    const confirms = new URL(url).pathname === '/extension/confirmation';
    if (confirms) asks += 1;
    return new Response(JSON.stringify(confirms && asks === 1 ? first : {ok: true, confirmation: false}), {status: 200, headers: {'content-type': 'application/json'}});
  });
  const marked = [], note = async () => {}, ended = async (tabId, confirmed) => { if (confirmed) marked.push(tabId); };

  personSubmitted(now, ext);   // the Continue
  landed = step;
  const read = fakeChrome.scripting.executeScript;
  t.after(() => { fakeChrome.scripting.executeScript = read; });
  fakeChrome.scripting.executeScript = async options => {   // a newer press on the step, made while the Continue's watch reads a changed page
    if (options?.func?.name !== 'drawnOver' && store['submit:7']?.at < 8_000_500 && now - 8_000_000 >= 3000) store['submit:7'] = {at: 8_000_500, url: pageKey(FORM.url), fingerprint: pageFingerprint(step.reading), calls: 0};
    return read(options);
  };
  store['submit:7'].fingerprint = 'before';
  await createSubmitWatch({note, ended}).watchSubmission(7);
  assert.deepEqual([marked, store['submit:7'].at, store['submit:7'].calls, store['judged:7']], [[], 8_000_500, 0, undefined], 'the old watch leaves the newer press as it was');
  fakeChrome.scripting.executeScript = read;

  personSubmitted(now, ext);
  landed = step;
  store['submit:7'].fingerprint = 'before';
  asks = 0; first = {ok: true, confirmation: false, error: 'the AI is busy'};
  await createSubmitWatch({note, ended}).watchSubmission(7);
  assert.deepEqual([asks, marked, store['judged:7']], [2, [], undefined]);
});

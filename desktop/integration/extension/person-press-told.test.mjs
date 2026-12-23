/* global document */
// Guard: the person's Submit in their own Chrome reaches the app at once, and only a page that shows it refused that press takes it back (real extension, made-up employer and applicant; A34, 21 Dec 2026).
// The stand-in app keeps the real store's marks, and the hidden run of the same application then asks it for its one permit: the employer gets the application once.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {startRealExtension} from '../../e2e/lib/real-extension.mjs';
import {capOf, CLOSE_MS, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {pollUntil} from '../../e2e/lib/wait-on-state.mjs';
import {createBackgroundApplyStore} from '../../lib/background-apply-store.js';

const TEST_MS = 120000, CAP = {timeout: TEST_MS + CLOSE_MS + 5000};
const JOB = 'https://jobs.example.test/apply/1';
const PROOF = {answer: 'ready', step: 'final', submitControl: 'Send', requiredComplete: true, factsOnly: true, safe: true, pageCurrent: true, botCheck: false, signature: 'p1'};
const AUTO = {mode: 'auto', chosenAt: '2026-12-20T10:00:00Z', autoConfirmedAt: '2026-12-20T10:00:01Z', answers: 'facts', auto: {waitMin: 0}};
const FIELDS = '<label>First name <input id="first_name" name="first_name" required></label><label>Last name <input id="last_name" name="last_name" required></label><label>Email <input id="email" name="email" type="email" required></label>';
const SEND = "fetch('/sent', {method: 'POST'})";
// What each made-up employer does with a press: takes it and stays on the page; takes it and clears the form; is stopped by the browser (a required choice left open); marks a field as wrong and sends nothing; goes on to its next step.
const STEP = `<form onsubmit="event.preventDefault(); this.innerHTML = '<h2>Step 2 of 2: your experience</h2><label>Current employer <input name=employer required></label><label>Notice period <input name=notice required></label><label>City <input name=city required></label><button type=submit>Submit application</button>'">${FIELDS}<button type="submit">Continue</button></form>`;
const PAGES = {
  takes: {form: `<form onsubmit="event.preventDefault(); ${SEND}">${FIELDS}<button type="submit">Submit application</button></form>`, sent: 1, hidden: 0},
  clears: {form: `<form onsubmit="event.preventDefault(); ${SEND}; this.reset()">${FIELDS}<button type="submit">Submit application</button></form>`, sent: 1, hidden: 0},
  stopped: {form: `<form onsubmit="event.preventDefault(); ${SEND}">${FIELDS}<label>Notice period in weeks <input name="notice" required></label><button type="submit">Submit application</button></form>`, sent: 0, hidden: 1},
  // Sent, and the page's own words were not read as a confirmation: the same form comes back empty, or another form follows (a survey, a talent pool, another job).
  'comes back empty': {form: `<p id="said"></p><form onsubmit="event.preventDefault(); ${SEND}; this.reset(); document.getElementById('said').textContent = 'Received with pleasure, you will hear from the team by e-mail within two weeks'">${FIELDS}<button type="submit">Submit application</button></form>`, sent: 1, hidden: 0},
  'another form follows': {form: `<form onsubmit="event.preventDefault(); ${SEND}; this.innerHTML = '<h2>Join our talent pool</h2><label>Dream role <input name=dream required></label><label>Favourite city <input name=city required></label><label>Available from <input name=from required></label><button type=submit>Join</button>'">${FIELDS}<button type="submit">Submit application</button></form>`, sent: 1, hidden: 0},
  // A form of several steps: Continue sends nothing, but no sign on the page tells it from 'another form follows', so the hold stays and the app asks "did it go?".
  steps: {form: STEP, sent: 0, hidden: 0},
  marks: {form: `<form novalidate onsubmit="event.preventDefault(); document.getElementById('email').setAttribute('aria-invalid', 'true')">${FIELDS}<button type="submit">Submit application</button></form>`, sent: 0, hidden: 1},
  // Pressed again while the site was still answering (a double click, or an impatient second one, #5066): both presses are two to the app, and the page's refusal answers both.
  // The refusal is made by the second press itself, so it never races it; the button rests past the app's one-press second, and the click waits for it.
  'pressed again while it thinks': {form: `<form novalidate onsubmit="event.preventDefault(); if (this.dataset.pressed) { document.getElementById('email').setAttribute('aria-invalid', 'true'); return; } this.dataset.pressed = '1'; const b = this.querySelector('button'); b.disabled = true; setTimeout(() => { b.disabled = false; }, 1100)">${FIELDS}<button type="submit">Submit application</button></form>`, again: true, sent: 0, hidden: 1},
};

async function hiddenRun() {
  const app = {id: 'app', url: JOB, stage: 'Kit ready'}, sections = new Map([['📝 Application kit', '```json\n{"eligible":true,"answers":[]}\n```']]), events = [];
  const call = async (_storage, entity, method, args) => {
    if (entity === 'applications' && method === 'get') return app;
    if (entity === 'applications' && method === 'section') return sections.get(args.name) || '';
    if (entity === 'applications' && method === 'set_section') { sections.set(args.name, args.markdown); return null; }
    if (entity === 'events' && method === 'list') return events.filter(row => row.kind === args.kind);
    if (entity === 'events' && method === 'add') { events.push(args); return args; }
    return null;
  };
  const store = createBackgroundApplyStore({}, {call});
  await store.queue(JOB, 'hidden01', 'auto', AUTO);
  await store.claim(JOB, 'hidden01', 'o1');
  await store.ready(JOB, 'hidden01', 'o1', PROOF);
  return store;
}

test('a Submit in Chrome and the hidden run of the same application: the employer gets it once', CAP, clocked(TEST_MS, async () => {
  let store, named = [], heard = [], sent = 0, html = '';
  const event = body => { const it = JSON.parse(body); if (/^submit-/.test(it.type)) { heard.push(it.type); named.push(`${it.type}:${it.press}`); void (it.type === 'submit-pressed' ? store.pressedInChrome : store.pressRefused)(JOB, {session: it.session, press: it.press}); } return {ok: true}; };
  const app = await startRealExtension({allowAllSites: true, onCleanup: onHang, answer: {'/extension/event': event, '/extension/confirmation': () => ({ok: true, confirmation: false, error: ''})}});
  try {
    await app.context.route('https://jobs.example.test/**', route => (route.request().url().endsWith('/sent') ? (sent++, route.fulfill({status: 200, body: 'ok'}))
      : route.fulfill({status: 200, contentType: 'text/html', body: `<!doctype html><title>ML Engineer</title><body><h1>Apply: ML Engineer</h1>${html}`})));
    for (const [name, want] of Object.entries(PAGES)) {
      store = await hiddenRun(); heard = []; named = []; sent = 0; html = want.form;
      const page = await app.context.newPage();
      await page.goto(`${JOB}#jobpilotto-fill=chrome-${name}`);
      const over = await pollUntil(() => page.evaluate(() => ({fill: document.documentElement.dataset.jobpilottoFill || '', panel: !!document.getElementById('jobadabra-review-host')})), seen => /"state":"(done|error|stopped)"/.test(seen.fill) && seen.panel, {capMs: capOf(30000), log: () => {}});
      assert.match(over.value.fill, /done/, `${name}: the fill is over: ${JSON.stringify(over.value)}`);
      assert.ok(over.value.panel, `${name}: the panel is there`);
      await page.click('button[type=submit]');
      if (want.again) await page.click('button[type=submit]');
      const last = want.hidden ? 'submit-refused' : 'submit-pressed';
      await pollUntil(async () => heard.includes(last), yes => yes, {capMs: capOf(25000), log: () => {}});
      if (!want.hidden || want.again) await page.waitForTimeout(4000);   // past the page's own look back, where a wrong refusal (or a second one) would come
      assert.equal(heard.includes('submit-pressed'), true, `${name}: the app heard the press`);
      assert.equal(heard.includes('submit-refused'), !!want.hidden, `${name}: ${heard}`);
      // Pressed twice: two presses reach the app, and each is refused on its own (one refusal would leave the other holding the job).
      if (want.again) assert.deepEqual(['submit-pressed', 'submit-refused'].map(type => new Set(named.filter(one => one.startsWith(`${type}:`))).size), [2, 2], `${name}: ${named}`);   // named by their moment: a click and its submit are one press
      const permit = await store.reserve(JOB, 'hidden01', 'o1', PROOF, AUTO);
      assert.deepEqual([sent, permit.submit ? 1 : 0], [want.sent, want.hidden], `${name}: sent by the person, sent by the hidden run (${permit.reason || 'permitted'})`);
      if (!want.hidden) assert.equal((await store.read(JOB)).reason, 'submission_outcome_unknown', `${name}: the app asks the person whether it was sent`);
      await page.close();
    }
    await app.assertIsolated();
  } finally { await app.close(); }
}));

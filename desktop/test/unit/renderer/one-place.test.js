// The Applying drawer: each open item has one place and one button (owner, 23 Dec 2026, on the pictures, via coordinator 27: "Yes, build it (Recommended)"; the answers before Send: "Keep them open (Recommended)").
// Draws the real drawer card (session-live.js) over fictional IPC; the last test holds every state the design left as it was.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.requestAnimationFrame = callback => setImmediate(callback);
const doc = globalThis.document, find = doc.getElementById.bind(doc);
Object.defineProperty(Object.getPrototypeOf(doc.createElement('div')), 'outerHTML', {configurable: true, get() { return `${this.tagName}|${this.className}|${this.textContent}|${this.getAttribute?.('aria-disabled') || ''}`; }});   // drawActions compares the buttons by their markup
doc.getElementById = id => find(id) || (node => { node.id = id; doc.body.append(node); return node; })(doc.createElement('div'));
const calls = [];
let written = {ok: true, written: []}, opens = {ok: true}, page = {open: true};
globalThis.window.pilot = new Proxy({
  keepAnswer: async () => ({ok: true, saved: false, here: true}),   // each answer is kept as soon as it is in the page
  state: async () => ({settings: {}}), liveOpen: async (id, options) => { calls.push(['open', options?.keepPlace === true]); return opens; }, livePage: async () => page,
  liveSubmit: async () => { calls.push(['SEND']); return {ok: true}; }, sessionAnswerHeld: async (id, answers) => { calls.push(['write', ...answers.map(one => one.label)]); return written; },
}, {get: (all, key) => all[key] || (async () => null)});
const {renderLive, closeLive} = await import('../../../renderer/pages/session-live.js');
await import('../../quiet-menu.js');
const {tipOf} = await import('../../../renderer/tooltip.js');
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)); };
const held = (id, background = {}) => ({id, kind: 'form', url: `https://jobs.example.test/${id}`, company: 'Northwind', title: 'Engineer', background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyAt: 1, ...background}});
const footer = () => [...doc.getElementById('ss-actions').querySelectorAll('button')], names = nodes => [...nodes].map(node => node.textContent);
const rows = () => [...(doc.querySelector('.ss-asked')?.querySelectorAll('li') || [])], band = () => doc.querySelector('.status-text')?.textContent || '';
const type = (input, value) => { input.value = value; for (const run of input.listeners.input || []) run({target: input}); };
const fold = () => [doc.getElementById('ss-details-title').textContent, doc.getElementById('ss-details-more').textContent];

test('Send waits while something is left: off, with its reason on hover and focus, and no press of it sends', async t => {
  t.after(closeLive);
  renderLive(held('later', {pending: ['Salary', 'Notice period']}), {});
  const [send, ...more] = footer();
  assert.deepEqual([send.textContent, more.length, send.getAttribute('aria-disabled'), !!send.disabled], ['Send', 0, 'true', false], 'it can take the keyboard focus');
  assert.deepEqual([tipOf(send), send.getAttribute('aria-description')], ['Send comes after.', 'Send comes after.']);
  calls.length = 0;
  send.click(); send.run({}); await settle();
  assert.deepEqual(calls, []);
  assert.equal(band(), 'Finish them here. Send comes after.');
  // Full automation sends by itself: no Send of the person's to wait for.
  renderLive(held('auto', {mode: 'auto', pending: ['Salary']}), {});
  assert.deepEqual(footer(), []);
});

test('an old Send that waited stays harmless once the form is ready', async t => {
  t.after(closeLive);
  const item = held('stale', {pending: ['Salary']});
  renderLive(item, {});
  const [old] = footer();
  renderLive({...item, background: {...item.background, state: 'ready_for_review', reason: '', pending: []}}, {});
  const [now] = footer();
  assert.notEqual(now, old, 'the real Send is another button');
  assert.equal(now.getAttribute('aria-disabled'), null);
  calls.length = 0;
  old.run({}); await settle();
  assert.equal(calls.some(([what]) => what === 'SEND'), false);
});

test('an answer the form refused once loses its box and Use: what was sent stays readable, with one button to the live preview', async t => {
  t.after(closeLive);
  const shown = [], item = held('refused', {pending: ['Salary', 'Notice period']}), on = {showInPage: label => shown.push(label)};
  written = {ok: false, written: [{label: 'Salary', ok: false}]};
  renderLive(item, on);
  type(rows()[0].querySelector('.ss-ask-input'), '140000');
  rows()[0].querySelector('button').click(); await settle();
  for (const redraw of [false, true]) {   // it stays so when the drawer is drawn again
    if (redraw) renderLive(item, on);
    assert.match(rows()[0].textContent, /The form did not take this answer: 140000/);
    assert.deepEqual([rows()[0].querySelector('.ss-ask-input'), names(rows()[0].querySelectorAll('button'))], [null, ['Finish in live preview']]);
    assert.ok(rows()[1].querySelector('.ss-ask-input'), 'the other question is untouched');
  }
  assert.equal(band(), 'Send comes after.');
  rows()[0].querySelector('button').click(); await settle();
  assert.deepEqual(shown, ['Salary']);
});

// Claude review on #5273: a refusal that comes while another application is on screen redraws nothing, so the row could have stayed on "putting in", off, for the way back.
test('an answer refused while another application is shown leaves no stuck row: coming back, the question can be finished', async t => {
  t.after(closeLive);
  const item = held('away', {pending: ['Salary', 'Notice period']});
  let refuse;
  written = new Promise(done => { refuse = () => done({ok: false, written: [{label: 'Salary', ok: false}]}); });
  renderLive(item, {});
  type(rows()[0].querySelector('.ss-ask-input'), '140000');
  rows()[0].querySelector('button').click(); await settle();
  assert.equal(rows()[0].querySelector('button').disabled, true, 'positive control: the answer is on its way in');
  renderLive(held('elsewhere', {pending: ['Start date']}), {});
  refuse(); await settle();
  assert.deepEqual(rows().map(row => row.querySelector('.ss-need-title').textContent), ['Start date'], 'the other application keeps its own drawer');
  renderLive(item, {}); await settle();
  const [button, ...more] = rows()[0].querySelectorAll('button');
  assert.deepEqual([rows().length, more.length, !!button.disabled, /Putting/i.test(rows()[0].textContent)], [2, 0, false, false], rows()[0].textContent);
});

// A243, A244 (23 Dec 2026, seen live): the list had no such option, the app took "Other", and the drawer said the form took nothing.
test('an answer the form\'s list does not hold: the row names the option that was chosen, and where the person\'s words are', async t => {
  t.after(closeLive);
  const BOX = 'If other, please say', said = async (id, more, ok = true) => {
    written = Promise.resolve({ok, more: true, written: [{label: 'How did you hear about us?', found: true, ok, ...more}]});
    const toasts = [];
    renderLive(held(id, {pending: ['How did you hear about us?', 'Notice period']}), {toast: (...words) => toasts.push(words)});
    type(rows()[0].querySelector('.ss-ask-input'), 'Company careers page');
    rows()[0].querySelector('button').click(); await settle();
    const words = rows()[0].querySelector('.ss-ask-chose');
    return {words: words?.textContent ?? null, box: words?.title || '', done: rows()[0].classList.contains('is-used'), live: [...rows()[0].querySelectorAll('button')].map(one => one.textContent.trim()), toasts: toasts.length, filled: /Filled in the page/.test(rows()[0].textContent)};
  };
  const closed = {box: '', done: true, live: [], toasts: 0, filled: false};
  assert.deepEqual(await said('chose-1', {pick: 'meaning', chose: 'Company website'}), {...closed, words: 'Chosen: Company website'});
  assert.deepEqual(await said('chose-2', {pick: 'catch-all', chose: 'Other', details: {label: BOX, ok: true}}), {...closed, words: 'Chosen: Other, with your words in the box below it.', box: BOX});
  assert.deepEqual(await said('chose-3', {pick: 'catch-all', chose: 'Other'}), {...closed, words: 'Chosen: Other. The form has no place for your words.'});
  assert.deepEqual(await said('chose-4', {pick: 'catch-all', chose: 'Other', details: {label: BOX, ok: false}}, false), {...closed, words: 'Chosen: Other. Add your words below.', box: BOX}, 'the box itself is asked by the form now');
  assert.deepEqual(await said('chose-5', {pick: 'catch-all', chose: 'Other', details: {label: '', ok: false}}, false), {...closed, words: 'Chosen: Other. Type your words in the live preview.', done: false, live: ['Finish in live preview']}, 'a box may be there: the row stays open');
  assert.deepEqual(await said('chose-6', {}), {...closed, words: null, filled: true}, 'the answer itself went in: nothing more to say');
});

// 27, 23 Dec 2026: "Add your words below" pointed at another question; and the number at the top must follow what is left.
test('the box that did not take the words is asked right under its list, with the words in it, and the count follows each report', async t => {
  t.after(closeLive);
  const LIST = 'How did you hear about us?', BOX = 'If other, please say', count = () => doc.querySelector('#ss-question .status-title').textContent.trim(), names = () => rows().map(row => row.querySelector('.ss-need-title').textContent);
  written = Promise.resolve({ok: false, written: [{label: LIST, found: true, ok: false, pick: 'catch-all', chose: 'Other', details: {label: BOX, ok: false}}]});
  renderLive(held('under-1', {pending: [LIST, 'Notice period', 'City']}), {});
  assert.equal(count(), '3 questions left');
  type(rows()[0].querySelector('.ss-ask-input'), 'Company careers page');
  rows()[0].querySelector('button').click(); await settle();
  renderLive(held('under-1', {pending: ['Notice period', 'City', BOX]}), {});
  assert.deepEqual([names(), rows()[1].querySelector('.ss-ask-input').value, count()], [[LIST, BOX, 'Notice period', 'City'], 'Company careers page', '3 questions left'], 'one answered, one new');
  written = Promise.resolve({ok: true, more: true, written: [{label: BOX, found: true, ok: true}]});
  rows()[1].querySelector('button').click(); await settle();
  renderLive(held('under-1', {pending: ['Notice period', 'City']}), {});
  assert.deepEqual([names(), count()], [[LIST, BOX, 'Notice period', 'City'], '2 questions left']);
});

test('a browser that did not answer refused nothing: the box and Use stay, with no second button', async t => {
  t.after(closeLive);
  written = {ok: false, busy: true};
  renderLive(held('busy', {pending: ['Salary']}), {});
  type(rows()[0].querySelector('.ss-ask-input'), '140000');
  rows()[0].querySelector('button').click(); await settle();
  assert.equal(rows()[0].querySelector('.ss-ask-input').value, '140000');
  assert.deepEqual(names(rows()[0].querySelectorAll('button')), ['Use']);
});

test('the button goes while the live preview stands at its field, and Hide or a view that cannot open brings it back', async t => {
  t.after(closeLive);
  const item = held('finish', {pending: ['Password', 'Salary']}), {shared} = await import('../../../renderer/pages/shared.js');
  const on = {showInPage: async () => shared.revealHeldPreview(item.id, false, true)}, button = () => names(rows()[0].querySelectorAll('button'));
  opens = {ok: true};
  renderLive(item, on);
  assert.deepEqual(button(), ['Finish in live preview']);
  rows()[0].querySelector('button').click(); await settle();
  assert.deepEqual([button(), !!rows()[1].querySelector('.ss-ask-input')], [[], true]);
  [...doc.querySelectorAll('button')].find(node => node.textContent === 'Hide' && node.className.includes('ss-watch')).click(); await settle();
  assert.deepEqual(button(), ['Finish in live preview']);
  opens = {ok: false, error: 'no page'};
  rows()[0].querySelector('button').click(); await settle();
  assert.deepEqual(button(), ['Finish in live preview'], 'no dead end');
  opens = {ok: true};
});

test('a letter the form did not keep is one numbered item with one filled button, and Send waits', t => {
  t.after(closeLive);
  const item = held('letter', {pending: []}), form = {total: 13, left: 1, pending: [], letterAsked: true, letterFailed: true, letterGiven: false};
  renderLive(item, {formState: () => form});
  const [row, ...more] = rows(), [go, ...others] = row.querySelectorAll('button');
  assert.deepEqual([row.querySelector('.ss-need-title').textContent, more.length, go.textContent, others.length], ['Cover letter', 0, 'Finish in live preview', 0]);
  assert.match(go.className, /primary/);
  assert.match(row.textContent, /The form did not keep the cover letter\./);
  assert.deepEqual([doc.querySelector('.status-title').textContent, band(), names(footer())], ['1 question left', 'Send comes after.', ['Send']]);
});

test('a site check opens the live view by itself, once, at the check; Hide stays hidden', async t => {
  t.after(closeLive);
  let asked = 0;
  const item = held('check', {state: 'manual_submit_required', reason: 'captcha_runtime'}), on = {findCheck: async () => { asked++; return {taken: true}; }};
  calls.length = 0;
  renderLive(item, on); renderLive(item, on); await settle();
  assert.deepEqual([asked, calls.filter(([what]) => what === 'open'), names(footer())], [1, [['open', true]], ['Send']]);
  [...doc.querySelectorAll('button')].find(node => node.textContent === 'Hide' && node.className.includes('ss-watch')).click(); await settle();
  renderLive(item, on); await settle();
  assert.equal(calls.filter(([what]) => what === 'open').length, 1);
  // After the Send was pressed there is no Send to wait for.
  renderLive(held('after', {state: 'manual_submit_required', reason: 'captcha_runtime', submittedAt: 5}), on); await settle();
  assert.deepEqual(footer(), []);
});

test('a check whose page does not answer still opens the live view, and a closed form is never opened again by itself', async t => {
  t.after(closeLive);
  calls.length = 0;
  renderLive(held('silent', {state: 'manual_submit_required', reason: 'captcha_runtime'}), {findCheck: async () => { throw new Error('no answer'); }}); await settle();
  assert.deepEqual(calls.filter(([what]) => what === 'open'), [['open', false]]);
  calls.length = 0;
  page = {open: false};
  renderLive(held('gone', {state: 'needs_user_handoff', reason: 'app_closed'}), {findCheck: async () => assert.fail('nothing to look at')}); await settle();
  page = {open: true};
  assert.deepEqual(calls.filter(([what]) => what === 'open'), []);
});

test('a closed form says when its page-only question is finished, and Continue stays its button', t => {
  t.after(closeLive);
  renderLive(held('closed', {reason: 'app_closed', kept: true, pending: ['Salary', 'Password']}), {});
  assert.deepEqual([names(rows()[1].querySelectorAll('button')), /After Continue, you finish this one in the live preview\./.test(rows()[1].textContent), /After Continue/.test(rows()[0].textContent)], [[], true, false]);
  assert.deepEqual(names(footer()), ['Answer']);
});

test('the fold says how many answers the form holds, by the one count; Ready to send keeps plain Details, its answers are open above', async t => {
  t.after(closeLive);
  const form = {total: 12, left: 3, count: {total: 11, left: 2}, pending: ['Salary', 'Notice period'], filled: Array.from({length: 10}, (_, i) => ({label: `Q${i}`, at: 0}))};
  renderLive(held('count', {pending: form.pending}), {formState: () => form});
  assert.deepEqual(fold(), ['9 filled', 'Details']);
  const {sessionSteps} = await import('../../../renderer/session-steps-list.js');
  const said = sessionSteps(held('count'), form).map(step => step.text).join(' | ');
  assert.match(said, /Read the form: 11 required fields.*Filled 9 of 11.*2 fields left/, 'A234: one count in every line');
  renderLive(held('ready', {state: 'ready_for_review', reason: ''}), {formState: () => ({total: 12, left: 0, count: {total: 12, left: 0}})});
  assert.deepEqual(fold(), ['Details', '']);
  assert.ok(doc.querySelector('.rv'), 'the review of every answer is open');
});

// Every state the design kept as it was: its headline and its buttons are pinned, so none is lost to the new footer. Read from the code before this change too (23 Dec 2026): the same, but for Full automation's
// footer, which said "Answer Salary" beside the question's own Use. The rows of a question are held by asked-list.test.js, a form our server keeps by held-live.test.js, the review by ready-review.test.js, the connection off by background-status.test.js,
// an answer kept during a check by need-pick-redraw.test.js, a letter not set up by letter-applying.test.js.
const PRESSED = {reason: 'submission_outcome_unknown', submittedAt: 5};
const KEPT = [
  ['waiting its turn', held('k1', {state: 'queued', reason: ''}), 'Starting…', ['Stop']],
  ['filling', held('k2', {state: 'filling', reason: ''}), 'Filling the application', ['Stop']],
  ['reopening', held('k3', {state: 'filling', reason: '', restored: true}), 'Reopening your filled form', ['Stop']],
  ['Full automation counts down', held('k4', {mode: 'auto', state: 'waiting_to_submit', reason: '', dueAt: 5}), 'Submitting now…', ['Stop']],
  ['Full automation with a question left', held('k5', {mode: 'auto', pending: ['Salary']}), '1 question left', [], ['Use']],
  ['sign-in', held('k6', {reason: 'sign_in_required'}), 'Sign in on the site', ['Sign in']],
  ['sending', held('k7', {state: 'submitting', reason: '', submittedAt: 5}), 'Sending your application', ['Sending…']],
  ['the receipt being saved', held('k8', {state: 'receipt_confirmed', reason: ''}), 'Submission confirmed', ['Saving to Sent…']],
  ['was it sent?', held('k9', PRESSED), 'Was it sent?', ['(its own answers)']],
  ['the site refused it', held('k10', {...PRESSED, afterPress: 'refused'}), 'The site did not accept this application', ['Look at the form', 'It wasn’t sent']],
  ['the form is still open after Send', held('k11', {...PRESSED, afterPress: 'form', pending: ['Salary']}), 'The site still asks something', ['(its own answers)']],
  ['filled on our server', held('k12', {reason: 'filled_on_server', server: {until: 9e12}}), 'Filled on our servers. Only Submit is left', ['Open in my browser']],
  ['our server needs you', held('k13', {reason: 'server_needs_you', server: {until: 9e12}}), 'Our servers stopped. This form needs you', ['Open in my browser']],
  ['LinkedIn signed out', held('k14', {reason: 'linkedin_signed_out', handoffAt: Date.now()}), 'LinkedIn signed you out', ['Renew LinkedIn sign-in']],   // clock: relative the card compares it with now (LinkedIn's 24 h pause)
  ['the posting is closed', held('k15', {reason: 'posting_gone'}), 'The posting is closed', ['Remove']],
  ['no form found', held('k16', {reason: 'no_form'}), 'The extension can\'t reach this form', ['Open in my browser']],
  ['the run cannot be read', held('k18', {reason: 'run_unreadable'}), 'It stopped before the form was done', ['Cancel application']],
  ['closed with nothing left', held('k17', {reason: 'app_closed', kept: true}), 'This form was closed', ['Continue']],
];
test('each state the design left alone still shows its headline and its own buttons', async t => {
  t.after(closeLive);
  for (const [name, item, title, buttons, inRows = []] of KEPT) {
    const answers = doc.createElement('button');
    answers.textContent = '(its own answers)';
    renderLive(item, {unsure: () => [answers]}); await settle();
    assert.deepEqual([doc.querySelector('.status-title').textContent, names(footer()), rows().flatMap(row => names(row.querySelectorAll('button')))], [title, buttons, inRows], name);
  }
});

test('a sent hidden form drawn after a filled one keeps plain Details: no count of the last one (#5288)', async () => {
  renderLive(held('before-sent', {pending: ['Salary'], total: 13, left: 1}), {}); await settle();
  const {paintFold, plainFold} = await import('../../../renderer/pages/live-parts.js');
  paintFold(12);
  plainFold(held('still-filling'));
  assert.deepEqual(fold(), ['12 filled', 'Details'], 'a hidden form not sent: its own card keeps the count');
  plainFold({...held('sent'), outcome: 'submitted', endedAt: 1});   // session-log.js, before the sent band, which paints no fold
  assert.deepEqual([...fold(), doc.getElementById('ss-details-more').hidden], ['Details', '', true]);
  closeLive();
});

test('a Chrome session drawn after a held form keeps plain Details: no count and no waiting Send of the last one', async () => {
  renderLive(held('before-chrome', {pending: ['Salary'], total: 13, left: 1}), {}); await settle();
  const {paintFold} = await import('../../../renderer/pages/live-parts.js');
  paintFold(12);
  assert.deepEqual(fold(), ['12 filled', 'Details'], 'positive control');
  paintFold(null);   // session-log.js, for a session with no hidden form; the cards themselves: integration/app/screen-apply-silent.test.js
  assert.deepEqual([...fold(), doc.getElementById('ss-details-more').hidden], ['Details', '', true]);
  closeLive();
});

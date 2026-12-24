// A hidden-browser session's words in the sessions list, dock and Applying card come from its own background state, never from a Chrome tab it does not have
// (owner screenshots, 28 Oct 2026: Air France, queued behind GLOCK, said "Filling" with a broken picture and "Tab not found"; GLOCK, filling, said "Can't reach form").
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {backgroundStatus, sessionModeChip} from '../../../renderer/background-status.js';
import {liveCard} from '../../../renderer/live-card.js';
import {dockBucket} from '../../../renderer/session-state.js';

const status = state => backgroundStatus({background: {state}});

test('each background state has its own words and tone; a session that is not a hidden-browser one has none', () => {
  assert.deepEqual(status('queued'), ['Starting…', 'neutral'], 'not yet claimed, with a slot free: it is starting');
  assert.deepEqual(backgroundStatus({background: {state: 'queued', waitsForSlot: true}}), ['Queued', 'neutral'], 'behind the slots that are all taken');
  assert.deepEqual(status('preflight'), ['Filling', 'info']);
  assert.deepEqual(status('filling'), ['Filling', 'info']);
  assert.deepEqual(status('ready_for_review'), ['Ready for review', 'warn']);
  assert.deepEqual(status('needs_user_handoff'), ['Needs you', 'warn']);
  assert.deepEqual(status('manual_submit_required'), ['Needs you', 'warn']);
  assert.deepEqual(status('waiting_to_submit'), ['Submitting soon', 'info']);
  assert.deepEqual(status('submitting'), ['Submitting…', 'info']);
  assert.deepEqual(backgroundStatus({background: {state: 'cloud', mode: 'auto'}}), ['Sending from our cloud', 'info']);
  assert.deepEqual(backgroundStatus({background: {state: 'cloud', mode: 'fill'}}), ['Filling on our servers', 'info'], 'a run that only fills never says it sends');
  assert.equal(backgroundStatus({}), null, 'a Chrome session keeps the Chrome words');
  assert.equal(backgroundStatus({background: {state: 'receipt_confirmed'}}), null, 'a finished one falls through to the usual words');
});

test('a queued job waits for its turn: no live picture, no Filling, Stop only; only the job that is filling gets the live view', () => {
  const queued = liveCard({state: 'queued', waitsForSlot: true}, null);
  assert.deepEqual([queued.kind, queued.title, queued.pill, queued.live], ['waiting', 'Waiting for its turn', ['Queued', 'neutral'], false]);
  const starting = liveCard({state: 'queued'}, null);   // owner's live test on 0.9.72: a job filled again read "Queued" with nothing else filling
  assert.deepEqual([starting.kind, starting.title, starting.pill, starting.live], ['waiting', 'Starting…', ['Starting…', 'neutral'], false]);
  assert.match(starting.note, /opening the form now\. Nothing is sent/);
  assert.match(queued.note, /up to 10 applications at once/);
  const reopening = liveCard({state: 'queued', restored: true}, null);   // a filled form a restart closed, coming back by itself (lib/kept-forms.js)
  assert.deepEqual([reopening.kind, reopening.title, reopening.tone, reopening.live], ['waiting', 'Reopening your filled form', 'info', false]);
  assert.match(reopening.note, /same answers\. Nothing is sent/);
  assert.match(liveCard({state: 'queued', restored: true, pressed: true}, null).note, /^Jobadabra opens this form again/, 'the person pressed: nothing restarted');
  for (const state of ['preflight', 'filling']) assert.deepEqual([liveCard({state}, null).kind, liveCard({state}, null).live], ['filling', true], state);
  for (const state of ['ready_for_review', 'needs_user_handoff', 'manual_submit_required']) assert.equal(liveCard({state}, null).live, true, `${state} may be watched (Watch live)`);
});

test('the dock counts a filling hidden-browser job as active, a queued one as waiting its turn, and never calls one "closed" for lacking a Chrome tab', async () => {
  const {dockOrder, tabClosed} = await import('../../../renderer/session-state.js');
  const filling = {id: 'g', kind: 'form', status: 'running', startedAt: '2026-10-28T16:00:00Z', background: {state: 'filling'}};
  const queued = {id: 'a', kind: 'form', status: 'running', startedAt: '2026-10-28T16:00:00Z', background: {state: 'queued'}};
  assert.deepEqual([filling, queued].map(item => dockBucket(item)), ['active', 'waiting'], 'the one that fills is active, the queued one waits');
  const forms = {known: true, ids: [], unsure: []};
  assert.equal(tabClosed(filling, forms, true, Date.parse('2026-10-28T20:00:00Z')), false, 'a hidden-browser session has no Chrome tab to lose');
  assert.equal(tabClosed({...filling, background: undefined}, forms, true), true, 'a Chrome session still reads closed');
  assert.ok(dockOrder(filling, item => tabClosed(item, forms, true)) < 9, 'the filling job is not sorted last as if closed');
});

test('one table: the card\'s pill is the list\'s words, only more exact when the page facts are known (Gitar, #2392)', () => {
  for (const state of ['queued', 'preflight', 'filling', 'ready_for_review', 'needs_user_handoff', 'manual_submit_required']) {
    assert.deepEqual(liveCard({state}, null).pill, backgroundStatus({background: {state}}), `${state}: card and list say the same`);
  }
  const done = {left: [], fields: 4, filled: 4, active: ''};
  assert.deepEqual(liveCard({state: 'ready_for_review'}, done).pill, ['Ready to submit', 'good'], 'the card knows no required field is left');
  assert.deepEqual(backgroundStatus({background: {state: 'ready_for_review'}}, {ready: true}), ['Ready to submit', 'good']);
  assert.deepEqual(liveCard({state: 'filling'}, {left: [], fields: 4, filled: 2}).pill, ['Filling · 2 of 4 total fields', 'info']);
});

test('a queued hidden job gets the lowest urgency: it only waits its turn (Gitar, #2392)', async () => {
  const {sessionUrgency} = await import('../../../renderer/session-state.js');
  const queued = {id: 'a', kind: 'form', status: 'running', background: {state: 'queued'}};
  assert.equal(sessionUrgency(queued), 4);
  assert.equal(sessionUrgency({...queued, background: {state: 'preflight'}}), sessionUrgency({...queued, background: {state: 'filling'}}), 'only queued is demoted');
});

// Why (30 Oct 2026, owner's demo: cards stuck with no reason): with the app's connection for the extension closed, a queued hidden-browser job said "Waiting for its turn" behind a job
// that did not exist. integration/app/screen-apply.test.js ("a silent Chrome in Background automation") plays it in the window; this keeps the one status function and the card honest for every state.
const LINK_OFF = {port: 47111, code: 'EADDRINUSE'};

test('with the connection off a queued job says so in its pill and card; no other state changes', () => {
  assert.deepEqual(backgroundStatus({background: {state: 'queued'}}, {linkOff: true}), ['Connection off', 'warn']);
  const card = liveCard({state: 'queued'}, null, {linkOff: LINK_OFF});
  assert.deepEqual([card.kind, card.live, card.title, card.pill, card.tone], ['waiting', false, 'Jobadabra can\'t hear its browser', ['Connection off', 'warn'], 'warn']);
  assert.match(card.note, /port 47111/);
  assert.doesNotMatch(card.note, /Chrome/, 'a hidden browser is not the person\'s Chrome');
  assert.doesNotMatch(card.note, /up to 10 applications at once/, 'the queue is not the reason');
  const states = ['preflight', 'filling', 'ready_for_review', 'needs_user_handoff', 'manual_submit_required', 'waiting_to_submit', 'submitting', 'receipt_confirmed', ''];
  for (const state of states) {
    assert.deepEqual(backgroundStatus({background: {state}}, {linkOff: true}), backgroundStatus({background: {state}}), `${state}: a running job keeps its own words`);
    assert.deepEqual(liveCard({state}, null, {linkOff: LINK_OFF}), liveCard({state}, null), `${state}: nor its card`);
  }
});

test('every place that words a hidden-browser job tells backgroundStatus whether the connection is off', async () => {
  const fs = await import('node:fs'), path = await import('node:path'), {fileURLToPath} = await import('node:url');
  const renderer = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../renderer');
  // Why (8 Nov 2026, owner: "Yes, build it (Recommended)"): the list's pill is the one label (session-state.js sessionLabel), told the connection; the page header reads the list's own label.
  assert.match(fs.readFileSync(path.join(renderer, 'pages/sessions.js'), 'utf8'), /sessionLabel\(item, \{linkOff:/, 'the list words the job with the connection');
  assert.match(fs.readFileSync(path.join(renderer, 'pages/session-log.js'), 'utf8'), /const stateOf = item => sessionState\(item\)/, 'the page header reads the list\'s label');
  assert.match(fs.readFileSync(path.join(renderer, 'pages/session-live.js'), 'utf8'), /sessionCard\([^)]*linkOff:/, 'the live card is told too');
});

test('each session shows what will happen to it, never its mode\'s name (owner, 5 Nov and 19 Dec 2026)', async () => {
  const {sessionModeChip} = await import('../../../renderer/background-status.js');
  const {ICON_NAMES} = await import('../../../renderer/icons.js');
  const cases = [[{kind: 'form'}, 'In your Chrome', 'eye'], [{kind: 'claude'}, 'In your Chrome', 'eye'], [{}, 'In your Chrome', 'eye'],
    [{background: {mode: 'fill'}}, 'Waits for your Submit', 'layers'], [{background: {state: 'queued'}}, 'Waits for your Submit', 'layers'],
    [{background: {mode: 'auto', state: 'filling'}}, 'Sends itself', 'zap'],
    // A job handed to the person keeps the stored mode 'auto': the chip must not say it sends by itself.
    [{background: {mode: 'auto', state: 'needs_user_handoff', reason: 'stopped'}}, 'Waits for your Submit', 'layers'],
    [{background: {mode: 'auto', state: 'manual_submit_required', reason: 'captcha_runtime'}}, 'Waits for your Submit · captcha', 'layers'],
    [{background: {mode: 'auto', state: 'needs_user_handoff', reason: 'sign_in_required'}}, 'Waits for your Submit · sign-in', 'layers'],
    [{background: {mode: 'auto', state: 'needs_user_handoff', reason: 'linkedin_signed_out'}}, 'Waits for your Submit · sign-in', 'layers'],
    [{background: {mode: 'auto', state: 'queued', maxAutomation: 'background'}}, 'Waits for your Submit', 'layers']];
  for (const [item, text, glyph] of cases) {
    const chip = sessionModeChip(item);
    assert.equal(chip.text, text, JSON.stringify(item));
    assert.equal(chip.glyph, glyph, JSON.stringify(item));
    assert.ok(ICON_NAMES.includes(chip.glyph), `${glyph} is an icon the app has`);
    assert.ok(chip.title, 'hover says what it means');
  }
  assert.equal(sessionModeChip({background: {mode: 'auto', state: 'needs_user_handoff', reason: 'submission_outcome_unknown'}}), null, 'a pressed Submit nobody confirmed promises nothing');
});

test('a pressed Submit with no confirmation: every place says to check, none says to review, fill or submit the form', () => {
  const background = {mode: 'auto', state: 'needs_user_handoff', reason: 'submission_outcome_unknown'}, item = {id: 'a', background};
  assert.deepEqual(backgroundStatus(item), ['Check if it was sent', 'warn']);
  assert.equal(dockBucket(item), 'needs', 'it is the person\'s to look at');
  assert.equal(sessionModeChip(item), null, 'no outcome tag: nothing is promised while the outcome is unknown');
  const card = liveCard(background, {left: []});
  assert.deepEqual([card.kind, card.title, card.submit, card.input, card.marks], ['unsure', 'Was it sent?', null, true, false], 'the person\'s own clicks reach the page, for a check the site asks after the press; no Submit of ours');
  assert.equal(card.pill, null, 'the title says it once');
  assert.match(card.note, /Do not send it again until you know/);
  const away = liveCard({...background, cloudAt: 1}, null);
  assert.deepEqual([away.live, away.input], [false, false], 'pressed on our servers: no page here to show or click');
});

test('the menu counts a hidden application handed to the person as one that needs them, as the dock and the tab do', async () => {
  const {sessionUrgency} = await import('../../../renderer/session-state.js');
  const item = (state, reason, status = 'done') => ({url: 'https://example.com/1', kind: 'form', status, background: {mode: 'auto', state, reason}});
  for (const status of ['done', 'running']) {
    assert.equal(sessionUrgency(item('needs_user_handoff', 'submission_outcome_unknown', status)), 0, 'Submit was pressed, nothing confirmed it');
    assert.equal(sessionUrgency(item('needs_user_handoff', 'captcha_runtime', status), true), 0);
    assert.equal(sessionUrgency(item('manual_submit_required', '', status)), 0);
  }
  assert.equal(sessionUrgency(item('queued', '')), 4, 'one that only waits its turn needs nobody');
});

test('an answer still being checked: the row says so, not that it is about to be sent', () => {
  const of = over => backgroundStatus({background: {mode: 'auto', state: 'waiting_to_submit', ...over}});
  assert.deepEqual([of({answerCheck: true}), of({})], [['Checking one answer', 'warn'], ['Submitting soon', 'info']]);
});

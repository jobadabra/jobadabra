// The live card of a hidden-browser session (renderer/live-card.js; owner's live view design, 28 Oct 2026): four states drawn from the session's
// background state and the page's facts, Submit on only when the form judge's ready stands and no required field is empty; presses and keys map to the page.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buttonOf, nextStep} from '../../../renderer/next-step.js';
import {keyMessage, liveButtons, liveCard, recoveryLabel, toPage} from '../../../renderer/live-card.js';

const at = () => '21:48';
const facts = (left, extra = {}) => ({address: 'jobs.example.test/apply', fields: 12, filled: 12 - left, left: Array.from({length: left}, (_, i) => ({label: `Field ${i}`, x: 0, y: 0, w: 1, h: 0.1})), active: '', ...extra});

test('recovery time is shown only when there is a disk checkpoint, with enough precision for successive edits', () => {
  const earlier = new Date(2026, 11, 18, 20, 50, 1).getTime();
  assert.equal(recoveryLabel(), '');
  assert.match(recoveryLabel(earlier), /Recovery saved .*:01/);
  assert.match(recoveryLabel(earlier + 1000), /Recovery saved .*:02/);
});

test('Filling: watch only, the count from the page, the field being filled, Stop and no Submit', () => {
  const card = liveCard({state: 'filling'}, facts(3, {active: 'Bachelor\'s degree result'}), {at});
  assert.deepEqual([card.kind, card.title, card.pill[0], card.pill[1], card.input, card.filling, card.submit], ['filling', 'Filling the application', 'Filling · 9 of 12 total fields', 'info', false, 'Bachelor\'s degree result', null]);
  assert.equal(liveCard({state: 'preflight'}, null, {at}).pill[0], 'Filling', 'no count before the page is read');
});

test('A bot check: framed, never solved by us, Submit off with what to do', () => {
  const card = liveCard({state: 'manual_submit_required', reason: 'captcha_runtime', readyAt: 1}, facts(0), {at});
  assert.deepEqual([card.kind, card.title, card.meta, card.frame, card.submit.on], ['check', 'A bot check needs you', '· filled at 21:48, then the page asked', 'warn', false]);
  assert.match(card.note, /never solves bot checks/);
});

test('Review: the required fields left are framed and counted; Submit off until none is left', () => {
  const card = liveCard({state: 'ready_for_review', readyAt: 1}, facts(2), {at});
  assert.deepEqual([card.kind, card.pill[0], card.marks, card.submit.on, card.submit.hint], ['review', 'Ready for review', true, false, '2 required fields left']);
  assert.equal(liveCard({state: 'ready_for_review'}, facts(1), {at}).submit.hint, '1 required field left');
  assert.equal(liveCard({state: 'ready_for_review'}, null, {at}).submit.hint, 'Reading the page…', 'unknown is not ready');
});

// Why (16 Dec 2026, owner: "there are 2 fields left … can I just switch … and have the exact session?"; the render approved as shown).
test('Fields left are yours: the card says how many and what was filled, and offers Show it; none left or not read yet: no Show it', () => {
  const card = liveCard({state: 'ready_for_review', readyAt: 1}, facts(2), {at});
  assert.deepEqual([card.title, card.meta, card.show], ['You finish: 2 fields left', '10 of 12 total fields filled', true]);
  assert.equal(liveCard({state: 'needs_user_handoff', reason: 'stopped'}, facts(1), {at}).title, 'You finish: 1 field left', 'a hand-over with a field left too');
  assert.equal(liveCard({state: 'ready_for_review'}, null, {at}).show, false, 'the page not read yet: no count to say');
  assert.equal(liveCard({state: 'needs_user_handoff', reason: 'stopped'}, facts(0), {at}).show, false);
});

test('Ready to submit: the judge\'s ready and no required field left; green frame; pressing it is the person submitting', () => {
  const card = liveCard({state: 'ready_for_review', readyAt: 1}, facts(0), {at});
  assert.deepEqual([card.kind, card.title, card.pill, card.frame, card.submit.on], ['ready', 'Ready to submit', ['Ready to submit', 'good'], 'good', true]);
  assert.match(card.note, /you submitting/);
});

test('handed to the person for another reason: the controller\'s words, the page\'s own Submit only', () => {
  const card = liveCard({state: 'needs_user_handoff', reason: 'stopped'}, facts(0), {at, note: 'Background application stopped. Review and submit this form yourself.'});
  assert.deepEqual([card.kind, card.pill[0], card.submit.on, card.submit.hint], ['review', 'Needs you', false, 'Use the page\'s own Submit']);
  assert.match(card.note, /stopped/);
});

test('class: in every state and every page reading, Submit is on only for the judge\'s ready with no required field empty', () => {
  const states = ['queued', 'preflight', 'filling', 'ready_for_review', 'needs_user_handoff', 'manual_submit_required', 'waiting_to_submit', 'submitting', 'receipt_confirmed', ''];
  for (const state of states) for (const reason of ['', 'captcha_runtime', 'stopped']) for (const read of [null, facts(0), facts(1), facts(4)]) {
    const card = liveCard({state, reason}, read, {at});
    assert.equal(!!card.submit?.on, state === 'ready_for_review' && read?.left.length === 0, `${state}/${reason}/${read?.left.length ?? 'unread'}`);
  }
});

test('a press on the picture lands on the same spot of the page at any picture size; keys type what they type', () => {
  assert.deepEqual(toPage(110, 70, {left: 10, top: 20, width: 640, height: 360}, 1280, 720), {x: 200, y: 100});
  assert.deepEqual(keyMessage({key: 'a', keyCode: 65}), {t: 'key', key: 'a', code: 65, up: false, text: 'a'});
  assert.equal(keyMessage({key: 'Enter', keyCode: 13}).text, '\r');
  assert.equal(keyMessage({key: 'Backspace', keyCode: 8}).text, undefined);
  assert.deepEqual(keyMessage({key: 'a', keyCode: 65}, true), {t: 'key', key: 'a', code: 65, up: true, text: undefined});
});

test('translated live-card copy keeps the ready, bot-check and missing-field gates intact', async () => {
  const {setLocale} = await import('../../../i18n/index.js');
  try {
    setLocale('ru');
    const ready = liveCard({state: 'ready_for_review'}, facts(0), {at});
    assert.equal(ready.submit.on, true);
    const missing = liveCard({state: 'ready_for_review'}, facts(2), {at});
    assert.equal(missing.submit.on, false);
    assert.equal(missing.submit.hint, 'Осталось 2 обязательных поля');
    const bot = liveCard({state: 'manual_submit_required', reason: 'captcha_runtime'}, facts(0), {at});
    assert.equal(bot.submit.on, false);
    assert.match(bot.note, /никогда не решает/);
    const own = liveCard({state: 'needs_user_handoff'}, facts(2), {at, note: 'Original provider note'});
    assert.equal(own.note, 'Original provider note');
  } finally { setLocale('en'); }
});

test('an application on our servers has no page here: Stop while they have it, then Open in my browser; its words never ask for a picture', () => {
  const out = liveCard({state: 'cloud', mode: 'auto'}, null, {at});
  assert.deepEqual([out.kind, out.live, out.submit], ['waiting', false, null]);
  const full = liveCard({state: 'needs_user_handoff', reason: 'filled_on_server', mode: 'fill'}, null, {at}), part = liveCard({state: 'needs_user_handoff', reason: 'server_needs_you', mode: 'fill'}, null, {at});
  assert.deepEqual([full.kind, full.live, full.pill[0], part.pill[0]], ['served', false, 'Ready to submit', 'Needs you']);
  assert.match(full.title, /Only Submit is left/);
  const until = new Date(2026, 11, 16, 3, 42).getTime(), noteOf = (reason, server) => liveCard({state: 'needs_user_handoff', reason, mode: 'fill', server: {until, ...server}}, null, {at}).note;
  assert.match(noteOf('filled_on_server', {}), /keep this form until Wed 03:42/);
  assert.match(noteOf('server_needs_you', {why: 'answer', left: 2}), /^2 required fields left\. .*until Wed 03:42/);
  assert.match(noteOf('server_needs_you', {why: 'signin'}), /^This site asks you to sign in\./);
  assert.match(noteOf('server_needs_you', {why: 'check'}), /CAPTCHA check/);
  assert.match(noteOf('server_needs_you', {why: ''}), /^Open it in your browser/, 'no reason known: the sentence alone, never a code');
});

// Why (owner, 18 Dec 2026: "Too many times the tab/session is getting lost … there is no way to restore in the exact state"; 27's report: "The page is closed … Open in my browser"
// was said with no such button, and nothing could fill the form again).
test('a form whose page is gone says so, with one button, Continue, and no way to the person\'s browser; no picture, no Submit', () => {
  for (const [background, options] of [[{state: 'needs_user_handoff', reason: 'app_closed', readyAt: 1}, {}], [{state: 'needs_user_handoff', reason: 'app_updated'}, {}],
    [{state: 'ready_for_review', readyAt: 1}, {closed: true}], [{state: 'manual_submit_required', reason: 'captcha_runtime'}, {closed: true}]]) {
    const card = liveCard(background, facts(1), {at, ...options});
    assert.deepEqual([card.kind, card.live, card.submit, card.input, card.title], ['closed', false, null, false, 'This form was closed'], JSON.stringify(background));
    assert.deepEqual(liveButtons(card, {window: true}), {row: ['fillAgain'], menu: ['skip']});
  }
  assert.equal(liveCard({state: 'filling'}, null, {at, closed: true}).kind, 'filling', 'a fill that starts may open its page a moment later');
  assert.equal(liveCard({state: 'needs_user_handoff', reason: 'stopped'}, facts(1), {at}).kind, 'review', 'a stop keeps the page: it is not closed');
});

// Why (27, 18 Dec 2026: "A test that every drawer state the text names a button for actually renders that button, as a class guard"): the drawer once said "Open in my browser opens
// the job" while that button sat hidden in ⋯ for a closed page. Every card the drawer draws is read here: a button its words name is in its own row, never only in the menu or missing.
test('every drawer card that names a button in its words shows that button in its row', () => {
  const BUTTONS = {fillAgain: 'Continue', openBrowser: 'Open in my browser', showIt: 'Show it', showWindow: 'Show in a window', stop: 'Stop'};
  const until = new Date(2026, 11, 16, 3, 42).getTime();
  const cards = [
    [{state: 'queued'}, null], [{state: 'cloud', mode: 'auto'}, null], [{state: 'filling'}, facts(3)], [{state: 'waiting_to_submit', mode: 'auto', readyAt: 1, dueAt: 9e15}, facts(0)],
    [{state: 'manual_submit_required', reason: 'captcha_runtime', readyAt: 1}, facts(0)], [{state: 'ready_for_review', readyAt: 1}, facts(0)], [{state: 'ready_for_review', readyAt: 1}, facts(2)],
    [{state: 'ready_for_review'}, null], [{state: 'needs_user_handoff', reason: 'stopped'}, facts(1)], [{state: 'needs_user_handoff', reason: 'app_closed', readyAt: 1}, facts(1)],
    [{state: 'needs_user_handoff', reason: 'submission_outcome_unknown', attempt: 1}, null],
    [{state: 'needs_user_handoff', reason: 'filled_on_server', mode: 'fill', server: {until}}, null], [{state: 'needs_user_handoff', reason: 'server_needs_you', mode: 'fill', server: {until, why: ''}}, null],
  ].map(([background, page]) => liveCard(background, page, {at}));
  cards.push(liveCard({state: 'ready_for_review', readyAt: 1}, facts(1), {at, closed: true}), liveCard({state: 'ready_for_review'}, facts(1), {at, inWindow: true}),
    liveCard({state: 'ready_for_review', readyAt: 1}, facts(1), {at, closed: true, asks: 2}), liveCard({state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyAt: 1}, facts(2), {at, asks: 2}),
    liveCard({state: 'needs_user_handoff', reason: 'app_closed', readyAt: 1, readyToSendAt: 5}, facts(1), {at, asks: 2}));
  assert.ok(new Set(cards.map(card => card.kind)).size >= 10, 'every kind of card is read');
  for (const card of cards) {
    const row = liveButtons(card, {window: true}).row.map(name => (name === 'continueFilling' ? 'fillAgain' : name)), words = [card.title, card.meta, card.note, card.submit?.hint].join(' ');
    for (const [name, label] of Object.entries(BUTTONS)) {
      if (new RegExp(`\\b${label}\\b`).test(words)) assert.ok(row.includes(name), `${card.kind}: its words name "${label}", its row is [${row}]`);
    }
  }
});

// Owner, 21 Dec 2026, "Yes, use these (Recommended)": the closed form's words said it kept answers it had not kept, and "Nothing is sent" of a job Full automation sends.
test('a closed form says what was kept, that nothing has been sent yet, and that Full automation will send it', () => {
  const gone = more => liveCard({state: 'needs_user_handoff', reason: 'app_closed', readyAt: 1, ...more}, facts(1), {at, asks: more.asks || 0}).note;
  assert.match(gone({}), /kept no copy of it\. Continue goes on with your saved answers and CV\. Nothing has been sent yet\.$/);
  assert.match(gone({kept: true}), /Continue fills the same form with the answers you already gave\. Nothing has been sent yet\.$/);
  for (const more of [{}, {kept: true}, {asks: 2}, {asks: 2, kept: true}]) {
    assert.match(gone({...more, refillSends: true}), /This job is on Full automation: once the form is complete, Jobadabra sends it\.$/);
    assert.doesNotMatch(gone(more), /Full automation|stops before Send/);
  }
});
test('"Nothing has been sent yet" is never said once Send was pressed or its outcome is unknown', () => {
  const states = [...['needs_user_handoff', 'manual_submit_required'].map(state => ({state, reason: 'submission_outcome_unknown'})), {state: 'submitting'}, {state: 'receipt_confirmed'}];   // words-ok: our own state ids
  for (const background of states) for (const kept of [true, false]) for (const refillSends of [true, false]) for (const closed of [true, false]) for (const asks of [0, 2])
    assert.doesNotMatch(liveCard({...background, kept, refillSends, attempt: 1, readyAt: 1}, null, {at, closed, asks}).note || '', /Nothing (has been|was|is) sent/i, JSON.stringify({background, closed, asks}));
});

// Why (owner, 18 Dec 2026, AskUserQuestion "Build Continue filling", then "Yes, ship it" on the render; mockup board 4): questions the form still asks are answered in the drawer;
// each question has its own button and the footer is the Send that comes after (owner, 23 Dec 2026, on the drawings, "Yes, build it (Recommended)"); what no question can take (a file, a special picker) keeps its way in the ⋯: Show it on a held page.
test('a form that still asks named questions has one main button, Send (off until nothing is left) or Continue; on a held page Show it and Open in my browser wait in the ⋯', () => {
  const closed = liveCard({state: 'needs_user_handoff', reason: 'app_closed', readyAt: 1}, facts(1), {at, asks: 2});
  assert.deepEqual([closed.kind, closed.asks], ['closed', 2]);
  assert.equal(closed.title, 'The form closed · 2 left');
  assert.match(closed.note, /Continue fills it from the start with your answers\.$/);
  // Why-changed: a closed form always said Continue (#5085) — owner, 22 Dec 2026, asked with choices: "Answer, then Continue" (A140).
  assert.deepEqual(liveButtons(liveCard({state: 'needs_user_handoff', reason: 'app_closed', readyAt: 1}, facts(1), {at, asks: 2, open: 1}), {window: true}), {row: ['answerHere'], menu: ['skip']});
  // Owner, 22 Dec 2026, on the pictures: "Yes, with the new text (Recommended)": while the button says Answer, no words name a Continue button.
  const note = (kept, open) => liveCard({state: 'needs_user_handoff', reason: 'app_closed', readyAt: 1, kept}, facts(1), {at, asks: 2, open}).note;
  assert.equal(note(true, 1), 'Jobadabra’s browser closed this form. Your answers are kept. Answer what is left, then continue.');
  assert.doesNotMatch(note(false, 1), /Continue|are kept/, 'with no copy it never says the answers are kept');
  assert.match(note(true, 0), /Continue puts them in\.$/);
  assert.deepEqual(liveButtons(closed, {window: true}), {row: ['continueFilling'], menu: ['skip']}, 'nothing left to answer here');
  const held = liveCard({state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyAt: 1}, facts(2), {at, asks: 2});
  assert.deepEqual([held.kind, held.show, held.asks, held.title], ['review', true, 2, '2 left · then Send']);
  const auto = liveCard({mode: 'auto', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyAt: 1}, facts(2), {at, asks: 1});
  assert.match(`${auto.title} ${auto.note}`, /sends itself.*After your last answer.*sends it by itself/, 'Full automation says so before the last answer');
  assert.deepEqual(liveButtons(held, {window: true}), {row: ['sendLater'], menu: ['showIt', 'showWindow', 'openBrowser', 'skip']});
  assert.deepEqual(liveButtons(held, {window: false}).menu, ['showIt', 'openBrowser', 'skip']);
  // Codex review on #4903: before the live preview opens the page's facts are not read yet; the named questions are asked all the same.
  const early = liveCard({state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyAt: 1}, null, {at, asks: 2});
  assert.deepEqual([early.kind, early.asks], ['review', 2]);
  assert.deepEqual(liveButtons(early, {window: true}), {row: ['sendLater'], menu: ['showIt', 'showWindow', 'openBrowser', 'skip']});
  // Nothing named: the closed form is filled again, the open one is finished on its page.
  assert.deepEqual(liveButtons(liveCard({state: 'needs_user_handoff', reason: 'app_closed', readyAt: 1}, facts(1), {at, asks: 0})).row, ['fillAgain']);
  assert.deepEqual(liveButtons(liveCard({state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyAt: 1}, facts(2), {at})).row, ['finishForm']);
  // A card with nothing left to answer never asks, even with a stale count.
  assert.equal(liveCard({state: 'filling'}, facts(3), {at, asks: 2}).asks, undefined);
});

test('a held human check stays interactive and a closed check hides stale question editors', () => {
  const background = {state: 'manual_submit_required', reason: 'captcha_runtime'};
  const held = liveCard(background, facts(2), {at, asks: 2});
  assert.equal(held.kind, 'check');
  assert.equal(held.input, true);
  assert.equal(held.asks, undefined);
  const closed = liveCard(background, facts(2), {at, asks: 2, closed: true});
  assert.equal(closed.kind, 'closed');
  assert.equal(closed.input, false);
  assert.equal(closed.asks, undefined);
  assert.equal(liveButtons(closed).row.includes('continueFilling'), false);
  assert.equal(closed.note, 'The site asked for a check. Continue opens it again.', 'A136: says why it waits (owner, 22 Dec 2026)');
});

// Why-changed: it offered Open in my browser only (18 Dec 2026) — owner, 21 Dec 2026, via coordinator 27: "We should never have to 'Open in my browser' because this opens the session from scrtach". It keeps its place in Ready to send.
test('a form from Ready to send whose page is gone goes on in the app, and its pill still says Ready to send', () => {
  for (const asks of [0, 2]) {
    const card = liveCard({state: 'needs_user_handoff', reason: 'app_closed', readyAt: 1, readyToSendAt: 5}, facts(1), {at, asks});
    assert.deepEqual([card.kind, card.asks || 0], ['closed', 0], 'no questions asked on a page that is gone');
    assert.deepEqual(liveButtons(card, {window: true}), {row: ['fillAgain'], menu: ['skip']});
    assert.match(card.note, /Continue goes on with your saved answers and CV/);
    assert.deepEqual(card.pill, ['Ready to send', 'neutral'], 'its pill says its stage, never Needs you');
  }
  const held = liveCard({state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyAt: 1, readyToSendAt: 5}, facts(2), {at, asks: 2});
  assert.deepEqual(liveButtons(held, {window: false}).row, ['sendLater'], 'a page still held is answered in place: its new run stays in Ready to send (lib/fill-again.js)');
});

// Why (A01, 20 Dec 2026): the closed card's general words hid why it stopped, and offered to go on while LinkedIn is left alone for 24 hours (lib/easy-apply-batch.js).
test('LinkedIn signed the person out: the card says so and until when; Continue comes only after the pause', () => {
  const hour = 3600000, handed = Date.UTC(2026, 11, 20, 9), item = {state: 'needs_user_handoff', reason: 'linkedin_signed_out', mode: 'fill', handoffAt: handed};
  for (const closed of [false, true]) {
    const during = liveCard(item, null, {at, closed, asks: 2, now: () => handed + hour});
    assert.deepEqual([during.kind, during.title, during.live, during.submit], ['linkedin', 'LinkedIn signed you out', false, null]);
    assert.match(during.note, /leaves LinkedIn alone until/);
    assert.deepEqual(liveButtons(during), {row: ['renewLinkedin'], menu: ['openBrowser', 'skip']});
    const after = liveCard(item, null, {at, closed, asks: 2, now: () => handed + 25 * hour});
    assert.deepEqual(liveButtons(after), {row: ['fillAgain'], menu: ['renewLinkedin', 'openBrowser', 'skip']});
    assert.doesNotMatch(after.note, /until/);
  }
  assert.equal(liveCard({...item, attempt: 'a1', reason: 'submission_outcome_unknown'}, null, {at}).kind, 'unsure', 'a pressed Submit keeps its own question');
});

// Why (owner, 20 Dec 2026, via coordinator 27): the next step must be "very clear at any point"; "We should automate or if not, guide him with call to action button on what is next step".
test('every state the person acts on has one main button, the one its row names; a state the app works on has only Stop', () => {
  // Why-changed: the footer said Solve the check, as the row does — owner, 23 Dec 2026, on the pictures, via coordinator 27, "Yes, build it (Recommended)": the drawer opens the check by itself, and its footer is the Send that comes after.
  const held = (reason, more = {}) => ({state: reason.startsWith('captcha_') ? 'manual_submit_required' : 'needs_user_handoff', reason, mode: 'fill', readyAt: 1, ...more});
  const checks = [held('captcha_runtime'), held('captcha_preflight')];
  for (const background of checks) assert.deepEqual(liveButtons(liveCard(background, facts(0), {at})).row, ['sendLater']);
  const STEP_OF = {signIn: ['SignIn'], finishForm: ['FinishForm'], removeJob: ['PostingClosed'], renewLinkedin: ['RenewLinkedin']};
  const cases = [['signIn', held('sign_in_required'), null], ['finishForm', held('incomplete_or_uncertain'), facts(2)],
    ['finishForm', held('incomplete_or_uncertain'), null], ['fillAgain', held('app_closed'), null], ['fillAgain', held('app_closed', {kept: true}), null], ['removeJob', held('posting_gone'), null], ['renewLinkedin', held('linkedin_signed_out'), null]];
  for (const [name, background, page] of cases) {
    const card = liveCard(background, page, {at}), {row} = liveButtons(card, {window: true}), words = STEP_OF[name] || ['Continue'];
    assert.deepEqual(row.filter(each => each !== 'hint'), [name], `${background.reason}: one button`);
    assert.equal(buttonOf(words), buttonOf(nextStep({id: 'x', kind: 'form', status: 'running', background}, {left: page?.left.length || 0})), `${background.reason}: the row and the drawer say the same`);
  }
  for (const background of [{state: 'queued'}, {state: 'filling'}, {state: 'waiting_to_submit', mode: 'auto', readyAt: 1, dueAt: 9e15}]) assert.deepEqual(liveButtons(liveCard(background, null, {at})).row, ['stop']);
  assert.match(liveCard(held('app_closed', {kept: true}), null, {at}).note, /Continue fills the same form/, 'the words name the button shown');
  const closedAsks = more => liveCard(held('app_closed', more), null, {at, asks: 1}).note;
  assert.match(closedAsks({kept: true}), /Your answers are kept: Continue puts them in/);
  assert.match(closedAsks(), /kept no copy.*Continue fills it from the start/, 'no kept copy is never said to be kept');
  assert.deepEqual(liveButtons(liveCard(held('posting_gone'), null, {at})), {row: ['removeJob'], menu: []}, 'a posting that is gone: Remove, nothing else');
  assert.equal(liveCard(held('sign_in_required'), null, {at}).title, 'Sign in on the site');
  assert.equal(liveCard(held('incomplete_or_uncertain'), null, {at}).title, 'Finish the fields that are left', 'the title and the button say one thing before the page is read');
  assert.match(liveCard(held('sign_in_required'), null, {at}).note, /^The site asks you to sign in/);
  assert.deepEqual(liveButtons(liveCard(held('sign_in_required'), null, {at})).row, ['signIn'], 'no words about Submit before the sign-in');
});

test('a form an earlier version moved into a browser window of its own draws no page and offers no Submit', () => {
  const card = liveCard({mode: 'fill', state: 'ready_for_review'}, {fields: 5, filled: 3, left: []}, {inWindow: true});
  assert.deepEqual([card.kind, card.live, card.submit], ['window', false, null]);
});

// Why (owner, 21 Dec 2026, live on 0.9.81: "I cannot click, cannot solve the captcha in this live preview"): the site asked for its check after the press, over the form.
test('a pressed Submit without a confirmation: the person\'s own clicks and keys reach the open page, and nothing of ours can submit it', () => {
  const pressed = {state: 'needs_user_handoff', reason: 'submission_outcome_unknown', mode: 'fill', attempt: 'a1', submittedAt: 1}, card = liveCard(pressed, null, {at});   // words-ok: our own hand-off reason id
  assert.deepEqual([card.kind, card.live, card.input, card.submit, liveButtons(card)], ['unsure', true, true, null, {row: ['unsure'], menu: []}]);
  const away = liveCard({...pressed, cloudAt: 1}, null, {at});
  assert.deepEqual([away.live, away.input], [false, false], 'sent from our servers: no page here to click');
});

// A98 (owner's live test of 0.9.85; owner, 22 Dec 2026, AskUserQuestion: "Required + CV upload (Recommended)"): one form read 8 of 8 in the drawer, 7 of 8 in its steps and
// 6 of 7 in the page's panel. The panel's report carries the one count (required questions, uploads included, plus Claude's answers Ready waits on): the drawer says that.
test('A98: with the panel\'s count reported, the drawer says that count, not every field the page holds', () => {
  const card = liveCard({state: 'ready_for_review', readyAt: 1}, facts(2), {at, count: {total: 8, left: 1}});
  assert.equal(card.meta, 'Filled 7 of 8');
  assert.equal(liveCard({state: 'ready_for_review', readyAt: 1}, facts(2), {at}).meta, '10 of 12 total fields filled', 'no panel count yet: the page\'s own count, as before');
});

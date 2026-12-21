// Applying → Ready to send: which group a job stands in, from its one stored check and the forms the hidden browser holds (renderer/ready-groups.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readyCount, readyGroups, readyHeld, wasReady} from '../../../renderer/ready-groups.js';

const url = n => `https://jobs.example.test/${n}`;
const job = (n, more = {}) => ({url: url(n), title: `Role ${n}`, company: 'Birch', status: 'unreviewed', fit: 80, ...more});
const READY = {eligible: true, captcha: false, login: false, accountCreation: false, simple: true, questions: ['Phone'], match: {missing: [], unjudged: 0, unnamed: 0}};   // words-ok: our own read's fields
const MISSING = {...READY, match: {missing: [{kind: 'answer', label: 'Why us?'}], unjudged: 0, unnamed: 0}};
const held = (n, state, mode = 'fill', more = {}) => ({id: `s${n}`, url: url(n), background: {mode, state}, ...more});
const groupsOf = (jobs, sessions, reads) => { const groups = readyGroups(jobs, sessions, at => reads[at] || null); return Object.fromEntries(Object.entries(groups).map(([name, list]) => [name, list.map(each => each.session?.id || each.job.url)])); };

test('a fully ready check is automatic, one that lacks an answer or has a captcha needs the person, best score first', () => {
  const jobs = [job(1, {fit: 71}), job(2, {fit: 95}), job(3), job(4, {fit: 90})];
  const reads = {[url(1)]: READY, [url(2)]: READY, [url(3)]: MISSING, [url(4)]: {...READY, captcha: true, simple: false}};   // words-ok: our own read's fields
  assert.deepEqual(groupsOf(jobs, [], reads), {unsure: [], submit: [], auto: [url(2), url(1)], needs: [url(4), url(3)], waiting: []});
});

test('a job never checked, not readable, not eligible, applied or already going is not offered', () => {
  const jobs = [job(1), job(2), job(3), job(4, {status: 'applied'}), job(5)];
  const reads = {[url(2)]: {unreadable: true}, [url(3)]: {...READY, eligible: false}, [url(4)]: READY, [url(5)]: READY};
  assert.deepEqual(groupsOf(jobs, [held(5, 'filling')], reads), {unsure: [], submit: [], auto: [], needs: [], waiting: []});
});

test('a form waiting for Submit is ready to submit; one handed back is first among those that need the person', () => {
  const sessions = [held(1, 'ready_for_review'), held(2, 'needs_user_handoff'), held(3, 'manual_submit_required', 'auto'), held(4, 'ready_for_review', 'fill', {outcome: 'submitted'}), {id: 's6', url: url(6)}];
  const groups = groupsOf([job(5)], sessions, {[url(5)]: MISSING});
  assert.deepEqual(groups, {unsure: [], submit: ['s1'], auto: [], needs: ['s2', 's3', url(5)], waiting: []});
  assert.equal(readyCount(readyGroups([job(5)], sessions, () => MISSING)), 1);
});

// Owner's groups, 13 Dec 2026 (coordinator): only a form our server filled completely waits under Ready to submit.
test('a form our server filled completely is ready to submit', () => {
  const groups = groupsOf([], [held(1, 'needs_user_handoff', 'fill', {background: {mode: 'fill', state: 'needs_user_handoff', reason: 'filled_on_server'}})], {});
  assert.deepEqual(groups, {unsure: [], submit: ['s1'], auto: [], needs: [], waiting: []});
});

test('a form our server stopped at (an open question, a robot check) needs the person first', () => {
  const groups = groupsOf([], [held(1, 'needs_user_handoff', 'fill', {background: {mode: 'fill', state: 'needs_user_handoff', reason: 'server_needs_you'}})], {});
  assert.deepEqual(groups, {unsure: [], submit: [], auto: [], needs: ['s1'], waiting: []});
});

// Why (13 Dec 2026, the end-to-end run): three applications whose Submit was pressed stood under "Needs you first" as filled forms waiting, which asks a person to send the same application twice.
test('a form whose Submit was pressed with no confirmation is in its own group, never among forms to fill or send', () => {
  const pressed = n => held(n, 'needs_user_handoff', 'auto', {background: {mode: 'auto', state: 'needs_user_handoff', reason: 'submission_outcome_unknown'}});
  const groups = groupsOf([job(1), job(3)], [pressed(1), held(2, 'needs_user_handoff')], {[url(1)]: READY, [url(3)]: READY});
  assert.deepEqual(groups, {unsure: ['s1'], submit: [], auto: [url(3)], needs: ['s2'], waiting: []});
  assert.equal(readyCount(readyGroups([], [pressed(1)])), 0, 'verification has its own count');
});

test('a job the person said "It was not sent" about is never offered as automatic; with an answer missing it still needs them', () => {
  const jobs = [job(1, {notSent: true}), job(2, {notSent: true}), job(3)];
  assert.deepEqual(groupsOf(jobs, [], {[url(1)]: READY, [url(2)]: MISSING, [url(3)]: READY}), {unsure: [], submit: [], auto: [url(3)], needs: [url(2)], waiting: []});
});

// Seen live (13 Dec 2026): the AI was busy at the end of a check, and three simple forms stood under "Needs you first" with nothing the person could do.
test('a form whose answers the AI has not compared yet waits by itself, never under a group that asks for something', () => {
  const unmatched = {...READY, match: undefined}, busy = {...READY, match: {missing: [], unjudged: 1, unnamed: 0}};
  const unread = {...READY, questions: null, match: undefined}, known = {...READY, match: {missing: [{kind: 'answer', label: 'Why us?'}], unjudged: 1, unnamed: 0}};
  const groups = groupsOf([job(1), job(2, {fit: 90}), job(3), job(4)], [], {[url(1)]: unmatched, [url(2)]: busy, [url(3)]: unread, [url(4)]: known});
  assert.deepEqual(groups, {unsure: [], submit: [], auto: [], needs: [url(3), url(4)], waiting: [url(2), url(1)]}, 'labels the page refused are never matched later; a known missing answer is the person\'s');
});

test('a job at a stage past the start is in no group, the rule of the check and the schedule', () => {
  assert.deepEqual(groupsOf([job(1, {stage: 'Interview'})], [], {[url(1)]: READY}), {unsure: [], submit: [], auto: [], needs: [], waiting: []});
});

// Why-changed: the badge counted a job the check only read (auto) — owner, 18 Dec 2026, via coordinator 27, "Yes, build it (Recommended)": Ready to send counts saved, filled forms only.
test('a comparison still waits in its own group, and the badge counts no job the check only read', () => {
  const groups = readyGroups([job(1), job(2), job(3)], [], url => ({[job(1).url]: READY, [job(2).url]: {...READY, match: undefined}, [job(3).url]: MISSING})[url]);
  assert.deepEqual([groups.auto.length, groups.waiting.length, groups.needs.length], [1, 1, 1]);
  assert.equal(readyCount(groups), 0);
});

// Owner, 18 Dec 2026 (via coordinator 27, "Yes, build it (Recommended)"): Ready to send holds saved, filled forms only. A job only read by Check jobs has no form to continue, so it is not counted
// there (its read stays on its Jobs row); the groups still say it, for Jobs and the Apply for me report (lib/scheduled-report.js).
test('Ready to send counts only saved, filled forms, never a job the check only read', () => {
  const groups = readyGroups([job(1), job(2)], [held(3, 'ready_for_review'), held(4, 'needs_user_handoff', 'fill', {background: {mode: 'fill', state: 'needs_user_handoff', reason: 'incomplete_or_uncertain', readyToSendAt: 5}}), held(5, 'queued', 'fill', {background: {mode: 'fill', state: 'queued', readyToSendAt: 5}})],
    () => READY);
  assert.deepEqual([groups.auto.length, groups.submit.map(({session}) => session.id)], [2, ['s3']], 'the read jobs are still known; submit is the forms with only Submit left');
  assert.deepEqual(readyHeld(groups).map(({session}) => session.id), ['s5'], 'one the app reopens by itself stays; one that got a question is Needs you');
  assert.equal(readyCount(groups), 2, 'only the two saved forms');
});

// Codex review on #4917: the scheduled report's alert and the daily message read `unsure`; a press with no confirmation on a form from Ready to send stays there for them, and only the
// screens place it on Ready to send's own row (readyHeld), counted once.
test('an unconfirmed press from Ready to send stays in unsure for the reports and is never on Ready to send (A103)', () => {
  const background = {mode: 'fill', state: 'needs_user_handoff', reason: 'submission_outcome_unknown', readyToSendAt: 5};
  const groups = readyGroups([], [{id: 's1', url: url(1), background}, held(2, 'ready_for_review')], () => null);
  assert.deepEqual([groups.unsure.map(({session}) => session.id), groups.submit.map(({session}) => session.id)], [['s1'], ['s2']]);
  assert.deepEqual(readyHeld(groups), [], 'one place: Needs you, where nothing offers Send');
  assert.equal(readyCount(groups), 1);
  const elsewhere = readyGroups([], [{id: 's3', url: url(3), background: {...background, readyToSendAt: 0}}], () => null);
  assert.deepEqual([readyHeld(elsewhere).length, readyCount(elsewhere)], [0, 0], 'one that never reached Ready to send is Needs you\'s "Did you submit these?"');
});

// Review on #4917: a form that reached Ready and was then stopped, cancelled or lost its posting leaves Ready to send, as before; a closed app keeps it there (its kept copy reopens).
test('a Stop, Cancel or gone posting after Ready lets the form go; a closed app or an update restart keeps it in Ready to send', () => {
  const after = reason => ({mode: 'fill', state: 'needs_user_handoff', reason, readyAt: 1, readyToSendAt: 5});
  for (const reason of ['stopped', 'cancelled', 'mode_changed', 'no_form', 'posting_gone', 'no_progress', 'incomplete_or_uncertain', 'needs_user', 'sign_in_required']) assert.equal(wasReady(after(reason)), false, reason);
  for (const reason of ['app_closed', 'app_updated']) assert.equal(wasReady(after(reason)), true, reason);
  assert.equal(wasReady(after('submission_outcome_unknown')), false, 'a Send with no result is never Ready again (A103)');
  assert.equal(wasReady({state: 'filling', unsurePress: true, readyToSendAt: 5}), false, 'nor while its form is filled again');
  const groups = readyGroups([], [{id: 's1', url: url(1), background: after('stopped')}], () => null);
  assert.equal(readyCount(groups), 0, 'not counted in Ready to send');
});

// Why-changed: Ready to send drew a form handed back with a question or a check (18 Dec 2026, "Only forward") — owner, 21 Dec 2026, live: "IN ready to send should be only the button "Send"... No further action from the user."
test('a Ready form that has something left for the person is Needs you, never on Ready to send nor counted there', () => {
  for (const [state, reason] of [['needs_user_handoff', 'incomplete_or_uncertain'], ['needs_user_handoff', 'bot_check_unknown'], ['manual_submit_required', 'captcha_runtime']]) {
    const background = {mode: 'fill', state, reason, readyAt: 1, readyToSendAt: 5};
    const groups = readyGroups([], [{id: 's1', url: url(1), background}], () => null);
    assert.deepEqual([groups.submit.length, groups.needs.map(({session}) => session.id), readyHeld(groups).length, readyCount(groups)], [0, ['s1'], 0, 0], reason);
  }
});

// Codex review on #4917: a Ready form reopening (Continue filling, a restart's restore) is in no report group but stays drawn and counted on Ready to send.
test('a Ready form reopening its saved copy stays on Ready to send', () => {
  for (const state of ['queued', 'preflight', 'filling']) {
    const groups = readyGroups([], [{id: 's1', url: url(1), background: {mode: 'fill', state, readyToSendAt: 5}}], () => null);
    assert.deepEqual([groups.submit.length, groups.needs.length, groups.unsure.length], [0, 0, 0], state);
    assert.deepEqual([readyHeld(groups).map(({session}) => session.id), readyCount(groups)], [['s1'], 1], state);
  }
});

// Why (19 Dec 2026, owner's 0.9.71 retest A04): 7 jobs marked not eligible stood under "Needs you first" with "Apply to jobs marked not eligible" off, because each had a
// readable form. A readable form is not eligibility: the groups use startable (open-to-apply.js), the one rule the Apply picker and the schedule read.
test('a job marked not eligible is in no group unless the person allowed those, whatever its form check says', () => {
  const jobs = [job(1, {ineligible: 'Needs a Swiss work permit'}), job(2, {ineligible: 'Requires 10 years of Go'}), job(3)];
  const reads = {[url(1)]: READY, [url(2)]: MISSING, [url(3)]: READY};
  assert.deepEqual(groupsOf(jobs, [], reads), {unsure: [], submit: [], auto: [url(3)], needs: [], waiting: []});
  const allowed = readyGroups(jobs, [], at => reads[at] || null, {allowIneligible: true});
  assert.deepEqual(allowed.auto.map(entry => entry.job.url), [url(1), url(3)]);
  assert.deepEqual(allowed.needs.map(entry => entry.job.url), [url(2)]);
});

test('a posting its check found closed is in no group', () => {
  const jobs = [job(1, {check: {unreadable: true, why: 'posting_gone'}})];
  assert.deepEqual(groupsOf(jobs, [], {[url(1)]: READY}), {unsure: [], submit: [], auto: [], needs: [], waiting: []});
});

test('every caller passes the saved "Apply to jobs marked not eligible"', async () => {
  const {readFileSync} = await import('node:fs');
  const here = new URL('../../../', import.meta.url);
  for (const file of ['renderer/pages/ready-tab.js', 'lib/scheduled-report.js', 'lib/daily-wire.js']) {
    const calls = readFileSync(new URL(file, here), 'utf8').match(/readyGroups\([^\n]*/g) || [];
    assert.ok(calls.length, `${file} calls readyGroups`);
    for (const call of calls) assert.match(call, /allowIneligible: [\w.?()]+\.allowIneligible\}/, `${file}: ${call}`);
  }
});

// Why (review of #4925): the groups read the saved setting, so the tab draws again when it first arrives and after every save, never only on an unrelated event.
test('Ready to send draws again when the saved setting arrives and after every save', async () => {
  const {readFileSync} = await import('node:fs');
  const here = new URL('../../../', import.meta.url);
  const tab = readFileSync(new URL('renderer/pages/ready-tab.js', here), 'utf8'), settings = readFileSync(new URL('renderer/pages/apply-settings.js', here), 'utf8');
  for (const event of ['apply-settings-read', 'apply-saved']) assert.match(tab, new RegExp(`addEventListener\\('${event}', paintSoon\\)`), event);
  assert.match(settings, /current = state\?\.settings \|\| \{\}; document\.dispatchEvent\(new CustomEvent\('apply-settings-read'\)\)/);
});

// Why (A66, seen live 21 Dec 2026): a cancelled job came straight back under Needs you as a job only checked, so the cancel looked failed.
test('a job the person cancelled is in no group, whatever its check says; applied to again, its application shows', () => {
  const jobs = [1, 2, 3].map(n => job(n, {cancelled: true})), reads = {[url(1)]: MISSING, [url(2)]: READY, [url(3)]: {...READY, match: {missing: [], unjudged: 1, unnamed: 0}}};
  assert.deepEqual(groupsOf(jobs, [], reads), {unsure: [], submit: [], auto: [], needs: [], waiting: []});
  assert.deepEqual(groupsOf(jobs, [held(1, 'needs_user_handoff'), held(2, 'ready_for_review')], reads), {unsure: [], submit: ['s2'], auto: [], needs: ['s1'], waiting: []});
});

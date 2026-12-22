// The one ⋯ of an application, for the drawer and its row (owner, 21 Dec 2026: "very chaotic … no harmony"): three groups in one order whatever the state, every entry with an icon, nothing for every application in it.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
globalThis.window.pilot = new Proxy({}, {get: (_, name) => async () => (name === 'state' ? {settings: {}, secrets: {}} : null)});
const {ICON_NAMES} = await import('../../../renderer/icons.js');
const {applicationMenu, init, jobMenu} = await import('../../../renderer/pages/session-menu.js');
const ran = [];
const cv = () => [{icon: 'scale', label: 'Check match', run() {}}, {icon: 'scissors', label: 'Tailor my CV', run() {}}];
let page = null, dead = false;
init({...Object.fromEntries(['viewJob', 'showIt', 'showWindow', 'openBrowser', 'submitted', 'reload', 'renewLinkedin', 'startAgain', 'pause', 'resume', 'stopClaude', 'log', 'cancel', 'dismiss'].map(name => [name, item => ran.push([name, item.id])])),
  cv, form: () => null, page: () => page, panelDead: () => dead, logShown: () => false});

const held = (state, more = {}) => ({id: 'a', kind: 'form', status: 'input', live: false, url: 'https://jobs.example.test/1', background: {mode: 'fill', state, readyAt: 0, dueAt: 0, ...more}});
const HAND = 'needs_user_handoff';   // words-ok: our own state id
const STATES = {
  'needs an answer': held(HAND, {reason: 'incomplete_or_uncertain', missing: ['Notice period']}), 'fields left on the page': held(HAND, {reason: 'incomplete_or_uncertain'}),
  'closed, kept': held(HAND, {reason: 'app_closed', kept: true}), 'closed, not kept': held(HAND, {reason: 'stopped', kept: false}), captcha: held(HAND, {reason: 'captcha_runtime'}), 'sign in': held(HAND, {reason: 'sign_in_required'}),
  filling: held('filling'), queued: held('queued'), countdown: held('waiting_to_submit'), 'ready to send': held('ready_for_review'),
  'in Chrome, held': {id: 'a', kind: 'form', status: 'done', live: false, url: 'https://jobs.example.test/1'}, 'in Chrome, filling': {id: 'a', kind: 'form', status: 'running', live: false, url: 'https://jobs.example.test/1'},
  'Claude asks': {id: 'a', status: 'input', live: true, url: 'https://jobs.example.test/1'}, 'Claude works': {id: 'a', status: 'running', live: true, url: 'https://jobs.example.test/1'}};
const labels = item => applicationMenu(item).map(entry => (entry === '-' ? '-' : entry.label));

test('every state: this job, this application, ending it, in that order; Cancel application and Dismiss job always last', () => {
  for (const [name, item] of Object.entries(STATES)) {
    const said = labels(item), [job, application, ending, ...none] = said.join('|').split('|-|').map(group => group.split('|'));
    assert.deepEqual(job, ['View job', 'Check match', 'Tailor my CV'], name);
    assert.equal(application.at(-1), 'Technical log', name);
    assert.deepEqual(ending, ['Cancel application', 'Dismiss job'], name);
    assert.deepEqual(none, [], name);
    assert.doesNotMatch(said.join(' '), /Stop the extension|Cancel all|Close this session|Skip/, name);
  }
});

test('every entry has an icon the app draws', () => {
  dead = true;
  const menus = [...Object.values(STATES).map(item => applicationMenu(item)), jobMenu({view() {}, cv: cv(), dismiss() {}})];
  dead = false;
  for (const entry of menus.flat().filter(one => one !== '-')) assert.ok(ICON_NAMES.includes(entry.icon), `${entry.label}: ${entry.icon}`);
});

test('the row offers what the drawer offers: what the open page said changes no entry', () => {
  for (const [name, item] of Object.entries(STATES).filter(([, one]) => one.background)) {
    page = null;
    const row = labels(item);
    page = {facts: {left: item.background.state === 'ready_for_review' ? [] : [{label: 'Notice period'}], fields: 5, filled: 4}, closed: false};
    assert.deepEqual(labels(item), row, name);
  }
  page = null;
});

test('a pressed Submit, a posting that is gone and one being ended keep only what cannot end or repeat it', () => {
  const left = ['View job', '-', 'Technical log'];
  for (const item of [held(HAND, {reason: 'submission_outcome_unknown'}), held(HAND, {reason: 'posting_gone'}), {...held('filling'), cancelling: true}]) assert.deepEqual(labels(item), left);
  assert.ok(!labels(held('submitting')).includes('Dismiss job'));
});

test('each entry runs its own action on its own application; a checked job has no application to cancel', () => {
  ran.length = 0;
  for (const entry of applicationMenu({...STATES['needs an answer'], id: 'b'})) if (entry !== '-' && !/match|CV/.test(entry.label)) entry.run();
  assert.ok(ran.length >= 5 && ran.every(([, id]) => id === 'b'), JSON.stringify(ran));
  assert.deepEqual(jobMenu({view() {}, cv: cv(), dismiss() {}}).map(entry => entry.label || entry), ['View job', 'Check match', 'Tailor my CV', '-', 'Dismiss job']);
});

// Live (21 Dec 2026, practice app): "on.cv is not a function": a list was drawn while the window was still starting, before the menu had its actions.
test('the window hands the ⋯ its actions before its first wait', () => {
  const app = readFileSync(new URL('../../../renderer/app.js', import.meta.url), 'utf8');
  const wired = app.indexOf('\nsessionMenu();'), first = app.search(/\n(const [^\n]*= )?await /);
  assert.ok(wired > 0 && wired < first, `sessionMenu() at ${wired}, the first await at ${first}`);
});

test('A179: a confirmed application offers neither Cancel application nor Dismiss job', () => {
  const said = labels(held('receipt_confirmed', {submittedAt: 1}));
  assert.doesNotMatch(said.join('|'), /Cancel application|Dismiss job/);
  assert.ok(said.includes('View job'));
});

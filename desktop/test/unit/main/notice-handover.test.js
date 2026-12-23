// A217 and A220 (coordinator 27, 23 Dec 2026): where a notice leads, bell and toast alike, and one notice per hand-over.
import assert from 'node:assert/strict';
import test, {mock} from 'node:test';
import {createAppNotify} from '../../../lib/app-notify.js';
import {keep, list} from '../../../lib/notice-history.js';
import {controllerSpeaks, noticeTarget} from '../../../lib/fill-notice.js';
import * as targets from '../../../renderer/targets.js';
import '../../../i18n/server-notices.js';

const NOW = Date.parse('2026-12-23T12:00:00Z');
mock.method(Date, 'now', () => NOW);   // the bell keeps a notice by its age: a pinned clock
const storage = () => { const files = {}; return {readText: name => files[name] || '', writeText: (name, text) => { files[name] = text; }, settings: () => ({notificationsHintAt: 'x'}), saveSettings: () => {}}; };
// The real notify with the app in front: what the toast carries and what the bell keeps.
function said(target, tone) {
  const at = storage(), toasts = [];
  const {notify} = createAppNotify({DEMO: false, Notification: {isSupported: () => false}, app: {}, getStorage: () => at, targets, toWindow: (kind, data) => { if (kind === 'toast') toasts.push(data); }, getWindow: () => ({isFocused: () => true}), showPopup: () => null});
  notify('Application: answers needed', '', target, tone);
  return {toast: targets.plan(toasts[0].target), bell: targets.plan(list(at, NOW, []).items[0].target)};
}

const APPLYING = {view: 'sessions'}, NEEDS = ['view:sessions', 'tab:needs'];
for (const [row, target, tone, places] of [
  ['A217 a form to answer, no session', APPLYING, 'warn', NEEDS],
  ['A217 something failed, no session', APPLYING, 'bad', NEEDS],
  ['A217 several continuing or begun: news only', APPLYING, 'info', ['view:sessions']],
  ['A217 done: news only', APPLYING, 'good', ['view:sessions']],
  ['A217 one session: its drawer', {view: 'sessions', session: 's1'}, 'warn', ['view:sessions', 'session:s1']],
  ['A217 one job: its drawer', {view: 'jobs', job: 'abc'}, 'warn', ['view:jobs', 'job:abc']],
  ['A217 overnight forms ready', {view: 'sessions', tab: 'ready'}, 'good', ['view:sessions', 'tab:ready']],
]) test(`${row}, the same from the toast and the bell`, () => assert.deepEqual(said(target, tone), {toast: places, bell: places}));

test('A217 a notice kept by an older version, without its session, opens Needs you from the bell', () => {
  const at = storage();
  keep(at, {title: 'Application: answers needed', body: '', tone: 'warn', target: APPLYING});
  assert.deepEqual(targets.plan(list(at, NOW, []).items[0].target), NEEDS);
});

test('A220 the fill notice is silent while the background run speaks for the form, and speaks once the person has taken it', () => {
  assert.equal(controllerSpeaks({background: {reason: '', manualOverride: false}}), true);
  assert.equal(controllerSpeaks({background: {reason: 'captcha_runtime', manualOverride: true}}), true);
  for (const reason of ['review_requested', 'opened_in_browser', 'opened_in_window']) assert.equal(controllerSpeaks({background: {reason, manualOverride: true}}), false, reason);
  assert.equal(controllerSpeaks({}), false, 'a form in the person\'s own browser');
});

test('A217 the fill notice of a tab with no application leads to its job, not to the last shown tab', () => {
  assert.deepEqual(noticeTarget('s1', null), {view: 'sessions', session: 's1'});
  assert.deepEqual(noticeTarget('', {code: 'abc'}), {view: 'jobs', job: 'abc'});
  assert.deepEqual(noticeTarget('', null), {view: 'sessions'});
});

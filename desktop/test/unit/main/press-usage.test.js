// Guard: privacy — without it a Submit's usage event could carry the site's address (naming the employer), a name or an answer.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as analyticsLib from '../../../lib/analytics.js';
import {create as createTelemetry} from '../../../lib/telemetry.js';
import {confirmedInChrome, createPressLines, reportPresses, usageOf} from '../../../lib/press-line.js';

const URL = 'https://careers.acme-widgets.example/jobs/jane-doe-4711?email=jane@example.test';
const ALLOWED = ['site', 'browser', 'by', 'result', 'seconds'];

test('only the five codes leave, whatever a log line or a stored run holds', () => {
  const sent = [];
  reportPresses(props => sent.push(props));
  const lines = createPressLines({log: () => {}, now: () => 9000});
  lines.saved({id: 'a', url: URL}, {state: 'needs_user_handoff', reason: 'submission_outcome_unknown', attempt: 'attempt-1', mode: 'auto', afterPress: 'form',
    submittedAt: 1000, handoffAt: 6000, submitControl: 'Send Jane Doe', held: 'Salary: 90000'});
  lines.chrome(URL, 2000, false);
  confirmedInChrome(URL, {log: () => {}, now: () => 9000});
  reportPresses(() => {});
  assert.deepEqual(sent, [
    {site: 'other', browser: 'hidden', by: 'app', result: 'form_still', seconds: 5},
    {site: 'other', browser: 'own-chrome', by: 'person', result: 'pending'},
    {site: 'other', browser: 'own-chrome', by: 'person', result: 'confirmed', seconds: 7},
  ]);
  assert.doesNotMatch(JSON.stringify(sent), /acme|jane|4711|example|attempt|Salary/i);
  assert.ok(sent.every(props => Object.keys(props).every(key => ALLOWED.includes(key))));
});

test('a known form system is named, never its address; a new field of the line stays home', () => {
  const props = usageOf({host: 'jobs.ashbyhq.com', press: 'p', mode: 'fill', after: 'form', name: 'Jane', browser: 'hidden', by: 'app', result: 'pending'});
  assert.deepEqual(Object.keys(props), ['site', 'browser', 'by', 'result']);
  assert.doesNotMatch(props.site, /\.|other/);
});

test('the event is on the usage list and is not sent with Technical reports off', () => {
  assert.ok(analyticsLib.EVENTS.includes('submit_press'));
  const off = analyticsLib.create({key: 'k', installId: 'i', version: '1.0.0', enabled: () => false, timers: false});
  assert.equal(off.track('submit_press', {result: 'pending'}), false);
  assert.equal(off.pending(), 0);
});

test('"See what\'s sent" lists the event, and it is never queued as a report', () => {
  const files = {}, settings = {};
  const storage = {settings: () => settings, saveSettings: next => Object.assign(settings, next), readText: name => files[name], writeText: (name, text) => { files[name] = text; }};
  const telemetry = createTelemetry(storage, {version: '1'});
  telemetry.noteShown({event: 'submit_press', result: 'pending'});
  assert.deepEqual(telemetry.shown(), [{event: 'submit_press', result: 'pending'}]);
  assert.doesNotMatch(Object.values(files).join(''), /"queue":\[\{/);
});

test('an unconfirmed Send says which kind it was in its result, as a fixed code, and nothing else is added', () => {
  const told = (after, result = 'unknown') => usageOf({host: 'jobs.example.test', browser: 'hidden', by: 'app', result, ...(after ? {after} : {})});
  assert.deepEqual(['form', 'moved', 'refused', 'spam', '', 'page text here'].map(after => told(after).result), ['form_still', 'moved_on', 'site_refused', 'spam', 'unknown', 'unknown']);
  assert.equal(told('form', 'confirmed').result, 'confirmed', 'a confirmation is never renamed');
  assert.deepEqual(Object.keys(told('spam')), ['site', 'browser', 'by', 'result']);
});

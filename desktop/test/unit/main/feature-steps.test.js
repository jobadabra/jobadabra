// How far a person got with a feature (lib/feature-steps.js): the three reasons for "never used" stay apart, each step is told once and never goes back.
// Guard: privacy — only a feature and a step from the fixed lists leave the computer, and nothing while Technical reports are off.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, test} from 'node:test';
import {EVENTS, USE_SIGNALS, cleanProps} from '../../../lib/analytics.js';
import {FEATURES, STEPS, createFeatureSteps, featureSignal, featureUsed, pageOpened, startFeatureSteps, tellFeatureSteps} from '../../../lib/feature-steps.js';

// One person's app: its settings, its saved lists (what the Jobs and Interviews screens keep), its files, and what was sent.
function person(t, {jobs = [], saved = [], setupDone = true} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feature-steps-')), sent = [], state = {on: true, online: true, setupDone, jobs, saved};
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  const list = name => JSON.stringify({at: '', workspace: '', result: name === 'jobs' ? {jobs: state.jobs} : {interviews: state.saved}});
  const storage = {path: name => path.join(dir, name), settings: () => ({setupDone: state.setupDone}), writeText: (name, text) => fs.writeFileSync(path.join(dir, name), text),
    readText: name => (name.startsWith('view-cache/') ? list(path.basename(name, '.json')) : fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), 'utf8') : '')};
  const deps = {storage, enabled: () => state.on, track: (name, props) => (state.online ? (sent.push({name, props}), true) : false)};
  return {deps, state, storage, start: () => createFeatureSteps(deps), told: () => sent.splice(0).map(({props}) => `${props.feature} ${props.step}`), sent};
}
const INTERVIEW = {url: 'https://jobs.example/1', company: 'Müller AG', stage: 'Interview scheduled', next_interview: '2026-12-20T10:00:00Z'};
afterEach(() => startFeatureSteps(null));

test('record an interview: no interview yet, then one is planned, then the button is seen, then it is used; each step told once', t => {
  const p = person(t), steps = p.start(), record = () => p.told().filter(line => line.startsWith('record'));
  steps.tell(); steps.tell(); assert.deepEqual(record(), ['record not-ready']);
  p.state.jobs = [INTERVIEW]; steps.tell(); assert.deepEqual(record(), ['record unseen']);
  steps.seen('record'); steps.seen('record'); assert.deepEqual(record(), ['record unused']);
  steps.used('record'); steps.used('record'); assert.deepEqual(record(), ['record used']);
});

test('a step never goes back, not after a restart either: the interview is gone, the person was ready all the same', t => {
  const p = person(t, {jobs: [INTERVIEW]});
  p.start().tell(); p.told();
  p.state.jobs = []; const again = p.start(); again.tell();
  assert.deepEqual(p.told(), []);
});

test('a button seen before the first interview still counts as seen: it was not hard to find', t => {
  const p = person(t), steps = p.start();
  steps.seen('record'); p.told();
  p.state.jobs = [INTERVIEW]; steps.tell();
  assert.ok(p.told().includes('record unused'));
});

test('what was used before this version counts: a recording and a review already here', t => {
  const p = person(t, {saved: [{id: 'a', input: 'Recording', overall: 'positive'}]});
  p.start().tell();
  const told = p.told(); assert.ok(told.includes('record used') && told.includes('review used') && told.includes('prep unseen'), told.join());
  const notes = person(t, {saved: [{id: 'a', input: 'Transcript', overall: ''}]});
  notes.start().tell();
  const other = notes.told(); assert.ok(other.includes('record unseen') && other.includes('review unseen'), other.join());
});

test('reports off, setup not finished, or PostHog not taking it: nothing is told, and it is told later', t => {
  const p = person(t, {setupDone: false}), steps = p.start();
  steps.tell(); assert.deepEqual(p.told(), []);
  p.state.setupDone = true; p.state.on = false; steps.used('record'); assert.deepEqual(p.told(), []);
  p.state.on = true; p.state.online = false; steps.tell(); assert.deepEqual(p.told(), []);
  p.state.online = true; steps.tell(); assert.equal(p.told()[0], 'record used');
});

test('opening the Calendar uses it; a press counts only where pressing is using; unknown names and shapes are dropped', t => {
  const p = person(t, {jobs: [INTERVIEW]}); startFeatureSteps(p.deps); tellFeatureSteps(); p.told();
  pageOpened('jobs'); assert.deepEqual(p.told(), []);
  pageOpened('calendar'); assert.deepEqual(p.told(), ['calendar used']);
  featureSignal({kind: 'feature', feature: 'record', act: 'pressed'}); assert.deepEqual(p.told(), []);
  featureSignal({kind: 'feature', feature: 'prep', act: 'pressed'}); assert.deepEqual(p.told(), ['prep used']);
  for (const bad of [undefined, {}, {kind: 'feature', feature: '__proto__', act: 'seen'}, {kind: 'feature', feature: 'Müller AG', act: 'seen'}, {kind: 'feature', feature: ['record'], act: 'seen'}, {kind: 'feature', feature: 'record', act: 'x'}]) featureSignal(bad);
  assert.deepEqual(p.told(), []);
  featureUsed('record'); assert.deepEqual(p.told(), ['record used']);
  startFeatureSteps({...p.deps, track: undefined}); featureUsed('review'); assert.deepEqual(p.told(), [], 'an app with no PostHog keeps and tells nothing');
});

test('only the feature and the step leave, as words PostHog\'s list lets through and the crash trail does not', t => {
  const p = person(t, {jobs: [INTERVIEW]}); p.start().tell();
  assert.ok(p.sent.length === Object.keys(FEATURES).length);
  for (const {name, props} of p.sent) {
    assert.equal(name, 'feature_step'); assert.ok(EVENTS.includes(name) && USE_SIGNALS.includes(name));
    assert.deepEqual(Object.keys(props), ['feature', 'step']); assert.ok(Object.hasOwn(FEATURES, props.feature) && STEPS.includes(props.step));
    assert.deepEqual(cleanProps(props), props);
  }
});

test('a broken list or a full disk never reaches the feature', t => {
  const p = person(t), broken = {...p.storage, readText: () => { throw new Error('disk'); }, writeText: () => { throw new Error('disk'); }};
  const steps = createFeatureSteps({...p.deps, storage: broken});
  steps.used('record'); steps.seen('prep'); steps.tell(); steps.opened('calendar');
  assert.ok(p.told().includes('record used'));
});

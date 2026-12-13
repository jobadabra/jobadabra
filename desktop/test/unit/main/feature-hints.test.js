// Which feature the app points at, and how rarely (lib/feature-hints.js; owner, 13 Dec 2026): one a day, again after 7 days, twice in all, never after it was used.
// Guard: privacy — only a feature's fixed name and the answer leave, never the job or the company the line names.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {EVENTS, USE_SIGNALS, cleanProps} from '../../../lib/analytics.js';
import {HINTS, createFeatureHints} from '../../../lib/feature-hints.js';
import {FEATURES} from '../../../lib/feature-rules.js';

const DAY = 86400000, START = new Date(2026, 11, 1, 12).getTime();
const job = (n, extra = {}) => ({url: `https://jobs.example/${n}`, code: `j${n}`, company: 'Müller AG', status: 'unreviewed', fit: 80, ...extra});
const STRONG = [job(1), job(2), job(3)], GAIN = {url: 'https://jobs.example/1', from: 80, to: 88};

// One person's app on its second day of use: its saved lists, what was used, what was sent, and a clock to move.
function person(t, {jobs = [], focus = [], drafts = [], used = [], uses = {}, day = 1} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feature-hints-')), sent = [], me = {jobs, focus, used: new Set(used), now: START, setupDone: true, sent};
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  for (const draft of drafts) { fs.mkdirSync(path.join(dir, 'interviews', draft.id), {recursive: true}); fs.writeFileSync(path.join(dir, 'interviews', draft.id, 'meta.json'), JSON.stringify(draft)); }
  const lists = {jobs: () => ({jobs: me.jobs}), focus: () => ({focus: {items: me.focus}})};
  const storage = {path: name => path.join(dir, name), settings: () => ({setupDone: me.setupDone}), writeText: (name, text) => fs.writeFileSync(path.join(dir, name), text),
    readText: name => { const list = lists[path.basename(name, '.json')]; if (name.startsWith('view-cache/')) return list ? JSON.stringify({at: '', workspace: '', result: list()}) : '';
      return fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), 'utf8') : ''; }};
  const start = () => createFeatureHints({storage, now: () => me.now, track: (name, props) => { sent.push({name, props}); return true; }, steps: {isUsed: name => me.used.has(name), uses: name => uses[name] || 0}});
  Object.assign(me, {storage, start, hints: start()});
  for (let i = 0; i < day; i++) { me.hints.at('focus'); me.now += DAY; }
  me.ask = (place, ctx) => me.hints.at(place, ctx)?.feature || null;
  return me;
}

test('each feature waits for its own moment, read from what is here', t => {
  const soon = (hours, extra) => job(9, {status: 'applied', next_interview: new Date(START + DAY + hours * 3600000).toISOString(), ...extra});
  const prep = {kind: 'prepare', page_id: 'p', prep_at: '2026-12-01', at: new Date(START + 3 * DAY).toISOString(), company: 'Müller AG', job: 'Nurse', job_url: 'https://jobs.example/9'};
  const at = (place, state, ctx) => person(t, state).ask(place, ctx);
  assert.equal(at('interviews', {focus: [prep]}), 'prep');
  assert.equal(at('interviews', {focus: [{...prep, prep_at: ''}]}), null, 'not built yet');
  assert.equal(at('interviews', {focus: [{...prep, prep_stale: true}]}), null, 'an old one');
  assert.equal(at('interviews', {jobs: [soon(20)]}), 'record');
  assert.equal(at('interviews', {jobs: [soon(72)]}), null, 'too early to record');
  assert.equal(at('interviews', {jobs: [soon(72), soon(90, {url: 'https://jobs.example/8'})]}), 'calendar');
  assert.equal(at('job', {jobs: STRONG}, GAIN), 'tailor');
  assert.equal(at('job', {jobs: STRONG}, {url: GAIN.url}), null, 'nothing to gain');
  assert.equal(at('job', {jobs: STRONG.slice(1)}, {...GAIN, url: STRONG[1].url}), null, 'two strong matches are not three');
  assert.equal(at('job', {jobs: [job(1, {tailored: true}), ...STRONG.slice(1), job(4)]}, GAIN), null);
  const applied = [5, 6, 7].map(n => job(n, {status: 'applied'}));
  assert.equal(at('jobs', {jobs: [...STRONG, ...applied], uses: {apply: 3}}), 'batch');
  assert.equal(at('jobs', {jobs: [...STRONG, ...applied], uses: {apply: 2}}), null, 'two one by one are not three');
  assert.equal(at('jobs', {jobs: applied, day: 4}), 'import');
  assert.equal(at('jobs', {jobs: applied, day: 3}), null, 'the fourth day is too early');
});

test('a transcribed recording with no review yet: see how it went', t => {
  const p = person(t, {drafts: [{id: 'a1', status: 'ready', createdAt: '2026-12-01T10:00:00Z'}]});
  const hint = p.hints.at('interviews'); assert.deepEqual(hint, {feature: 'review', draft: 'a1'});
});

test('the fifth job opened offers the CV check; the same job opened five times does not', t => {
  const jobs = [1, 2, 3, 4, 5].map(n => job(n, {fit: 60})), p = person(t, {jobs});
  for (let i = 0; i < 6; i++) assert.equal(p.ask('job', {url: jobs[0].url}), null);
  for (const one of jobs.slice(1, 4)) assert.equal(p.ask('job', {url: one.url}), null);
  assert.equal(p.ask('job', {url: jobs[4].url}), 'match');
});

test('one a day: the same line while it waits, nothing else, nothing after the answer', t => {
  const p = person(t, {jobs: [...STRONG, ...[5, 6, 7].map(n => job(n, {status: 'applied'}))], uses: {apply: 3}});
  assert.equal(p.ask('job', GAIN), 'tailor'); assert.equal(p.ask('job', GAIN), 'tailor', 'the panel opened again');
  assert.equal(p.ask('jobs'), null); assert.equal(p.hints.free(), false, 'no pop-up either');
  p.hints.answer('tailor', 'not-now'); assert.equal(p.ask('job', GAIN), null);
  p.now += DAY; assert.equal(p.start().at('jobs').feature, 'batch', 'the next day, after a restart');
});

test('Not now, or no answer: again after 7 days, twice in all', t => {
  for (const answered of [true, false]) {
    const p = person(t, {jobs: STRONG}); p.ask('job', GAIN); if (answered) p.hints.answer('tailor', 'not-now');
    p.now += 6 * DAY; assert.equal(p.ask('job', GAIN), null);
    p.now += DAY; assert.equal(p.ask('job', GAIN), 'tailor');
    p.now += 30 * DAY; assert.equal(p.ask('job', GAIN), null);
  }
});

test('used in any way: never hinted, and a line on screen goes at the next look', t => {
  assert.equal(person(t, {jobs: STRONG, used: ['tailor']}).ask('job', GAIN), null);
  const p = person(t, {jobs: STRONG}); p.ask('job', GAIN); p.used.add('tailor'); assert.equal(p.ask('job', GAIN), null);
});

test('nothing on the first day, before setup ends, or after a pop-up took the day', t => {
  assert.equal(person(t, {jobs: STRONG, day: 0}).ask('job', GAIN), null);
  const p = person(t, {jobs: STRONG}); p.setupDone = false; assert.equal(p.ask('job', GAIN), null);
  p.setupDone = true; p.hints.take(); assert.equal(p.ask('job', GAIN), null); p.now += DAY; assert.equal(p.ask('job', GAIN), 'tailor');
});

test('only the feature and the answer leave, once each; no job, no company', t => {
  const p = person(t, {jobs: STRONG}); p.ask('job', GAIN); p.ask('job', GAIN); p.hints.answer('tailor', 'opened'); p.hints.answer('tailor', 'opened'); p.hints.answer('tailor', 'Müller AG'); p.hints.answer('__proto__', 'opened');
  assert.deepEqual(p.sent, ['shown', 'opened'].map(answer => ({name: 'feature_hint', props: {feature: 'tailor', where: 'app', answer}})));
  for (const {name, props} of p.sent) { assert.ok(EVENTS.includes(name) && USE_SIGNALS.includes(name)); assert.deepEqual(cleanProps(props), props); }
  assert.ok(Object.keys(HINTS).every(name => Object.hasOwn(FEATURES, name)));
});

test('a broken disk gives no hint and never throws', () => {
  const broken = {path: () => '/nowhere', settings: () => ({setupDone: true}), readText: () => { throw new Error('disk'); }, writeText: () => { throw new Error('disk'); }};
  const hints = createFeatureHints({storage: broken, steps: {isUsed: () => false, uses: () => 0}});
  assert.equal(hints.at('jobs'), null); hints.answer('tailor', 'opened'); hints.take(); assert.equal(hints.free(), false);
});

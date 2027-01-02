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
function person(t, {languages_asked, jobs = [], focus = [], drafts = [], used = [], uses = {}, day = 1, newsIds = [], setupDone = true, settings = {}, placed, cloud} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feature-hints-')), sent = [], me = {languages_asked, jobs, focus, used: new Set(used), now: START, setupDone, sent};
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  for (const draft of drafts) { fs.mkdirSync(path.join(dir, 'interviews', draft.id), {recursive: true}); fs.writeFileSync(path.join(dir, 'interviews', draft.id, 'meta.json'), JSON.stringify(draft)); }
  const lists = {jobs: () => ({jobs: me.jobs, languages_asked: me.languages_asked}), focus: () => ({focus: {items: me.focus}})};
  const storage = {path: name => path.join(dir, name), settings: () => ({...settings, setupDone: me.setupDone}), writeText: (name, text) => fs.writeFileSync(path.join(dir, name), text),
    readText: name => { const list = lists[path.basename(name, '.json')]; if (name.startsWith('view-cache/')) return list ? JSON.stringify({at: '', workspace: '', result: list()}) : '';
      return fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), 'utf8') : ''; }};
  const start = () => createFeatureHints({storage, ...(placed && {placed}), ...(cloud && {cloud}), newsIds: me.newsIds || newsIds, now: () => me.now, track: (name, props) => { sent.push({name, props}); return true; }, steps: {isUsed: name => me.used.has(name), uses: name => uses[name] || 0}});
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
  assert.ok(Object.keys(HINTS).every(name => name === 'fact' || HINTS[name].once || Object.hasOwn(FEATURES, name)), 'fact names a Profile line, not a feature');
});

test('a broken disk gives no hint and never throws', () => {
  const broken = {path: () => '/nowhere', settings: () => ({setupDone: true}), readText: () => { throw new Error('disk'); }, writeText: () => { throw new Error('disk'); }};
  const hints = createFeatureHints({storage: broken, steps: {isUsed: () => false, uses: () => 0}});
  assert.equal(hints.at('jobs'), null); hints.answer('tailor', 'opened'); hints.take(); assert.equal(hints.free(), false);
});

const lacking = n => job(n, {fit: 40, check: {match: {missing: [{kind: 'detail', label: 'Notice period'}, {kind: 'detail', label: 'Nationality'}]}}});

test('a Profile fact two forms asked for: named once, with its own limits; not when the Profile holds it or could not be read', t => {
  const me = person(t, {jobs: [lacking(1), lacking(2)]});
  assert.equal(me.hints.asksFact(), true);
  assert.equal(me.hints.at('jobs', {held: null}), null, 'Your details could not be read');
  const all = ['Notice period', 'Nationality'].map(label => ({label, value: 'x'}));
  assert.equal(me.hints.at('jobs', {held: all}), null);
  const first = me.hints.at('jobs', {held: []});
  assert.deepEqual([first.feature, first.count], ['fact', 2]);
  assert.equal(me.hints.at('jobs', {held: []}).fact, first.fact, 'the same one while it waits');
  me.hints.answer('fact', 'not-now');
  assert.equal(me.hints.asksFact(), false, 'the day is over: Your details are not read again');
  me.now += DAY;
  const held = [{label: first.label, value: 'x'}], next = me.hints.at('jobs', {held});
  assert.notEqual(next.fact, first.fact, 'another fact has its own limits');
  assert.deepEqual(me.sent.map(each => each.props.feature), ['fact', 'fact'], 'which fact never leaves');
  assert.doesNotMatch(JSON.stringify(me.sent), /otice|ationality/);
});

test('a fact that used both displays leaves room for another eligible fact', t => {
  const noticeOnly = job(3, {check: {match: {missing: [{kind: 'detail', label: 'Notice period'}]}}});
  const me = person(t, {jobs: [lacking(1), lacking(2), noticeOnly]});
  const hint = () => me.hints.at('jobs', {held: []})?.label;
  assert.equal(hint(), 'Notice period');
  me.now += 7 * DAY;
  assert.equal(hint(), 'Notice period');
  me.now += 7 * DAY;
  assert.equal(hint(), 'Nationality');
  assert.equal(hint(), 'Nationality', 'the day redraws the same eligible fact');
});

test('a mini-tour: once, not on the first day, and it takes the day', t => {
  const me = person(t, {day: 0, jobs: [lacking(1), lacking(2)]});
  assert.equal(me.hints.tour('interviews'), false, 'the first day has the first tour');
  me.now += DAY;
  assert.deepEqual([me.hints.tour('interviews'), me.hints.tour('interviews'), me.hints.free()], [true, true, true], 'asking takes nothing: the person may have left before it was drawn');
  me.hints.toured('interviews', 'opened');
  assert.deepEqual(me.sent, [], 'it never showed: it cannot have ended');
  me.hints.toured('interviews', 'shown');
  assert.deepEqual([me.hints.tour('profile'), me.hints.free(), me.hints.at('jobs', {held: []})], [false, false, null]);
  me.hints.toured('interviews', 'not-now');
  me.now += DAY;
  assert.equal(me.start().tour('interviews'), false, 'never again, also after a restart');
  assert.equal(me.hints.tour('profile'), true);
  me.hints.toured('profile', 'shown');
  assert.equal(me.hints.tour('nowhere'), false);
  assert.deepEqual(me.sent.map(each => [each.props.feature, each.props.where, each.props.answer]), [['tour-interviews', 'tour', 'shown'], ['tour-interviews', 'tour', 'not-now'], ['tour-profile', 'tour', 'shown']]);
  for (const {props} of me.sent) assert.deepEqual(cleanProps(props), props);
});

test('no mini-tour of a place whose features the person found alone, nor after a pop-up that day', t => {
  assert.equal(person(t, {used: ['tailor']}).hints.tour('job'), false);
  const me = person(t);
  me.hints.take();
  assert.equal(me.hints.tour('job'), false);
});

test('New in this version: after an update only, three at most, for the day, until closed', t => {
  const me = person(t, {newsIds: ['e', 'd', 'c', 'b']});
  assert.deepEqual(me.hints.news(), ['e', 'd', 'c']);
  assert.deepEqual(me.hints.news(), ['e', 'd', 'c'], 'Focus opened again');
  assert.equal(me.hints.free(), false);
  me.hints.newsDone();
  assert.deepEqual(me.hints.news(), []);
  me.now += DAY;
  assert.deepEqual(me.hints.news(), [], 'what did not fit is not new tomorrow');
  me.newsIds = ['f', 'e', 'd', 'c', 'b'];
  assert.deepEqual(me.start().news(), ['f'], 'the next update tells only its own');
});

test('after an update, whether the card will be on Focus: asked before Focus is opened, it takes nothing', t => {
  const me = person(t, {newsIds: ['b', 'a']});
  assert.deepEqual([me.hints.newsToday(), me.hints.newsToday(), me.hints.free()], [true, true, true], 'the app started on another page');
  me.hints.news();
  assert.equal(me.hints.newsToday(), true, 'the card is there');
  me.hints.newsDone();
  assert.equal(me.hints.newsToday(), false, 'closed');
  me.now += DAY;
  assert.equal(me.start().newsToday(), false, 'an update that lists nothing new');
  me.newsIds = ['c', 'b', 'a'];
  const next = me.start();
  next.take();
  assert.equal(next.newsToday(), false, 'the day is taken: no card today');
  assert.equal(person(t, {newsIds: ['a'], setupDone: false, day: 0}).hints.newsToday(), false, 'a fresh install');
});

test('a fresh install: nothing is new to it, also once setup is done', t => {
  const me = person(t, {newsIds: ['a'], setupDone: false, day: 0});
  assert.deepEqual(me.hints.news(), []);
  me.setupDone = true; me.now += DAY;
  assert.deepEqual([me.hints.news(), me.start().news()], [[], []]);
});

test('the Monday line: the first feature not tried, at most twice with its hint; then the top missing fact, never both', async t => {
  const me = person(t, {jobs: [...STRONG, lacking(4), lacking(5)]}), read = [];
  const held = async () => { read.push(1); return []; };
  assert.deepEqual(await me.hints.weekly(held), {name: 'tailor', env: 'tailor'});
  assert.deepEqual(read, [], 'a feature to name: Your details are not read');
  me.hints.weeklySent('tailor');
  assert.equal(me.hints.free(), true, 'a line in a message does not take the day');
  assert.equal(me.ask('job', GAIN), 'tailor', '[Open] lands where its button is');
  me.hints.answer('tailor', 'not-now'); me.now += 8 * DAY;
  assert.equal(me.ask('job', GAIN), null, 'the line and the hint: shown twice, never again');
  assert.deepEqual(await me.hints.weekly(held), {name: 'fact nationality', env: 'fact:nationality:2'});
  assert.equal(await me.hints.weekly(async () => null), null, 'Your details could not be read');
  me.hints.weeklySent('fact nationality');
  assert.deepEqual(me.sent.map(each => each.props), [{feature: 'tailor', where: 'weekly', answer: 'shown'}, {feature: 'tailor', where: 'app', answer: 'not-now'}, {feature: 'fact', where: 'weekly', answer: 'shown'}]);
});

test('languages postings ask for: the hint and the Monday line name the language; never once Your details holds some', async t => {
  const jobs = [1, 2, 3].map(n => job(n, {fit: 50})), me = person(t, {jobs, languages_asked: Object.fromEntries(jobs.map(one => [one.url, ['de']]))});
  assert.deepEqual(await me.hints.weekly(async () => []), {name: 'fact languages', env: 'fact:languages:3:de'});
  assert.equal(await me.hints.weekly(async () => [{label: 'Languages', value: 'French'}]), null);
  const hint = me.hints.at('jobs', {held: []});
  assert.deepEqual([hint.fact, hint.count, hint.language, hint.url], ['languages', 3, 'de', '']);
});

// Why (owner, 30 Dec 2026, "I approve"): the only backup was on the disk it should outlive.
test('a backup on this computer\'s own disk: said on Focus on one day only, whatever the answer, and not in the Monday report', async t => {
  const settings = {lastBackupAt: '2026-12-01T10:00:00Z', store: 'sqlite'}, unsafe = {settings, placed: () => ({safe: false}), cloud: () => false};
  for (const answer of ['not-now', 'opened', '']) {
    const p = person(t, unsafe);
    assert.equal(p.ask('jobs'), null, 'on Focus only');
    assert.deepEqual(p.hints.at('focus'), {feature: 'backup', local: true, cloud: false});
    assert.equal(p.ask('focus'), 'backup', 'Focus opened again that day');
    if (answer) { p.hints.answer('backup', answer); assert.equal(p.ask('focus'), null); }
    for (const days of [1, 7, 60]) { p.now += days * DAY; assert.equal(p.start().at('focus'), null, `${days} days later`); }
    assert.deepEqual(p.sent.map(({props}) => props.answer), answer ? ['shown', answer] : ['shown']);
  }
  assert.equal(await person(t, unsafe).hints.weekly(async () => []), null);
});

test('no backup line on a moved account: the data is not on this disk (3 Jan 2027)', t => {
  const settings = {lastBackupAt: '2026-12-01T10:00:00Z', store: 'server'};
  assert.equal(person(t, {settings, placed: () => ({safe: false}), cloud: () => false}).ask('focus'), null);
});

test('no backup line: the first day, no backup yet, a safe place, a folder the person chose, or a place that cannot be read', t => {
  const settings = {lastBackupAt: '2026-12-01T10:00:00Z'}, placed = () => ({safe: false}), cloud = () => true, ask = state => person(t, {settings, placed, cloud, ...state}).ask('focus');
  assert.equal(ask({}), 'backup');
  assert.equal(ask({day: 0}), null);
  assert.equal(ask({settings: {}}), null);
  assert.equal(ask({placed: () => ({safe: true})}), null);
  assert.equal(ask({settings: {...settings, backupFolder: '/Users/a/Desktop'}}), null);
  assert.equal(ask({placed: () => { throw new Error('disk'); }}), null);
  assert.equal(ask({newsIds: ['new']}), 'backup', 'what is new is asked first by the window; until then the day is free');
  const p = person(t, {settings, placed, cloud}); p.start().take(); assert.equal(p.start().at('focus'), null, 'a pop-up took the day');
});

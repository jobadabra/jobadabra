// What this install has switched on (lib/settings-snapshot.js): every setting is sent or skipped on purpose, only flags, numbers and fixed words leave, and nothing while Technical reports are off.
// Guard: privacy — without it a new setting holding an address or a name could start leaving the computer, or a switch could be missing from Admin → Growth → Feature adoption unseen.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {EVENTS, PROPS_MAX, USE_SIGNALS, cleanProps} from '../../../lib/analytics.js';
import {FIELDS, READS, SKIP, changesOf, look, snapshotOf} from '../../../lib/settings-snapshot.js';

const DESKTOP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const DAY = 24 * 3600_000;

/** Every top-level setting the app's code reads: `settings.x`, `settings().x`, `settings?.x` in lib/, renderer/ and main.js. */
function settingsRead() {
  const files = [path.join(DESKTOP, 'main.js')];
  const walk = dir => { for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (!['node_modules', 'vendor'].includes(entry.name)) walk(full); } else if (/\.(m?js|cjs)$/.test(entry.name)) files.push(full);
  } };
  walk(path.join(DESKTOP, 'lib')); walk(path.join(DESKTOP, 'renderer'));
  const keys = new Set();
  for (const file of files) for (const match of fs.readFileSync(file, 'utf8').matchAll(/\bsettings(?:\(\))?\??\.([a-zA-Z_]\w*)\b(?!\s*\()/g)) keys.add(match[1]);
  return keys;
}

function install(settings = {}, files = {}, secrets = {}) {
  const written = {...files};
  const storage = {settings: () => settings, secret: name => secrets[name] || '', readText: name => written[name] || '', writeText: (name, text) => { written[name] = text; }};
  return {storage, written};
}

test('every setting the app reads is in the snapshot or on the skip list with its reason, and the skip list has no stale name', () => {
  const read = settingsRead(), skipped = Object.values(SKIP).flat();
  const missing = [...read].filter(key => !READS.includes(key) && !skipped.includes(key));
  assert.deepEqual(missing, [], `new settings: add each to a FIELDS entry's \`from\` in lib/settings-snapshot.js, or to SKIP with why: ${missing.join(', ')}`);
  assert.deepEqual(skipped.filter(key => READS.includes(key)), [], 'a setting is both sent and skipped');
  assert.deepEqual(skipped.filter(key => !read.has(key)), [], 'skip-list names no code reads any more: remove them');
});

test('only flags, small numbers and fixed short words leave, whatever the person typed into their settings', () => {
  const personal = ['anna.muller@example.com', 'Anna Müller', 'https://jobs.example/apply?id=7', 'sk-ant-secret', 'Müller AG', 'call me after 6', 'fictional-recovery-session'];
  const {storage} = install({cloud: {repo: personal[2]}, hostedSearch: {on: true, email: personal[0]}, aiEngine: personal[3], displayLanguage: personal[1], notifyCadence: personal[5],
    notifyEmail: personal[0], telegramChatId: '12345', theme: personal[4], store: personal[2], accountAutomation: personal[1], siteAccounts: {[personal[2]]: {email: personal[0]}},
    linkedin: {name: personal[1]}, mailRows: [{id: 'x', choice: 'on'}], zoom: 1.1, firstRunAt: '2026-12-01T00:00:00Z', openrouterModel: {id: personal[4]}, plan: {status: {plan: personal[1]}},
    updateRecovery: {sessions: [personal[6]]}},
  {'data/added_boards.json': JSON.stringify({[personal[2]]: {state: 'ok'}})});
  const snapshot = snapshotOf({storage, now: Date.parse('2026-12-15T00:00:00Z')});
  const text = JSON.stringify(snapshot);
  for (const value of personal) assert.ok(!text.includes(value), `${value} left in the snapshot`);
  for (const [name, value] of Object.entries(snapshot)) {
    assert.ok(typeof value === 'boolean' || (Number.isInteger(value) && value >= 0 && value <= 999) || (typeof value === 'string' && /^[a-z][a-z0-9-]{0,11}$|^[a-z]{2}-[A-Z]{2}$/.test(value)), `${name}: ${value}`);
  }
  assert.equal(snapshot.always_on, 'github');
  assert.equal(snapshot.ai, 'other');
  assert.deepEqual(cleanProps(snapshot, PROPS_MAX.settings_snapshot), snapshot, 'the analytics gate would drop part of the snapshot');
  assert.ok(Object.keys(FIELDS).length <= PROPS_MAX.settings_snapshot);
});

test('the switches the owner asked about are in the snapshot', () => {
  const {storage} = install({hostedSearch: {on: true}, linkedinJobs: {on: true, login: {state: 'kept'}}, easyApply: {on: true}, telegramChatId: '1', notifyBy: ['email', 'telegram'],
    notifyEmail: 'a@b.example', apply: {mode: 'auto', chosenAt: 'x', autoConfirmedAt: 'y'}, schedule: {search: 6}, aiFree: true}, {}, {TELEGRAM_BOT_TOKEN: 'stand-in'});
  const snapshot = snapshotOf({storage, secrets: {gmail: true, calendar: false}});
  assert.deepEqual({always: snapshot.always_on, li: snapshot.linkedin_jobs, easy: snapshot.easy_apply, messages: snapshot.linkedin_messages, mail: snapshot.notify_email, tg: snapshot.notify_telegram,
    mode: snapshot.apply_mode, confirmed: snapshot.full_auto_confirmed, every: snapshot.search_every_h, ai: snapshot.ai, gmail: snapshot.gmail, calendar: snapshot.calendar},
  {always: 'servers', li: true, easy: true, messages: true, mail: true, tg: true, mode: 'full', confirmed: true, every: 6, ai: 'built-in', gmail: true, calendar: false});
  assert.equal(snapshotOf({storage: install({}).storage}).apply_mode, 'standard');
});

test('with Technical reports off nothing is sent and nothing is marked sent; once on, the day\'s snapshot goes', () => {
  const {storage, written} = install({telegramChatId: '1'}), sent = [];
  let on = false;
  const deps = {storage, track: (name, props) => { sent.push(name); return true; }, enabled: () => on, facts: () => ({gmail: false, calendar: false}), cache: {}};
  assert.equal(look({...deps, now: 1000}), 'off');
  assert.deepEqual(sent, []);
  assert.deepEqual(written, {});
  on = true;
  assert.equal(look({...deps, now: 2000}), 'sent');
  assert.deepEqual(sent, ['settings_snapshot']);
});

test('a send PostHog did not take is tried again at the next look', () => {
  const {storage, written} = install({}), answers = [false, true];
  const deps = {storage, track: () => answers.shift(), facts: () => ({gmail: false, calendar: false}), cache: {}};
  assert.equal(look({...deps, now: 1000}), 'off');
  assert.equal(written['settings-snapshot.json'], undefined);
  assert.equal(look({...deps, now: 2000}), 'sent');
});

test('once a day, and at once on a change: one setting_changed per switch that moved, then the new snapshot', () => {
  const settings = {telegramChatId: '1'}, {storage} = install(settings), sent = [];
  const deps = {storage, track: (name, props) => { sent.push({name, props}); return true; }, facts: () => ({gmail: false, calendar: false}), cache: {}};
  look({...deps, now: 0});
  assert.equal(look({...deps, now: 3600_000}), 'same');
  settings.easyApply = {on: true};
  sent.length = 0;
  assert.equal(look({...deps, now: 2 * 3600_000}), 'sent');
  assert.deepEqual(sent.map(one => one.name), ['setting_changed', 'settings_snapshot']);
  assert.deepEqual(sent[0].props, {setting: 'easy_apply', from: false, to: true});
  assert.equal(look({...deps, now: 3 * 3600_000}), 'same');
  assert.equal(look({...deps, now: 2 * 3600_000 + DAY + 1}), 'sent');
  assert.deepEqual(changesOf({a: 1}, {a: 1, b: true}), [], 'a field an older app did not send is no change');
});

test('the two events are on the analytics list and out of the crash trail', () => {
  for (const name of ['settings_snapshot', 'setting_changed', 'action']) { assert.ok(EVENTS.includes(name)); assert.ok(USE_SIGNALS.includes(name)); }
});

test('setting_changed carries only the snapshot\'s own values: a changed address, URL or chat id sends no text', () => {
  const settings = {notifyEmail: 'anna@example.com', cloud: {repo: 'https://github.com/anna/jobs'}, telegramChatId: '111', aiEngine: 'api'};
  const {storage} = install(settings), sent = [];
  const deps = {storage, track: (name, props) => { sent.push({name, props}); return true; }, facts: () => ({gmail: false, calendar: false}), cache: {}};
  look({...deps, now: 0});
  Object.assign(settings, {notifyEmail: 'bob@example.org', cloud: {repo: 'https://github.com/bob/x'}, telegramChatId: '222', aiEngine: 'my own typed engine', displayLanguage: 'Hans Müller'});
  sent.length = 0;
  look({...deps, now: 1000});
  const changes = sent.filter(one => one.name === 'setting_changed'), text = JSON.stringify(sent);
  for (const value of ['anna', 'bob', 'example', 'github.com', '111', '222', 'typed', 'Hans']) assert.ok(!text.includes(value), `${value} left in an event`);
  assert.deepEqual(changes.map(one => one.props), [{setting: 'ai', from: 'api', to: 'other'}]);
  for (const {props} of sent) assert.deepEqual(cleanProps(props, 80), props);
});

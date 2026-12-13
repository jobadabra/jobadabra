import assert from 'node:assert/strict';
import {test} from 'node:test';
import {crons, withSchedule, DEFAULTS, CHOICES, MAIL_HOURS} from '../../../lib/cadence.js';
import {DEFAULT_SCHEDULE, scheduleLine} from '../../../renderer/schedule-line.js';
import {readFileSync} from 'node:fs';
const NOW = new Date('2026-12-12T12:00:00Z');   // a fixed day: the words do not depend on it
import {due} from '../../../lib/schedule.js';

const TEMPLATE = "on:\n  schedule:\n    - cron: '30 */4 * * *'\n  workflow_dispatch:\n";

test('the chosen times, in the user\'s time zone, become UTC schedules', () => {
  const zurichSummer = 120;  // UTC+2
  assert.deepEqual(crons({schedule: {scout: 'daily'}}, zurichSummer), {
    'daily.yml': '30 1,5,9,13,17,21 * * *',  // every 4 h from 07:30 local
    'scout.yml': null,                       // no timer of its own, whatever an older install saved (owner, 12 Dec 2026)
    'mail.yml': '0 6,16 * * *',              // twice a day by default: 08, 18 local (owner, 12 Dec 2026)
  });
  assert.deepEqual(crons({schedule: {search: 24, scout: 'weekly', mail: 1}}, 0),
    {'daily.yml': '30 7 * * *', 'scout.yml': null, 'mail.yml': '0 8 * * *'});
  assert.deepEqual(crons({schedule: {search: 0, scout: 'off', mail: 0}}, 0), {'daily.yml': null, 'scout.yml': null, 'mail.yml': null});
});

test('a schedule is rewritten or removed; manual runs stay', () => {
  assert.equal(withSchedule(TEMPLATE, '0 8 * * *'), "on:\n  schedule:\n    - cron: '0 8 * * *'\n  workflow_dispatch:\n");
  assert.equal(withSchedule(TEMPLATE, null), 'on:\n  workflow_dispatch:\n');
});

test('the app\'s own timer uses the same search interval', () => {
  const hour = 3600 * 1000, now = Date.parse('2026-09-27T12:00:00Z');
  const lastSearchAt = new Date(now - 3 * hour).toISOString();
  assert.equal(due({setupDone: true, lastSearchAt}, now), false);                       // default 4 h
  assert.equal(due({setupDone: true, lastSearchAt, schedule: {search: 2}}, now), true);
  assert.equal(due({setupDone: true, lastSearchAt, schedule: {search: 0}}, now), false); // only when asked
});

test('a new install has no scout of its own (the central index replaces it)', () => {
  assert.equal(crons({}, 0)['scout.yml'], null);
});

test('Gmail is checked twice a day unless the person chose otherwise, and every screen shows that default', () => {
  assert.equal(DEFAULTS.mail, 2);
  assert.deepEqual(MAIL_HOURS[2], [8, 18]);
  assert.ok(CHOICES.mail.every(n => n === 0 || MAIL_HOURS[n]));
  assert.equal(DEFAULT_SCHEDULE.mail, DEFAULTS.mail);
  assert.match(readFileSync(new URL('../../../renderer/index.html', import.meta.url), 'utf8'), /<option value="2" data-i18n="screenStaticAutomation.mailTwice">/);
});

test('the Actions page words Gmail as checks a day, not hours between them', () => {
  assert.equal(scheduleLine(2, null, NOW, 'mail'), 'runs 2 times a day');
  assert.equal(scheduleLine(1, null, NOW, 'mail'), 'runs daily');
  assert.equal(scheduleLine(4, null, NOW, 'search'), 'runs every 4 h');
});

test('Russian words 6 checks a day with the many form, 2 with the few form', async () => {
  const {setLocale} = await import('../../../i18n/index.js');
  try {
    setLocale('ru');
    assert.equal(scheduleLine(6, null, NOW, 'mail'), 'запускается 6 раз в день');
    assert.equal(scheduleLine(2, null, NOW, 'mail'), 'запускается 2 раза в день');
  } finally { setLocale('en'); }
});

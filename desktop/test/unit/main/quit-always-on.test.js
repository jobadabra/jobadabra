// What the quit pop-up may offer about Always on, and what the site really holds after an answer that never came (lib/quit-always-on.js).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {messages} from '../../../i18n/catalogs/quit-popup.js';
import {answered, asked, check, hoursFor, offerNow, sending, settle} from '../../../lib/quit-always-on.js';
import {PAUSE_AFTER_DAYS} from '../../../shared/app-core/always-on.js';

const KEY = `JPF1.install-1.${'a'.repeat(32)}`;
function store(given = {}) {
  let settings = {...given};
  return {settings: () => settings, saveSettings: patch => { settings = {...settings, ...patch}; return settings; }, secret: name => (name === 'ANTHROPIC_API_KEY' ? KEY : ''), path: name => `/nowhere/${name}`};
}
const site = (status, body = {}) => ({key: KEY, fetcher: async () => ({ok: status < 400, status, text: async () => JSON.stringify(body)})});

test('already on our servers or on the person\'s own GitHub is said as it is; a closed site offers nothing', async () => {
  assert.equal((await offerNow(store({hostedSearch: {on: true}}))).kind, 'on');
  assert.equal((await offerNow(store({cloud: {repo: 'me/jobs'}}))).kind, 'github');
  assert.equal((await offerNow(store(), {isOpen: async () => false})).kind, '');
  assert.equal((await offerNow(store(), {isOpen: async () => true})).days, PAUSE_AFTER_DAYS);
});

// Why (Claude's review of #5305, 23 Dec 2026): Russian has three words for "days"; the catalog held the one for 3, so 14 read "14 дня".
test('the Russian word for "days" fits the number the pop-up says', () => {
  const word = {one: 'день', few: 'дня', many: 'дней'}[new Intl.PluralRules('ru').select(PAUSE_AFTER_DAYS)];
  for (const key of ['offText', 'setupText', 'onText']) assert.ok(messages.ru[key].includes(`{days} ${word},`), `${key}: ${messages.ru[key]}`);
});

test('every day on Free; Pro\'s own interval, as the site keeps it', () => {
  const eight = store({schedule: {search: 8}});
  assert.equal(hoursFor(eight, 'free'), 24);
  assert.equal(hoursFor(eight, 'pro'), 8);
  assert.equal(hoursFor(store({schedule: {search: 1}}), 'pro'), 4);
});

test('the site\'s word: on, off, no account, or nobody can say', async () => {
  const turnOn = async () => ({ok: true});
  assert.deepEqual(await check(store(), {...site(200, {schedule: {state: 'off'}}), turnOn}), {known: true, on: false, profile: false});
  assert.deepEqual(await check(store(), {...site(401), turnOn}), {known: true, on: false, profile: false});
  assert.deepEqual(await check(store(), {...site(503), turnOn}), {known: false, on: false, profile: false});
  assert.deepEqual(await check(store(), {key: KEY, fetcher: () => new Promise(() => {}), turnOn, ms: 10}), {known: false, on: false, profile: false}, 'a site that hangs');
});

test('on at the site and off here: this computer takes it over with the address of the press', async () => {
  const s = store(), given = [];
  asked(s, 'a@example.test');
  sending(s);
  const turnOn = async (_, more) => { given.push(more); s.saveSettings({hostedSearch: {on: true, copiedAt: 'now'}}); return {ok: true}; };
  assert.deepEqual(await check(s, {...site(200, {schedule: {state: 'on'}}), turnOn}), {known: true, on: true, profile: true});
  assert.deepEqual(given, [{email: 'a@example.test'}]);
});

test('a press that never reached the site: Always on there is another computer\'s, so it is not taken over, now or at the next start', async () => {
  const s = store(), turnOn = () => assert.fail('that would write over the other computer\'s copy');
  asked(s, 'a@example.test');
  const on = {...site(200, {schedule: {state: 'on'}}), turnOn};
  assert.deepEqual(await check(s, on), {known: true, on: false, profile: false});
  await settle(s, on);
  assert.equal(s.settings().alwaysOnAsked, null, 'and it is not asked again');
});

test('the next start asks again only after a press without an answer, and keeps asking until somebody can say', async () => {
  const never = () => assert.fail('nothing to ask');
  assert.equal(await settle(store(), {key: KEY, fetcher: never}), null);
  const s = store(); asked(s);
  await settle(s, site(503));
  assert.ok(s.settings().alwaysOnAsked, 'not known yet');
  await settle(s, site(200, {schedule: {state: 'off'}}));
  assert.equal(s.settings().alwaysOnAsked, null);
  const on = store({hostedSearch: {on: true}}); asked(on);
  await settle(on, {key: KEY, fetcher: never});
  assert.equal(on.settings().alwaysOnAsked, null, 'the answer did arrive');
  answered(on);
});

// "Tell me by" (lib/notify-channel.js): the default follows what the person has, an explicit choice drops channels that are not set up, the engine and the Always on repo are told, a
// changed address goes to the site first, and every --send command asks deliveryReady (so e-mail-only users get their messages too).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {call, channelsOf, deliveryReady, notifyEnv, save, sendEmail, state} from '../../../lib/notify-channel.js';
import {dailyArgs, mailArgs} from '../../../lib/pipeline-args.js';

const noNames = (key, value) => (['computer', 'profile'].includes(key) ? undefined : value);   // what the install is called goes along with an address (its own test: install-names.test.js)
const storage = ({settings = {}, secrets = {}} = {}) => {
  const kept = {...settings};
  return {settings: () => kept, saveSettings: patch => Object.assign(kept, patch), secret: name => secrets[name] || ''};
};
const BOT = {secrets: {TELEGRAM_BOT_TOKEN: 't'}, settings: {telegramChatId: '1'}};
const KEY = {JOBADABRA_TRIAL_KEY: 'JPF1.install-0001.tok'};
const site = (answers, asked = []) => async (url, init) => { asked.push({url, method: init?.method, key: init?.headers['x-api-key'], body: init?.body ? JSON.parse(init.body, noNames) : null}); const answer = url.endsWith('/account/language') ? {ok: true, language: JSON.parse(init.body).language} : answers.shift(); if (answer instanceof Error) throw answer; return {json: async () => answer}; };

test('with nothing chosen the channels follow what is set up: the app always, e-mail with an address, Telegram with a bot', () => {
  assert.deepEqual(channelsOf(storage()), ['app']);
  assert.deepEqual(channelsOf(storage({settings: {notifyEmail: 'a@b.co'}})), ['email', 'app']);
  assert.deepEqual(channelsOf(storage(BOT)), ['telegram', 'app']);
  assert.deepEqual(channelsOf(storage({...BOT, settings: {...BOT.settings, notifyEmail: 'a@b.co'}})), ['email', 'telegram', 'app']);
});

test('a choice drops a channel that is not set up, and e-mail only is enough to be asked to send', () => {
  assert.deepEqual(channelsOf(storage({settings: {notifyBy: ['email', 'telegram']}})), []);
  assert.deepEqual(channelsOf(storage({settings: {notifyBy: ['email', 'app'], notifyEmail: 'a@b.co'}})), ['email', 'app']);
  assert.equal(deliveryReady(storage()), false);
  assert.equal(deliveryReady(storage({settings: {notifyBy: ['email'], notifyEmail: 'a@b.co'}})), true);
  assert.equal(deliveryReady(storage({...BOT, settings: {...BOT.settings, notifyBy: ['app']}})), false, 'Telegram connected but not chosen: the app shows it');
});

test('every command that sends follows the choice: e-mail only gets --send without a bot, app only gets none with a bot', () => {
  const emailOnly = storage({settings: {notifyBy: ['email'], notifyEmail: 'a@b.co'}}), appOnly = storage({...BOT, settings: {...BOT.settings, notifyBy: ['app']}});
  assert.ok(dailyArgs(emailOnly).includes('--send') && mailArgs(emailOnly, 3).includes('--send'));
  assert.ok(!dailyArgs(appOnly).includes('--send') && !mailArgs(appOnly, 3).includes('--send'));
});

test('the engine is told the channels and, for e-mail, the install key; Telegram-only runs get no key', () => {
  const chosen = storage({settings: {notifyBy: ['email', 'app'], notifyEmail: 'a@b.co'}, secrets: {JOBADABRA_TRIAL_KEY: KEY.JOBADABRA_TRIAL_KEY}});
  assert.deepEqual(notifyEnv(chosen), {JOBADABRA_NOTIFY: 'email,app', JOBADABRA_NOTIFICATION_LANGUAGE: 'en', ...KEY});
  assert.deepEqual(notifyEnv(storage({secrets: {JOBADABRA_TRIAL_KEY: 'JPF1.x.y'}})), {JOBADABRA_NOTIFY: 'app', JOBADABRA_NOTIFICATION_LANGUAGE: 'en'});
  const free = storage({settings: {notifyEmail: 'a@b.co'}, secrets: {ANTHROPIC_API_KEY: 'JPF1.free.tok'}});
  assert.equal(notifyEnv(free).JOBADABRA_TRIAL_KEY, 'JPF1.free.tok');
});

test('saving a new address asks the site first and keeps nothing when the site says no; a taken address is said in words', async () => {
  const s = storage({secrets: KEY.JOBADABRA_TRIAL_KEY ? {JOBADABRA_TRIAL_KEY: KEY.JOBADABRA_TRIAL_KEY} : {}}), asked = [];
  const refused = await save(s, {by: ['email', 'app'], email: 'Me@Example.com'}, site([{ok: false, error: 'taken'}], asked));
  assert.equal(refused.ok, false);
  assert.match(refused.error, /Another install already uses that address/);
  assert.equal(s.settings().notifyEmail, undefined);
  assert.equal(s.settings().notifyBy, undefined);
  const saved = await save(s, {by: ['email', 'app'], email: 'Me@Example.com', marketing: true}, site([{ok: true}], asked));
  assert.equal(saved.ok, true);
  assert.deepEqual([s.settings().notifyEmail, s.settings().notifyBy, s.settings().notifyMarketing], ['me@example.com', ['email', 'app'], undefined]);   // a stray `marketing` from an old caller goes nowhere
  assert.deepEqual(asked[1], {url: 'https://www.jobadabra.top/api/account/email', method: 'PUT', key: KEY.JOBADABRA_TRIAL_KEY, body: {email: 'me@example.com', language: 'en'}});
});

test('e-mail cannot be chosen without an address, and a switch change alone does not call the site', async () => {
  const s = storage({secrets: {JOBADABRA_TRIAL_KEY: KEY.JOBADABRA_TRIAL_KEY}, settings: {notifyEmail: 'a@b.co'}}), asked = [];
  assert.equal((await save(storage(), {by: ['email'], email: ''}, site([]))).ok, false);
  assert.equal((await save(s, {by: ['app'], email: 'a@b.co'}, site([], asked))).ok, true);
  assert.deepEqual(asked, []);
  assert.deepEqual(s.settings().notifyBy, ['app']);
});

test('the window state shows the site\'s address and confirmation, and the kept address when offline', async () => {
  const s = storage({secrets: {JOBADABRA_TRIAL_KEY: KEY.JOBADABRA_TRIAL_KEY}, settings: {notifyEmail: 'kept@b.co'}});
  const online = await state(s, site([{ok: true, email: 'kept@b.co', confirmed: true, marketing: false}]));
  assert.deepEqual([online.email, online.confirmed, 'marketing' in online, online.reached], ['kept@b.co', true, false, true]);
  const offline = await state(s, site([new Error('offline')]));
  assert.deepEqual([offline.email, offline.reached], ['kept@b.co', false]);
});

test('an e-mail the app sends itself needs e-mail chosen, and never throws', async () => {
  const asked = [], on = storage({secrets: {JOBADABRA_TRIAL_KEY: KEY.JOBADABRA_TRIAL_KEY}, settings: {notifyEmail: 'a@b.co'}});
  assert.equal(await sendEmail(on, {subject: 'Few <new> jobs', text: 'a & b'}, site([{ok: true}], asked)), true);
  assert.equal(asked[0].body.html, '<b>Few &lt;new&gt; jobs</b>\na &amp; b');
  assert.equal(asked[0].body.kind, 'activity', 'the app\'s own notices wait for the digest');
  assert.equal(await sendEmail(on, {subject: 'An application is waiting for you', text: 't', urgent: true}, site([{ok: true}], asked)), true);
  assert.equal(asked.filter(item => item.url.endsWith('/api/notify/email'))[1].body.kind, 'urgent', 'an application waiting for the person goes at once, not in the digest (lib/waiting-message.js)');
  assert.equal(await sendEmail(on, {subject: 's', text: 't'}, site([new Error('offline')])), false);
  assert.equal(await sendEmail(storage(), {subject: 's', text: 't'}, site([])), false);
});

test('the digest cadence (daily or weekly) goes to the site with the address; anything else is ignored', async () => {
  const s = storage({secrets: {JOBADABRA_TRIAL_KEY: KEY.JOBADABRA_TRIAL_KEY}, settings: {notifyEmail: 'a@b.co'}}), asked = [];
  assert.equal((await save(s, {by: ['email'], email: 'a@b.co', cadence: 'weekly'}, site([{ok: true}], asked))).ok, true);
  assert.deepEqual([asked[0].body, s.settings().notifyCadence], [{email: 'a@b.co', cadence: 'weekly', language: 'en'}, 'weekly']);
  await save(s, {by: ['email'], email: 'a@b.co', cadence: 'hourly'}, site([{ok: true}], asked));
  assert.equal(asked.length, 1, 'an unknown cadence is not sent');
  assert.equal((await state(s, site([{ok: true, email: 'a@b.co', cadence: 'weekly'}], []))).cadence, 'weekly');
  assert.equal((await state(storage({settings: {}}), site([{ok: false}], []))).cadence, 'daily');
});

test('waiting email forwards the frame button and leaves its heading to the frame', async () => {
  const s = storage({settings: {notifyEmail: 'a@b.co'}, secrets: {JOBADABRA_TRIAL_KEY: KEY.JOBADABRA_TRIAL_KEY}}), asked = [];
  const buttons = [{text: 'Open in Jobadabra', url: 'https://www.jobadabra.top/open?view=sessions'}];
  assert.equal(await sendEmail(s, {subject: '1 application is waiting for you', text: 'Review <your form>.', urgent: true, buttons}, site([{ok: true}], asked)), true);
  assert.deepEqual(asked[0].body.buttons, buttons);
  assert.equal(asked[0].body.html, 'Review &lt;your form&gt;.');
  assert.equal(asked[0].body.kind, 'urgent');
});

// Why (29 Dec 2026): a founder licence over the free allowance had every local search, kit and score skipped: the run got the site key and never the licence.
test('a licensed person\'s local run carries the licence beside the install key, so the free plan never stops it', () => {
  const licensed = storage({settings: {notifyBy: ['email'], notifyEmail: 'a@b.co', license: {key: 'JPL.fake'}}, secrets: {JOBADABRA_TRIAL_KEY: KEY.JOBADABRA_TRIAL_KEY}});
  assert.equal(notifyEnv(licensed).JOBADABRA_LICENSE_KEY, 'JPL.fake');
  const free = storage({secrets: {ANTHROPIC_API_KEY: 'JPF1.free.tok'}, settings: {license: {key: 'JPL.fake'}}});
  assert.equal(notifyEnv(free).JOBADABRA_LICENSE_KEY, undefined, 'no site key, so nothing asks the site');
});

test('the daily message list names the sign-in of a signed-in computer, and no other call does', async () => {
  const sent = [];
  const fetcher = async (url, init = {}) => { sent.push([new URL(url).pathname, init.headers['x-account-device'] || '', init.redirect || '']); return Response.json({ok: true}); };
  const storage = {settings: () => ({}), secret: name => (name === 'ANTHROPIC_API_KEY' ? 'JPF1.install-0001.tok' : name === 'JOBADABRA_DEVICE_TOKEN' ? 'DT1.dev_demo.secret' : '')};
  await call(storage, 'PUT', '/api/notify/daily', {parts: []}, fetcher);
  await call(storage, 'GET', '/api/notify/daily', null, fetcher);
  await call(storage, 'GET', '/api/mail/choices', null, fetcher);
  assert.deepEqual(sent, [['/api/notify/daily', 'DT1.dev_demo.secret', 'error'], ['/api/notify/daily', '', ''], ['/api/mail/choices', '', '']]);
});

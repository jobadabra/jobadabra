// Always on "on our servers": the card's states and words (renderer/hosted-words.js), one name everywhere, ON by default until Skip (owner, 17 Oct 2026).
import {readScreenSource} from '../../static-screen-source.js';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {NAME, model, turnedOnLine, when} from '../../../renderer/hosted-words.js';

const now = new Date(2026, 9, 17, 9, 0);   // local time
const tomorrow7 = new Date(2026, 9, 18, 7, 0).toISOString();

test('a trial install that did not turn it on shows OFF (grey, the word the GitHub row uses); without an e-mail it sends you to Notifications to add one (#1711: one shared e-mail)', () => {
  const fresh = model({}, null, now);
  assert.deepEqual([fresh.state, fresh.pill, fresh.asksEmail, fresh.button], ['needs-email', ['Off', 'neutral'], true, 'email']);   // the Why is on the line in hosted-words.js
  assert.match(fresh.line, /Add your e-mail in Notifications/);
  assert.equal(fresh.off, false);
  const ready = model({}, null, now, 'n@example.com');   // the Notifications address is the one it uses: no second field
  assert.deepEqual([ready.state, ready.pill, ready.asksEmail, ready.button], ['ready', ['Off', 'neutral'], false, 'on']);
  assert.match(ready.line, /n@example\.com/);
});

test('on with an e-mail: the badge, the address, the next run time and Turn off', () => {
  const on = model({on: true, email: 'a@example.com'}, {state: 'on', next_run_at: tomorrow7, email_channel: 1}, now);
  assert.deepEqual([on.state, on.pill, on.asksEmail, on.button, on.off, on.download], ['on', ['On', 'good'], false, null, true, true]);
  assert.match(on.line, /a@example\.com\. Next search: tomorrow ~7:00\./);
  assert.match(model({on: true, email: 'a@example.com'}, {state: 'on', next_run_at: tomorrow7, email_channel: 0}, now).line, /E-mail is off for this address/);
});

test('off only after Skip or turning it off, and then the button turns it on', () => {
  const off = model({skipped: true, on: false}, null, now, 'n@example.com');
  assert.deepEqual([off.state, off.pill[0], off.button, off.off], ['off', 'Off', 'on', false]);
  assert.match(off.line, /n@example\.com/);
  assert.deepEqual([model({skipped: true, on: false}, null, now).button, model({skipped: true, on: false}, null, now).pill[0]], ['email', 'Off'], 'off and no address: add one first');
  assert.equal(model({skipped: true, on: true, email: 'a@example.com'}, null, now).state, 'on');   // turned on again since
});

test('paused states say why and what to do: resume after 14 idle days, Get Pro when the trial is over', () => {
  const mine = {on: true, email: 'a@example.com'};
  const idle = model(mine, {state: 'paused', pause_reason: 'inactive'}, now), over = model(mine, {state: 'paused', pause_reason: 'trial-over'}, now);
  assert.deepEqual([idle.pill[0], idle.button], ['Paused', 'resume']);
  assert.match(idle.line, /14 days/);
  assert.deepEqual([over.pill[0], over.button], ['Paused', 'pro']);   // the words say Get Pro, so there is a button
  assert.match(over.line, /^Free trial over: Always on paused searches on our servers\. Get Pro to continue\. Pro is a one-time payment, no subscription\.$/);
  assert.match(model(mine, {state: 'paused', pause_reason: 'guard'}, now).line, /this month's limit/);
});

test('when() speaks in the person\'s own day', () => {
  assert.equal(when(new Date(2026, 9, 17, 18, 5).toISOString(), now), 'today ~18:05');
  assert.equal(when(tomorrow7, now), 'tomorrow ~7:00');
  assert.equal(when('nonsense', now), '');
});

test('one name: "Always on", with the two told apart, and nothing user-visible says daily searches, hosted search or on our servers alone', () => {
  const read = file => readScreenSource(new URL(`../../../${file}`, import.meta.url), 'utf8');
  assert.equal(NAME, 'Always on: on our servers');
  const html = read('renderer/index.html');
  assert.match(html, /<h3>Always on: your GitHub<\/h3>/);
  const view = read('renderer/pages/hosted.js') + read('renderer/hosted-words.js');
  assert.match(view, /'Turn on Always on'/); assert.match(view, /'Turn off and delete'/); assert.match(view, /'Delete our copy of your data'/); assert.match(view, /'Download my data'/); assert.match(view, /'Resume Always on'/);
  assert.match(html, /<h3>When your Mac is off<\/h3>/);   // the one card of both ways (owner, 2 Jan 2027)
  assert.doesNotMatch(view.replace(/\/\/.*$/gm, ''), /[Dd]aily searches|[Hh]osted search|GitHub|container|\$\d/);
});

// Owner, 2 Nov 2026: "By the time he activated always on, the email/telegram notifications should be obligatory". Always on e-mails only, and the site holds an unconfirmed address's mail,
// so "On" with an address nobody confirmed promises matches that do not arrive: it says they wait for the link (spec docs/superpowers/specs/2026-11-02-notify-moments-design.md).
test('Always on with an unconfirmed address says the matches wait for the link; confirmed or unknown says what it always said', () => {
  const mine = {on: true, email: 'a@example.com'}, schedule = {state: 'on', next_run_at: tomorrow7, email_channel: 1};
  const waiting = model(mine, schedule, now, '', {reached: true, confirmed: false});
  assert.equal(waiting.state, 'on');
  assert.match(waiting.line, /wait for you to press the link in our e-mail to a@example\.com/);
  assert.match(model(mine, schedule, now, '', {reached: true, confirmed: true}).line, /^Searches every day and e-mails a@example\.com\./, 'confirmed: unchanged');
  assert.match(model(mine, schedule, now).line, /^Searches every day and e-mails a@example\.com\./, 'the website not asked: unchanged');
  assert.match(model(mine, schedule, now, '', {reached: false, confirmed: false}).line, /^Searches every day and e-mails/, 'offline: no claim on a guess');
});

test('the line after turning Always on on tells the truth about the address', () => {
  assert.equal(turnedOnLine('a@example.com', true), 'New matches every morning to a@example.com.');
  assert.match(turnedOnLine('a@example.com', false), /Press the link in our e-mail to a@example\.com to start the matches/);
});

test('the card says how long the search goes on without the app, only where a scheduled search runs', () => {
  const mine = {on: true, email: 'a@example.com', awayDays: 14}, says = /Your search goes on for 14 days without the app\.$/;
  assert.match(model(mine, {state: 'on', freq_hours: 24}, now).line, says);
  assert.match(model(mine, {state: 'on', freq_hours: 24}, now, '', {reached: true, confirmed: false}).line, says);
  for (const schedule of [{state: 'on', freq_hours: 0}, {state: 'paused', pause_reason: 'inactive'}, {state: 'paused', pause_reason: 'guard'}]) assert.doesNotMatch(model(mine, schedule, now).line, /goes on/);
  assert.doesNotMatch(model({...mine, on: false}, null, now).line, /goes on/);
});

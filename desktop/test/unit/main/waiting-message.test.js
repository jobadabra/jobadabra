// The message to the person's chosen channels when an application waits for them (spec docs/superpowers/specs/2026-11-02-waiting-message-design.md): one an hour, a burst is one message, none without a working channel.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createWaitingMessage, HOUR_MS, useBotApi, WINDOW_MS} from '../../../lib/waiting-message.js';

// A fake clock and timers: advance(ms) runs every timer that falls due, in order, with `now` set to its time.
const START = Date.parse('2026-11-02T09:00:00Z');
function world({channels = ['email', 'telegram', 'app'], settings = {}, hold = null} = {}) {
  const clock = {t: START}, timers = [], runs = [], sent = {email: [], telegram: []}, saved = {...settings};
  const storage = {settings: () => saved, saveSettings: patch => Object.assign(saved, patch)};
  const message = createWaitingMessage(storage, {
    now: () => clock.t, setTimer: (fn, ms) => { const timer = {at: clock.t + ms, fn}; timers.push(timer); return timer; },
    channels: () => channels,
    sendEmail: async mail => { if (hold) await hold.promise; sent.email.push(mail); return true; }, sendTelegram: async (html, text, buttons) => { sent.telegram.push({html, text, buttons}); return true; }, log: () => {}});
  const advance = async ms => {
    const end = clock.t + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > end) break;
      timers.shift(); clock.t = next.at; const run = next.fn(); runs.push(run); if (!hold) await run;   // with `hold` a send stays in flight: do not wait for it
    }
    clock.t = end;
  };
  return {message, advance, sent, saved, clock, timers, runs};
}
const job = (id, extra = {}) => ({id, title: `Role ${id}`, company: `Acme ${id}`, reason: 'captcha_runtime', note: 'Solve the check and press Submit yourself.', ...extra});

test('one waiting application: after the short window one message goes to every working channel, with the job and what it needs', async () => {
  const {message, advance, sent} = world();
  message.add(job('a'));
  await advance(WINDOW_MS - 1);
  assert.equal(sent.email.length + sent.telegram.length, 0, 'not before the window ends');
  await advance(2);
  assert.equal(sent.email.length, 1);
  assert.equal(sent.telegram.length, 1);
  assert.equal(sent.email[0].subject, '1 application is waiting for you');
  // Why (owner, 18 Dec 2026, via coordinator 27: "too hard to read this message", "this email the same"): grouped by what to do, company then title (lib/waiting-groups.js).
  assert.match(sent.email[0].text, /Solve the CAPTCHA, then Submit \(1\)\n• Acme a · Role a/);
  assert.match(sent.email[0].html, /<b>Solve the CAPTCHA, then Submit \(1\)<\/b>\n• <b>Acme a<\/b> · Role a/);
  assert.equal(sent.email[0].buttons[0].text, 'Open in Jobadabra');
  assert.match(sent.telegram[0].html, /^⏸ <b>1 application is waiting for you<\/b>/);
  assert.equal(sent.telegram[0].text, `⏸ 1 application is waiting for you\n\n${sent.email[0].text}`, 'one message for both channels; the e-mail\'s card shows the title');
  assert.doesNotMatch(sent.email[0].html, /waiting for you/, 'not said twice in the e-mail');
  assert.equal(sent.telegram[0].buttons[0].text, 'Open in Jobadabra', 'Telegram has the button too');
});

test('a burst (the jobs an earlier run held, handed over at start) is one message listing all of them', async () => {
  const {message, advance, sent} = world();
  for (const id of ['a', 'b', 'c']) message.add(job(id));
  await advance(WINDOW_MS + 1);
  assert.equal(sent.email.length, 1);
  assert.equal(sent.email[0].subject, '3 applications are waiting for you');
  for (const id of ['a', 'b', 'c']) assert.match(sent.email[0].text, new RegExp(`Acme ${id}`));
});

test('at most one message an hour: a second wait 10 minutes later is held, then goes once, together with any other that came', async () => {
  const {message, advance, sent, saved} = world();
  message.add(job('a'));
  await advance(WINDOW_MS + 1);
  assert.equal(sent.email.length, 1, 'positive control: the first one went');
  assert.ok(Date.parse(saved.waitingMessageAt) > 0, 'the cap is kept in settings, so a restart does not reset it');
  await advance(10 * 60000);
  message.add(job('b'));
  await advance(20 * 60000);
  message.add(job('c'));
  await advance(20 * 60000);
  assert.equal(sent.email.length, 1, 'still inside the hour: nothing more');
  await advance(HOUR_MS);
  assert.equal(sent.email.length, 2, 'one message when the hour is over');
  assert.equal(sent.email[1].subject, '2 applications are waiting for you');
});

test('the cap survives a restart: a message sent 30 minutes before the app started is not followed by another inside the hour', async () => {
  const {message, advance, sent, clock} = world({settings: {waitingMessageAt: new Date(START - 30 * 60000).toISOString()}});
  message.add(job('a'));
  await advance(WINDOW_MS + 1);
  assert.equal(sent.email.length, 0);
  await advance(30 * 60000);
  assert.equal(sent.email.length, 1);
  assert.ok(clock.t >= START + 30 * 60000);
});

test('no channel that works (no address, no bot, only the app): nothing is sent and the hour is not used up', async () => {
  const {message, advance, sent, saved} = world({channels: ['app']});
  message.add(job('a'));
  await advance(WINDOW_MS + 1);
  assert.deepEqual([sent.email.length, sent.telegram.length, saved.waitingMessageAt], [0, 0, undefined]);
});

test('an application the person handled meanwhile is left out; none left, no message', async () => {
  const handled = new Set();
  const {message, advance, sent} = world();
  message.add(job('a', {open: () => !handled.has('a')})); message.add(job('b', {open: () => !handled.has('b')}));
  handled.add('a');
  await advance(WINDOW_MS + 1);
  assert.equal(sent.email[0].subject, '1 application is waiting for you');
  assert.doesNotMatch(sent.email[0].text, /Acme a/);
  const second = world();
  second.message.add(job('c', {open: () => false}));
  await second.advance(WINDOW_MS + 1);
  assert.equal(second.sent.email.length, 0);
});

test('only the channels that work are used: e-mail alone, or Telegram alone', async () => {
  const mail = world({channels: ['email', 'app']});
  mail.message.add(job('a'));
  await mail.advance(WINDOW_MS + 1);
  assert.deepEqual([mail.sent.email.length, mail.sent.telegram.length], [1, 0]);
  const bot = world({channels: ['telegram', 'app']});
  bot.message.add(job('a'));
  await bot.advance(WINDOW_MS + 1);
  assert.deepEqual([bot.sent.email.length, bot.sent.telegram.length], [0, 1]);
});

// Why (owner, 22 Dec 2026: "too many repetitive email/telegram notifications in the same day"): six messages of one application each came beside the daily one.
test('a channel that has the daily message gets no message of its own; the other channel still does, and nobody left means nothing is sent', async () => {
  const mail = world({settings: {dailyMessage: {joins: {email: true}}}});
  mail.message.add(job('a'));
  await mail.advance(WINDOW_MS + 1);
  assert.deepEqual([mail.sent.email.length, mail.sent.telegram.length], [0, 1], 'only Telegram, which has no daily message yet');
  const both = world({settings: {dailyMessage: {joins: {email: true, telegram: true}}}});
  for (const id of ['a', 'b', 'c']) { both.message.add(job(id)); await both.advance(2 * HOUR_MS); }
  assert.deepEqual([both.sent.email.length, both.sent.telegram.length], [0, 0]);
  assert.equal(both.saved.waitingMessageAt, undefined, 'nothing sent: the hour is not used up');
});

test('the same application asked twice in a window is listed once', async () => {
  const {message, advance, sent} = world();
  message.add(job('a')); message.add(job('a'));
  await advance(WINDOW_MS + 1);
  assert.equal(sent.email[0].subject, '1 application is waiting for you');
});

test('Telegram goes through the sender the app registered, to the person\'s own bot and chat; without one it is not available and the e-mail still goes', async () => {
  const calls = [], sent = [];
  const storage = {secret: name => (name === 'TELEGRAM_BOT_TOKEN' ? 'tok' : ''), settings: () => ({telegramChatId: '42'}), saveSettings: () => {}};
  const build = by => {
    const timers = [];
    const message = createWaitingMessage(storage, {setTimer: fn => timers.push(fn), channels: () => by, sendEmail: async mail => { sent.push(mail); return true; }, log: () => {}});
    message.add(job('a'));
    return timers[0];
  };
  useBotApi(null);
  await build(['telegram'])();
  assert.deepEqual(calls, [], 'no sender registered: nothing to Telegram');
  useBotApi(async (...args) => { calls.push(args); });
  await build(['telegram', 'email'])();
  assert.equal(calls.length, 1);
  assert.deepEqual([calls[0][0], calls[0][1], calls[0][2].chat_id], ['tok', 'sendMessage', '42']);
  assert.match(calls[0][2].text, /1 application is waiting for you/);
  assert.equal(sent.length, 1, 'e-mail alongside');
});

test('an application handed over while the message is being sent waits for the hour: no second message a minute later (Gitar on #3008)', async () => {
  let release;
  const hold = {promise: new Promise(resolve => { release = resolve; })};
  const {message, advance, sent, runs} = world({hold});
  message.add(job('a'));
  await advance(WINDOW_MS + 1);   // the send is now in flight, waitingMessageAt not yet saved
  message.add(job('b'));
  release();
  await Promise.all(runs);
  assert.equal(sent.email.length, 1, 'positive control: the first message went');
  await advance(5 * 60000);
  assert.equal(sent.email.length, 1, 'the second one is not sent a minute or five after the first');
  await advance(HOUR_MS);
  assert.equal(sent.email.length, 2, 'it goes when the hour is over');
  assert.equal(sent.email[1].subject, '1 application is waiting for you');
});

// 2/2 (docs/superpowers/specs/2026-11-02-notify-moments-design.md): the "waited N hours" pop-up needs a number that is true.
test('waitedFor: how long the oldest application still waiting has waited, counted from when it was handed over, whether or not a message went', async () => {
  const {message, clock, advance} = world({channels: ['app']});   // no working channel: nothing is sent, the wait is still counted
  assert.equal(message.waitedFor(), null, 'nothing waiting: nothing claimed');
  message.add(job(1, {open: () => true}));
  await advance(2 * HOUR_MS);
  message.add(job(2, {open: () => true}));
  const waited = message.waitedFor();   // job 2 was handed over just now: under an hour, not counted
  assert.deepEqual({hours: waited.hours, count: waited.count, title: waited.title, company: waited.company}, {hours: 2, count: 1, title: 'Role 1', company: 'Acme 1'});
  assert.equal(clock.t, START + 2 * HOUR_MS);
});

test('waitedFor: under an hour, a handled application, and one with no way to ask "still waiting?" are not claimed', async () => {
  const {message, advance} = world({channels: ['app']});
  let handled = false;
  message.add(job(1, {open: () => !handled}));
  message.add(job(2));   // no `open`: nothing says it still waits
  await advance(30 * 60 * 1000);
  assert.equal(message.waitedFor(), null, 'under an hour');
  await advance(40 * 60 * 1000);
  assert.equal(message.waitedFor().count, 1, 'job 2 has no open(): not counted');
  handled = true;
  assert.equal(message.waitedFor(), null, 'handled meanwhile');
});

test('waiting email replaces the closing instruction with the shared app button', async () => {
  const {message, advance, sent} = world();
  message.add(job('a'));
  await advance(WINDOW_MS + 1);
  assert.deepEqual(sent.email[0].buttons, [{text: 'Open in Jobadabra', url: 'https://www.jobadabra.top/open?view=sessions'}]);
  assert.doesNotMatch(sent.email[0].text, /Open Jobadabra to finish/);
});

// Why (owner, 18 Dec 2026, via coordinator 27): the grouped message goes to Telegram as HTML with an "Open in Jobadabra" button; a send Telegram refuses (an entity it cannot read)
// goes again as the same message in plain text, so the person still hears it.
test('Telegram gets the HTML with its button; when it refuses the HTML, the plain message goes with the button', async () => {
  const {sendBotHtml, useBotApi} = await import('../../../lib/waiting-message.js');
  const storage = {secret: () => 'bot-token', settings: () => ({telegramChatId: 7})};
  const calls = [];
  const buttons = [{text: 'Open in Jobadabra', url: 'https://www.jobadabra.top/open?view=sessions'}];
  try {
    useBotApi(async (_token, method, body) => { calls.push(body); if (body.parse_mode === 'HTML') throw new Error("Bad Request: can't parse entities"); return {ok: true}; });
    assert.equal(await sendBotHtml(storage, '<b>1 application</b>', '1 application', buttons), true);
    assert.deepEqual(calls.map(call => [call.parse_mode || 'plain', call.text, call.reply_markup.inline_keyboard[0][0].text]), [['HTML', '<b>1 application</b>', 'Open in Jobadabra'], ['plain', '1 application', 'Open in Jobadabra']]);
  } finally { useBotApi(null); }
});

// The one daily message (lib/daily-message.js; owner, 13 Dec 2026: "One a day, joined"): handed to the site for e-mail, sent by the app for Telegram, and the older messages quiet only once their channel joined.
// Fictional people, fake site and bot: nothing here reaches a person.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createAppliedMessage, WINDOW_MS} from '../../../lib/applied-message.js';
import {bookOf, botDue, botMessage, cameBack, createDailyMessage, dailyEnv, joins, noteFew, noteSent} from '../../../lib/daily-message.js';
import {gatherParts, matchesSince, startDailyMessage} from '../../../lib/daily-wire.js';

const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();   // December 2026, the person's own clock; the 14th is a Monday
const FORMS = {id: 'forms', row: 'app-ready', n: 1, short: '1 form to send', title: 'Form filled, ready to send', lines: ['Nurse · <Demo>'], button: {text: 'Review the form', url: 'https://www.jobadabra.top/open?view=sessions'}, keys: ['s:1']};
const REPLY = {id: 'reply', row: '', n: 1, short: '1 reply', title: 'Person waits for your answer', lines: [{text: 'Anna', press: {page: 'a'.repeat(32), who: 'Anna', kinds: ['done', 'drop']}}], button: {text: 'Open Focus', url: 'https://www.jobadabra.top/open?view=jobs'}, keys: ['r:1']};
const SENT = {id: 'sent', row: 'app-applied', n: 0, short: '', title: 'Done for you: 1 application sent.', lines: [], button: null, keys: ['a:1'], quiet: true, once: true};

function world({by = ['email', 'telegram', 'app'], parts = [FORMS, REPLY, SENT], start = at(14, 8), off = []} = {}) {
  const w = {now: start, settings: {}, by, parts, calls: [], bots: [], asked: [], answer: {ok: true, sentAt: ''}, botWorks: true};
  w.storage = {settings: () => w.settings, saveSettings: patch => { w.settings = {...w.settings, ...JSON.parse(JSON.stringify(patch))}; }, secret: () => ''};
  w.daily = createDailyMessage(w.storage, {channels: () => w.by, now: () => w.now, log: () => {}, allowed: row => !off.includes(row), gather: async given => { w.asked.push(given); return w.parts; },
    site: async (method, body) => { w.calls.push({method, body}); return w.answer; }, bot: async (text, extra) => { w.bots.push({text, ...extra}); return w.botWorks; }});
  w.tick = (day, hour, minute) => { w.now = at(day, hour, minute); return w.daily.tick(); };
  return w;
}

test('e-mail: the list goes to the site, again only when it changed, and always made anew shortly before 10:00', async () => {
  const w = world({by: ['email', 'app']});
  await w.tick(14, 8);
  assert.deepEqual(w.calls.map(call => call.method), ['PUT']);
  assert.deepEqual(w.calls[0].body.parts.map(part => part.id), ['forms', 'reply', 'sent']);
  assert.ok(w.calls[0].body.tz && w.calls[0].body.cameAt);
  assert.equal(joins(w.storage, 'email'), true);
  cameBack(w.storage, at(14, 8));
  await w.tick(14, 8, 30);
  assert.equal(w.asked.length, 1, 'the store is not read again within the hour');
  w.parts = [REPLY];
  await w.tick(14, 9, 2);
  await w.tick(14, 9, 46);
  assert.equal(w.asked.length, 3, '09:45 asks anew though the last look was 44 minutes ago');
  await w.tick(14, 11);
  assert.equal(w.calls.length, 2, 'the same list is not sent twice');
  assert.equal(w.bots.length, 0);
});

test('the older messages stop only once their channel joined: a site that refuses changes nothing', async () => {
  const w = world({by: ['email', 'app']}), mails = [], timers = [];
  const applied = createAppliedMessage(w.storage, {now: () => w.now, setTimer: fn => { timers.push(fn); }, channels: () => w.by, sendEmail: async mail => { mails.push(mail); return true; }, log: () => {}});
  const fire = async () => { while (timers.length) await timers.shift()(); };
  w.answer = {ok: false, error: 'unreachable'};
  await w.tick(14, 8);
  assert.equal(joins(w.storage, 'email'), false);
  assert.deepEqual(dailyEnv(w.storage), {});
  applied.add({id: 'one', title: 'Nurse', company: 'Demo'}); await fire();
  assert.equal(mails.length, 1, `the mail of its own still goes after ${WINDOW_MS} ms`);
  w.answer = {ok: true, sentAt: ''};
  await w.tick(14, 9, 1);
  assert.deepEqual(dailyEnv(w.storage), {JOBADABRA_DAILY: 'email'});
  applied.add({id: 'two', title: 'Nurse', company: 'Demo'}); await fire();
  assert.equal(mails.length, 1);
  assert.deepEqual(bookOf(w.storage).sent.map(each => each.id), ['one', 'two']);
});

test('e-mail off: the site is asked to forget the list, and asked again until it did', async () => {
  const w = world({by: ['email', 'app']});
  await w.tick(14, 8);
  w.by = ['app']; w.answer = {ok: false};
  await w.daily.leave();
  assert.equal(w.calls.at(-1).method, 'DELETE');
  assert.equal(joins(w.storage, 'email'), true);
  w.answer = {ok: true};
  await w.tick(14, 8, 5);
  assert.equal(joins(w.storage, 'email'), false);
  const count = w.calls.length;
  await w.tick(14, 12);
  assert.equal(w.calls.length, count);
});

test('Telegram only: one message at 10:00 from the app, and the list never goes to our site', async () => {
  const w = world({by: ['telegram', 'app']});
  await w.tick(14, 9, 55);
  assert.equal(w.bots.length, 0);
  await w.tick(14, 10, 1); await w.tick(14, 10, 6); await w.tick(14, 18);
  assert.equal(w.bots.length, 1);
  assert.equal(w.calls.length, 0);
  const [{text, parse_mode, reply_markup}] = w.bots;
  assert.equal(parse_mode, 'HTML');
  assert.match(text, /^📋 <b>Your day<\/b>\n1 reply · 1 form to send\n\n/);   // the person waiting first (owner, 15 Dec 2026)
  assert.ok(text.includes('Nurse · &lt;Demo&gt;'));
  assert.deepEqual(reply_markup.inline_keyboard, [[REPLY.button]], 'one button, the first thing to do; a reply without its own page opens Focus');
  assert.ok(text.includes('• <b>Anna</b>'), text);
  await w.tick(15, 10, 1);
  assert.equal(w.bots.length, 2, 'the same form and reply still wait: said again, once a day (owner, 22 Dec 2026: "at least once per day")');
  assert.ok(!w.bots[1].text.includes('Done for you'), 'what was sent once is not said twice');
  w.parts = [{...FORMS, keys: ['s:3']}, SENT];
  await w.tick(16, 10, 1);
  assert.ok(!w.bots[2].text.includes('Done for you'), 'nor two messages later');
  w.parts = [SENT];
  await w.tick(17, 10, 1);
  assert.equal(w.bots.length, 3, 'nothing waits and nothing is new: nothing sent');
});

test('a message Telegram did not take is tried again; a computer that was off says it at its next start that day, not at night', async () => {
  const w = world({by: ['telegram']});
  w.botWorks = false;
  await w.tick(14, 22);
  assert.equal(w.bots.length, 0);
  await w.tick(15, 14);
  assert.equal(bookOf(w.storage).botAt, '');
  assert.equal(joins(w.storage, 'telegram'), false, 'nothing was delivered yet: the older messages still go');
  w.botWorks = true;
  await w.tick(15, 14, 5);
  assert.equal(w.bots.length, 2);
  assert.ok(bookOf(w.storage).botAt);
  assert.equal(joins(w.storage, 'telegram'), true);
});

test('less often the longer the person stays away, as the site does it; weekly means Mondays', () => {
  const due = (day, extra) => botDue({now: at(day, 10, 5), ...extra}), iso = (day, hour = 10) => new Date(at(day, hour)).toISOString();
  assert.equal(due(15, {cameAt: iso(14), botAt: iso(14)}), true);
  assert.equal(due(15, {cameAt: iso(11), botAt: iso(14)}), false);
  assert.equal(due(16, {cameAt: iso(12), botAt: iso(14)}), true);
  assert.equal(due(20, {cameAt: iso(7), botAt: iso(14)}), false);
  assert.equal(due(21, {cameAt: iso(7), botAt: iso(14)}), true);
  assert.equal(due(15, {cameAt: iso(15, 9), botAt: '', cadence: 'weekly'}), false);
  assert.equal(due(21, {cameAt: iso(20), botAt: iso(14), cadence: 'weekly'}), true);
});

test('a switch turned off leaves its line out; only news since the last message is asked for', async () => {
  const w = world({by: ['telegram'], off: ['app-ready']});
  noteSent(w.storage, 'x', at(14, 7)); noteSent(w.storage, 'x', at(14, 8)); noteFew(w.storage, {runId: 'r', counts: [1]}, at(14, 7));
  await w.tick(14, 10, 1);
  assert.ok(!w.bots[0].text.includes('form'));
  assert.deepEqual([w.asked[0].sent, w.asked[0].few.run], [['x'], 'r']);
  noteSent(w.storage, 'y', at(14, 12));
  await w.tick(15, 10, 1);
  assert.deepEqual([w.asked[1].sent, w.asked[1].few], [['y'], null]);
});

test('the parts come from the job list, the forms held and Focus; a list that cannot be read says nothing', async () => {
  const job = (n, extra) => ({url: `https://jobs.example.test/${n}`, title: `Role ${n}`, company: 'Demo', status: 'unreviewed', first_seen_at: '2026-12-14T08:00:00+00:00', ...extra});
  const rows = [job(1), job(2, {status: 'dismissed'}), job(3, {first_seen_at: '2026-12-10T08:00:00+00:00'}), job(4, {first_seen_at: '2026-12-13'})], since = Date.parse('2026-12-13T09:00:00Z');
  assert.deepEqual(matchesSince(rows, since).map(each => each.title), ['Role 1', 'Role 4']);
  const storage = world().storage, deps = {jobs: async () => ({jobs: rows}), sessions: {list: () => []}, tracking: () => true, focus: async () => ({ok: true, focus: {items: [{kind: 'reply', page_id: 'x', company: 'Demo'}], mail: [{event_id: 'n', page_id: 'p', kind: 'Rejected', at: '2026-12-13T10:00:00+00:00'}, {event_id: 'o', page_id: 'q', kind: 'Rejected', at: '2026-12-12T10:00:00+00:00'}]}})};
  assert.deepEqual((await gatherParts(storage, {since, sent: [], few: null}, deps)).map(part => [part.id, part.n]), [['reply', 1], ['matches', 2], ['updates', 1]], 'an e-mail told last time is not told again');
  // Bug D12: the forms given up since this channel's last message, of jobs the person can still apply to; the run's report may have named them already (`said`).
  const gaveUp = (n, extra) => ({url: job(n).url, at: since + 1, times: 3, ...extra});
  storage.saveSettings({scheduledApply: {unread: [gaveUp(1, {said: true}), gaveUp(2), gaveUp(3, {at: since - 1}), gaveUp(4, {times: 2}), gaveUp(5), gaveUp(6, {gone: true}), gaveUp(7)]}});
  const more = {...deps, jobs: async () => ({jobs: [...rows, job(6), job(7)]}), sessions: {list: () => [{id: 's', url: job(7).url}]}};
  assert.deepEqual((await gatherParts(storage, {since, sent: [], few: null}, more)).find(part => part.id === 'unread')?.lines, ['Role 1 · Demo'], 'not the dismissed, the told, the still tried, the closed or the one being applied to');
  await assert.rejects(gatherParts(storage, {since, sent: [], few: null}, {...deps, focus: async () => ({ok: false})}));
});

test('never from the demo, a twin, a test or CI', () => {
  assert.equal(startDailyMessage(world().storage, {real: false, after: () => assert.fail('no timer'), every: () => assert.fail('no timer')}), null);
});

test('Telegram reads in seconds: a title and the counts, one line an item, matches as company · title · score, "+ N more" as a link, one button', () => {
  // Owner, 16 Dec 2026, of 4 numbered items, 5 matches and 15 buttons: "this telegram message is too crowded"; 19 Dec 2026 (via coordinator 27), the one look of every message: "Yes, build it".
  const E = 'e'.repeat(32), F = 'f'.repeat(32), url = 'https://www.jobadabra.top/open?view=jobs', see = {text: 'See it', url: `${url}&item=${E}`};
  const asked = n => ({text: `Studio ${n}`, chip: 'Interview scheduled', sub: 'Jobadabra confirms application sent; not in tracked list.', see: {...see, text: 'Answer'}, press: {page: E, who: 'S', kinds: ['not', 'hide']}});
  const match = n => ({text: `Member of Technical Staff, GPU Infrastructure and Scheduling ${n}`, sub: n === 2 ? 'fa-x-prod1.ocs.CX_1' : 'maple', fit: 80 - n, url: see.url});
  const parts = [
    {id: 'which', n: 8, short: '8 questions', title: 'Which job is this for?', lines: [asked(1), asked(2), asked(3), asked(4)], button: {text: 'Answer the 8 questions', url}, keys: []},
    {id: 'questions', n: 5, short: '5 form questions', title: 'Questions that hold back 2 jobs', lines: ['What was your bachelor\'s university degree result, or expect', 'Data consent'], button: {text: 'Answer the 5 questions', url}, keys: []},
    {id: 'reply', n: 1, short: '1 reply waiting', title: 'Person waits', lines: [{text: 'Birch <Bank> · Platform Engineer', chip: 'Reply received', sub: 'Waiting since Tuesday · Asked about a call', see, press: {page: F, who: 'Birch <Bank>', kinds: ['done', 'not', 'drop']}}], button: {text: 'Open Focus', url}, keys: []},
    {id: 'matches', n: 141, short: '141 new matches', title: 'New matches', lines: [1, 2, 3, 4, 5].map(match), button: {text: 'See the 141 new matches', url}, more: {text: 'See all 141', url}, keys: []},
    {id: 'updates', n: 1, short: '', title: 'Job emails', lines: [{text: 'Oak', chip: 'Rejected', sub: 'Oak regrets to inform you', see, press: {page: E, who: 'O', kinds: ['not', 'hide']}}], button: {text: 'Open Focus', url}, keys: []}];
  const {text, reply_markup: {inline_keyboard: rows}} = botMessage(parts);
  const link = (to, words) => `<a href="${to.replace(/&/g, '&amp;')}">${words}</a>`;
  assert.equal(text.split('\n\n')[0], '📋 <b>Your day</b>\n1 reply waiting · 8 questions · 5 form questions');
  assert.ok(text.includes(`<b>To do today</b>\n• <b>${link(see.url, 'Birch &lt;Bank&gt;')}</b> · Platform Engineer · Reply received\n• ${link(url, '8 e-mails to match to a job')}\n• ${link(url, '5 form questions')}\n\n`), text);   // a count is the way to its page (one button)
  assert.ok(text.includes(`<b>New matches (141)</b>\n• <b>Maple</b> · ${link(see.url, 'Member of Technical Staff')} · 79\n• ${link(see.url, 'Member of Technical Staff')} · 78\n`), 'company first and capitalised; a system id is no company; the title cut at its comma');
  assert.ok(text.includes(`${link(url, '+ 138 more')}\n\n`) && !text.includes('See all'), text);
  assert.ok(text.includes(`<b>Job emails (1)</b>\n• <b>${link(see.url, 'Oak')}</b> · Rejected`), text);
  for (const said of ['Studio', 'tracked list', 'Asked about a call', 'regrets', 'Waiting since', 'degree result', 'GPU', '…']) assert.ok(!text.includes(said), said);
  assert.deepEqual(rows, [[{text: 'Reply to Birch <Bank>', url: see.url}]], 'one button: the first thing to do; one person waiting, it opens that reply');
});

test('more people waiting: three lines, "+ 2 more" and one "See the N replies" button; a long name never breaks a button; a message of only a quiet line has no keyboard row', () => {
  const person = n => ({text: `P${n}`, see: {text: 'See it', url: `https://x.test/${n}`}, press: {page: String(n).repeat(32), who: `P${n}`, kinds: ['done', 'drop']}});
  const {text, reply_markup: {inline_keyboard: rows}} = botMessage([{...REPLY, n: 5, lines: [1, 2, 3, 4, 5].map(person), more: {text: 'See all 5', url: 'https://www.jobadabra.top/open?view=jobs'}}]);
  assert.ok(text.includes('• <b><a href="https://x.test/3">P3</a></b>') && !text.includes('P4') && text.includes('>+ 2 more</a>'), text);
  assert.deepEqual(rows, [[{text: 'See the 5 replies', url: 'https://www.jobadabra.top/open?view=jobs'}]]);
  assert.ok(botMessage([{...REPLY, lines: [{text: 'N'.repeat(200), see: {text: 'See it', url: 'https://x.test'}, press: {page: 'b'.repeat(32), who: 'N'.repeat(60), kinds: ['done', 'ask']}}]}]).reply_markup.inline_keyboard.flat().every(button => button.text.length <= 40));
  assert.deepEqual(botMessage([SENT]), {text: `📋 <b>Your day</b>\n\n${SENT.title}`, reply_markup: {inline_keyboard: []}});
});


test('a part of plain lines under its own heading says its title once ("Few new jobs")', () => {
  const few = {id: 'few', n: 0, short: '', title: 'Few new jobs', lines: ['The last check found 2 new jobs.'], button: {text: 'Open Jobadabra', url: 'https://www.jobadabra.top/open?view=jobs'}, keys: ['f:1']};
  const {text, reply_markup} = botMessage([few]);
  assert.equal(text, '📋 <b>Your day</b>\n\n<b><a href="https://www.jobadabra.top/open?view=jobs">Few new jobs</a></b>\nThe last check found 2 new jobs.');   // its heading opens it
  assert.deepEqual(reply_markup.inline_keyboard, [[few.button]]);
});

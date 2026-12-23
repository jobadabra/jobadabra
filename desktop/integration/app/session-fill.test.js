// "Needs your attention" from the extension's fill, the app's half, layer 3 (the real extension server and the app's wiring, a fake browser; integration/app/session-kit.js): moved from the applyflows
// e2e step of that name (R3, 1 Nov 2026). The fill's report carries a left menu with the kit's proposal and the form's choices; the app keeps them for the session page; the person's Use on that row
// reaches the form as ONE command in the next reply, and finishes only when the form supplies its readback. The page's half is the recorded cases notice-period-proposed-not-typed-1 and
// notice-period-set-by-app-command-1; the row itself is screen-apply-needs.test.js.
// Job: serve stored answers
import assert from 'node:assert/strict';
import {after, before, test} from 'node:test';
import {startSessionKit} from './session-kit.js';

const JOB = {url: 'https://boards.greenhouse.io/e2e-propose/4001012', title: 'Cloud Engineer, Notice Period', company: 'E2E Notice Systems'};
const CHOICES = ['Immediately', '1 month', '2 months'];
let kit;
before(async () => { kit = await startSessionKit(); });
after(async () => { await kit?.close(); });

const report = (extra = {}) => ({url: `${JOB.url}#jobpilotto-fill=fill-one`, title: 'Cloud Engineer', tab: 31, session: 'fill-one', total: 5, left: 1, role: 'form', missing: ['Notice period'], pending: ['Notice period'],
  proposals: [{label: 'Notice period', value: '3 months', key: '', options: CHOICES}], ...extra});

test('the left menu reaches the session with its proposal and the form\'s choices, and Use comes back to the form as one fill command', async () => {
  await kit.applyOne(JOB.url, JOB, 'fill-one');
  const chrome = kit.extension();
  const first = await chrome.reviewReport(report());
  assert.equal(first.matched, 'fill-one', 'the report was not placed on the session');
  const state = kit.review.allStates().find(item => item.id === 'fill-one');
  assert.deepEqual(state.proposals.map(item => [item.label, item.value, item.options]), [['Notice period', '3 months', CHOICES]], 'the session lost the proposal or the form\'s choices');
  assert.deepEqual(first.commands, [], 'a command before anyone pressed Use');
  const fill = kit.handlers.get('sessionFillField')({}, 'fill-one', 'Notice period', ' 2 months ');
  const next = await chrome.reviewReport(report());
  assert.equal(next.commands.length, 1, 'the form gets just the one requested edit');
  const {label, value, request} = next.commands[0].fill;
  assert.deepEqual({label, value}, {label: 'Notice period', value: '2 months'});
  assert.ok(request, 'the form can identify the edit in its reply');
  assert.deepEqual((await chrome.reviewReport(report())).commands, [], 'the command is delivered once');
  await chrome.reviewReport(report({left: 0, missing: [], pending: [], proposals: [], filled: ['Notice period'], fillResults: [{request, ok: true}]}));
  assert.equal((await fill).ok, true);
});

test('Use with nothing written, or for a session that is gone, fills nothing', async () => {
  assert.deepEqual(await kit.handlers.get('sessionFillField')({}, 'fill-one', 'Notice period', '  '), {ok: false, error: 'Write an answer first.'});
  assert.equal((await kit.handlers.get('sessionFillField')({}, 'no-such-session', 'Notice period', '2 months')).ok, false);
});

// One owner per application, 4/4: the press Chrome reports reaches the session its drawer reads, and the page's refusal or the person's "No" ends the question while the form stays theirs.
test('a Send pressed in Chrome is kept on its session until the page refuses it or the person answers', async () => {
  const at = Date.now() - 90_000, sentAt = () => kit.terminals.get('fill-one').sentAt, press = (type, when) => kit.call('/extension/event', {type, press: when, url: JOB.url, job: JOB.url, session: 'fill-one', boot: 'chrome-boot'});
  const until = async value => { for (let i = 0; i < 100 && sentAt() !== value; i++) await new Promise(resolve => setTimeout(resolve, 20)); assert.equal(sentAt(), value); };
  assert.equal(sentAt(), 0);
  await press('submit-pressed', at);
  await until(at);
  await press('submit-refused', at + 200);
  await until(0);
  await press('submit-pressed', at + 5000);
  await until(at + 5000);
  assert.deepEqual(await kit.handlers.get('sessionFinish')({}, 'fill-one', 'notSent'), {ok: true, submitted: false, kept: true});
  assert.equal(sentAt(), 0);
  assert.equal(kit.terminals.get('fill-one').outcome, '', 'the application is not ended: the person may send it again');
});

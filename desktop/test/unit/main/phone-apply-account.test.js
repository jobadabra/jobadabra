// A moved account's iPhone Apply on this computer (lib/phone-apply-account.js): taken once at our site, answered, and never started on a guess. Every name is made up.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {phoneApplyAccount} from '../../../lib/phone-apply-account.js';

const AT = '2027-01-02T10:00:00.000Z', JOB = {code: 'c1', url: 'https://jobs.example/1'};
/** The site's side, as shared/store/phone-apply.js keeps it: the first computer to claim wins, and it again. */
function site() {
  const press = {job: 'c1', at: AT, by: '', answers: []};
  const called = (who, down = () => false) => async (_, path, {method = 'POST', body} = {}) => {
    if (down(method, body)) return {ok: false, status: 0};
    if (method === 'GET') return {ok: true, asks: press.answers.at(-1) === 'done' ? [] : [{job: press.job, at: press.at}]};
    if ('claim' in body) { press.by ||= who; return {ok: true, mine: press.by === who}; }
    if ('answer' in body) press.answers.push(body.result);
    return {ok: true};
  };
  return {press, called};
}
function computer(call, {result = 'done', refreshed = true, list = [JOB], fresh = list, claims = true} = {}) {
  const started = [], seen = [];
  const apply = async (job, at, claim) => { seen.push(job); if (claims && await claim() !== true) return 'elsewhere'; started.push(job?.code); return result; };
  const look = phoneApplyAccount({}, {call, apply, moved: () => true, ready: () => true, store: async () => refreshed, cached: () => list, fresh: async () => fresh, now: () => 0, log: () => {}});
  return {look, started, seen};
}

test('two computers: one takes the press and starts it, the other starts nothing', async () => {
  const s = site(), a = computer(s.called('a'), {result: 'later'}), b = computer(s.called('b'));
  await a.look();
  await b.look();
  assert.deepEqual([a.started, b.started, s.press.answers], [['c1'], [], ['later']]);
});
test('a press done is answered once and not seen again', async () => {
  const s = site(), a = computer(s.called('a'));
  await a.look();
  await a.look();
  assert.deepEqual([a.started, s.press.answers], [['c1'], ['done']]);
});
test('no answer from our site, or the account not just read: nothing is started', async () => {
  for (const [down, more] of [[(_, body) => !!body && 'claim' in body, {}], [method => method === 'GET', {}], [() => false, {refreshed: false}], [() => false, {list: null, fresh: null}]]) {
    const s = site(), a = computer(s.called('a', down), more);
    await a.look();
    assert.deepEqual([a.started, s.press.answers], [[], []]);
  }
});
test('a job the kept list lacks is read again before it is called closed', async () => {
  const s = site(), a = computer(s.called('a'), {list: [], fresh: [JOB]});
  await a.look();
  assert.deepEqual(a.seen, [JOB]);
});
test('refused before it was taken: the reason is told; waiting for a free slot says nothing', async () => {
  const refused = site(), a = computer(refused.called('a'), {result: 'sent', claims: false});
  await a.look();
  assert.deepEqual(refused.press.answers, ['sent']);
  const waiting = site(), b = computer(waiting.called('b'), {result: 'later', claims: false});
  await b.look();
  assert.deepEqual(waiting.press.answers, []);
});

// Settings → "On our servers" (renderer/pages/store-kept.js): when it shows, and that "Deleted" is said only once the site confirmed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {WORDS, rowOf, stop} = await import('../../../renderer/pages/store-kept.js');
const AT = '2020-12-28T12:00:00Z';

test('one line with its date; nothing without a yes or while the store is off; an unconfirmed deletion keeps its line and says so', () => {
  assert.deepEqual([rowOf(null), rowOf({at: '', owed: false})], [null, null]);
  assert.deepEqual(rowOf({at: AT, owed: false}), {line: `${WORDS.what} You agreed on 28 Dec 2020.`, button: 'Stop and delete'});
  assert.deepEqual(rowOf({at: '', owed: true}), {line: WORDS.waiting, button: 'Try again'});
});

test('asks first, says what stays, and says "Deleted" only after the site did', async () => {
  const run = async (said, answer, again) => {
    const asked = [], told = []; let calls = 0;
    const out = await stop({again, pilot: {storeConsentWithdraw: async () => { calls++; return answer(); }}, ask: async words => { asked.push(words); return said; }, told: (result, words) => told.push([result, words.done])});
    return {out, asked, told, calls};
  };
  for (const said of [false, null]) { const no = await run(said, () => assert.fail('nothing is sent')); assert.deepEqual([no.out, no.calls, no.told], ['none', 0, []]); }
  const yes = await run(true, () => ({ok: true}));
  assert.deepEqual([yes.out, yes.calls, yes.told], ['deleted', 1, [[{ok: true}, 'Deleted from our servers']]]);
  assert.match(yes.asked[0].text.join(' '), /Everything on this computer stays\./);
  for (const answer of [() => ({ok: false}), () => { throw new Error('gone'); }]) {
    const late = await run(true, answer);
    assert.deepEqual([late.out, late.told[0][0]], ['later', {ok: false, error: WORDS.later}]);
  }
  assert.equal((await run(null, () => ({ok: true}), true)).asked.length, 0, 'a second try is not asked again');
});

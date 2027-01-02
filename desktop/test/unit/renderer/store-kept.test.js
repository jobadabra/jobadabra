// Settings → "On our servers" (renderer/pages/store-kept.js): when it shows, and that "Deleted" is said only once the site confirmed.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {install} from '../../tiny-dom.js';

install();
const {WORDS, dataThere, init, refresh, keepCopy, mayGo, follow, rowOf, stateLines, stop} = await import('../../../renderer/pages/store-kept.js');
const AT = '2020-12-28T12:00:00Z';

test('one line with its date; nothing without a yes or while the store is off; an unconfirmed deletion keeps its line and says so', () => {
  assert.deepEqual([rowOf(null), rowOf({at: '', owed: false})], [null, null]);
  assert.deepEqual(rowOf({at: AT, owed: false}), {line: `${WORDS.what} You agreed on 28 Dec 2020.`, button: 'Stop and delete'});
  assert.deepEqual(rowOf({at: '', owed: true}), {line: WORDS.waiting, button: 'Try again'});
});

test('without a yes the card offers the question again, only while our servers take one', () => {
  assert.deepEqual(rowOf({at: '', owed: false}, true), {line: WORDS.offer, button: 'Keep a copy'});
  assert.doesNotMatch(WORDS.offer, /back|lost/, 'no promise of getting the data back while our site does not give it back');
  assert.equal(rowOf({at: '', owed: false}, true, true).line, WORDS.offerBack);
  assert.equal(rowOf(null, true), null, 'switched off');
  assert.equal(rowOf({at: AT, owed: false}, true).button, 'Stop and delete');
  assert.equal(rowOf({at: '', owed: true}, true).button, 'Try again', 'a deletion still owed comes first');
});

test('says when what was copied, and never that the profile or CV is safe while they are not sent', () => {
  const now = new Date(2026, 11, 31, 18, 0).getTime(), copiedAt = new Date(2026, 11, 31, 17, 5).toISOString(), held = {at: AT, owed: false};
  assert.deepEqual(stateLines(held, {copiedAt}, now), [WORDS.copied('today at 17:05')]);
  assert.deepEqual(stateLines(held, {copiedAt: new Date(2026, 11, 28, 9, 7).toISOString(), stopped: 'not trusted'}, now), [WORDS.stopped['not trusted'], WORDS.copied('on 28 Dec at 09:07')]);
  assert.deepEqual(stateLines(held, {copiedAt, stopped: 'taken'}, now), stateLines(held, {copiedAt, stopped: 'not trusted'}, now));
  assert.deepEqual(stateLines(held, {copiedAt, stopped: 'restarted'}, now), stateLines(held, {copiedAt, stopped: 'taken'}, now));   // another computer deleted the copy and started it again: it holds it now
  assert.deepEqual(stateLines(held, {copiedAt, stopped: 'many gone'}, now), [WORDS.copied('today at 17:05'), WORDS.heldBack], 'the copy is up to date, only deletions wait');
  assert.match(WORDS.copied('today'), /profile, CV, letters and answers are not copied yet/);
  assert.deepEqual([stateLines(held, {copiedAt: null}, now), stateLines(held, {copiedAt: 'no date'}, now)], [[WORDS.none], [WORDS.none]]);
  assert.deepEqual([stateLines(null, {copiedAt}), stateLines({at: '', owed: false}, {copiedAt}), stateLines({at: AT, owed: true}, {copiedAt})], [[], [], []]);
});

test('the question is asked again: "Not now" says nothing, a yes our servers did not keep is told', async () => {
  const run = async (said, give) => {
    const told = [], out = await keepCopy({pilot: {storeConsentOpen: async () => true, storeConsentGive: give}, told: result => told.push(result),
      ask: async ({pilot}) => said && await pilot.storeConsentOpen() && (await pilot.storeConsentGive()).ok === true});
    return [out, told];
  };
  assert.deepEqual(await run(false, () => assert.fail('nothing is sent')), [false, []]);
  assert.deepEqual(await run(true, async () => ({ok: true})), [true, [{ok: true}]]);
  for (const give of [async () => ({ok: false}), async () => { throw new Error('gone'); }]) assert.deepEqual(await run(true, give), [false, [{ok: false, error: WORDS.failed}]]);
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
  const stayed = await run(true, () => ({ok: true, kept: true}));
  assert.deepEqual([stayed.out, stayed.told], ['kept', []], 'something stayed: never "Deleted"');
  // Nothing deleted there, for one of two reasons: each is told as itself.
  assert.deepEqual((await run(true, () => ({ok: false, left: true}))).told[0][0], {ok: false, error: 'This computer is no longer on that account, so it cannot delete what is kept there.'});
  assert.match((await run(true, () => ({ok: false, stored: true}))).told[0][0].error, /^Not deleted: this computer changed accounts first\./);
});

test('turning Always on off deletes the copy too: asked first when there is one, never without one', async () => {
  const asked = [], go = (held, said) => mayGo('Off?', 'Turn off', {pilot: {storeConsentHeld: async () => { if (held instanceof Error) throw held; return held; }}, ask: async words => { asked.push(words.text); return said; }});
  assert.deepEqual([await go(null), await go({at: '', owed: true}), await go({at: '', owed: false})], [true, true, true]);
  assert.deepEqual(asked, []);
  assert.deepEqual([await go({at: AT}, true), await go({at: AT}, false), await go({at: AT}, null)], [true, false, false]);
  assert.deepEqual(asked, [WORDS.goes, WORDS.goes, WORDS.goes]);
});

// Why (1 Jan 2027): with our site hanging or refusing, "Turn off Always on" waited for ever, or went on without saying that the copy goes too.
test('when it cannot be known whether there is a copy, the question is asked: no answer in time, a failed read, an answer that says nothing', async () => {
  for (const storeConsentHeld of [() => new Promise(() => {}), async () => { throw Error('gone'); }, async () => ({at: '', owed: false, unknown: true})]) {
    const asked = [];
    assert.equal(await mayGo('Off?', 'Turn off', {pilot: {storeConsentHeld}, ask: async words => { asked.push(words.text); return false; }, wait: 5}), false);
    assert.deepEqual(asked, [WORDS.goes]);
  }
});

test('the lines are drawn again when a round of copying ends, with no new request to our site', async () => {
  const now = '2026-12-31T17:05:00.000Z', drawn = [];
  let ended = null, copiedAt = null;
  follow({onStoreCopied: callback => { ended = callback; }, storeCopyState: async () => ({copiedAt})}, () => ({at: AT, owed: false}), lines => drawn.push(lines));
  copiedAt = now;
  await ended();
  assert.deepEqual(drawn, [stateLines({at: AT, owed: false}, {copiedAt: now})]);
});

// Why (1 Jan 2027, review of #5587): a read started by a round of copying could answer after "Stop and delete" and put the old line back.
test('a round that ends just as the copy is taken back does not draw the old line again, and a failed read draws nothing', async () => {
  const drawn = [], answers = [];
  let ended = null, held = {at: AT, owed: false};
  follow({onStoreCopied: callback => { ended = callback; }, storeCopyState: () => new Promise((resolve, reject) => answers.push({resolve, reject}))}, () => held, lines => drawn.push(lines));
  const first = ended();
  held = {at: '', owed: false};   // "Stop and delete" went through while the read was on its way
  answers[0].resolve({copiedAt: AT}); await first;
  assert.deepEqual(drawn, [[]]);
  held = {at: AT, owed: false};
  const older = ended(), newer = ended();
  answers[2].resolve({copiedAt: AT}); await newer;
  answers[1].resolve({copiedAt: null}); await older;
  assert.deepEqual(drawn.slice(1), [stateLines(held, {copiedAt: AT})], 'the overtaken answer is dropped');
  const failed = ended();
  answers[3].reject(new Error('gone')); await failed;
  assert.equal(drawn.length, 2);
});

// Why (1 Jan 2027, Robot check's rehearsal): "Keep a copy" in Settings, with an iPhone already connected, never led to the iPhone's question.
test('"Keep a copy" in Settings leads to the next question that is due, only after a yes that was kept', async () => {
  for (const [said, give, asks] of [[true, true, 1], [false, true, 0], [true, false, 0]]) {
    let due = 0;
    const pilot = {storeConsentOpen: async () => true, storeConsentGive: async () => ({ok: give}), storeAskDue: async () => { due++; return null; }};
    await keepCopy({pilot, told: () => {}, ask: async ({pilot: p}) => said && (await p.storeConsentGive()).ok === true});
    assert.equal(due, asks, JSON.stringify([said, give]));
  }
});

// Why (1 Jan 2027, the owner's Mac): "it is a copying in the background? if yes, why we don't show a progress/loading bar?" The card said "Nothing is copied yet" for the whole first round.
test('while a round runs the card says how far it is, and never that nothing is copied', () => {
  const held = {at: AT, owed: false};
  const reading = stateLines(held, {progress: {step: 'reading'}}), sending = stateLines(held, {progress: {step: 'sending', sent: 200, total: 1340}});
  assert.deepEqual([reading, sending], [['Reading your data…'], ['Sending your data: 200 of 1,340']]);
  assert.equal(stateLines(held, {failed: true}).length, 2, 'why it stopped, then how far it is');
});

test('data kept on our servers: the way back is said, and no question that says "everything on this computer stays" is reached', async () => {
  let pressed = 0;
  const asked = [], ask = async words => { asked.push(words); return true; };
  for (const [state, sentence] of [['moved', /Move it back to this computer first/], ['moving', /Finish the move first/]]) {
    asked.length = 0;
    const pilot = {serverDataKept: async () => state, storeConsentHeld: async () => assert.fail('not asked'), storeConsentWithdraw: async () => assert.fail('not asked')};
    const press = {textContent: 'Move back to this computer', click: () => { pressed += 1; }};
    const find = () => ({querySelector: () => press});
    assert.equal(await mayGo('Turn Always on off?', 'Turn off and delete', {pilot, ask, find}), false);
    assert.equal(await stop({pilot, ask, find}), 'none');
    assert.equal(asked.length, 2);
    for (const words of asked) { assert.match([words.text].flat().join(' '), sentence); assert.doesNotMatch([words.text].flat().join(' '), /on this computer stays/i); assert.equal(words.yes, 'Move back to this computer'); }
  }
  assert.equal(pressed, 4, 'their yes presses the card\'s own button');
});

test('no card once the data is on our servers or while a move runs; being offline hides nothing', async () => {
  const gone = async () => { throw new Error('gone'); };
  const there = (kept, running) => dataThere({serverDataKept: async () => kept, moveDataRunning: async () => running, moveData: gone});
  assert.deepEqual(await Promise.all([there('moved', false), there('moving', false), there('', true), there('', false)]), [true, true, true, false]);
  assert.deepEqual(await Promise.all([dataThere({}), dataThere({serverDataKept: gone})]), [false, true], 'not known: no card');
});

test('the card itself: hidden on a moved account, and a read overtaken by a move does not bring it back', async () => {
  const host = globalThis.document.createElement('div'), before = globalThis.document.createElement('div');
  host.append(before);
  globalThis.document.getElementById = id => (id === 'setting-store' ? before : null);
  let kept = 'moved', running = false, moved = null, release = null;
  globalThis.window.addEventListener = () => {};
  globalThis.window.pilot = {serverDataKept: async () => kept, moveDataRunning: async () => running, onMoveData: callback => { moved = callback; }, onStoreCopied: () => {},
    storeConsentHeld: async () => ({at: AT, owed: false}), storeCopyState: async () => ({})};
  const settle = () => new Promise(resolve => setTimeout(resolve, 20));
  let card = null;
  before.after = node => { card = node; };
  init(); await settle();
  assert.equal(card.hidden, true);
  kept = ''; await refresh();
  assert.equal(card.hidden, false);
  globalThis.window.pilot.storeConsentHeld = () => new Promise(resolve => { release = () => resolve({at: AT, owed: false}); });
  const slow = refresh(); await settle();
  running = true; moved(); await settle();
  release(); await slow;
  assert.equal(card.hidden, true);
});

// Guard: data — without it what a person changed on a form our server holds open is lost when the server closes it, or the page after a Send takes the place of their form.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {TRIES, createSaver} from '../../../ready-fill/held-save.mjs';

const REST = 1000, LONGEST = 5000;
/** A saver on a clock the test moves; `page`: what stands there, `reply(n)`: the site's answer to save n. */
function world(t, reply = () => 200) {
  t.mock.timers.enable({apis: ['setTimeout', 'Date']});
  const w = {page: 'one', fields: [{id: 'why'}], state: 'idle', saved: [], tried: 0, logged: []};
  const read = async () => { await w.reading?.(); return {url: w.page, snapshot: {fields: w.fields}}; };
  w.saver = createSaver({read, idle: () => w.state === 'idle', log: (...said) => w.logged.push(said), restMs: REST, longestMs: LONGEST,
    save: async form => { w.tried += 1; let got; try { got = await form(); } catch { return 0; } const status = await reply(w.tried); if (status === 200) w.saved.push(got.url); return status; }});
  w.pass = async ms => { t.mock.timers.tick(ms); await new Promise(done => { setImmediate(done); }); };
  return w;
}

test('a change is saved once the person rests, with the page as it stands then; nothing touched, nothing saved', async t => {
  const w = world(t);
  await w.pass(LONGEST);
  assert.equal(w.tried, 0);
  w.saver.touched(); await w.pass(REST - 1); w.saver.touched(); w.page = 'two'; await w.pass(REST - 1);
  assert.deepEqual(w.saved, []);
  await w.pass(1);
  assert.deepEqual(w.saved, ['two']);
});

test('someone who never pauses is saved all the same', async t => {
  const w = world(t);
  for (let ms = 0; ms <= LONGEST; ms += REST / 2) { w.saver.touched(); await w.pass(REST / 2); }
  assert.equal(w.saved.length, 1);
});

test('a Send on its way or done, also one that began while the page was read, never puts its page in the form\'s place; after "not accepted" the next change is saved', async t => {
  const w = world(t);
  w.saver.touched(); w.state = 'asking'; w.page = 'thank you'; await w.pass(REST);
  assert.equal(w.tried, 0);
  w.state = 'idle'; w.reading = async () => { w.state = 'sent'; };
  w.saver.touched(); await w.pass(REST);
  assert.deepEqual(w.saved, []);
  w.reading = null; w.state = 'idle'; w.page = 'corrected';
  w.saver.touched(); await w.pass(REST);
  assert.deepEqual(w.saved, ['corrected']);
});

test('a page with no field yet (still loading) is not saved, and is looked at again', async t => {
  const w = world(t);
  w.fields = []; w.saver.touched(); await w.pass(REST);
  w.fields = [{id: 'why'}]; await w.pass(REST);
  assert.deepEqual(w.saved, ['one']);
});

test('a site that stays down: three tries, one line in the log; a closed or cancelled form is never tried again', async t => {
  const w = world(t, n => (n <= TRIES ? 503 : 404));
  w.saver.touched(); for (let n = 0; n < TRIES + 2; n += 1) await w.pass(REST);
  assert.deepEqual([w.tried, w.logged], [TRIES, [['held form: the person\'s changes were not saved', {status: 503}]]]);
  for (let n = 0; n < 2; n += 1) { w.saver.touched(); await w.pass(REST); }
  assert.equal(w.tried, TRIES + 1);
});

test('a change made during a save is saved after it: the newest page is the last one', async t => {
  let answer; const w = world(t, n => (n === 1 ? new Promise(done => { answer = () => done(200); }) : 200));
  w.saver.touched(); await w.pass(REST);
  w.page = 'two'; w.saver.touched(); await w.pass(REST);
  assert.equal(w.tried, 1);
  answer(); await w.pass(0); await w.pass(REST);
  assert.deepEqual(w.saved, ['one', 'two']);
});

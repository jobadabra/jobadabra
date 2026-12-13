// A Chrome Web Store copy from before 0.9.793 cannot ask for its own update; the app asks it for one more reload once the store has a newer version (lib/old-store-reload.js).
// Why (13 Dec 2026, owner: "still not detecting that I have an old extension in the browser" … "Or just do self update"): his 0.9.786 spent its one reload for 0.9.795 before the store had it; Chrome then
// downloaded 0.9.795 and kept 0.9.786 running all day, because only a reload (or an idle extension) installs it.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mayReloadSelf} from '../../../../extension/self-reload.js';
import {ASK_AGAIN_MS, createOldStoreReload} from '../../../lib/old-store-reload.js';

const newer = (a, b) => {   // the old copy's own comparison (extension/background.js), every part of the number
  const [x, y] = [a, b].map(v => String(v || '0').split('.').map(Number));
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
/** The old copy at one report: what it would do with the app's answer. -> did it reload */
const copy = (version, reloadedFor) => ({version, reloadedFor, hears(latest, busy = false) {
  const running = newer(this.reloadedFor, this.version) ? this.reloadedFor : this.version;
  const reloads = mayReloadSelf({latest, running, reloadedFor: this.reloadedFor, busy, newer});
  if (reloads) this.reloadedFor = latest;
  return reloads;
}});
const owner = () => ({store: true, latest: '0.9.795', newest: '0.9.795', browser: 'chrome'});

test('the owner\'s copy reloads once the store has the version, and Chrome installs what it downloaded', () => {
  const ask = createOldStoreReload(), old = copy('0.9.786', '0.9.795');
  assert.equal(old.hears('0.9.795'), false, 'the bug: the app\'s version alone never reloads it again');
  assert.equal(ask({...owner(), newest: '0.9.786', ...old}, 0), '', 'the store has nothing newer: no reload');
  assert.equal(ask({...owner(), newest: '', ...old}, 0), '', 'the store did not answer: no reload');
  assert.equal(old.hears(ask({...owner(), ...old}, 0)), true);
});

test('never while it fills a form; asked again at its next report until it did', () => {
  const ask = createOldStoreReload(), old = copy('0.9.786', '0.9.795');
  assert.equal(old.hears(ask({...owner(), ...old}, 0), true), false);
  assert.equal(old.hears(ask({...owner(), ...old}, 30_000)), true);
});

test('a reload that brought nothing new is asked for again an hour later, not at every report', () => {
  const ask = createOldStoreReload(), old = copy('0.9.786', '0.9.795');
  assert.equal(old.hears(ask({...owner(), ...old}, 0)), true);
  assert.equal(ask({...owner(), ...old}, 30_000), '');
  assert.equal(ask({...owner(), ...old}, ASK_AGAIN_MS - 1), '');
  assert.equal(old.hears(ask({...owner(), ...old}, ASK_AGAIN_MS + 30_000)), true);
});

test('only an old store copy that spent its reload: never one that updates itself, a folder copy, or one the app\'s version still reloads', () => {
  const ask = createOldStoreReload(), at = over => ask({...owner(), version: '0.9.786', reloadedFor: '0.9.795', ...over}, 0);
  assert.equal(at({version: '0.9.793', newest: '0.9.800'}), '', 'it asks Chrome itself (extension/store-update.js)');
  assert.equal(at({store: false}), '');
  assert.equal(at({reloadedFor: ''}), '', 'the app\'s version does it');
  const behindApp = copy('0.9.786', '0.9.700');   // an app no newer than the copy, the store ahead of both
  assert.equal(behindApp.hears(ask({...owner(), ...behindApp, latest: '0.9.786'}, 0)), true);
  assert.equal(at({latest: '0.9.796'}), '', 'the app\'s version does it');
});

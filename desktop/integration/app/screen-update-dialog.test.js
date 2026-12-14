/* global document, window */
// The pop-up before an update (renderer/pages/update-dialog.js) in the app's demo window, layer 2: what it shows, and what each way out answers.
// Safety: the install itself is never called; the window's answer to "Update now" is read instead.
// Job: serve stored answers
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
let seen;
before(() => {
  if (needsElectron.skip) return;
  seen = probeWindow({timeout: 120000, script: async kit => {
    await kit.until(() => window.__jp?.askUpdate, 'the app');
    const box = () => document.getElementById('update-dialog'), out = {};
    const way = async press => { const answer = window.__jp.askUpdate({version: '0.9.58'}); out.open ??= box().open && !document.getElementById('update-now').disabled; press(); const yes = await answer; return [yes, !!box()]; };
    out.now = await way(() => document.getElementById('update-now').click());
    out.later = await way(() => document.getElementById('update-later').click());
    out.esc = await way(() => box().close());
    const last = window.__jp.askUpdate({version: '0.9.58'});
    await kit.until(() => box().querySelector('.update-notes li'), 'the headlines');
    Object.assign(out, {title: box().querySelector('h2').innerText, rows: box().querySelectorAll('.update-notes li').length, link: document.getElementById('update-all').href});
    box().close(); await last;
    return out;
  }}).result;
});

test('it opens at once with Update now ready, then shows the headlines and the link to that version', live, () => {
  assert.equal(seen.open, true);
  assert.equal(seen.title, 'Update to 0.9.58');
  assert.ok(seen.rows >= 3 && seen.rows <= 5, String(seen.rows));
  assert.equal(seen.link, 'https://www.jobadabra.top/changelog/0.9.58');
});

test('Update now says yes; Later and Esc say no; each closes it', live, () => {
  assert.deepEqual([seen.now, seen.later, seen.esc], [[true, false], [false, false], [false, false]]);
});

/* global document, window */
// The pop-up before an update and the one of a running update (renderer/pages/update-dialog.js), with the menu foot's button (pages/update.js), in the app's demo window, layer 2: what each shows, and what each way out does.
// Safety: the install itself is never called; the window's answer to "Update now" is read instead.
// Job: serve stored answers
import assert from 'node:assert/strict';
import {before, test} from 'node:test';
import {needsElectron} from '../../test/needs-electron.js';
import {probeWindow} from './window-probe.js';

const live = {skip: needsElectron.skip};
let seen, opened;
before(() => {
  if (needsElectron.skip) return;
  const run = probeWindow({timeout: 120000, script: async kit => {
    await kit.until(() => window.__jp?.askUpdate, 'the app');
    const box = () => document.getElementById('update-dialog'), out = {};
    const way = async press => { const answer = window.__jp.askUpdate({version: '0.9.58'}); out.open ??= box().open && !document.getElementById('update-now').disabled; press(); const yes = await answer; return [yes, !!box()]; };
    out.now = await way(() => document.getElementById('update-now').click());
    out.later = await way(() => document.getElementById('update-later').click());
    out.esc = await way(() => box().close());
    const last = window.__jp.askUpdate({version: '0.9.58'});
    await kit.until(() => document.getElementById('update-all').href.endsWith('/0.9.58'), 'the link to that version (the site has its page)');   // the list first, the page once the site answers (A156)
    Object.assign(out, {title: box().querySelector('h2').innerText, link: document.getElementById('update-all').href});
    box().close(); await last;
    // The owner's update of 21 Dec 2026 as the app reports it: the pop-up closed in the middle, opened from the button, a stand-still, a lost connection, a new try.
    const MB = 1048576, first = {version: '0.9.79', beta: true, from: '0.9.78', url: 'https://example.test/', started: 1, step: 'download', bytes: 0, total: 161 * MB, quiet: 0, why: ''};
    const button = document.getElementById('nav-update'), seenNow = () => ({button: button.innerText.trim(), usable: !button.disabled && !button.hidden, title: box()?.querySelector('h2').innerText || '',
      sizes: box()?.querySelector('.progress')?.innerText || '', lead: box()?.querySelector('.dialog-lead').innerText || '', ways: [...box()?.querySelectorAll('.dialog-foot button') || []].map(each => each.id.replace('update-', ''))});
    const say = patch => { window.__jp.updateReport({...first, ...patch}); return seenNow(); };
    out.opened = say({});
    out.moving = say({bytes: 68 * MB});
    box().close(); await kit.until(() => !box(), 'the pop-up to close');
    out.closed = say({bytes: 80 * MB});
    button.click(); out.reopened = seenNow();
    out.still = say({bytes: 80 * MB, quiet: 40});
    out.failed = say({step: 'failed', bytes: 80 * MB, why: 'lost', error: 'terminated'});
    box().close(); await kit.until(() => !box(), 'the pop-up to close');
    button.click(); out.failedAgain = seenNow();
    out.retried = say({started: 2, bytes: 8 * MB});
    out.boxes = document.querySelectorAll('#update-dialog').length;
    say({started: 2, step: 'restart'});   // the person called the quit off: still here, "Restarting…"
    box().close(); await kit.until(() => !box(), 'the pop-up to close');
    button.click(); out.askedAgain = seenNow();
    say({started: 3, step: 'failed', why: 'lost'});   // 0.9.79 failed and its pop-up is open; the menu's check then finds 0.9.80
    window.__jp.updateShow(); out.sameFailure = seenNow();
    window.__jp.updateOffer({version: '0.9.80', url: 'https://www.jobadabra.top/changelog/0.9.80'}); document.getElementById('update-page').click();   // the background check, with the old pop-up still open
    window.__jp.updateShow(); await kit.until(() => document.getElementById('update-all')?.href.endsWith('/0.9.80'), 'the link to the newer version');
    out.newer = {...seenNow(), link: document.getElementById('update-all')?.href};
    box()?.close(); await kit.until(() => !box(), 'the pop-up to close');
    return out;
  }});
  seen = run.result; opened = run.host;
});

test('it opens with Update now ready and the link to that version', live, () => {
  assert.equal(seen.open, true);
  assert.equal(seen.title, 'Update to 0.9.58');
  assert.equal(seen.link, 'https://www.jobadabra.top/changelog/0.9.58');
});

test('Update now says yes; Later and Esc say no; each closes it', live, () => {
  assert.deepEqual([seen.now, seen.later, seen.esc], [[true, false], [false, false], [false, false]]);
});

test('a running update: its pop-up opens, the button says the percent and stays clickable, and a click opens the pop-up again after it was closed', live, () => {
  assert.deepEqual([seen.opened.title, seen.opened.ways], ['Updating to 0.9.79 beta', ['close']]);
  assert.deepEqual([seen.moving.button, seen.moving.usable], ['Downloading 42%', true]);
  assert.match(seen.moving.sizes, /42% · 68 of 161 MB/);
  assert.deepEqual([seen.closed.button, seen.closed.usable, seen.closed.title], ['Downloading 49%', true, ''], 'a report never opens again what the person closed');
  assert.match(seen.reopened.sizes, /80 of 161 MB/);
});

test('a stand-still and a failure say so with their ways out; the failure stays on the button until the next try, which goes on in the same pop-up', live, () => {
  assert.deepEqual([seen.still.button, seen.still.ways], ['Download not moving', ['page', 'restart', 'close']]);
  assert.match(seen.still.lead, /40 seconds/);
  for (const at of [seen.failed, seen.failedAgain]) assert.deepEqual([at.button, at.usable, at.title, at.ways], ['Update failed', true, "The update to 0.9.79 beta didn't finish", ['report', 'page', 'again']]);
  assert.match(seen.failed.lead, /connection was lost.*80 of 161 MB/);
  assert.deepEqual([seen.retried.button, seen.retried.title, seen.boxes], ['Downloading 4%', 'Updating to 0.9.79 beta', 1]);
});

test('after a failed update, the menu\'s check that finds another version shows that version with its link, never the old failure', live, () => {
  assert.deepEqual([seen.sameFailure.title, seen.sameFailure.button], ["The update to 0.9.79 beta didn't finish", 'Update failed']);
  assert.deepEqual([seen.newer.title, seen.newer.ways, seen.newer.link], ['Update to 0.9.80', ['later', 'now'], 'https://www.jobadabra.top/changelog/0.9.80']);
  assert.doesNotMatch(seen.newer.button, /failed/i);
  assert.match(JSON.stringify(opened), /changelog\/0\.9\.80/, 'the old pop-up\'s Download page still opens a page');
});

test('a restart the person called off: a press on the button asks for it again, it never opens a pop-up with nothing to do', live, () => {
  assert.deepEqual([seen.askedAgain.button, seen.askedAgain.usable, seen.askedAgain.title], ['Restarting…', true, '']);
});

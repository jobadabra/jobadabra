// Guard: safety — an answer the person emptied by hand in the live view stays empty after "Fill it again", and one that a reload or the site itself emptied comes back.
// A real Chromium (headless, never a window) and the real live view (ready-fill/live.mjs attachLive) with real keys and presses, read as the app reads them (handoffOf) into the kept form.
// Why (#5026, 21 Dec 2026): a reload was told by counting the empty fields, so a person who emptied every field got the old answers back. Stood in: the fill and the page; nothing here reaches a real site or the owner's app.
/* global document */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {chromium} from '../../e2e/lib/visit-page.mjs';
import {CLOSE_MS, at, clocked, onHang} from '../../e2e/lib/test-clock.mjs';
import {attachLive, handoffOf} from '../../ready-fill/live.mjs';
import {createKeptForms} from '../../lib/kept-forms.js';

const TEST_MS = 60000;   // a hang guard: the browser starts in ~1 s, the pages are local
const NOTICE = '<label for="notice">Notice period</label><input id="notice">';
const FORMS = {'/one': NOTICE, '/three': `${NOTICE}<br><label for="company">Current company</label><input id="company"><br><label for="country">Country</label><select id="country"><option value="">Choose</option><option value="CH">Switzerland</option></select>`};
const TYPED = {notice: '3 months', company: 'Acme', country: 'CH'}, SHOWN = {...TYPED, country: 'Switzerland'};
const fillIn = values => { for (const e of document.querySelectorAll('input,select')) e.value = values[e.id]; };

// The live view as the app opens it, and the person's hands on it: a press on a field, then Backspace until it is empty; a dropdown answered from the list the view draws.
async function liveView(page, cdp) {
  const sent = []; let hand = null;
  await attachLive({send: message => sent.push(message), onMessage: fn => { hand = fn; }, onClose: () => {}}, cdp);
  const until = async (what, ready) => { at(what); while (!await ready()) await page.waitForTimeout(20); };
  const press = async id => {
    const box = await page.locator(`#${id}`).boundingBox(), point = {x: box.x + box.width / 2, y: box.y + box.height / 2, button: 'left', clickCount: 1};
    for (const type of ['mousePressed', 'mouseReleased']) hand({t: 'mouse', type, ...point});
  };
  // `leave`: what they type last, a space left behind for one.
  return async function empty(id, leave = '') {
    const lists = () => sent.filter(message => message.kind === 'select'), before = lists().length;
    await press(id);
    if (id === 'country') {
      await until('the list of the dropdown', () => lists().length > before);
      hand({t: 'choose', id: lists().at(-1).id, value: ''});
    } else {
      await until('the field has the caret', () => page.evaluate(field => document.activeElement?.id === field, id));
      hand({t: 'key', key: 'End', code: 35});
      for (let left = TYPED[id].length; left; left -= 1) { hand({t: 'key', key: 'Backspace', code: 8}); hand({t: 'key', key: 'Backspace', code: 8, up: true}); }
    }
    if (leave && id !== 'country') hand({t: 'key', key: leave, text: leave});
    await until(`${id} is empty`, () => page.evaluate(([field, left]) => document.getElementById(field).value === left, [id, id === 'country' ? '' : leave]));
  };
}

const HOW = {
  'the person empties every field': async ({ids, empty}) => { for (const id of ids) await empty(id); },
  'the person empties every field and leaves a space': async ({ids, empty}) => { for (const id of ids) await empty(id, ' '); },
  'the person empties every field of a page opened after the view': async ({page, ids, empty}) => { await page.reload(); await page.evaluate(fillIn, TYPED); for (const id of ids) await empty(id); },
  'the page loads again': async ({page}) => { await page.reload(); },
  'the site empties its form': async ({page}) => { await page.evaluate(() => { for (const e of document.querySelectorAll('input,select')) { e.value = ''; e.dispatchEvent(new Event('input', {bubbles: true})); } }); },
};

test('what the person emptied by hand stays empty; what a reload or the site emptied comes back', {timeout: TEST_MS + CLOSE_MS + 5000}, clocked(TEST_MS, async () => {
  const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(`<!doctype html><title>Apply</title><form>${FORMS[req.url] || ''}</form>`); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  onHang(() => server.close());
  const browser = await chromium.launch({headless: true}), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-emptied-'));
  onHang(() => browser.close());
  let count = 0;
  const wrong = [];
  for (const route of Object.keys(FORMS)) {
    for (const [how, act] of Object.entries(HOW)) {
      at(`${route}: ${how}`);
      const kept = createKeptForms(dir), session = `s${count += 1}`, page = await browser.newPage(), job = `http://127.0.0.1:${server.address().port}${route}?job=${session}`;
      await page.goto(job.replace(/\?.*/, ''));
      const cdp = await page.context().newCDPSession(page), ids = await page.evaluate(() => [...document.querySelectorAll('input,select')].map(e => e.id));
      await page.evaluate(fillIn, TYPED);
      kept.save(session, job, await handoffOf(cdp));
      await act({page, ids, empty: await liveView(page, await page.context().newCDPSession(page))});
      kept.save(session, job, await handoffOf(cdp, {edits: true}), {byPerson: true});
      const byHand = how.startsWith('the person');
      const now = {answers: Object.fromEntries(kept.read(session).answers.map(each => [each.field, each.answer.value])), offered: (kept.theirsFor(job)?.values || []).filter(each => each.cleared).map(each => each.field)};
      const right = {answers: byHand ? {} : Object.fromEntries(ids.map(id => [id, SHOWN[id]])), offered: byHand ? ids : []};
      try { assert.deepEqual(now, right); } catch { wrong.push(`${route}: ${how}: ${JSON.stringify(now)}`); }
      await page.close();
    }
  }
  await browser.close(); server.close();
  assert.deepEqual(wrong, []);
}));

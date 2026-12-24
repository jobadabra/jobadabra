// The server's half of the person's Send in our drawer on a held form: which button sends this application, and what the page shows after. Both judgments are the AI's; structure only finds the control.
// Owner, 23 Dec 2026: "Send in our drawer" (part 4). Nothing here reserves or sends: held-press.mjs clicks what submitOf() found, and the page's own request then goes through its gate like the person's own press.
// The sketch and the judges are the ones the fill and Full automation use (extension/account-fill.js accountSketch, lib/form-judge.js, lib/confirmation-judge.js). Guard: desktop/integration/extension/held-form-press.test.mjs.
/* global window, document -- the functions that run in the page */
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {judgePage} from '../../desktop/lib/confirmation-judge.js';
import {judgeForm} from '../../desktop/lib/form-judge.js';

const READERS = ['deep-dom.js', 'typed-check.js', 'read-back.js', 'required-mark.js', 'label-before.js', 'coverage.js', 'asked-fields.js'];   // extension/judge-sketch.js READER_FILES
const CLICK_MS = 5000, SETTLE_MS = 8000, LOOK_MS = 200, AGAIN_MS = 3000;
const pause = ms => new Promise(done => { setTimeout(done, ms); });

async function sketchOf(frame, extensionDir) {
  const {accountSketch} = await import(pathToFileURL(path.join(extensionDir, 'account-fill.js')).href);
  if (!await frame.evaluate(() => !!window.__jobadabraReadBack && !!window.__jobadabraAsked)) {
    for (const file of READERS) await frame.evaluate(fs.readFileSync(path.join(extensionDir, 'page', file), 'utf8'));
  }
  return frame.evaluate(accountSketch);
}

// In the page: the one shown control the sketch listed under these words, else null (none, or several that cannot be told apart).
const CONTROL = wanted => {
  const words = element => String(element.innerText || element.value || element.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  let found = [...document.querySelectorAll('button, input[type=submit], input[type=button], [role=button], a')]
    .filter(element => element.getClientRects().length && !element.disabled && !element.closest('[id^=jobadabra]') && words(element) === wanted);
  if (found.length > 1) found = found.filter(element => !element.closest('[aria-hidden=true]'));
  return found.length === 1 ? found[0] : null;
};

/** The frame that holds the form (the one with the most fields) and its sketch, or null. */
async function formOf(page, extensionDir) {
  let best = null;
  for (const frame of page.frames()) {   // the form may sit in a frame
    const sketch = await sketchOf(frame, extensionDir).catch(() => null);
    if (sketch?.controls.length && (!best || sketch.controls.length > best.sketch.controls.length)) best = {frame, sketch};
  }
  return best;
}

// In the extension's service worker: what its own panel reader says of a check on this page, in each frame it reads (extension/background-submit.js checkFactsIn, asked the same way). [{check, badge}], empty when it reads none.
const PANEL_FACTS = async url => {
  const tab = (await globalThis.chrome.tabs.query({})).find(each => each.url === url);
  if (!tab) return [];
  const rows = await globalThis.chrome.scripting.executeScript({target: {tabId: tab.id, allFrames: true}, func: () => {
    const panel = globalThis.__jobadabraPanelForm;
    if (!panel?.cornerBadges) return null;
    const check = panel.fields().some(field => panel.isSyntheticCaptcha(field) && !field.filled);   // words-ok: the panel reader's own field identity, not page knowledge
    return {check, badge: !check && panel.cornerBadges() > 0};
  }});
  return rows.map(row => row.result).filter(Boolean);
};
const panelFacts = page => Promise.resolve(page.context().serviceWorkers?.()[0]?.evaluate(PANEL_FACTS, page.url())).catch(() => []);

/**
 * Does a site's check stand on this filled page, for its person to solve? -> true | false | null (nobody could say: never told as "no check").
 * A box the panel's reader finds is one, with no AI; else the form judge is asked once, told of a corner badge only when that reader proved it. Presses and solves nothing.
 * Why (24 Dec 2026, the first real fills): any check's frame counted, so an invisible check's badge made nearly every Greenhouse and Lever form "a check waits for you".
 */
export async function checkOn(page, {client, extensionDir, judge = judgeForm, facts = panelFacts}) {
  try {
    const seen = await facts(page) || [];
    if (seen.some(each => each.check)) return true;
    const form = await formOf(page, extensionDir);
    if (!form) return null;
    const said = await judge(client, {...form.sketch, ...(seen.some(each => each.badge) ? {cornerBadge: true} : {})});
    return typeof said?.botCheck === 'boolean' ? said.botCheck : null;
  } catch { return null; }
}

/** -> {frame, click()} for the button that sends the application on this page, {check: true} while the site asks for a check (never past an unsolved one), or null when the judge names none or the page has no single such control. */
export async function submitOf(page, {client, extensionDir, judge = judgeForm}) {
  const best = await formOf(page, extensionDir);
  if (!best) return null;
  const said = await judge(client, best.sketch);
  if (said.botCheck) return {check: true};
  if (said.error || said.step !== 'final' || !said.submitControl) return null;
  const control = (await best.frame.evaluateHandle(CONTROL, said.submitControl)).asElement();
  return control && {frame: best.frame, click: () => control.click({timeout: CLICK_MS})};
}

const PAGE = () => ({title: document.title, headings: [...document.querySelectorAll('h1, h2, h3')].map(element => element.innerText).slice(0, 6),
  text: (document.body?.innerText || '').slice(0, 2700), inputs: document.querySelectorAll('input:not([type=hidden]), select, textarea').length, opened: performance.timeOrigin, loaded: document.readyState !== 'loading'});

/**
 * What the page shows once it is there to be read, or null. `was`: when the document that sent was made; the send loads a new one, so the old one is not the answer.
 * Why (23 Dec 2026, held-form-press.test.mjs): the read began with the employer's answer, while the browser was still changing pages: it failed ("Execution context was destroyed") and no Send was ever confirmed.
 */
async function pageOf(page, frame, was, settleMs) {
  const until = Date.now() + settleMs;
  await page.waitForLoadState('networkidle', {timeout: settleMs}).catch(() => {});   // a page that never goes quiet is read as it is
  for (let last = null; ; await pause(LOOK_MS)) {
    const where = frame && !frame.isDetached() ? frame : page.mainFrame(), seen = await where.evaluate(PAGE).catch(() => null);
    if (seen) last = {url: where.url(), ...seen};
    if (seen?.loaded && seen.opened !== was) return last;
    if (Date.now() >= until) return last;
  }
}

/**
 * What the page says after a press: {confirmed, check, after: '' | 'form' | 'moved' | …, missing: [the fields it names as missing]}, the confirmation judge's words. A page that cannot be read says nothing.
 * A page that writes its answer a moment later is read once more: a form still there at first is not yet the answer, nor is the error of the Send before this one, which would open a second send.
 */
export async function confirmationOf(page, frame, {client, was = 0, judge = judgePage, settleMs = SETTLE_MS, againMs = AGAIN_MS}) {
  const judged = async seen => { const {confirmation, botCheck, after, missing} = await judge(client, seen); return {confirmed: confirmation === true, check: botCheck === true, known: botCheck !== undefined, after: after || '', missing: missing || []}; };
  const first = await pageOf(page, frame, was, settleMs);
  if (!first) return {confirmed: false, check: false, known: false, after: '', missing: []};
  const said = await judged(first);
  if (said.confirmed || said.check) return said;
  await pause(againMs);
  const later = await pageOf(page, frame, 0, settleMs);
  return later && later.text !== first.text ? judged(later) : said;
}

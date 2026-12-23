// The server's half of the person's Send in our drawer on a held form: which button sends this application, and what the page shows after. Both judgments are the AI's; structure only finds the control.
// Owner, 23 Dec 2026: "Send in our drawer" (part 4). Nothing here reserves or sends: held-press.mjs clicks what submitOf() found, and the page's own request then goes through its gate like the person's own press.
// The sketch and the judges are the ones the fill and Full automation use (extension/account-fill.js accountSketch, lib/form-judge.js, lib/confirmation-judge.js). Guard: desktop/integration/extension/held-form-press.test.mjs.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {judgePage} from '../../desktop/lib/confirmation-judge.js';
import {judgeForm} from '../../desktop/lib/form-judge.js';

const READERS = ['deep-dom.js', 'typed-check.js', 'read-back.js', 'required-mark.js', 'label-before.js', 'coverage.js', 'asked-fields.js'];   // extension/judge-sketch.js READER_FILES
const CLICK_MS = 5000, SETTLE_MS = 8000;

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

/** -> {frame, click()} for the button that sends the application on this page, or null when the judge names none or the page has no single such control. */
export async function submitOf(page, {client, extensionDir, judge = judgeForm}) {
  let best = null;
  for (const frame of page.frames()) {   // the form may sit in a frame: the one with the most fields is it
    const sketch = await sketchOf(frame, extensionDir).catch(() => null);
    if (sketch?.controls.length && (!best || sketch.controls.length > best.sketch.controls.length)) best = {frame, sketch};
  }
  if (!best) return null;
  const said = await judge(client, best.sketch);
  if (said.error || said.step !== 'final' || !said.submitControl) return null;
  const control = (await best.frame.evaluateHandle(CONTROL, said.submitControl)).asElement();
  return control && {frame: best.frame, click: () => control.click({timeout: CLICK_MS})};
}

/** -> {confirmed, check}: does the page now say the application arrived, or does it ask the person for a check? A page that cannot be read says neither. */
export async function confirmationOf(page, frame, {client, judge = judgePage, settleMs = SETTLE_MS}) {
  await page.waitForLoadState('networkidle', {timeout: settleMs}).catch(() => {});   // a page that never goes quiet is read as it is
  const where = frame && !frame.isDetached() ? frame : page.mainFrame();
  const raw = await where.evaluate(() => ({title: document.title, headings: [...document.querySelectorAll('h1, h2, h3')].map(element => element.innerText).slice(0, 6),
    text: (document.body?.innerText || '').slice(0, 2700), inputs: document.querySelectorAll('input:not([type=hidden]), select, textarea').length}));
  const verdict = await judge(client, {url: where.url(), ...raw});
  return {confirmed: verdict.confirmation === true, check: verdict.botCheck === true};
}

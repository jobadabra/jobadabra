// The code a site e-mails after Send, in its own boxes on the held page: whether the page asks for one, the person's pasted code typed into it, and their Send on the page's own button.
// Invariants: no function here gives back, logs or keeps what the boxes hold, only how many are full; a code goes in only as the person gave it; the only button pressed is the page's sending button, only by press().
// Which boxes are one code: code-boxes.mjs. The desktop side: lib/code-step.js. Guard: integration/extension/code-step.test.mjs, test/guards/safety/code-never-kept.test.js.
import {codeGroups} from './code-boxes.mjs';
import {places} from './form-answers.mjs';
import {pressText} from './live.mjs';

/* global document, getComputedStyle, HTMLInputElement, NodeFilter */
/** In the page (serialised whole). `act`: 'read' | 'clear' | 'focus' (box `at`) | 'pressed' (remember what the page says now). -> null when no code is asked, else for 'read' {boxes, filled, address, button, answered}. */
// clean-code-ok: Why (23 Dec 2026): it runs inside the page, sent there as one piece, so its helpers cannot leave it; each is a few lines.
function inPage(act, at, codeGroups) {
  const roots = [document];
  for (const root of roots) { const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT); for (let node = walk.nextNode(); node; node = walk.nextNode()) if (node.shadowRoot && !String(node.id).startsWith('jobadabra')) roots.push(node.shadowRoot); }
  const seen = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden' && !e.disabled && !e.readOnly;
  const boxes = codeGroups(roots.flatMap(root => [...root.querySelectorAll('input')]).filter(seen))[0];
  if (!boxes) return null;
  const says = () => String(document.body?.innerText || '').replace(/\s+/g, ' ');   // the words of the page, never what a box holds
  if (act === 'focus') { boxes[at]?.scrollIntoView({block: 'center'}); boxes[at]?.focus(); return boxes[at]?.getRootNode().activeElement === boxes[at]; }
  if (act === 'pressed') { globalThis.__jobadabraHandOver?.(); globalThis.__jobadabraCodePressed = says(); return true; }
  if (act === 'clear') {
    for (const box of boxes) if (box.value) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, ''); for (const name of ['input', 'change']) box.dispatchEvent(new Event(name, {bubbles: true})); }
    return true;
  }
  let address = '';
  for (let near = boxes[0].parentElement, up = 0; near && up < 6 && !address; near = near.parentElement, up += 1) address = String(near.innerText || '').match(/[^\s@<>()[\]"',;:]+@[^\s@<>()[\]"',;:]+\.\p{L}{2,}/u)?.[0] || '';
  const sends = [...(boxes[0].form?.querySelectorAll('button:not([type=button]):not([type=reset]), input[type=submit]') || [])].filter(e => e.getClientRects().length > 0);
  const filled = boxes.filter(box => box.value).length, before = globalThis.__jobadabraCodePressed;
  return {boxes: boxes.length, filled, address: address.slice(0, 254), button: sends.length === 1 ? String(sends[0].innerText || sends[0].value || sends[0].getAttribute('aria-label') || '').trim() : '',
    answered: before !== undefined && (filled < boxes.length || boxes.some(box => box.getAttribute('aria-invalid') === 'true') || says() !== before)};
}

const run = async (place, act, at = 0) => (await place.cdp.send('Runtime.evaluate', {expression: `(${inPage.toString()})(${JSON.stringify(act)}, ${at}, ${codeGroups.toString()})`, returnByValue: true, ...(place.contextId ? {contextId: place.contextId} : {})}))?.result?.value ?? null;

async function find(cdp, targets) {
  for (const place of await places(cdp, targets)) { const read = await run(place, 'read').catch(() => null); if (read) return {place, read}; }
  return null;
}

/** What the page asks: null when it shows no code boxes, else {boxes, filled, address ('' when the page names none), answered: the page said something since the last press()}. */
export async function readCode(cdp, {targets = async () => []} = {}) {
  const found = await find(cdp, targets);
  if (!found) return null;
  const {boxes, filled, address, answered} = found.read;
  return {boxes, filled, address, answered};
}

/** The person's whole code into the boxes, as real input. -> {ok} | {ok: false, why: 'gone' | 'length' | 'refused'}. */
export async function useCode(cdp, code, {targets = async () => []} = {}) {
  const found = await find(cdp, targets), text = String(code ?? '').trim();
  if (!found) return {ok: false, why: 'gone'};
  const {place, read: {boxes}} = found, letters = [...text.replace(/[\s-]/g, '')];
  if (!text || (boxes > 1 && letters.length !== boxes)) return {ok: false, why: 'length'};
  await run(place, 'clear');
  for (const [at, part] of (boxes > 1 ? letters : [text]).entries()) {
    if (!await run(place, 'focus', at)) return await find(cdp, targets) ? {ok: false, why: 'refused'} : {ok: true};   // a page that sends by itself once it has the last letter has moved on
    await place.cdp.send('Input.insertText', {text: part});
  }
  const now = await find(cdp, targets);
  return !now || now.read.filled === now.read.boxes ? {ok: true} : {ok: false, why: 'refused'};
}

/** Empties the boxes, for a code the site refused. */
export async function clearCode(cdp, {targets = async () => []} = {}) {
  const found = await find(cdp, targets);
  if (found) await run(found.place, 'clear');
}

/** The person's Send of the code: the code form's own sending button, else `control`, the button the application was sent with. Never with a box empty. -> {ok} | {ok: false, why}. */
export async function pressCode(cdp, control, {targets = async () => []} = {}) {
  const found = await find(cdp, targets);
  if (!found) return {ok: false, why: 'gone'};
  if (found.read.filled !== found.read.boxes) return {ok: false, why: 'empty'};
  await run(found.place, 'pressed');   // a code page loaded after the Send holds the fill's submit guard again (page/browser-submit-guard.js): this press is the person's own, so it gives way
  return pressText(found.place.contextId ? cdp : found.place.cdp, found.read.button || control);
}

// The morning's two ways in to a filled tab (private spec jobadabra-lab:docs/specs/2026-10-17-ready-to-send.md; measured by the server proof, 17 Oct 2026: open p50 155 ms, input p50 79 ms, hand-off restore 5 of 5 in ~10 ms):
//  - the LIVE VIEW: a CDP screencast of the tab over a WebSocket, the person's mouse and keys coming back as CDP input. He solves a human check and presses Submit in it; nothing here presses anything on its own.
//  - the HAND-OFF: what his own browser needs to open the same page filled: the address, the browser's storage (cookies, localStorage, sessionStorage) and a snapshot of the page's fields and file slots by identity.
// Pure parts are exported for the tests; the page-facing ones take a Playwright page. Guard: desktop/test/unit/ready-fill/ready-fill.test.js.
import {codeGroups} from './code-boxes.mjs';
import {createFieldList} from './live-fields.mjs';
import {CHOOSE, FIELD_UNITS} from './page-fields.mjs';

// Pure: the input message from the viewer -> a CDP call [method, params], or null for something unknown. Only mouse and key input pass; nothing else reaches the browser.
export function inputToCdp(message) {
  if (message?.t === 'mouse' && ['mouseMoved', 'mousePressed', 'mouseReleased', 'mouseWheel'].includes(message.type)) {
    return ['Input.dispatchMouseEvent', {type: message.type, x: Number(message.x) || 0, y: Number(message.y) || 0, button: message.button || 'none', clickCount: message.clickCount || 0, buttons: message.buttons || 0,
      ...(message.type === 'mouseWheel' ? {deltaX: Number(message.deltaX) || 0, deltaY: Number(message.deltaY) || 0} : {})}];
  }
  if (message?.t === 'key' && typeof message.key === 'string' && message.key.length <= 32) return ['Input.dispatchKeyEvent', {type: message.up ? 'keyUp' : 'keyDown', key: message.key, text: message.up ? undefined : message.text, windowsVirtualKeyCode: message.code || undefined}];
  return null;
}

// The page side of the native-dropdown bridge (B0, 28 Oct 2026: a hidden browser never draws a <select>'s list). Run on the node under the press.
const SELECT_OF = "function () { const s = this.closest ? this.closest('select') : null; return s && !s.disabled && !s.multiple ? s : null; }";
// The label's own words: a <label> that wraps its <select> would otherwise carry every option's text (measured 28 Oct 2026).
const OPTIONS_OF = "function () { const l = this.labels?.[0]?.cloneNode(true); l?.querySelectorAll('select,option,input,textarea,button').forEach(e => e.remove()); return {label: (l?.textContent || this.getAttribute('aria-label') || this.name || '').replace(/\\s+/g, ' ').trim().slice(0, 120), value: this.value, options: [...this.options].map(o => ({value: o.value, label: (o.label || o.text).trim().slice(0, 120), disabled: o.disabled}))}; }";

// Why (18 Dec 2026, QA N10): check the focused control before Chromium can filter a formatted paste into a different number.
const PASTE_FIELD = `(() => {
  let field = document.activeElement;
  while (field) {
    const inner = field.shadowRoot?.activeElement || field.contentDocument?.activeElement;
    if (!inner) break;
    field = inner;
  }
  if (!field || field.disabled || field.readOnly) return '';
  if (field.isContentEditable || field.tagName === 'TEXTAREA') return 'text';
  if (field.tagName !== 'INPUT') return '';
  if (field.type === 'number') return 'number';
  if (field.type === 'text' && ['numeric', 'decimal'].includes(field.inputMode)) return field.inputMode;
  return ['text', 'email', 'tel', 'url', 'search'].includes(field.type) ? 'text' : '';
})()`;
const PLAIN_NUMBER = /^-?(?:\d+(?:\.\d+)?|\.\d+)$/;
async function pasteIntoField(cdp, text) {
  if (typeof text !== 'string' || !text || text.length > 10000) return 'field';
  const {result} = await cdp.send('Runtime.evaluate', {expression: PASTE_FIELD, returnByValue: true});
  const kind = result?.value;
  if (!kind) return 'field';
  if (kind !== 'text' && !(kind === 'numeric' ? /^\d+$/ : PLAIN_NUMBER).test(text)) return 'number';
  await cdp.send('Input.insertText', {text});
  return '';
}

const FACTS_MS = 500;
const SETTLE_MS = 150;   // after a picture whose place could not be proven, a settled one is taken
// What the viewer draws over the picture, read from the page's structure only (never judged here): how many fields, how many hold a value, the required
// ones still empty (each a box as a share of the viewport, so any picture size maps it) and the field being typed in. A radio group is one field.
// Why (28 Oct 2026, owner's live view design): the app's Submit stays off while a required field is empty; this is that floor, ANDed with the form judge's ready.
// Fields inside a frame count too (B follow-up 3, 28 Oct 2026): pageFacts reads each direct child frame and maps its boxes onto the main picture. TODO(AI): frames inside frames are not read (2026-10-28)
const PAGE_FACTS = `(() => {
${FIELD_UNITS}  const W = innerWidth || 1, H = innerHeight || 1, r4 = n => Math.round(n * 1e4) / 1e4;
  const box = u => { const rs = u.map(e => e.getBoundingClientRect()), x = Math.min(...rs.map(r => r.left)), y = Math.min(...rs.map(r => r.top));
    return {x: r4(x / W), y: r4(y / H), w: r4((Math.max(...rs.map(r => r.right)) - x) / W), h: r4((Math.max(...rs.map(r => r.bottom)) - y) / H)}; };
  const a = document.activeElement;
  return {address: (location.host + location.pathname).slice(0, 200), fields: units.length, filled: units.filter(filled).length, left: units.filter(u => required(u) && !filled(u)).map(u => ({label: unitLabel(u), why: why(u), ...box(u)})), active: a && all.includes(a) ? labelOf(a) : ''};
})()`;
/**
 * The page's facts for the viewer ({address, fields, filled, left: [{label, why, x, y, w, h}], active}; the address never has its query), or null when the page cannot be read.
 * frames (optional): {worlds: Map kept across reads, targets: async () => [{id, cdp}]} for iframes that run in their own process (see withFrames).
 */
export async function pageFacts(cdp, frames = {}) {
  const {result} = await cdp.send('Runtime.evaluate', {expression: PAGE_FACTS, returnByValue: true}).catch(() => ({}));
  const main = result?.value && typeof result.value === 'object' ? result.value : null;
  return main ? withFrames(cdp, main, frames) : null;
}

const MAINS = new WeakMap();   // CDP session -> the main worlds it was told of: Runtime.enable tells them once per session, however many readers ask
/** The main world of each frame, by frame id: where the extension's fill kit and form reader live (extension/fill-one.js), so a frame is read with the same labels, buttons and picks as the page. */
export async function mainWorlds(cdp) {
  if (MAINS.has(cdp)) return MAINS.get(cdp);
  const worlds = new Map();
  MAINS.set(cdp, worlds);
  cdp.on?.('Runtime.executionContextCreated', event => { const context = event?.context; if (context?.auxData?.isDefault && context.auxData.frameId) worlds.set(context.auxData.frameId, context.id); });
  await cdp.send('Runtime.enable').catch(() => null);
  return worlds;
}
// One isolated world per frame, kept in `worlds` (a read every 500 ms must not add a world each time); a stale id (the frame navigated) is dropped and made once more.
async function readInWorld(cdp, worlds, frameId, mains) {
  if (mains.has(frameId)) {
    const contextId = mains.get(frameId);
    try { return (await cdp.send('Runtime.evaluate', {expression: PAGE_FACTS, returnByValue: true, contextId})).result?.value; } catch { if (mains.get(frameId) === contextId) mains.delete(frameId); }   // the frame moved on: its isolated world is read
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    let contextId = worlds.get(frameId);
    if (!contextId) { ({executionContextId: contextId} = await cdp.send('Page.createIsolatedWorld', {frameId, worldName: 'jobadabra-facts'})); worlds.set(frameId, contextId); }
    try { return (await cdp.send('Runtime.evaluate', {expression: PAGE_FACTS, returnByValue: true, contextId})).result?.value; } catch (error) { worlds.delete(frameId); if (attempt) throw error; }
  }
  return null;
}

// Facts of the direct child frames folded into the main page's: counts summed, empty required boxes mapped from the frame's own viewport onto the main one.
// Why (28 Oct 2026, B follow-up 3, Gitar on #2354): an application form in an iframe showed 0 fields. A frame on another site runs in its own process: the page's frame tree does not
// list it and its world cannot be made from here (measured 28 Oct 2026, site isolation on), so it is read over its own target's session (frames.targets) and placed by the parent's box for it.
// A frame that cannot be read is skipped.
async function withFrames(cdp, main, {worlds = new Map(), targets = async () => []} = {}) {
  const tree = await cdp.send('Page.getFrameTree').catch(() => null);
  const children = tree?.frameTree?.childFrames || [], mains = children.length ? await mainWorlds(cdp) : new Map();
  const separate = await targets().catch(() => []);
  for (const id of worlds.keys()) if (!children.some(({frame}) => frame.id === id)) worlds.delete(id);
  const sources = [...children.map(({frame}) => ({id: frame.id, read: () => readInWorld(cdp, worlds, frame.id, mains)})),
    ...separate.map(target => ({id: target.id, read: async () => (await target.cdp.send('Runtime.evaluate', {expression: PAGE_FACTS, returnByValue: true})).result?.value}))];
  if (!sources.length) return main;
  const size = await cdp.send('Runtime.evaluate', {expression: '[innerWidth || 1, innerHeight || 1]', returnByValue: true}).catch(() => null);
  const [W, H] = Array.isArray(size?.result?.value) ? size.result.value : [1, 1];
  const r4 = n => Math.round(n * 1e4) / 1e4, merged = {...main, left: [...main.left]};
  for (const source of sources) {
    try {
      const {backendNodeId} = await cdp.send('DOM.getFrameOwner', {frameId: source.id});
      const {model} = await cdp.send('DOM.getBoxModel', {backendNodeId});
      const [x0, y0, , , x1, y1] = model.content;
      const facts = await source.read();
      if (!facts || typeof facts !== 'object') continue;
      const [fw, fh] = [x1 - x0, y1 - y0];
      merged.fields += facts.fields;
      merged.filled += facts.filled;
      merged.left.push(...facts.left.map(box => ({label: box.label, ...(box.why ? {why: box.why} : {}), x: r4((x0 + box.x * fw) / W), y: r4((y0 + box.y * fh) / H), w: r4(box.w * fw / W), h: r4(box.h * fh / H)})));
      if (!merged.active) merged.active = facts.active;
    } catch { /* this frame cannot be read: the form judge's ready still gates Submit */ }
  }
  return merged;
}

// The first field of the form with the most answerable fields, scrolled to the top of the view (a site search above the application is a form of one box and a search field: never it); a page with none stays where it is.
export const FIRST_FIELD = `(() => {
  const shown = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const fields = [...document.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=search]), textarea, select, [role=combobox]')].filter(e => !e.disabled && shown(e) && !e.closest('[role=search]'));
  const groups = new Map();
  for (const field of fields) { const home = field.closest('form') || document; groups.set(home, [...(groups.get(home) || []), field]); }
  const best = [...groups.values()].sort((one, two) => two.length - one.length)[0];
  best?.[0].scrollIntoView({block: 'start', behavior: 'instant'});
  return !!best;
})()`;

// The one button whose words are `text` (the form judge's submit_control, copied from the page's own Buttons list), scrolled into view: its centre, or why not.
const BUTTON_AT = text => `(() => {
  const plain = t => String(t ?? '').replace(/\\s+/g, ' ').trim().toLowerCase().slice(0, 80), want = plain(${JSON.stringify(String(text || ''))});
  const found = want && [...document.querySelectorAll('button,input[type=submit],input[type=button],a,[role=button]')]
    .find(e => e.getClientRects().length > 0 && !e.disabled && plain(e.innerText || e.value || e.getAttribute('aria-label')) === want);
  if (!found) return {ok: false, why: 'not_found'};
  found.scrollIntoView({block: 'center', behavior: 'instant'});
  // Our own card takes no hit while this press is made (OURS_BACK gives it back): a mouse press would land on it where it sits over the button.
  const mine = [...document.querySelectorAll('[id^=jobadabra]')].filter(e => !e.inert); mine.forEach(e => { e.inert = true; e.dataset.jpUnder = '1'; });
  const r = found.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y);
  return top && (top === found || found.contains(top)) ? {ok: true, x, y} : {ok: false, why: 'covered'};
})()`;
const OURS_BACK = `document.querySelectorAll('[data-jp-under]').forEach(e => { e.inert = false; delete e.dataset.jpUnder; })`;
// Where a frame's content starts in the page's own view.
async function cornerOf(cdp, frameId) {
  await cdp.send('DOM.enable');
  const {backendNodeId} = await cdp.send('DOM.getFrameOwner', {frameId});
  return (await cdp.send('DOM.getBoxModel', {backendNodeId})).model.content;
}
/**
 * The person's press on the page's own sending button, from the app's Submit: a real mouse press at its centre, so the page and the extension's
 * submit watch see what a hand on the page would make. Called by the app (never from a channel message), with the text the app holds.
 * `frame` ({id, contextId}): the button is in this frame of the page (its place in the page is added to the press). -> {ok: true} or {ok: false, why: 'not_found'|'covered'}.
 */
export async function pressText(cdp, text, frame = null) {
  const inFrame = frame?.contextId ? {contextId: frame.contextId} : {};
  try {
    const {result} = await cdp.send('Runtime.evaluate', {expression: BUTTON_AT(text), returnByValue: true, ...inFrame});
    const at = result?.value;
    if (!at?.ok) return {ok: false, why: at?.why || 'not_found'};
    const [left, top] = frame?.contextId ? await cornerOf(cdp, frame.id) : [0, 0];
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await cdp.send('Input.dispatchMouseEvent', {type, x: at.x + left, y: at.y + top, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1});
    }
    return {ok: true};
  } finally { await cdp.send('Runtime.evaluate', {expression: OURS_BACK, ...inFrame}).catch(() => {}); }   // a page that left after the press has nothing to give back
}

// The fields and file slots by identity, the same for both hand-offs (Playwright's below and the app's own CDP one). Never a password.
// An upload slot's identity, the same when the person chooses a file and when the page is read: its id, else its name, and its title as the extension's upload operator reads it, else the input's own label.
const SLOT_WORDS = `e => {
  const title = globalThis.__jobadabraUpload?.slots?.().find(each => each.input === e)?.title;
  return {slot: e.id || e.name || '', label: String(title || e.labels?.[0]?.innerText || e.getAttribute?.('aria-label') || '').replace(/\\s+/g, ' ').trim().slice(0, 160)};
}`;
// The stay of a file in one input, {id, name, over}: a new one each time a file comes into an empty input (`chosen`: always). The page's own inputs are the one memory of it.
// Why (Codex on #5031, four rounds): the app kept a second list, matched by the slot's label, and the two came apart when a site reset its input or changed the label.
const STAY = `(e, chosen) => {
  const stays = globalThis.__jobadabraFileStays ||= new WeakMap(), file = e.files?.[0], last = stays.get(e);
  if (file && (!last || last.over || chosen)) stays.set(e, {id: Math.random().toString(36).slice(2), name: file.name, over: false});
  else if (file) last.name = file.name;
  else if (last) last.over = true;
  return stays.get(e);
}`;
// Which controls the person emptied by hand, kept by the page from the live view's start (attachLive): a real key or press left it empty. A site's own script that empties a field sends no such event, and a page
// that loaded again has new controls: neither is their doing, so the kept answer stays (lib/kept-theirs.js). Spaces alone are empty, as the kept answers read them (lib/ready-handoff.js snapshotValue).
// Why (#5026, 21 Dec 2026): a reload was told by counting the empty fields, so a person who emptied every field got the old answers back.
const BY_HAND = `(() => {
  const by = globalThis.__jobadabraByHand ||= new WeakSet();
  if (globalThis.__jobadabraHandsSeen) return;
  globalThis.__jobadabraHandsSeen = true;
  addEventListener('input', event => {
    const e = event.composedPath()[0];
    if (event.isTrusted && typeof e?.value === 'string') by[!e.value.trim() && !e.validity?.badInput ? 'add' : 'delete'](e);
  }, true);
})()`;
const EMPTIED = `e => {
  const by = globalThis.__jobadabraByHand;
  if (e.value.trim()) by?.delete(e);
  return !!by?.has(e);
}`;
const snapshotExpression = edits => `(() => {
  const safe = (read, none) => { try { return read(); } catch { return none; } };   // an opaque origin throws on its storage
  // label and shown (16 Dec 2026, owner: Open in my browser "starts a new session from scratch"): the question and the words a person sees, so the person's browser types the
  // same answers back with no AI (desktop/lib/ready-handoff.js answersFromSnapshot); a dropdown shows its option's text, a radio its own label.
  // A label tied to no box names its question too (page/required-mark.js untied); the placeholder is the last resort (A143).
  const said = e => (e.labels?.[0]?.innerText || e.getAttribute('aria-label') || safe(() => globalThis.__jobadabraRequired.untied(e)?.textContent, '') || e.placeholder || '').trim().slice(0, 300);
  // A code the site sent is on no snapshot, nor a robot check's own answer box: neither is kept with the form nor goes to another browser (code-boxes.mjs, lib/kept-secrets.js).
  const boxed = [...document.querySelectorAll('input:not([type=file]):not([type=password]),select,textarea:not([name$="captcha-response"])')], codes = new Set((${codeGroups.toString()})(boxed).flat()), controls = boxed.filter(e => !codes.has(e));
  const usable = e => !e.disabled && !e.readOnly && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'
    && !e.autocomplete?.split(' ').includes('one-time-code') && !e.validity?.badInput && (e.value === '' || e.validity?.valid !== false);
  // Why (20 Dec 2026, the 70% test): a form of several steps on one page holds its later steps hidden and empty; read as emptied, they took away the person's tick and answers of step 2.
  const shows = e => [e, ...(e.labels || [])].some(each => !each.getClientRects || each.getClientRects().length > 0);
  // Who answered and what the answer call read (20 Dec 2026, app-core/src/declared-facts.js): a kept form's own answers are never asked again, an unjudged one of ours once (lib/kept-forms.js).
  const all = e => e.type === 'radio' && e.name ? controls.filter(o => o.type === 'radio' && o.name === e.name && o.form === e.form) : [e];
  // Changed since our fill left it (the value stamped then, page/fill-report.js markFilled): the person's answer now, whatever marks are still on the control. A fill of ours stamps it again.
  const plain = text => String(text ?? '').toLowerCase().replace(/[^\\p{L}\\p{N}]/gu, '');
  // A typed value is compared with every mark in it, spaces and case apart: "1.5" made "15" is the person's change (a longer text than the stamp: lib/kept-theirs.js).
  const same = text => String(text ?? '').normalize('NFC').toLowerCase().replace(/\\s+/gu, '');
  // A menu picked after that stamp carries our pick (data-jobadabra-picked): its shown choice is compared with it instead (an empty search box shows its choice beside it: no change).
  const pick = o => o.getAttribute?.('data-jobadabra-picked') || '';
  const changed = e => all(e).some(o => pick(o) && (o.selectedOptions || o.value) ? plain(o.selectedOptions ? o.selectedOptions[0]?.text : o.value).slice(0, 160) !== pick(o) : o.dataset?.jobadabraGave !== undefined && (o.type === 'radio' ? o.dataset.jobadabraGave !== String(o.checked) : same(o.dataset.jobadabraGave) !== same(String(o.value).slice(0, 160))));
  const ours = e => !changed(e) && (e.defaultChecked || all(e).some(o => pick(o) || o.hasAttribute?.('data-jobadabra-filled') || o.hasAttribute?.('data-jobadabra-typed')));
  const typed = e => e.type !== 'checkbox' && e.type !== 'radio', gone = new Set(controls.filter(typed).filter(${EMPTIED}));   // every control is looked at, also one this read leaves out
  const out = e => safe(() => globalThis.__jobadabraReadBack.wordsOut(e), false);   // a list on "Other" whose words are in no box (page/read-back.js): no answer yet, so a reopened form asks it again
  const fields = (${edits} ? controls.filter(usable) : controls).map(e => ({id: e.id, name: e.name, type: e.type, unseen: shows(e) ? undefined : true, emptied: gone.has(e) || out(e) || undefined, value: e.type === 'checkbox' || e.type === 'radio' ? e.checked : out(e) ? '' : e.value,
      label: e.type === 'radio' ? (e.closest('fieldset')?.querySelector('legend')?.innerText || safe(() => globalThis.__jobadabraFillKit.questionOf(e) || globalThis.__jobadabraRequired.clean(globalThis.__jobadabraRequired.rowTitle(e)), '') || '').trim().slice(0, 300) : said(e),   // a group with no legend: the fill's own reading of its question, so a page that renames its ids is still matched by it (A152)
      ours: ours(e), declares: changed(e) ? '' : all(e).map(o => o.dataset?.jobadabraDeclares || '').find(Boolean) || '', draft: e.dataset?.jobadabraDraft || undefined,   // an answer the AI wrote that nobody has read yet (page/fill-marks.js): a reopened form still says so
      shown: e.tagName === 'SELECT' ? (e.selectedOptions?.[0]?.text || '').trim() : e.type === 'radio' ? said(e) : '',
      picked: e.tagName === 'SELECT' ? e.value !== '' && e.selectedIndex > 0 && !e.selectedOptions?.[0]?.disabled && !e.selectedOptions?.[0]?.hidden && !e.selectedOptions?.[0]?.defaultSelected : undefined}));   // a dropdown on its placeholder or first default is no answer (Claude review on #4819)
  // The questions answered with the page's own buttons, which are no input (page/fill-checks.js choicesNow; without the fill's scripts none is read).
  fields.push(...safe(() => globalThis.__jobadabraFillKit.choicesNow(), []));
  // The boxes as the person left them, in the words the extension's own reader gives (page/fill-checks.js boxWords; without it none is kept): ticked by hand, or cleared where the page or the
  // Consent setting had ticked it, or put back as cleared after a reopening (data-jobadabra-theirs), or set by their own click (setByHand). One the setting ticked is not theirs.
  const words = globalThis.__jobadabraFillKit?.boxWords, byHand = e => safe(() => globalThis.__jobadabraFillKit.setByHand(e), false);
  const boxes = !words ? [] : controls.filter(e => e.type === 'checkbox' && (e.id || e.name) && (byHand(e) || (e.checked ? !('jobadabraTicked' in e.dataset) : 'jobadabraTicked' in e.dataset || 'jobadabraTheirs' in e.dataset || e.defaultChecked)))
    .map(e => ({key: e.id || e.name, value: e.value, words: safe(() => words(e), ''), checked: e.checked, ...(e.dataset.jobadabraGiven ? {given: e.dataset.jobadabraGiven} : {}), ...(e.name ? {name: e.name} : {})})).filter(box => box.words);
  const seen = !words ? [] : controls.filter(e => e.type === 'checkbox' && shows(e)).map(e => e.id || e.name).filter(Boolean);
  // Every box as it stands, whoever set it: what a box the person cleared is compared with (lib/kept-boxes.js provenBoxes).
  const every = !words ? [] : controls.filter(e => e.type === 'checkbox' && (e.id || e.name)).map(e => ({key: e.id || e.name, value: e.value, words: safe(() => words(e), ''), checked: e.checked, ...(byHand(e) ? {hand: true} : {})}));
  // The file slots; \`emptied\`: the id of the last stay of a file in this very input, once the input holds none and the page shows that file's name nowhere (a site that uploads a file may reset its input).
  // Said on every read until a file is back, so a read that failed loses nothing. A page that loaded again or drew the step anew has new inputs, which held nothing.
  const shown = document.body?.innerText || '';
  const files = [...document.querySelectorAll('input[type=file]')].map(e => {
    const file = e.files?.[0], stay = (${STAY})(e);
    return {...(${SLOT_WORDS})(e), name: file?.name || '', size: file?.size || 0, ...(stay && !file && !shown.includes(stay.name) ? {emptied: stay.id} : {})};
  });
  if (${edits}) return {url: location.href, fields, boxes, seen, every, files};
  return {fields, boxes, seen, every, files,
    url: location.href, origin: location.origin,
    local: safe(() => Object.entries(localStorage).map(([name, value]) => ({name, value})), []), session: safe(() => Object.fromEntries(Object.entries(sessionStorage)), {})};
})()`;
const SNAPSHOT = snapshotExpression(false), EDIT_SNAPSHOT = snapshotExpression(true);

const boxesOf = page => (page.boxes ? {boxes: page.boxes, seen: page.seen, every: page.every} : {});
/** Read a hidden tab for hand-off. With edits enabled, return only visible, editable field readings and the file slots, without browser storage. */
export async function handoffOf(cdp, {edits = false} = {}) {
  const {result} = await cdp.send('Runtime.evaluate', {expression: edits ? EDIT_SNAPSHOT : SNAPSHOT, returnByValue: true});
  const page = result?.value;
  if (!page?.url) return null;
  if (edits) return {url: page.url, snapshot: {fields: page.fields, files: page.files, ...boxesOf(page)}};   // the file slots too: a CV the person removed live is kept (Codex on #5031)
  const {cookies = []} = await cdp.send('Network.getCookies', {urls: [page.url]}).catch(() => ({}));
  return {url: page.url, storage: {cookies, origins: [{origin: page.origin, localStorage: page.local}]}, sessionStorage: page.session, snapshot: {fields: page.fields, files: page.files, ...boxesOf(page)}};
}

/** A WebSocket (the `ws` package) as a live-view channel: {send, onMessage, onClose} carrying plain JSON messages. What comes before onMessage is kept and handed over then, in order. */
export function wsChannel(ws) {
  // Why (owner, 24 Dec 2026, his iPhone stayed on "Opening the page"): a phone asks for its questions the moment it connects, while attach() still opens the page's session; nobody listened yet and the ask was lost.
  let early = [], hand = message => early.push(message);
  ws.on('message', raw => { let message; try { message = JSON.parse(raw); } catch { return; } hand(message); });
  return {send: message => ws.readyState === 1 && ws.send(JSON.stringify(message)), onMessage: fn => { hand = fn; const kept = early; early = []; kept.forEach(fn); },
    onClose: fn => ws.on('close', fn)};
}

// Why (18 Dec 2026, #4892): native number and choice controls also change with keys that carry no text.
const EDIT_KEYS = new Set(['Backspace', 'Delete', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);
const canEdit = message => (message.t === 'key' && !message.up && (message.text || EDIT_KEYS.has(message.key))) ||
  (message.t === 'mouse' && message.type === 'mouseReleased' && message.button === 'left');

/** Pure: is this message the person pressing something: the left button going down, or Enter or Space? Typing, moving and scrolling are not. */
export const isPress = message => (message?.t === 'mouse' && message.type === 'mousePressed' && message.button === 'left') || (message?.t === 'key' && !message.up && ['Enter', ' '].includes(message.key));

const LOOK_MS = 2000;   // how long a press waits for the page to say what is under it

// A file just chosen in the live view: its stay is known at once. Why (Codex on #5031): removed as the next action, no read ever saw it there.
export const HOLDS = `function() { (${STAY})(this, true); }`;
// `alone`: no other file input of the page has this one's id or name, so the id alone says which slot it is, whatever its label says now.
export const SLOT_OF = `function() {
  const said = (${SLOT_WORDS})(this), same = [...(this.ownerDocument?.querySelectorAll('input[type=file]') || [])].filter(e => (e.id || e.name) === said.slot);
  return {...said, alone: !!said.slot && same.length === 1};
}`;

/**
 * The live view of one held tab over any channel ({send, onMessage, onClose}: the Mac app's screen now, a phone later) and any CDP session
 * ({send, on, detach}: Playwright's, or the app's own to its hidden browser). Out: {kind: 'first'|'frame', data, w, h} pictures (w/h: the viewport in CSS pixels), {kind: 'needs'} the page's
 * facts (pageFacts), {kind: 'select'} a native dropdown's list to draw, {kind: 'file'} a file chooser to answer. In: mouse and key ({t: 'mouse'|'key'}), {t: 'choose', id, value}, {t: 'file', id, choice}.
 * frameTargets() -> [{id, cdp}] the page's iframes that run in their own process, with their own sessions (lib/frame-targets.js), read for the facts.
 * onEdited() signals input that might change fields after CDP accepted the command. The caller reads the result; no answer is taken from the message.
 * resolveFile(choice) -> a path the APP allows (the person's CVs, a file they picked in the app's own dialog) or null; a path from the channel is never used.
 * watchPress(cdp, message) -> done(why): told what became of each click ('' = it went to the page).
 * onFile({slot, label, alone}, path) tells which upload slot got the person's file (its id or name, and its title as page/upload.js reads it).
 * beforePress(message): asked before the page gets a press (the left button, Enter, Space), at most LOOK_MS; onOpen(say) -> the end: `say({state, reason})` reaches the viewer as {kind: 'press'}. Both: ready-fill/held-press.mjs.
 * Invariant: every page change here follows one message from the person; nothing presses, picks or uploads on its own.
 */
export async function attachLive(channel, cdp, {resolveFile = () => null, frameTargets = async () => [], onEdited = () => {}, onFile = () => {}, beforePress = null, onSend = null, onOpen = () => {}, firstOpen = false, watchPress = null, listFields = false} = {}) {
  const frames = {worlds: new Map(), targets: frameTargets};   // the iframes' worlds, kept for the whole view
  let seq = 0, nextId = 0, swallowRelease = false, lastFacts = '', factsTimer = null, closed = false;
  const selects = new Map(), choosers = new Map();
  const send = (kind, extra) => channel.send({kind, seq: ++seq, at: Date.now(), ...extra});
  const list = listFields ? createFieldList(cdp, {send, onEdited, worlds: mainWorlds}) : null;   // a phone's form (live-fields.mjs): only for the person's own view
  const fail = error => send('error', {data: String(error?.message || error).slice(0, 200)});
  // The page's facts follow its pictures: read at most every FACTS_MS after a frame (the last change is always read), sent only when they differ.
  const readFacts = async () => {
    factsTimer = null;
    const facts = closed ? null : await pageFacts(cdp, frames);
    if (facts && JSON.stringify(facts) !== lastFacts) { lastFacts = JSON.stringify(facts); send('needs', facts); }
    if (!closed) await list?.read();
  };
  const factsSoon = () => { if (!factsTimer && !closed) factsTimer = setTimeout(() => readFacts().catch(() => {}), FACTS_MS); };
  // w/h: the page's viewport in CSS pixels, so a viewer maps a press on its picture back to the page (any picture size).
  // Why (A226, owner live on 0.9.101, 23 Dec 2026: 25 of 25 presses on a scrolled page refused): the screencast's own scrollOffsetY stays 0 in the hidden browser while the page stands at 900.
  // A picture's place is the page's own reading, the one the press is held against, and only when it was the same before the capture (metadata.timestamp) and after it. A170: a picture whose
  // place cannot be proven carries null, so a press on it goes nowhere and a settled picture follows. Guard: test/unit/ready-fill/live-view.test.js, integration/extension/live-scrolled-click.test.mjs.
  let stood = null, lane = Promise.resolve(), settleTimer = null;
  const where = async () => {
    const {cssVisualViewport: view, cssContentSize: content} = await cdp.send('Page.getLayoutMetrics').catch(() => ({}));
    return view ? {x: view.pageX || 0, y: view.pageY || 0, w: view.clientWidth || 0, h: view.clientHeight || 0, shape: `${Math.round(view.clientWidth || 0)}x${Math.round(view.clientHeight || 0)}|${Math.round(content?.height || 0)}`, at: Date.now() / 1000} : null;   // shape: the viewport's size and the page's length (live press, e03f0dca)
  };
  const samePlace = (a, b) => !!a && !!b && Math.abs(a.x - b.x) <= 2 && Math.abs(a.y - b.y) <= 2;
  const settleSoon = () => { clearTimeout(settleTimer); if (!closed) settleTimer = setTimeout(() => picture().catch(fail), SETTLE_MS); };
  cdp.on('Page.screencastFrame', frame => {
    const at = Date.now(), ack = () => cdp.send('Page.screencastFrameAck', {sessionId: frame.sessionId}).catch(() => {});
    lane = lane.then(async () => {
      const now = await where(), still = samePlace(stood, now) && frame.metadata?.timestamp > stood.at;
      stood = now;
      // Why (live press, owner live on 0.9.110, 24 Dec 2026, e03f0dca): the screencast's metadata size is no more the page's than its scroll was (A226); a picture's size is the viewport the guard reads.
      send('frame', {at, data: frame.data, w: now?.w || frame.metadata?.deviceWidth || 0, h: now?.h || frame.metadata?.deviceHeight || 0, sx: still ? now.x : null, sy: still ? now.y : null, shape: still ? now.shape : null});
      if (!still) settleSoon();
      factsSoon();
      await ack();
    }).catch(fail);
    return lane;
  });
  cdp.on('Page.fileChooserOpened', ({backendNodeId, mode}) => { const id = ++nextId; choosers.clear(); choosers.set(id, backendNodeId); send('file', {id, multiple: mode === 'selectMultiple'}); });
  await cdp.send('Page.enable').catch(() => {});
  for (const [method, params] of [['Page.addScriptToEvaluateOnNewDocument', {source: BY_HAND}], ['Runtime.evaluate', {expression: BY_HAND}]]) cdp.send(method, params).catch(() => {});   // before the first key can go in; a page slow to answer holds nothing up
  await cdp.send('Page.setInterceptFileChooserDialog', {enabled: true}).catch(() => {});   // a hidden browser opens no dialog: the viewer is asked instead
  // Why (21 Dec 2026, A80 met live): the fill leaves the held page wherever its last field was, so a ready form was first shown at its end (an optional survey, empty). The first time a session's view opens it starts at the
  // first answer; every later opening keeps the place the person left (same page, nothing reloaded).
  if (firstOpen) await cdp.send('Runtime.evaluate', {expression: FIRST_FIELD}).catch(() => {});
  // -> the objectId of the native <select> under (x, y), or null
  const selectAt = async (x, y) => {
    // Why (owner, 24 Dec 2026, his iPhone: a dropdown further down the page did not open): Chrome counts this place from the top of the whole page, a press from the top of what is shown.
    const now = await where();
    const {backendNodeId} = await cdp.send('DOM.getNodeForLocation', {x: Math.round(x + (now?.x || 0)), y: Math.round(y + (now?.y || 0)), includeUserAgentShadowDOM: false}).catch(() => ({}));
    if (!backendNodeId) return null;
    const {object} = await cdp.send('DOM.resolveNode', {backendNodeId}).catch(() => ({}));
    if (!object?.objectId) return null;
    const {result} = await cdp.send('Runtime.callFunctionOn', {objectId: object.objectId, functionDeclaration: SELECT_OF}).catch(() => ({}));
    return result?.objectId || null;
  };
  const onInput = async (backendNodeId, functionDeclaration) => {
    const {object} = await cdp.send('DOM.resolveNode', {backendNodeId}).catch(() => ({}));
    return object?.objectId ? cdp.send('Runtime.callFunctionOn', {objectId: object.objectId, functionDeclaration, returnByValue: true}).catch(() => ({})) : {};
  };
  const slotOf = async backendNodeId => {
    const {result} = await onInput(backendNodeId, SLOT_OF);
    return {slot: String(result?.value?.slot || ''), label: String(result?.value?.label || ''), alone: result?.value?.alone === true};
  };
  const choose = async message => {
    const objectId = selects.get(message.id); selects.delete(message.id);
    if (!objectId || typeof message.value !== 'string') return;
    const {result} = await cdp.send('Runtime.callFunctionOn', {objectId, functionDeclaration: CHOOSE, arguments: [{value: message.value}], returnByValue: true});
    if (result?.value === true) onEdited();
  };
  const setFile = async message => {
    const backendNodeId = choosers.get(message.id); choosers.delete(message.id);
    const file = backendNodeId && message.choice ? await resolveFile(message.choice) : null;
    if (!file) return;
    const slot = await slotOf(backendNodeId);   // before the file goes in: a page may take the file and drop the input
    await cdp.send('DOM.setFileInputFiles', {files: [file], backendNodeId});
    await onInput(backendNodeId, HOLDS);
    onFile(slot, file);
  };
  const paste = async text => {
    const reason = await pasteIntoField(cdp, text);
    if (reason) send('paste-rejected', {reason});
    else onEdited();
  };
  // The native <select> under a press, with its options, or null: also when the page has not said so within LOOK_MS (the press then goes to the page as any other).
  const listAt = async ({x, y}) => {
    const objectId = await selectAt(x, y);
    if (!objectId) return null;
    const {result} = await cdp.send('Runtime.callFunctionOn', {objectId, functionDeclaration: OPTIONS_OF, returnByValue: true});
    return {objectId, options: result?.value};
  };
  // A press on a native <select> sends its list to the viewer and keeps the press and its release from the page. -> whether it was one
  const listUnder = async message => {
    let timer = null;
    const late = new Promise(done => { timer = setTimeout(() => done(null), LOOK_MS); });
    const list = await Promise.race([listAt(message), late]).finally(() => clearTimeout(timer));
    if (!list) return false;
    const id = ++nextId; selects.clear(); selects.set(id, list.objectId); swallowRelease = true;
    send('select', {id, ...list.options});
    return true;
  };
  // Why (21 Dec 2026, continue run 50726006330): the viewer sends a press and its release without waiting between them, and a press first asks the page what is under it. On a slow page the
  // release, or the next key, went by before its press and the click was lost. What the person does after a press waits for that answer, so the page gets it in their order; at most LOOK_MS, so a page that never answers cannot hold the rest back.
  const pressSaid = async message => {
    if (!beforePress) return;
    let timer = null;
    await Promise.race([Promise.resolve(beforePress(message)).catch(fail), new Promise(done => { timer = setTimeout(done, LOOK_MS); })]).finally(() => clearTimeout(timer));
  };
  // Why (A170, safety, owner live on 0.9.93, 22 Dec 2026): the page scrolled after the picture the person pressed on, and the press hit Submit. A press says where its picture was (sx, sy);
  // a page that stands elsewhere takes nothing, and the viewer is told. -> null when the press may go, else the two places (A226: the log held neither, so no cause could be named).
  const movedSince = async message => {
    if (message.t !== 'mouse' || message.sx === undefined) return null;
    const proven = Number.isFinite(message.sx) && Number.isFinite(message.sy), now = await where();
    const reshaped = !!message.shape && !!now && message.shape !== now.shape;   // the same scroll, another page: resized, or a block opened or closed above
    if (proven && samePlace(now, {x: message.sx, y: message.sy}) && !reshaped) return null;   // a page that cannot say where it is takes nothing
    swallowRelease = true;
    send('moved');
    picture().catch(fail);   // A226: what the person sees is brought up to the page at once, never left for the next repaint
    return {why: !proven ? 'picture-unsettled' : !now ? 'page-unread' : reshaped ? 'page-changed' : 'page-scrolled', ...(proven ? {pictureX: message.sx, pictureY: message.sy} : {}), ...(now ? {pageX: now.x, pageY: now.y} : {})};
  };
  // The page as it stands, with the place in it the guard above reads: the first thing a viewer is shown, and what a dropped press or an unproven frame brings.
  const picture = async () => {
    const before = await where();
    const {data} = await cdp.send('Page.captureScreenshot', {format: 'jpeg', quality: 60});
    const now = await where(), still = samePlace(before, now);
    stood = now;
    send('first', {data, w: now?.w || 0, h: now?.h || 0, sx: still ? now.x : null, sy: still ? now.y : null, shape: still ? now.shape : null});
    if (!still && now) settleSoon();
  };
  const lookFirst = async message => {   // -> whether the press goes no further: dropped, or the viewer drew a list instead
    const said = message.t === 'mouse' ? watchPress?.(cdp, message) : null;   // the Mac app's one log line per click (lib/press-log.js)
    const moved = await movedSince(message);
    if (moved) { const {why, ...places} = moved; said?.(why, places); return true; }
    if (message.t === 'mouse' && await listUnder(message)) { said?.('list-drawn-here'); return true; }
    await pressSaid(message);
    said?.();
    return false;
  };
  let looking = null;   // the last press's question while it is open
  const itsTurn = async () => { try { await looking; } catch { /* its own press reports the failure */ } };
  const handle = async message => {
    if (message?.t === 'paste') { if (looking) await itsTurn(); return paste(message.text); }
    if (message?.t === 'ping') return channel.send({kind: 'pong', id: message.id});
    if (message?.t === 'send') return onSend?.();   // a held form only (held-press.mjs); it answers as {kind: 'press'}
    if (['fields', 'set', 'look'].includes(message?.t)) return list?.handle(message);
    if (message?.t === 'choose') return choose(message);
    if (message?.t === 'file') return setFile(message);
    if (isPress(message)) {
      const mine = looking = itsTurn().then(() => lookFirst(message));
      try { if (await mine) return; } finally { if (looking === mine) looking = null; }
    } else if (looking) await itsTurn();
    if (message?.t === 'mouse' && message.type === 'mouseReleased' && swallowRelease) { swallowRelease = false; return; }
    const call = inputToCdp(message);
    if (call) {
      await cdp.send(...call);
      if (canEdit(message)) onEdited();
    }
  };
  channel.onMessage(message => handle(message).catch(fail));
  const left = onOpen(state => { if (!closed) send('check' in state ? 'check' : 'press', state); });
  channel.onClose(() => { closed = true; left?.(); clearTimeout(factsTimer); clearTimeout(settleTimer); cdp.send('Page.stopScreencast').catch(() => {}); cdp.detach().catch(() => {}); });
  // Why (21 Dec 2026, the own window's test on a busy Mac): the listening came after the first picture and the read of the page's facts, so a press made as soon as the picture showed was lost.
  await picture();
  await readFacts();
  if (closed) return;   // the viewer left meanwhile: its connection is gone
  await cdp.send('Page.startScreencast', {format: 'jpeg', quality: 60, everyNthFrame: 1});
}

// ws: a WebSocket (the `ws` package); page: the held tab (Playwright). Ready to send's server (main.mjs) calls this.
export async function attach(ws, page, options = {}) {
  const channel = wsChannel(ws), cdp = await page.context().newCDPSession(page);   // the channel first: it keeps what is said meanwhile
  await wholePage(cdp).catch(() => {});
  return attachLive(channel, cdp, options);
}
const BARS = 180;   // more than the bars of any window
/** Why (24 Dec 2026, first live view from Cloudflare): the page was 720 pixels high in a window of 720, whose own bars left 581, so a live picture never showed the last 139 and nothing there could be pressed. The page keeps its size. */
async function wholePage(cdp) {
  const {result} = await cdp.send('Runtime.evaluate', {expression: 'innerHeight', returnByValue: true}), {windowId, bounds} = await cdp.send('Browser.getWindowForTarget');
  if (bounds.height < result.value + BARS) await cdp.send('Browser.setWindowBounds', {windowId, bounds: {height: result.value + BARS}});
}

// The hand-off for a held tab. The snapshot has field identity and value, never read back anywhere but the owner's own browser.
export async function handoff(page) {
  const {fields, files, session} = await page.evaluate(SNAPSHOT);
  return {url: page.url(), storage: await page.context().storageState(), sessionStorage: session, snapshot: {fields, files}};
}

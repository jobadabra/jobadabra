// What a held form's page says to each question, for the review before Send, and the person's correction of one answer in it (owner, 21 Dec 2026: "there should be a review of the session.
// See all the form fields (answers)"). Read from the page itself each time, never from what a fill meant to write. Any CDP session of the tab ({send}), its iframes on another site by their own.
// Invariants: a password, a one-time code or a hidden field is never read; a control whose answer cannot be told says so (`readable: false`), never a guess; a correction goes only into the one
// control that still asks the same question, as real input, and is read back; nothing here presses a button of the page.
// Guard: integration/extension/form-answers.test.mjs (a real browser, a local form).

import {codeGroups} from './code-boxes.mjs';
import {HOLDS, SLOT_OF, mainWorlds} from './live.mjs';

/* global document, getComputedStyle, HTMLInputElement, HTMLTextAreaElement, HTMLSelectElement, NodeFilter */
/**
 * In the page (serialised whole, no closure). `ask`: null to read; {at, label, value?} for the control at that place: made ready for typing, picked or ticked.
 * `ask.slot`: hand back the file box itself (null when it is not one any more).
 * -> the rows, or for an `ask` 'type' (focused and selected: the caller types), 'set', 'gone' (another question stands there now) or 'refused'.
 */
// clean-code-ok: Why (21 Dec 2026): it runs inside the page, sent there as one piece, so its helpers cannot leave it; each is a few lines.
function inPage(ask, codeGroups) {
  const flat = text => String(text ?? '').replace(/\s+/g, ' ').trim(), plain = text => flat(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const roots = [document];
  for (const root of roots) { const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT); for (let node = walk.nextNode(); node; node = walk.nextNode()) if (node.shadowRoot && !String(node.id).startsWith('jobadabra')) roots.push(node.shadowRoot); }   // our own panels are never the form (A107)
  const seen = e => [e, ...(e.labels || [])].some(one => one.getClientRects().length > 0) && getComputedStyle(e).visibility !== 'hidden';
  const secret = e => e.type === 'password' || String(e.autocomplete || '').split(' ').some(word => word === 'one-time-code' || word.endsWith('password'));
  const boxes = roots.flatMap(root => [...root.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]), select, textarea, [contenteditable=true], [contenteditable=""], [role=combobox]:not(input):not(select), button[aria-haspopup=listbox]')]).filter(e => seen(e) || e.type === 'file'), codes = new Set(codeGroups(boxes).flat()), controls = boxes.filter(e => !secret(e) && !codes.has(e));   // a code the site sent is never read (code-boxes.mjs)
  const units = [], groups = new Map();
  for (const e of controls) {
    // Why (A107, 22 Dec 2026): a yes/no pair whose buttons share no name was asked twice. A radio alone under its name belongs to the group it stands in.
    const alone = e.type === 'radio' && !controls.some(o => o !== e && o.type === 'radio' && e.name && o.name === e.name && o.form === e.form);
    const key = alone ? e.closest('fieldset, [role=radiogroup]') || '' : ['radio', 'checkbox'].includes(e.type) && e.name ? `${e.type}\n${e.name}\n${e.form?.id || ''}` : '';
    if (key && groups.has(key)) { groups.get(key).push(e); continue; }
    const unit = [e]; units.push(unit); if (key) groups.set(key, unit);
  }
  // Questions answered with the page's own buttons (Yes/No, drawn radios) are no control: the fill's own reader names each and what is chosen (page/fill-checks.js choicesNow); without it none is read.
  const kit = globalThis.__jobadabraFillKit, chosen = new Map();
  try { for (const each of kit?.choicesNow?.() || []) { const group = kit.radioOps.groupOf(each.id.slice(5)); if (group && !controls.some(e => group.contains(e))) chosen.set(group, each); } } catch { /* a page mid-redraw: the next read has them */ }
  for (const group of chosen.keys()) units.push([group]);
  // The upload fields as the fill's own operator reads them (page/upload.js): what each asks for, and the file it shows, also when the page took the file and dropped its box.
  const upload = globalThis.__jobadabraUpload, slots = (() => { try { return upload?.slots?.() || []; } catch { return []; } })(), fileChips = new Map();
  const shownFile = slot => [...(slot.input?.files || [])].map(file => file.name).join(' · ') || (slot.filled ? [...(globalThis.__jobadabraAttached || [])].find(name => String(slot.el.innerText || '').includes(name)) || globalThis.__jobadabraReadBack?.namesIn?.(slot.el.innerText)?.[0] || '' : '');
  // The upload field a box belongs to: its own, or for a text box ("Enter manually") the one field it stands with, never past another question.
  const slotOf = e => { if (e.type === 'file') return slots.find(slot => slot.input === e); if (e.tagName !== 'TEXTAREA') return null;
    for (let near = e.parentElement, up = 0; near && up < 6; near = near.parentElement, up += 1) { if (controls.some(o => o !== e && o.type !== 'file' && near.contains(o))) return null; const with_ = slots.filter(slot => near.contains(slot.input || slot.trigger || slot.el)); if (with_.length) return with_.length === 1 ? with_[0] : null; } return null; };
  // What it asks for; a field whose own words were pushed away by the box it opened is told by the name of the group it stands in.
  const docOf = slot => {
    if (!slot) return '';
    const known = globalThis.__jobadabraAliases || [], group = (slot.input || slot.trigger || slot.el).closest('fieldset, [role=group]'), named = () => group && (byIds(group, 'aria-labelledby') || flat(group.getAttribute('aria-label')) || flat(group.querySelector('legend')?.innerText));
    return ({resume: 'cv', cover_letter: 'letter'})[upload.meaningOf(slot, known) || upload.fileKind(named() || '', known)] || '';
  };
  for (const slot of slots) if (slot.filled && !slot.input && shownFile(slot) && !controls.some(e => slot.el.contains(e))) { fileChips.set(slot.el, slot); units.push([slot.el]); }
  units.sort(([a], [b]) => (a === b ? 0 : a.getRootNode() !== b.getRootNode() ? 0 : a.compareDocumentPosition(b) & 4 ? -1 : 1));
  // A title the page draws in a sibling block, no <label> (page/fill-labels.js blockTitle): the fill's own reader finds it; '' when it only has the field's name to give.
  const fillKitLabel = e => { try { const text = flat(kit?.labelOf?.(e)); return text && text !== flat(e.name) && text !== e.id ? text : ''; } catch { return ''; } };
  const wordsOf = node => { const copy = node?.cloneNode(true); copy?.querySelectorAll('select,option,input,textarea,button').forEach(each => each.remove()); return flat(copy?.textContent); };
  const byIds = (e, name) => flat(String(e.getAttribute(name) || '').split(/\s+/).filter(Boolean).map(id => wordsOf(e.getRootNode().getElementById?.(id))).join(' '));
  // The question of one control: its <label>s, the words it points to, its own name.
  const own = e => flat([...(e.labels || [])].map(wordsOf).join(' ')) || byIds(e, 'aria-labelledby') || flat(e.getAttribute('aria-label')) || flat(globalThis.__jobadabraRequired?.untied?.(e)?.textContent) || flat(e.placeholder) || fillKitLabel(e) || flat(e.name);
  const question = unit => { const [e] = unit, set = e.closest('fieldset, [role=radiogroup], [role=group]'); return ((unit.length > 1 || e.type === 'radio') && (flat(set?.querySelector('legend')?.innerText) || (set && (byIds(set, 'aria-labelledby') || flat(set.getAttribute('aria-label')))))) || own(e); };
  const label = unit => (fileChips.has(unit[0]) ? fileChips.get(unit[0]).title : chosen.has(unit[0]) ? flat(chosen.get(unit[0]).label) : question(unit)).slice(0, 8000);
  const required = unit => unit.some(e => e.required || e.getAttribute('aria-required') === 'true' || e.closest('[role=radiogroup]')?.getAttribute('aria-required') === 'true');
  // A menu drawn by the page keeps its choice beside its empty search box: read only where the choice our fill picked still stands there (page/fill-marks.js), else it cannot be told.
  const menu = e => e.getAttribute('role') === 'combobox' || e.hasAttribute('aria-haspopup') || e.hasAttribute('data-jobadabra-picked');
  const beside = e => {
    const pick = e.getAttribute('data-jobadabra-picked') || '';
    for (let box = e, up = 0; pick && box && up < 6; box = box.parentElement, up += 1) { const line = String(box.innerText || '').split('\n').map(flat).find(each => plain(each).slice(0, 160) === pick); if (line) return line; }
    return '';
  };
  // A choice the person made themselves carries no mark of ours: the menu draws it as a chip beside its empty box. Looked for only in the box's own area (no other field lives there).
  const CHIP = '[class*=single-value], [class*=multi-value]';
  const chips = e => {
    for (let box = e.parentElement, up = 0; box && up < 4 && [...box.querySelectorAll('input:not([type=hidden]):not([aria-hidden=true]), select, textarea')].every(each => each === e); box = box.parentElement, up += 1) {
      const found = [...box.querySelectorAll(CHIP)].filter(one => !one.parentElement.closest(CHIP)).map(one => flat(one.innerText)).filter(Boolean);
      if (found.length) return found.join(' · ');
    }
    return '';
  };
  // clean-code-ok: Why (21 Dec 2026): one line per kind of control, each returning at once; a split would only scatter that list.
  const said = unit => {
    const [e] = unit;
    if (fileChips.has(e)) return {kind: 'page', value: shownFile(fileChips.get(e)), doc: docOf(fileChips.get(e))};
    if (chosen.has(e)) return {kind: 'page', value: flat(chosen.get(e).value)};
    // Buttons that share no name do not switch each other off, so a click from here could leave two chosen: shown, and changed only in the live page (review on #5138).
    if (e.type === 'radio' && unit.some(one => !e.name || one.name !== e.name)) return {kind: 'page', value: unit.filter(one => one.checked).map(own).join(' · ')};
    if (e.type === 'radio') return {kind: 'choice', value: own(unit.find(one => one.checked) || {labels: [], getAttribute: () => ''}), options: unit.map(own)};
    if (e.type === 'checkbox' && unit.length > 1) return {kind: 'page', value: unit.filter(one => one.checked).map(own).join(' · ')};
    if (e.type === 'checkbox') return {kind: 'tick', value: e.checked ? 'on' : ''};
    if (e.type === 'file') { const slot = slotOf(e); return {kind: 'file', value: [...(e.files || [])].map(file => file.name).join(' · ') || (slot ? shownFile(slot) : ''), ...(docOf(slot) ? {doc: docOf(slot)} : {})}; }
    if (e.tagName === 'SELECT') return e.multiple ? {kind: 'page', value: [...e.selectedOptions].map(one => flat(one.text)).join(' · ')}
      : {kind: 'choice', value: e.value === '' ? '' : flat(e.selectedOptions[0]?.text), options: [...e.options].filter(one => !one.disabled && one.value !== '').map(one => flat(one.text))};
    if (e.isContentEditable) return {kind: 'page', value: String(e.innerText || '').trim()};
    // Text typed in a search box whose list is still open is no answer until a choice is picked (A147).
    if (menu(e)) { const value = (e.tagName === 'INPUT' && e.getAttribute('aria-expanded') === 'true' ? '' : flat(e.value)) || beside(e) || chips(e); return {kind: 'page', value, readable: !!value, ...(value ? {} : {shape: e.tagName === 'INPUT' ? 'menu-input' : e.tagName === 'BUTTON' ? 'menu-button' : 'menu-box'})}; }
    const doc = docOf(slotOf(e));
    return {...(doc ? {doc} : {}), kind: e.tagName === 'TEXTAREA' ? 'long' : e.type === 'number' ? 'number' : ['date', 'month', 'week', 'time', 'datetime-local'].includes(e.type) ? 'date' : 'text', value: String(e.value), type: e.type};
  };
  const row = (unit, at) => {
    const {readable = true, ...answer} = said(unit), locked = unit.every(e => e.disabled || e.readOnly), file = unit[0].type === 'file';
    return {at, label: label(unit), required: required(unit), readable: file && !answer.value ? required(unit) === false : readable, ...(file && !answer.value ? {shape: 'file'} : {}), ...answer, ...(locked ? {kind: 'page'} : {})};
  };
  if (!ask) return units.map(row).filter(each => each.label);
  const unit = units[ask.at], [e] = unit || [];
  if (!unit || label(unit) !== ask.label) return ask.slot ? null : 'gone';
  if (ask.slot) return e.type === 'file' ? e : null;
  const {kind, options} = row(unit, ask.at), value = String(ask.value ?? '');
  const hears = () => { for (const name of ['input', 'change']) e.dispatchEvent(new Event(name, {bubbles: true})); };
  const put = (proto, next) => { Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(e, next); if (!next) (globalThis.__jobadabraByHand ||= new WeakSet()).add(e); hears(); return 'set'; };
  for (const one of unit) (globalThis.__jobadabraTouched ||= new Set()).add(one.type === 'radio' ? one.id || `${one.name}=${one.value}` : one.id || one.name || '');   // the person's answer from the app: theirs, also when it is what stood there (by-hand.mjs UNTOUCHED)
  if (kind === 'choice') {
    if (value && options.filter(one => one === value).length !== 1) return 'refused';
    if (e.type === 'radio') { const one = unit.find(each => own(each) === value); if (!one) return 'refused'; if (!one.checked) one.click(); return 'set'; }
    const option = [...e.options].find(one => (value ? !one.disabled && flat(one.text) === value : one.value === ''));
    return option ? put(HTMLSelectElement, option.value) : 'refused';
  }
  if (kind === 'tick') { if (e.checked !== !!value) e.click(); return 'set'; }
  if (kind === 'date' || (!value && ['text', 'long', 'number'].includes(kind))) return put(e.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement, value);
  if (!['text', 'long', 'number'].includes(kind)) return 'refused';   // a file, several answers or a menu the page draws: only the live page takes it
  e.scrollIntoView({block: 'center'}); e.focus(); e.select();
  return e.getRootNode().activeElement === e ? 'type' : 'refused';
}

const call = ask => `(${inPage.toString()})(${JSON.stringify(ask ?? null)}, ${codeGroups.toString()})`;
const run = async (place, ask) => (await place.cdp.send('Runtime.evaluate', {expression: call(ask), returnByValue: true, ...(place.contextId ? {contextId: place.contextId} : {})}))?.result?.value;

/** The documents a tab's form may stand in: the page, its own iframes, then those of another site (`targets`: lib/frame-targets.js list). `id` names one across reads of the same page. */
export async function places(cdp, targets) {
  const tree = await cdp.send('Page.getFrameTree').catch(() => null), found = [{id: 'page', cdp}];
  const children = tree?.frameTree?.childFrames || [], mains = children.length ? await mainWorlds(cdp) : new Map();
  for (const {frame} of children) {
    // Why (21 Dec 2026, Codex on #5083): an isolated world cannot see the fill kit, so a frame's page-button answers and sibling titles were lost; the isolated world stays as the way in when the main one is not told.
    const contextId = mains.get(frame.id) || (await cdp.send('Page.createIsolatedWorld', {frameId: frame.id, worldName: 'jobadabra-review'}).catch(() => null))?.executionContextId;
    if (contextId) found.push({id: frame.id, cdp, contextId});
  }
  for (const target of await targets().catch(() => [])) if (!found.some(place => place.id === target.id)) found.push({id: target.id, cdp: target.cdp});
  return found;
}

/**
 * Every question of the open page with the answer that stands in it, in the page's order: [{id, label, kind, value, readable, required, options?, type?}], or null when the page itself did not answer.
 * kind: text | long | number | date | choice | tick (value 'on' or '') | file (its name) | page (only the live page can change it). An empty value is an empty field; `readable: false` is one we cannot tell.
 */
export async function readAnswers(cdp, {targets = async () => []} = {}) {
  const rows = [];
  for (const place of await places(cdp, targets)) {
    const read = await run(place).catch(() => null);
    if (!Array.isArray(read)) { if (place.id === 'page') return null; continue; }
    rows.push(...read.map(({at, ...row}) => ({id: `${place.id}:${at}`, ...row})));
  }
  return rows;
}

/**
 * The person's correction: `value` ('' empties it) into the control `id`, which must still ask `label`. -> {ok: true, value} with what the page holds now, or {ok: false, why: 'gone' | 'refused'}.
 */
export async function setAnswer(cdp, {id, label, value}, {targets = async () => []} = {}) {
  const cut = String(id).lastIndexOf(':'), at = Number(String(id).slice(cut + 1)), place = (await places(cdp, targets)).find(each => each.id === String(id).slice(0, cut));
  if (!place) return {ok: false, why: 'gone'};
  const done = await run(place, {at, label, value}).catch(() => 'gone');
  if (done === 'type') await place.cdp.send('Input.insertText', {text: String(value)});
  else if (done !== 'set') return {ok: false, why: done === 'refused' ? 'refused' : 'gone'};
  const now = (await run(place).catch(() => null))?.find(row => row.at === at);
  if (!now || now.label !== label) return {ok: false, why: 'gone'};
  return same(now.value, value) ? {ok: true, value: now.value} : {ok: false, why: 'refused', value: now.value};
}
/**
 * The person's file `file` (a path on this computer) into the file box `id`, which must still ask `label`. `onSlot(slot)`: which box it was (live.mjs SLOT_OF), told before the file goes in: a page
 * may take the file and drop the box. -> {ok} | {ok: false, why: 'gone'}.
 */
export async function setFile(cdp, {id, label}, file, {targets = async () => [], onSlot = () => {}} = {}) {
  const cut = String(id).lastIndexOf(':'), place = (await places(cdp, targets)).find(each => each.id === String(id).slice(0, cut));
  const box = place && (await place.cdp.send('Runtime.evaluate', {expression: call({at: Number(String(id).slice(cut + 1)), label, slot: true}), ...(place.contextId ? {contextId: place.contextId} : {})}).catch(() => null))?.result;
  if (!box?.objectId) return {ok: false, why: 'gone'};
  const on = {objectId: box.objectId}, slot = (await place.cdp.send('Runtime.callFunctionOn', {...on, functionDeclaration: SLOT_OF, returnByValue: true}).catch(() => null))?.result?.value;
  await place.cdp.send('DOM.setFileInputFiles', {files: [file], ...on});
  await place.cdp.send('Runtime.callFunctionOn', {...on, functionDeclaration: HOLDS}).catch(() => {});   // the hand-off's own mark of which stay of a file this is (live.mjs)
  onSlot({slot: String(slot?.slot || ''), label: String(slot?.label || ''), alone: slot?.alone === true});
  return {ok: true};
}
// The site may space or group what was typed ("72000" → "72,000"): the same letters, digits and signs are the same answer; "1.5" and "15" are not.
const same = (a, b) => { const bare = text => String(text ?? '').normalize('NFC').replace(/[\s,'’]/gu, '').toLowerCase(); return bare(a) === bare(b); };

/** Pure: the questions whose answer is not the one the person was shown: a changed value, a new question, one that is gone. `shown`, `now`: rows of readAnswers. -> [label]. */
export function changedSince(shown = [], now = []) {
  const before = byQuestion(shown), after = byQuestion(now);
  const differs = [...after].filter(([key, row]) => !before.has(key) || before.get(key).value !== row.value || before.get(key).readable !== row.readable);
  return [...new Set([...differs, ...[...before].filter(([key]) => !after.has(key))].map(([, row]) => row.label))];
}
// By its words and which of them it is (two "Employer" boxes are two questions), never by its place: a question the site adds in the middle moves every place after it.
function byQuestion(rows) {
  const times = new Map(), keyed = new Map();
  for (const row of rows) { const nth = (times.get(row.label) || 0) + 1; times.set(row.label, nth); keyed.set(`${nth}\n${row.label}`, row); }
  return keyed;
}

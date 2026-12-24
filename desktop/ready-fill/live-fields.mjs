// The form of a held page as a list, for a phone: every question with its answer, read from the page itself, and the person's own change of one of them put back into the page.
// Owner, 23 Dec 2026, on the phone's pictures: "Yes, with the 3 changes". Part of the live view (live.mjs), asked for by the viewer ({t: 'fields'}) and given only to the person's own view (held-press.mjs `listFields`).
// Out: {kind: 'fields', fields: [{id, label, type, value, options?, required, left}], area: {x, w} | null} when it changed; {kind: 'set', id, ok} after a change; {kind: 'look', x, w} after a look. In: {t: 'fields'}, {t: 'set', id, value}, {t: 'look'}.
//   area: the form's own column, x and w as shares of the page's width, so a phone shows the form and not the whole desktop page; look: the page scrolled to where the site's check stands (owner, 23 Dec 2026: "Yes, with the 3 changes").
//   type: text | long | number | email | tel | url | date | list (value: the option's) | choice (value: the option's place, '' for none) | tick (value: 'yes' or '') | page (answered in the live page: a site's own list, a file, a password).
// Invariants: a change follows one message of the person and touches one field; it presses no button and no Enter, so nothing can be sent by it (held-press.mjs asks for a press); a password is never read; no answer is logged.
// Guard: integration/extension/live-fields.test.mjs. TODO(AI): a frame that runs in its own process is not listed, only shown in the picture (2026-12-23)
import {CHOOSE, FIELD_UNITS} from './page-fields.mjs';

const MAX_FIELDS = 200, MAX_TEXT = 10000;
// Each question keeps its number while its box lives, so an answer typed on the phone goes into the box it was read from, or nowhere.
const LIST = `(() => {
  if (innerWidth < 100 || innerHeight < 50) return [];
${FIELD_UNITS}
  const kept = globalThis.__jobadabraListed ||= {next: 1, ids: new WeakMap(), units: new Map()};
  const optionText = e => (e.labels?.[0]?.textContent || e.getAttribute('aria-label') || e.value || '').replace(/\\s+/g, ' ').trim().slice(0, 200);
  const typeOf = e => e.tagName === 'TEXTAREA' ? 'long' : e.tagName === 'SELECT' ? (e.multiple ? 'page' : 'list') : listed(e) || e.readOnly ? 'page' : e.type === 'radio' ? 'choice' : e.type === 'checkbox' ? 'tick'
    : ['number', 'email', 'tel', 'url', 'date'].includes(e.type) ? e.type : ['text', 'search'].includes(e.type) ? 'text' : 'page';
  const shownIn = e => { try { return e.type === 'password' ? '' : e.type === 'file' ? ([...e.files].map(f => f.name).length ? [...e.files].map(f => f.name) : read?.namesIn(read.shownSlot(e)?.innerText) || []).join(', ')
    : (listed(e) && read && (e.id || e.name) && read.shownFor(e.id || e.name)) || String(e.value || ''); } catch { return ''; } };
  kept.units.clear();
  return units.slice(0, ${MAX_FIELDS}).map(u => {
    const e = u[0], code = codes.includes(u), type = code ? 'page' : typeOf(e);   // a code the site sent is typed in the live page, and never read here
    if (!kept.ids.has(e)) kept.ids.set(e, kept.next++);
    const n = kept.ids.get(e), full = filled(u);
    kept.units.set(n, u);
    const value = type === 'choice' ? String(u.findIndex(x => x.checked)).replace('-1', '') : type === 'tick' ? (e.checked ? 'yes' : '') : type === 'page' ? (full && !code ? shownIn(e) : '') : String(e.value || '');
    const options = type === 'choice' ? u.map((x, i) => ({value: String(i), text: optionText(x)})) : type === 'list' ? [...e.options].filter(o => !o.disabled && !o.hidden).map(o => ({value: o.value, text: o.text.trim().slice(0, 200)})) : null;
    return {n, label: unitLabel(u), type, value: value.slice(0, ${MAX_TEXT}), ...(options ? {options} : {}), required: required(u), left: required(u) && !full, filled: full};
  });
})()`;
// The column the form stands in: the boxes and labels of the form with the most questions, else the widest frame (a form shown inside one). A search box in the page's header is no part of it.
const AREA = `(() => {
${FIELD_UNITS}
  const forms = new Map();
  for (const u of units) { const form = u[0].closest('form') || document.body; forms.set(form, [...(forms.get(form) || []), ...u]); }
  const most = [...forms.values()].sort((a, b) => b.length - a.length)[0], W = innerWidth || 1;
  const frame = [...document.querySelectorAll('iframe')].filter(shown).sort((a, b) => b.clientWidth - a.clientWidth)[0];
  const rects = (most ? most.flatMap(e => [e, ...(e.labels || [])]) : frame ? [frame] : []).filter(shown).map(e => e.getBoundingClientRect());
  if (!rects.length) return null;
  const x = Math.max(0, Math.min(...rects.map(r => r.left))), end = Math.min(W, Math.max(...rects.map(r => r.right))), share = n => Math.round(n / W * 1e3) / 1e3;
  return end - x > 40 ? {x: share(x), w: share(end - x)} : null;
})()`;
// Where a site's check stands, by structure only (that one stands is the form judge's word, held-press.mjs): the frame of another site nearest to the last button of the page's form, else that button. Scrolled to, never pressed.
const LOOK = `(() => {
${FIELD_UNITS}
  const buttons = [...document.querySelectorAll('form button, form input[type=submit], button, input[type=submit]')].filter(shown), last = buttons.filter(b => b.closest('form')).at(-1) || buttons.at(-1);
  const foreign = e => { try { return !e.contentDocument; } catch { return true; } }, middle = e => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; };
  const frames = [...document.querySelectorAll('iframe')].filter(e => shown(e) && e.clientWidth >= 60 && e.clientHeight >= 40 && foreign(e));
  const to = (last ? frames.sort((a, b) => Math.abs(middle(a) - middle(last)) - Math.abs(middle(b) - middle(last))) : frames)[0] || last;
  if (!to) return null;
  to.scrollIntoView({block: 'center', behavior: 'instant'});
  const r = to.getBoundingClientRect(), W = innerWidth || 1;
  return {x: r.left / W, w: r.width / W};
})()`;
// The box ready for the person's words: focused, all of it selected. A date box takes no typed text, so it is set as a page hears it. -> 'type' | 'done' | ''
const TAKE = `function (n, value) {
  const u = globalThis.__jobadabraListed?.units.get(n), e = u?.[0];
  if (!e?.isConnected || e.disabled || e.readOnly) return '';
  for (const one of u) (globalThis.__jobadabraTouched ||= new Set()).add(one.type === 'radio' ? one.id || one.name + '=' + one.value : one.id || one.name || '');   // the person's own answer (by-hand.mjs UNTOUCHED)
  e.scrollIntoView({block: 'center'});
  if (e.tagName === 'SELECT') return (${CHOOSE}).call(e, value) ? 'done' : '';
  if (e.type === 'radio') { const pick = /^\\d+$/.test(value) ? u[Number(value)] : null; if (!pick?.isConnected || pick.disabled) return ''; if (!pick.checked) pick.click(); return pick.checked ? 'done' : ''; }
  if (e.type === 'checkbox') { if (e.checked !== (value === 'yes')) e.click(); return e.checked === (value === 'yes') ? 'done' : ''; }
  if (e.type === 'date') {
    e.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, value);
    e.dispatchEvent(new Event('input', {bubbles: true})); e.dispatchEvent(new Event('change', {bubbles: true})); e.blur();
    return e.value === value ? 'done' : '';
  }
  if (!['TEXTAREA', 'INPUT'].includes(e.tagName) || ['file', 'password'].includes(e.type) || e.getAttribute('role') === 'combobox') return '';
  globalThis.__jobadabraListed.was = e.value;
  e.focus(); e.select();
  return e.ownerDocument.activeElement === e || e.getRootNode().activeElement === e ? 'type' : '';
}`;
// After the typing: the box is left, as a person leaves it, so the page checks it. -> whether it holds the words: also written the site's own way ("0791234567" as "079 123 45 67"), never the old answer it kept.
const LEAVE = `function (n, value) {
  const asked = globalThis.__jobadabraListed, e = asked?.units.get(n)?.[0];
  if (!e) return false;
  e.blur();
  const plain = text => text.toLowerCase().replace(/[^\\p{L}\\p{N}]/gu, '');
  return e.value.trim() === value.trim() || (e.value !== asked.was && plain(value) !== '' && plain(e.value).includes(plain(value)));
}`;

/** `cdp`: the view's own session; `worlds(cdp)`: the main world of each frame, by frame id (live.mjs mainWorlds); `send(kind, extra)`: to the viewer; `onEdited()`: a field may have changed. -> {read(), handle(message)}; read() sends nothing until the viewer asked for the list. */
export function createFieldList(cdp, {send, worlds: worldsOf, onEdited = () => {}}) {
  let asked = false, last = '', turn = Promise.resolve();
  const worlds = async () => [undefined, ...(await others())];   // the page first, then its frames
  const others = async () => {
    const all = await worldsOf(cdp), tree = await cdp.send('Page.getFrameTree').catch(() => null);
    return (tree?.frameTree?.childFrames || []).map(child => all.get(child.frame.id)).filter(Boolean);
  };
  const run = async (contextId, params) => (await cdp.send('Runtime.evaluate', {returnByValue: true, ...(contextId ? {contextId} : {}), ...params})).result?.value;
  const readAll = async () => {
    const fields = [];
    for (const world of await worlds()) for (const {n, ...field} of await run(world, {expression: LIST}).catch(() => null) || []) fields.push({id: `${world || 0}:${n}`, ...field});   // a frame that is moving on is read the next time
    return fields;
  };
  const read = async (always = false) => {
    if (!asked) return;
    const facts = {fields: await readAll(), area: await run(undefined, {expression: AREA}).catch(() => null) || null}, text = JSON.stringify(facts);
    if (always || text !== last) { last = text; send('fields', facts); }
  };
  const set = async ({id, value}) => {
    const [, world, n] = /^(\d{1,9}):(\d{1,9})$/.exec(String(id)) || [];
    let ok = false;
    if (n && typeof value === 'string' && value.length <= MAX_TEXT) {
      const contextId = Number(world) || undefined, call = fn => run(contextId, {expression: `(${fn})(${n}, ${JSON.stringify(value)})`}).catch(() => '');
      const how = await call(TAKE);
      if (how === 'type') {
        if (value) await cdp.send('Input.insertText', {text: value});
        else for (const type of ['keyDown', 'keyUp']) await cdp.send('Input.dispatchKeyEvent', {type, key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46});
        ok = await call(LEAVE) === true;
      } else ok = how === 'done';
      if (how) onEdited();
    }
    send('set', {id: String(id).slice(0, 24), ok});
    await read(true);   // what the page made of it, also when it refused the words
  };
  const look = async () => { const at = await run(undefined, {expression: LOOK}).catch(() => null); if (at) send('look', at); };
  return {
    read: () => read(),
    handle(message) {
      if (message.t === 'fields') asked = true;
      return turn = turn.catch(() => {}).then(() => (message.t === 'set' ? set(message) : message.t === 'look' ? look() : read(true)));   // one change at a time: two answers typed at once would share the keyboard
    },
  };
}

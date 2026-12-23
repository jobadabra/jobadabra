// Rung 0 of the fill ladder, the page's side (spec docs/superpowers/specs/2026-10-12-fill-ladder.md): the text boxes the fill answered that did not take the answer
// (page/fill.js notes them: "answer given, but the field did not take it") are listed with their spot, so the worker types them again for real (extension/fill-verify.js),
// and each is read back after. Only plain text boxes: never a password, a read-only or disabled box, a menu's search box (combo-click.js owns those) or a select.
// Values stay in the page: the worker gets the text to type for the box it clicks, never a list of values to report. Guard: app-core/test/unit/main/fill-verify.test.js.
(() => {
  if (window.__jobadabraFillVerifyLoaded) { window.__jobadabraRealTypingNew?.(); return; }   // injected again: a new fill starts (extension/fill-tab-inputs.js), its own passes are to come
  window.__jobadabraFillVerifyLoaded = true;
  const D = window.__jobadabraDeep || {all: s => [...document.querySelectorAll(s)], one: s => document.querySelector(s), byId: id => document.getElementById(id)};   // also inside open shadow roots (page/deep-dom.js)
  const notTaken = new Map();   // field (id or name) -> the answer the fill gave it
  const notedAt = new Map();    // field -> when it was noted (the wait for real typing ends, see __jobadabraWaitsRealTyping)
  const WAIT_MS = 60000;        // the fill's real-typing passes (extension/fill-tab-finish.js retryFill, ladder/fill-climb.js) come well within a minute of a note
  const before = new Map();     // field -> its state before the real typing (the attempt log's key)
  const TEXT = 'input:not([type]), input[type=text], input[type=email], input[type=tel], input[type=url], input[type=number], input[type=search], textarea';
  const alnum = text => String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const holds = (el, value) => { const want = alnum(value), now = alnum(el?.value); return !!want && (now === want || now.includes(want)); };
  const byField = field => {
    // The same registry feeds press-real.js. ARIA groups use a prefixed key and menu triggers use their id.
    const group = field.startsWith('aria:');
    const key = group ? field.slice(5) : field;
    const controls = 'input, textarea, select, div[role=combobox], button[role=combobox], button[aria-haspopup=listbox], [role=button][aria-haspopup=listbox]';
    const matches = D.all(group ? '[id], [data-jobadabra-group]' : controls).filter(el =>
      el.id === key || (group ? el.getAttribute('data-jobadabra-group') === key : el.name === key));
    // Why (#4879): typing recovery must never choose between components that reuse an answer key.
    if (matches.length !== 1) {
      notTaken.delete(field);
      notedAt.delete(field);
      return null;
    }
    return matches[0];
  };
  const typable = el => !!el && el.matches(TEXT) && !el.disabled && !el.readOnly && el.getAttribute('role') !== 'combobox'
    && !!el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
  // The fill gave this box an answer and the page did not take it: a bare mark (no value) so the judges' sketch says match "no" (extension/account-fill.js matchOf), a box the fill's own
  // marks would otherwise call untouched. Any answered box, whatever its kind; only the plain text ones are typed again below.
  window.__jobadabraNoteNotTaken = (field, value) => {
    const el = byField(String(field));
    if (el && !el.hasAttribute('data-jobadabra-typed')) el.setAttribute('data-jobadabra-nottaken', '');
    if (el && field && typeof value === 'string' && value.trim()) { notTaken.set(String(field), value); notedAt.set(String(field), Date.now()); }
  };
  // A box a suggest-only widget was handled in (page/fill-menus.js suggestPick: a suggestion chosen, or the box left empty on purpose) is no longer one that "did not take its answer": typing the first text
  // over a chosen place, or into a box the page empties again, would undo or repeat what was just decided.
  window.__jobadabraForgetNotTaken = field => {
    const el = byField(String(field));
    notTaken.delete(String(field));
    el?.removeAttribute('data-jobadabra-nottaken');
  };
  // Every noted control with the fill's answer, whatever its kind: the presses for real read it (page/press-real.js). -> [[field, answer]]
  window.__jobadabraNotTakenAll = () => [...notTaken].filter(([field]) => byField(field));
  // Whether this box waits for real typing: noted, real typing has not run on it yet (no data-jobadabra-real, kept or lost) and it was noted less than WAIT_MS ago. The retype watch
  // and the repair leave such a box to rung 0 (page/browser-form-fastpath.js, page/repair-act.js); once real typing ran, or never came in time (a debugger turn that failed, a wipe
  // after the last pass), they type it by script again as before (Claude review on #4862: without an end, a box real typing never reached was left empty for good).
  // Why (18 Dec 2026, page-cases shard 1/3 red at random on phone-widget-reverts-typed-1 and upload-autofill-clears-typed-1): a box the page emptied AFTER the fill's last real-typing pass
  // waited for a pass that never came, and the retype watch left it empty; which side of that pass the page's wipe fell on was the runner's timing. The climb says when its last pass ran
  // (ladder/fill-climb.js): from then on nothing waits for real typing, and the watch types such a box by script, as it did before #4862.
  let passesOver = false;
  window.__jobadabraRealTypingOver = () => { passesOver = true; };
  window.__jobadabraRealTypingNew = () => { passesOver = false; };
  window.__jobadabraRealTypingOpen = () => !passesOver;
  window.__jobadabraWaitsRealTyping = el => !passesOver && !!el && !el.hasAttribute('data-jobadabra-real')
    && [...notTaken.keys()].some(field => byField(field) === el && Date.now() - (notedAt.get(field) || 0) < WAIT_MS);
  // -> [{field, x, y, text}] for each noted box that is typable and still does not hold its answer (at most 8), scrolled into view first.
  window.__jobadabraNotTakenSpots = () => {
    const spots = [];
    for (const [field, text] of notTaken) {
      const el = byField(field);
      const log = window.__jobadabraAttempts;
      if (!typable(el) || holds(el, text) || spots.length >= 8 || (log && !log.mayTry(el, 'type_real'))) continue;   // within the box's one attempt log (page/attempts.js)
      if (log) before.set(field, log.stateOf(el));
      const at = window.__jobadabraAim.at(el, {left: 40});
      if (at) spots.push({field, ...at, text: text.slice(0, 200)});
    }
    return spots;
  };
  // One box's spot measured again right before its click: listing the later ones scrolled the page. -> {x, y} or null.
  window.__jobadabraNotTakenSpotNow = field => { const el = byField(field); return el ? window.__jobadabraAim.at(el, {left: 40}) : null; };
  // After the real typing: leave the box the way a person would (it loses focus), then say whether it holds the answer now; a box that does is marked as the fill's.
  window.__jobadabraTakenNow = field => {
    const el = byField(field), text = notTaken.get(field);
    if (!el) return false;
    el.blur();
    const taken = holds(el, text);
    window.__jobadabraAttempts?.note(el, 'type_real', before.get(field), taken);
    el.setAttribute('data-jobadabra-real', taken ? 'kept' : 'lost');   // the fill's record says it (page/read-back.js -> extension/trace-settle.js), kept or not
    if (taken) { el.removeAttribute('data-jobadabra-nottaken'); el.setAttribute('data-jobadabra-filled', ''); el.setAttribute('data-jobadabra-typed', alnum(text).slice(0, 160)); notTaken.delete(field); }
    return taken;
  };
})();

// The final browser action for a one-shot Full automation permit: recheck the same form and exact named control immediately before clicking.

/** Inspect, or ready the press inside the real page (its own world); only counts/digests leave it, and an ambiguous/invalid/changed page returns ready:false. 'press' tags the button for automaticPress. `mode`: the session's; only 'auto' may send an answer the AI wrote. `step`: the judge's ('final' | 'middle'); a finished draft lets a Background form be ready on its final page only. */
// clean-code-ok: Why (21 Dec 2026, A79): a closed script run inside the page, so the scroll put-back cannot live in a shared helper; it adds two lines to the check that already stood at the limit.
export async function submissionPage(action, {control = '', seal = '', mode = '', step = ''} = {}) {
  const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
  // Also inside open shadow roots (a form built of web components; QA report 18 Dec 2026, #01): its fields and its one Submit button live there. A closed script: no page helper here.
  const all = selector => { const found = []; const walk = root => { found.push(...root.querySelectorAll(selector)); for (const el of root.querySelectorAll('*')) if (el.shadowRoot && !/^jobadabra/.test(el.id || '')) walk(el.shadowRoot); }; walk(document); return found; };
  const auto = mode === 'auto', readBack = globalThis.__jobadabraReadBack;
  const fields = all('input, textarea, select, [role=combobox], [aria-required=true]')
    .filter(el => !el.disabled && el.type !== 'hidden' && (visible(el) || (auto && el.type === 'file' && readBack?.shownSlot(el))));
  // Why (13 Dec 2026, owner: "Yes, in the same PR"; named clauses since A299, 24 Dec 2026): an unanswered Yes/No pair and an unticked "… *" consent passed this check, so the AI judge was the only thing between them and a send. The
  // starred questions known to be empty (page/asked-fields.js, loaded with the judge's sketch) stop it (starred_empty), and so do required menus with no input of their own that do not show our own pick (menu_unproven); no reader, no proof (no_reader). It only ever stops more.
  const asked = globalThis.__jobadabraAsked;
  // Why (18 Dec 2026, QA N01): an unread required question is unresolved even when the controls the reader recognized are filled.
  const unreadRequired = auto && all('[data-jobadabra-unread]').some(visible);
  const wordsOut = all('[data-jobadabra-unsaid]').some(el => readBack?.stateOf(el) !== 'committed');   // page/read-back.js unsaid
  const uploads = asked?.uploads?.() || [];
  const fileGiven = el => (auto ? readBack?.fileState(el) === 'committed' : !!el.files?.length || el.hasAttribute?.('data-jobadabra-filled'));
  // Why (18 Dec 2026, Codex review on #4887): a required upload group has no checked state. Its own input or file chip proves the attachment.
  const uploadGroupGiven = group => {
    const own = fields.filter(el => el !== group && el.closest?.('[role=group]') === group);
    if (own.length) return own.length === 1 && own[0].type === 'file' && fileGiven(own[0]);
    const slots = uploads.filter(slot => slot.box.closest('[role=group]') === group);
    return slots.length === 1 && slots[0].given;
  };
  // Why (A229, seen live 23 Dec 2026): a day rate of "❓", our own open-question mark, counted as filled. A box holding one is not an answered box.
  const ourMark = fields.some(el => el.matches?.('input, textarea') && /\((?:new|guess|two answers:[^()]*)\)|❓/i.test(el.value || ''));
  // A330 (24 Dec 2026): a text our fill left with no letter or digit in it ("—") answers nothing either; the person's own "-" carries no mark of our fill.
  const saysNothing = fields.some(el => el.matches?.('input, textarea') && !['checkbox', 'radio'].includes(el.type) && el.dataset?.jobadabraGave !== undefined && el.dataset.jobadabraGave === String(el.value).slice(0, 160)
    && !!clean(el.value) && !/[\p{L}\p{N}]/u.test(el.value));
  const owedHere = el => el.required || el.getAttribute?.('aria-required') === 'true' || el.dataset?.jobadabraOwed && globalThis.__jobadabraRequired?.owed(el) !== false;
  const answered = el => {
      if (el.type === 'checkbox' || el.type === 'radio') return el.checked || el.type === 'radio' && !!el.name && fields.some(other => other.type === 'radio' && other.name === el.name && other.form === el.form && other.getRootNode?.() === el.getRootNode?.() && other.checked);
      if (el.type === 'file') return fileGiven(el);
      // A menu that is no input: the one proof of page/asked-fields.js menus, never its words, which may be a placeholder.
      if (globalThis.__jobadabraReadBack && el.matches?.(globalThis.__jobadabraReadBack.MENU)) return (asked?.menus() || []).some(menu => menu.el === el && menu.proven);
      if (auto && el.matches?.('input, textarea, select')) return readBack?.stateOf(el) === 'committed';
      if (auto && el.getAttribute('role') === 'radiogroup') return [...el.querySelectorAll('[role=radio][aria-checked=true], input[type=radio]:checked')]
        .some(radio => visible(radio) && radio.closest('[role=radiogroup]') === el);
      if (auto && el.getAttribute('role') === 'group') return uploadGroupGiven(el);
      if (auto) return el.getAttribute('aria-checked') === 'true';
      // A menu that shows its choice beside an empty search box is answered only by our own fill's choice, still shown (page/read-back.js ownPick); no reader, no answer.
      if (el.getAttribute?.('role') === 'combobox' && el.getAttribute('aria-expanded') === 'true' && el.matches?.('input')) return globalThis.__jobadabraReadBack?.ownPick(el) === true;   // text typed over an open list is no choice (A147)
      return !!clean(el.value || el.getAttribute?.('aria-valuetext') || el.textContent) || globalThis.__jobadabraReadBack?.ownPick(el) === true;
  };
  const valid = el => auto ? el.validity?.valid !== false : typeof el.checkValidity !== 'function' || el.checkValidity();
  const bare = fields.filter(owedHere).find(el => !answered(el));
  // What kind of control it is, as one of our own words: never its label, name or value.
  const shape = el => el.getAttribute?.('role') === 'combobox' ? (el.getAttribute('aria-expanded') === 'true' ? 'combobox_open' : 'combobox') : /^[a-z-]{2,20}$/.test(el.type || '') ? el.type : 'other';
  // Why (A299, seen live 24 Dec 2026): a form the judge read as ready was handed back with requiredComplete:false alone, so which clause held it could not be told. Each clause has a name; none, and the form is complete.
  const incomplete = Object.entries({
    our_mark: ourMark || saysNothing,
    no_reader: !asked,
    starred_empty: !!asked && asked.open().length > 0,
    menu_unproven: !!asked && asked.unproven().length > 0,
    unread_required: unreadRequired,
    words_unsaid: wordsOut,
    upload_missing: auto && uploads.some(slot => slot.required && !slot.given),
    no_fields: fields.length === 0,
    invalid_value: !fields.every(valid),
    [`required_empty:${bare ? shape(bare) : ''}`]: !!bare,
  }).filter(([, failed]) => failed).map(([name]) => name);
  const requiredComplete = incomplete.length === 0;
  const named = clean(control) ? all('button, a, [role=button], input[type=submit], input[type=button]').filter(el => visible(el) && clean(el.innerText || el.textContent || el.value || el.getAttribute?.('aria-label')).toLowerCase() === clean(control).toLowerCase()) : [];
  const button = named.length === 1 ? named[0] : null;
  // Why (2026-10-28, e2e proof of Background automation, measured): a Submit button below the fold has no element at its point, so every filled form read as not safe and went to the person;
  // in view first, then asked what is on top (the live view's own press does the same: desktop/ready-fill/live.mjs BUTTON_AT).
  // Why (21 Dec 2026, A79/A80 met live): the look moves the page and every scroll box around the button; each goes back where the person had it right after, so the live view keeps its place.
  const ancestors = []; for (let up = button?.parentElement; up; up = up.parentElement) ancestors.push(up);
  const places = [document.scrollingElement, ...ancestors].filter(Boolean).map(box => [box, box.scrollLeft, box.scrollTop]);
  button?.scrollIntoView?.({block: 'center', behavior: 'instant'});
  // At the document the point names the shadow host: follow it into each open shadow root to the control on top.
  // Why (23 Dec 2026, seen on a real form): our own card in the corner sat over the button once it was scrolled into view, so a full form was never offered for Send. Ours is read past, the page's layers still count.
  // Read only, nothing on the page is changed: a person may be typing in our card while this runs.
  const ours = el => !!el?.closest?.('[id^=jobadabra]');
  const theirs = (root, x, y) => { const top = root.elementFromPoint(x, y); return ours(top) ? root.elementsFromPoint(x, y).find(el => !ours(el)) : top; };
  const deepPoint = (x, y) => { let el = theirs(document, x, y); for (let inner = el?.shadowRoot && theirs(el.shadowRoot, x, y); inner && inner !== el && inner.getRootNode() === el.shadowRoot; inner = el.shadowRoot && theirs(el.shadowRoot, x, y)) el = inner; return el; };
  const rect = button?.getBoundingClientRect(), onTop = rect && deepPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  places.forEach(([box, left, top]) => { box.scrollLeft = left; box.scrollTop = top; });
  // Why (14 Dec 2026, owner: "Send it (Recommended)"): Full automation sends an answer the AI wrote from the person's facts, as it does the letter: the first Apply for me run on our servers filled 3 forms and
  // sent none over an optional open question. Why (21 Dec 2026, owner: "Yes, Ready to send (Recommended)"): a Background form with every required field filled was handed back as unfinished over one finished draft. Nothing is
  // sent there without the person's own Submit, and Ready to send names the draft to read first (renderer/asked-items.js readyDrafts), so it no longer holds the form's final page; on an earlier page it does, as nobody could read it from the last one.
  // An unfinished one (page/fill-marks.js "outline") still waits for the person in both, and so does any draft in a mode we do not know.
  const unread = mode === 'auto' || (mode === 'fill' && step === 'final') ? '[data-jobadabra-draft=outline]' : '[data-jobadabra-draft]';
  const letterPending = auto && !!document.documentElement?.hasAttribute?.('data-jobadabra-letter-pending');
  // Why (20 Dec 2026, coordinator 27): an application sent without its CV cannot be taken back. A field that asks for the CV and has none stops Full automation's send (in Background it is only named, `told` below), whether the page calls it required or not,
  // unless the CV went in through another field (two ways to give it) or the page drew its chip where the field was. A page's only upload field counts as the CV's here because page/upload.js fill() puts the CV there, whatever the field is called.
  const cvRows = auto ? globalThis.__jobadabraUpload?.rows?.().filter(row => row.field === 'resume') || [] : [];
  const cvOpen = cvRows.length > 0 && !cvRows.some(row => row.filled) && !uploads.some(slot => slot.given && globalThis.__jobadabraUpload.fileKind(slot.label, globalThis.__jobadabraAliases) !== 'cover_letter');
  // A file we had and kept out because the field does not take its type (page/upload.js KEPT_OUT): the CV or the letter, so neither is left out of a send silently.
  const keptOut = globalThis.__jobadabraUpload?.keptOut?.(auto) ?? [];
  const lostUpload = auto && (cvOpen || keptOut.length > 0 || fields.some(el => el.type === 'file' && readBack?.fileSilent(el)) || uploads.some(slot => !slot.given) || fields.some(el =>
    el.type === 'file' && (el.dataset?.jobadabraInputFile || el.files?.length) && readBack?.fileState(el) !== 'committed'));
  // THE place a reason not to send is added: one line each, named. Any true one stops the press, and the names go to the log of the hand-back, never a page word.
  const stops = {
    our_mark: ourMark || saysNothing,
    letter_pending: letterPending,
    file_not_in: lostUpload,
    password_field: fields.some(el => el.type === 'password'),
    unread_draft: all(unread).some(visible),
    declared_without_fact: auto && all('[data-jobadabra-declares=held], [data-jobadabra-stale]').some(el => readBack?.writtenByUs(el) !== false),   // a declaration about the person that nothing they saved states (page/categories.js), holding a value our fill wrote: theirs to answer
  };
  const fileWhy = !lostUpload ? '' : fields.filter(el => el.type === 'file').map(el => readBack?.fileWhy(el)).find(Boolean) || 'no_file_in_field';
  const held = Object.keys(stops).filter(name => stops[name]), blocked = held.length > 0;
  // Background never presses Submit, so a file kept out stops nothing there; it is only named, for the row of a form handed to the person (lib/background-apply-words.js FILE_NOT_IN).
  const told = [...new Set([...held, ...keptOut])];
  // Why (23 Dec 2026, owner's app): a full form with "safe: false" and no name was a dead end the log could not explain. The button's own reason, as a fixed word ('' when it can be pressed); 'covered' means a layer of the page, never ours.
  const send = !clean(control) ? 'not_named' : named.length === 0 ? 'not_found' : named.length > 1 ? 'two_or_more' : button.disabled || button.getAttribute?.('aria-disabled') === 'true' ? 'disabled'
    : onTop === button || button.contains(onTop) ? '' : !onTop ? 'off_screen' : 'covered';
  const safe = !send && !blocked && !globalThis.__jobadabraStopped;
  const factsOnly = all('[data-jobadabra-grounding=unknown], [data-jobadabra-guess]').length === 0 && fields.every(el => {
    if (['submit', 'button', 'reset'].includes(el.type)) return true;
    // Why (2026-10-28, found by the Full automation e2e): upload.js writes the input's own mark as dataset.jobadabraInputFile and only the slot's as data-jobadabra-file (read-back.js reads both); reading the slot's attribute on the input matched no CV, so every attachment handed the application over.
    if (el.type === 'file') return !el.files?.length || (el.dataset?.jobadabraInputFile || el.closest?.('[data-jobadabra-file]')?.dataset?.jobadabraFile || el.getAttribute?.('data-jobadabra-file')) === el.files[0].name;
    if (['checkbox', 'radio'].includes(el.type) && !el.checked) return true;
    return !clean(el.value || el.getAttribute?.('aria-valuetext') || el.textContent) || el.getAttribute?.('data-jobadabra-grounding') === 'known';
  });
  // The values never leave the page: their digest detects edits/site replacement during the server round-trip.
  // A menu's shown choice is part of it: its own box stays empty whatever is chosen.
  const shownChoice = el => (el.getAttribute?.('role') === 'combobox' && clean(globalThis.__jobadabraReadBack?.comboValue(el)?.textContent)) || '';
  // Why (18 Dec 2026, QA N01): the judge can take a few seconds. Seal the same evidence before asking it and before tagging the submit control, with every reason not to send and the words beside an upload field (20 Dec 2026): an error about the file that shows meanwhile stops the press.
  // The seal stays in the extension and does not depend on the control's name, which the judge has yet to supply.
  const evidence = JSON.stringify([location?.href || '', requiredComplete, held, fields.map(el => [
    el.id, el.name, el.type, !!el.required, el.getAttribute?.('aria-required'), el.getAttribute?.('aria-label'), [...(el.labels || [])].map(label => clean(label.textContent)),
    el.value, !!el.checked, el.getAttribute?.('aria-checked'), shownChoice(el), [...(el.files || [])].map(file => [file.name, file.size, file.lastModified]), el.type === 'file' ? readBack?.besideFile(el) : '',
  ]), uploads.map(slot => [slot.label, slot.required, slot.given, slot.beside, readBack?.namesIn(slot.box.innerText ?? slot.box.textContent)])]);
  const current = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(evidence)))].map(value => value.toString(16).padStart(2, '0')).join('');
  if (action !== 'press') {
    const headings = all('h1, h2').map(el => clean(el.innerText)).filter(Boolean).slice(0, 6);
    return {requiredComplete, incomplete, safe, send, factsOnly, held: told, fileWhy, seal: current, snapshot: {title: clean(document.title).slice(0, 180), headings, text: clean(document.body?.innerText).slice(0, 800), inputs: fields.length}};
  }
  if (globalThis.__jobadabraStopped || !safe || !requiredComplete || !seal || seal !== current) return {ready: false};
  // Why (10 Nov 2026, owner: "Fix it now (Recommended)"): this check (since 18 Dec 2026 also inside shadow roots, where the tag may sit) runs in the page's own world (it reads Stop there), where page/submit-press.js does not exist, so the floor was skipped and the click was a bare
  // one the panel took for the person's. The button is only tagged here, once; automaticPress below presses it in the extension's world, through the floor.
  all('[data-jobadabra-press]').forEach(el => el.removeAttribute('data-jobadabra-press'));   // a tag an earlier press left behind (Stop between the two steps) never makes two
  const token = crypto.randomUUID();
  button.setAttribute('data-jobadabra-press', token);
  return {ready: true, token};
}

/**
 * The press itself, run in the extension's isolated world where page/submit-press.js lives: the one button submissionPage tagged with `token`, through the press floor (a Withdraw, Delete or
 * Decline is never pressed) and marked as the extension's own, so the submit it fires is never the person's. Invariant: no floor, no tag, two tags, a moved or disabled button: not pressed.
 */
export function automaticPress(token) {
  const all = selector => { const found = []; const walk = root => { found.push(...root.querySelectorAll(selector)); for (const el of root.querySelectorAll('*')) if (el.shadowRoot && !/^jobadabra/.test(el.id || '')) walk(el.shadowRoot); }; walk(document); return found; };   // the tag may sit inside a shadow root
  const tagged = all('[data-jobadabra-press]');
  const button = tagged.length === 1 && tagged[0].getAttribute('data-jobadabra-press') === token ? tagged[0] : null;
  tagged.forEach(el => el.removeAttribute('data-jobadabra-press'));   // one use
  if (!button || !button.isConnected || button.disabled) return {pressed: false, why: 'changed'};
  const automatic = globalThis.__jobadabraSubmitPress?.automatic;
  if (typeof automatic !== 'function') return {pressed: false, why: 'no_floor'};
  globalThis.__jobadabraAfterPress?.start();   // the page as it is now, so the read after this press can tell what is new (panel-after.js)
  return automatic(button) ? {pressed: true} : {pressed: false, why: 'refused'};
}

/**
 * In the form's frame, in the EXTENSION's world (panel-form.js lives there, never in the page's): the site's own check (A166's field) still unsolved, read now.
 * -> boolean; false when this frame has no reader. Why (A195, Claude review on #5222): read in the page's world it was always false, so the Send refusal never held.
 */
export function siteCheckIn() {
  const panel = globalThis.__jobadabraPanelForm;
  return !!panel?.fields().some(field => panel.isSyntheticCaptcha(field) && !field.filled);   // words-ok: the panel reader's own field identity, not page knowledge
}

/** In the form's frame, in the extension's world: what the page's own reader says of a check now. -> {check: one still to solve, badge: only an invisible one's corner badge, open: how many required questions are still empty}, or null when this frame has no reader. */
export function checkFactsIn() {
  const panel = globalThis.__jobadabraPanelForm;
  if (!panel?.cornerBadges) return null;
  const check = panel.fields().some(field => panel.isSyntheticCaptcha(field) && !field.filled);   // words-ok: the panel reader's own field identity, not page knowledge
  const open = panel.fields().filter(field => field.required && !field.filled && !panel.isSyntheticCaptcha(field)).length;   // words-ok: the panel reader's own field identity, not page knowledge
  return {check, badge: !check && panel.cornerBadges() > 0, open};
}

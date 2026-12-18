// The final browser action for a one-shot Full automation permit: recheck the same form and exact named control immediately before clicking.

/** Inspect, or ready the press inside the real page (its own world); only counts/digests leave it, and an ambiguous/invalid/changed page returns ready:false. 'press' tags the button for automaticPress. `mode`: the session's; only 'auto' may send an answer the AI wrote. */
export async function submissionPage(action, {control = '', seal = '', mode = ''} = {}) {
  const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
  const visible = el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
  // Also inside open shadow roots (a form built of web components; QA report 18 Dec 2026, #01): its fields and its one Submit button live there. A closed script: no page helper here.
  const all = selector => { const found = []; const walk = root => { found.push(...root.querySelectorAll(selector)); for (const el of root.querySelectorAll('*')) if (el.shadowRoot && !/^jobadabra/.test(el.id || '')) walk(el.shadowRoot); }; walk(document); return found; };
  const fields = [...all('input, textarea, select, [role=combobox], [aria-required=true]')].filter(el => visible(el) && !el.disabled && el.type !== 'hidden');
  // Why (13 Dec 2026, owner: "Yes, in the same PR"): an unanswered Yes/No pair and an unticked "… *" consent passed this check, so the AI judge was the only thing between them and a send. The
  // starred questions known to be empty (page/asked-fields.js, loaded with the judge's sketch) stop it, and so do required menus with no input of their own that do not show our own pick; no reader, no proof. It only ever stops more.
  const asked = globalThis.__jobadabraAsked, nothingOpen = asked?.open().length === 0 && asked.unproven().length === 0;
  const requiredComplete = nothingOpen && fields.length > 0 && fields.every(el => typeof el.checkValidity !== 'function' || el.checkValidity()) &&
    fields.filter(el => el.required || el.getAttribute?.('aria-required') === 'true').every(el => {
      if (el.type === 'checkbox' || el.type === 'radio') return el.checked || el.type === 'radio' && !!el.name && fields.some(other => other.type === 'radio' && other.name === el.name && other.form === el.form && other.getRootNode?.() === el.getRootNode?.() && other.checked);
      if (el.type === 'file') return !!el.files?.length || el.hasAttribute?.('data-jobadabra-filled');
      // A menu that is no input: the one proof of page/asked-fields.js menus, never its words, which may be a placeholder.
      if (globalThis.__jobadabraReadBack && el.matches?.(globalThis.__jobadabraReadBack.MENU)) return asked.menus().some(menu => menu.el === el && menu.proven);
      // A menu that shows its choice beside an empty search box is answered only by our own fill's choice, still shown (page/read-back.js ownPick); no reader, no answer.
      return !!clean(el.value || el.getAttribute?.('aria-valuetext') || el.textContent) || globalThis.__jobadabraReadBack?.ownPick(el) === true;
    });
  const named = [...all('button, a, [role=button], input[type=submit], input[type=button]')].filter(el => visible(el) && clean(el.innerText || el.textContent || el.value || el.getAttribute?.('aria-label')).toLowerCase() === clean(control).toLowerCase());
  const button = named.length === 1 ? named[0] : null;
  // Why (2026-10-28, e2e proof of Background automation, measured): a Submit button below the fold has no element at its point, so every filled form read as not safe and went to the person;
  // in view first, then asked what is on top (the live view's own press does the same: desktop/ready-fill/live.mjs BUTTON_AT).
  button?.scrollIntoView?.({block: 'center', behavior: 'instant'});
  // At the document the point names the shadow host: follow it into each open shadow root to the control on top.
  const deepPoint = (x, y) => { let el = document.elementFromPoint(x, y); for (let inner = el?.shadowRoot?.elementFromPoint(x, y); inner && inner !== el; inner = el.shadowRoot?.elementFromPoint(x, y)) el = inner; return el; };
  const rect = button?.getBoundingClientRect(), onTop = rect && deepPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  // Why (14 Dec 2026, owner: "Send it (Recommended)"): Full automation sends an answer the AI wrote from the person's facts, as it does the letter: the first Apply for me run on our servers filled 3 forms and
  // sent none over an optional open question. An unfinished one (page/fill-marks.js "outline") still waits for the person, and so does any draft in every other mode.
  const unread = mode === 'auto' ? '[data-jobadabra-draft=outline]' : '[data-jobadabra-draft]';
  const blocked = fields.some(el => el.type === 'password') || [...all(unread)].some(visible);
  const safe = !!button && !button.disabled && button.getAttribute?.('aria-disabled') !== 'true' && (onTop === button || button.contains(onTop)) && !blocked && !globalThis.__jobadabraStopped;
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
  const bytes = new TextEncoder().encode(JSON.stringify([location?.href || '', fields.map(el => [el.id, el.name, el.type, el.value, !!el.checked, shownChoice(el), [...(el.files || [])].map(file => [file.name, file.size, file.lastModified])]), named.map(el => clean(el.innerText || el.textContent || el.value))]));
  const current = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
  if (action !== 'press') {
    const headings = [...all('h1, h2')].map(el => clean(el.innerText)).filter(Boolean).slice(0, 6);
    return {requiredComplete, safe, factsOnly, seal: current, snapshot: {title: clean(document.title).slice(0, 180), headings, text: clean(document.body?.innerText).slice(0, 800), inputs: fields.length}};
  }
  if (!safe || !requiredComplete || !seal || seal !== current) return {ready: false};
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
  return automatic(button) ? {pressed: true} : {pressed: false, why: 'refused'};
}

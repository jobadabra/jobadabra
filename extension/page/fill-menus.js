// The form filler's dropdowns (split from page/fill.js, 9 Oct 2026): a menu is armed with its answer and picked when your (or the extension's
// trusted) click opens it (page/menu-pick.js checks the pick took); where the next armed menu and the phone box are, for flow.js clickCombos;
// the phone's country from its prefix. Needs page/fill-labels.js first. Guarded by desktop/e2e/test/menu-pick.test.mjs, fill-categories.test.js.
(() => {
  const D = window.__jobadabraDeep || {all: s => [...document.querySelectorAll(s)], one: s => document.querySelector(s), byId: id => document.getElementById(id)};   // also inside open shadow roots (page/deep-dom.js)
  const suggested = answer => (window.__jobadabraDisplayWords?.suggested || '✈️ Suggested: {answer} (pick it yourself)').replace('{answer}', () => String(answer));
  if (window.__jobadabraFillMenusLoaded) return;
  window.__jobadabraFillMenusLoaded = true;
  const {clean, norm, sleep, labelOf, comboControl, comboValue} = window.__jobadabraFillKit;

  // Phone widgets with a separate country menu: the country comes from the number's prefix (every code: page/dial-codes.js).
  const DIAL = {...(window.__jobadabraDial || {}), '+1': 'United States', '+30': 'Greece', '+31': 'Netherlands', '+32': 'Belgium', '+33': 'France', '+34': 'Spain',
    '+36': 'Hungary', '+39': 'Italy', '+40': 'Romania', '+41': 'Switzerland', '+43': 'Austria', '+44': 'United Kingdom',
    '+45': 'Denmark', '+46': 'Sweden', '+47': 'Norway', '+48': 'Poland', '+49': 'Germany', '+351': 'Portugal', '+353': 'Ireland',
    '+358': 'Finland', '+373': 'Moldova', '+380': 'Ukraine', '+420': 'Czech Republic', '+421': 'Slovakia', '+972': 'Israel',
    '+971': 'United Arab Emirates', '+91': 'India', '+86': 'China', '+81': 'Japan', '+61': 'Australia', '+55': 'Brazil'};
  const dialOf = phone => Object.keys(DIAL).sort((a, b) => b.length - a.length).find(code => String(phone || '').replace(/\s/g, '').startsWith(code));

  // Searchable dropdowns (react-select on Greenhouse) only open for real user input: scripted clicks and keys are ignored (checked on a live form, 27 Sep 2026). So the extension never opens them; it marks each one, and when you click it, picks the answer in the menu your click opened.
  const OPTION = '[class*="option"], [role="option"], [role="listbox"] > *, [class*="dropdown-item"]';   // the choices of a list that names no option (a listbox's own children)
  // The innermost option elements of an open menu (not the phone field's hidden country list).
  // A suggest-only box (suggestPick below) has no markup of its own to find its options by: what appeared beside it once it was typed in is its list (page/suggest-box.js).
  let suggestCtx = null, menu = null;   // menu: the control being picked
  // A menu that names its own list (aria-controls, aria-owns) offers that list's lines and no others. Why (A163, 22 Dec 2026, live): a two-choice consent menu was asked about with six
  // "choices", other lists' lines among them, and the AI picked none. A menu that names no list, or whose named list shows no line, is read as before.
  const ownList = () => String(menu?.getAttribute('aria-controls') || menu?.getAttribute('aria-owns') || '').split(/\s+/).map(id => id && window.__jobadabraRequired?.reference(menu, id)).find(Boolean);
  // A list's own "Loading..." or "No results" line is no choice (2 Jan 2027: a place box whose server took 5 s was given up with the AI asked to choose "Loading..."). Told by the state attribute or class the
  // page's markup gives the line, never by the text the person reads; a line the page names an option is one.
  const LOADING = '[data-loading], [class*="loading" i]', STATE = `${LOADING}, [data-empty], [class*="noresults" i], [class*="no-results" i]`;
  const isState = o => !o.matches('[role=option]') && (o.matches(STATE) || !!o.querySelector(STATE));
  // Is the open menu's own list still asking for its choices?
  const searching = () => { const list = ownList(); return !!list && (list.matches(LOADING) || [...list.querySelectorAll(LOADING)].some(node => node.offsetParent !== null)); };
  const optionNodes = () => {
    if (suggestCtx) return window.__jobadabraSuggest.appeared(suggestCtx.el, suggestCtx.before);
    const all = Array.from(D.all(OPTION)).filter(o => o.offsetParent !== null && !o.querySelector(OPTION) && !isState(o) && !/iti__/.test(o.className) && !window.__jobadabraControls?.shownValue(o)), list = ownList();
    const own = list ? all.filter(o => list.contains(o)) : [];
    return own.length ? own : all;
  };
  // A menu that draws its choices page by page (SuccessFactors: 100 of 200 countries) loads the next page when its list is scrolled: scroll the open list's own scroller to its end.
  const loadMoreOptions = () => {
    const last = optionNodes().pop();
    for (let node = last?.parentElement; node && node !== document.body; node = node.parentElement) {
      if (node.scrollHeight > node.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(node).overflowY)) { node.scrollTop = node.scrollHeight; return; }
    }
  };
  const matchOption = answer => {
    if (String(answer).includes(' || ')) {
      for (const alternative of String(answer).split(' || ')) { const hit = matchOption(alternative); if (hit) return hit; }
      return null;
    }
    const want = norm(answer);
    const options = optionNodes();
    const exact = options.filter(o => norm(o.textContent) === want);
    if (exact.length === 1) return exact[0];
    // The one option that fits: two that fit are the AI's or the person's to tell apart, never the first of them (2 Jan 2027). The same text twice is one answer only as chosenOption says.
    const only = fits => { const hits = options.filter(fits); return new Set(hits.map(o => clean(o.textContent))).size === 1 ? chosenOption(hits, clean(hits[0].textContent)) : null; };
    // "Geneva, Switzerland": an option naming every part (Geneva … Switzerland).
    const parts = want.split(/\s*,\s*/).filter(Boolean);
    const named = parts.length > 1 && only(o => parts.every(part => norm(o.textContent).includes(part)));
    if (named) return named;
    // "Zurich (Switzerland)", "Zurich Switzerland": an option of exactly the same words. A word more is another answer ("I do not require" for "I do require").
    const wordsOf = text => text.split(/[^\p{L}\p{N}]+/u).filter(Boolean), words = wordsOf(want);
    const worded = words.length > 1 && only(o => { const held = new Set(wordsOf(norm(o.textContent))); return held.size === new Set(words).size && words.every(word => held.has(word)); });
    if (worded) return worded;
    const starts = options.filter(o => norm(o.textContent).startsWith(want));
    if (starts.length === 1) return starts[0];
    const contains = options.filter(o => norm(o.textContent).includes(want));
    return contains.length === 1 ? contains[0] : null;
  };

  // The page asks the extension for what only it can do (real typing, the AI's pick): combo-click.js answers through __jobadabraNeedDone.
  const need = async request => {
    window.__jobadabraNeedDone = undefined; window.__jobadabraNeed = request;
    // Why (#4298, 14 Nov 2026): 12 s here cut every plan-path AI pick (18-27 s): the menu closed with "No options" before the answer came. The extension always answers
    // (combo-click.js writes NeedDone, the pick or false) and its one clock for the pick is flow.js STEP_MS.choose (45 s); this is only a hang guard above it.
    for (let waited = 0; waited < 60000 && window.__jobadabraNeedDone === undefined; waited += 100) await sleep(100);
    window.__jobadabraNeed = null;
    return window.__jobadabraNeedDone ?? null;
  };
  // A box that searches as you type: the answer typed for real (its first part, then all of it, then a short start when those find nothing), the options awaited,
  // the one that means the answer chosen: the same text, else the AI's pick from the options' own list (a fixed answer: one of them or none).
  const waitsOn = waited => waited < 3000 || (waited < 8000 && searching());   // a list still asking its server is waited for
  const typeToSearch = async (el, answer) => {
    const full = String(answer).split(' || ')[0].trim(), first = full.split(',')[0].trim();
    const tries = [...new Set([first, full, first.length > 4 ? first.slice(0, 3) : ''].filter(Boolean))];
    let shown = [];
    for (const text of tries) {
      if (suggestCtx) { try { el.focus({preventScroll: true}); } catch { /* a box that cannot take focus is typed at where it is */ } }   // a blur (another tab, the app window) took the focus: the keys go to the focused box
      if (!(await need({kind: 'type', text, keys: !!suggestCtx}))) return {option: null, shown};
      for (let waited = 0; waitsOn(waited); waited += 250) {
        await sleep(250); loadMoreOptions();
        if (matchOption(answer)) return {option: matchOption(answer), shown};
        if (waited >= 1500 && optionNodes().length) break;
      }
      shown = optionNodes().map(o => clean(o.textContent)).filter(Boolean).slice(0, 300);
      if (!shown.length) continue;
      const choice = await need({kind: 'choose', label: labelOf(el) || '', asked: full, choices: shown});
      const hit = choice && chosenOption(optionNodes(), choice);
      if (hit) return {option: hit, shown, kind: 'meaning'};
    }
    return {option: null, shown};
  };

  // The box the menu is searched in: itself when it is an input, else the text box the open popup gave the focus to (a button menu that lists nothing until you type: A164, 22 Dec 2026).
  const searchBoxOf = el => {
    const held = document.activeElement;
    return el.tagName === 'INPUT' ? el : el.getAttribute('aria-expanded') === 'true' && window.__jobadabraSuggest?.textBox(held) ? held : null;
  };

  // A search box whose menu showed choices, none of them the answer (a long list's first page: Greenhouse's School opens on its first 100 schools; owner, 27 Oct 2026: "search,
  // then Other"): each search the AI named is typed for real, in order (the answer's own name, then the list's catch-all), a search that found nothing is passed over, and the
  // AI picks by meaning among what one found, told what was already typed. -> {option, shown}
  const realOptions = () => optionNodes().filter(o => !o.matches('[class*="notice"], [class*="Notice"]'));   // a menu's "No options" / "Loading..." line is no choice
  // The option the app named by its text. The same text twice is one answer pinned twice, unless the two stand under different headings or carry different values: then none is pressed
  // and the question stays the person's (23 Dec 2026, via coordinator 27).
  const headingOf = option => {
    const group = option.closest('[role=group]');
    if (group) return group.getAttribute('aria-label') || clean(D.byId(group.getAttribute('aria-labelledby'))?.textContent);
    const item = option.matches('[role=option]') ? '[role=option]' : OPTION;   // a heading standing in the list itself is no option of the same kind
    for (let at = option, up = 0; at && up < 2; at = at.parentElement, up++) for (let prev = at.previousElementSibling; prev; prev = prev.previousElementSibling) if (!prev.matches(item) && !prev.querySelector(item) && clean(prev.textContent)) return clean(prev.textContent);
    return '';
  };
  const chosenOption = (options, choice) => {
    const same = options.filter(o => clean(o.textContent) === choice);
    return new Set(same.map(o => JSON.stringify([headingOf(o), o.getAttribute('data-value') ?? o.getAttribute('value') ?? '']))).size === 1 ? same[0] : null;
  };
  // Which sort of pick the app's AI made: one that means the same, or only the list's own catch-all, so the answer's words are not in the form yet (A243, A244).
  const pickKind = reply => (reply?.catchAll === true ? 'catch-all' : 'meaning');
  const searchFor = async (el, answer, searches) => {
    const asked = String(answer).split(' || ')[0], tried = [];
    for (const text of searches.slice(0, 3)) {
      if (!(await need({kind: 'type', text}))) break;
      tried.push(text);
      let found = [];
      for (let waited = 0; waitsOn(waited); waited += 250) {
        await sleep(250);
        if (matchOption(answer)) return {option: matchOption(answer), shown: found};
        found = realOptions().map(o => clean(o.textContent)).filter(Boolean).slice(0, 300);
        if (waited >= 1000 && found.length) break;
      }
      if (!found.length) continue;
      const reply = await need({kind: 'choose', label: labelOf(el) || '', asked, choices: found, searchable: true, tried});
      const choice = typeof reply === 'string' ? reply : reply?.choice || '';
      const hit = choice && chosenOption(realOptions(), choice);
      if (hit) return {option: hit, shown: found, kind: pickKind(reply)};
    }
    return {option: null, shown: []};
  };

  // A box that only takes a suggestion the page offers (page/suggest-box.js: it emptied itself when focus left): the answer typed for real, the options that appeared beside it awaited, the one that
  // means the applicant's own place chosen (the AI's pick: one of them or none; a place the page offers first, nearby or not, is never taken for the applicant's), then checked once focus has left again:
  // a box the page empties reads as empty, never as filled. Nothing chosen: the box is left empty for the person (page/propose.js menuMissed). -> {selectedAfter, trusted}
  const suggestPick = async (el, answer, control, badge, done) => {
    const suggest = window.__jobadabraSuggest, asked = String(answer).split(' || ')[0];
    suggestCtx = {el, before: suggest.snapshot()};
    let found = {option: null, shown: []}, took = {selectedAfter: false, trusted: false}, text = '';
    try {
      found = await typeToSearch(el, answer);
      if (found.option) {
        text = clean(found.option.textContent);
        took = await window.__jobadabraMenuPick({el, option: found.option, control, readValue: box => suggest.holds(box, found.option)});
        if (took.selectedAfter) {
          window.__jobadabraNoteTyped?.(el, text);   // the box holds the chosen place now: the typed-check must not call that a box that did not take its answer and type the first text over it
          try { el.focus({preventScroll: true}); el.blur(); } catch { /* a box that cannot take focus keeps what it has */ }
          await sleep(250);
          if (norm(el.value) !== norm(text)) took = {...took, selectedAfter: false};
        }
      }
    } finally { suggestCtx = null; }
    // Nothing was suggested at all: not a suggest-only box (a plain box that keeps its own state and empties when left, text-state-from-keys-2). Disarmed and left exactly as it is: the retype step
    // (page/fill-verify.js, typed for real) still owns it, and the box is not emptied.
    if (!found.option && !found.shown.length) { window.__jobadabraLastPick = {asked, got: '', opened: false, found: false, seen: 0, refused: true, choices: [], peek: `nothing appeared beside the box: ${String(el.value || '').length} typed, focused ${document.activeElement === el}, ${suggest.snapshot().size} visible text nodes`}; done(); return took; }
    window.__jobadabraLeaveAlone?.(el);   // decided: the retype watch must not type plain text into it (page/browser-form-fastpath.js)
    window.__jobadabraForgetNotTaken?.(el.id || el.name);   // decided: never typed over again as a box that did not take its answer (page/fill-verify.js)
    window.__jobadabraLastPick = {asked, got: text, kind: found.option ? found.kind || 'exact' : '', same: found.option ? !!window.__jobadabraValueClass?.fits?.(asked, text) : null, opened: found.shown.length > 0 || !!found.option, found: !!found.option, seen: found.shown.length, choices: found.option ? [] : found.shown.slice(0, 8).map(item => clean(item).slice(0, 40)), peek: '', ...took};
    if (took.selectedAfter) { el.setAttribute('data-jobadabra-picked', text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 160)); done(); return took; }
    badge.textContent = suggested(asked); window.__jobadabraMenuMissed?.(el, found.shown);
    return took;
  };

  // Mark a dropdown with its answer; your click opens the menu, and the answer is picked in it.
  // The rest of a multiple-choice menu's answer: queued when a pick took, armed again by the next __jobadabraNextCombo, so flow.js sees the first pick as done (the armed count fell)
  // before the same menu is clicked for the next choice.
  // The box a person sees as the field, from the control the menu listens on: up through the wrappers that lay it out in a row (a menu's text box beside its arrow) or only wrap it.
  // Why (24 Dec 2026, owner's screenshots: "the yellow borders/UI seems broken"): the hint went in beside the text box inside the menu's row, squeezed against the arrow and wrapped over it,
  // and the outline went round the text box alone. Stops at a label, the form's own blocks, a wrapper holding another field and 6 levels; never above a wrapper that adds words (a label) or is taller than the field.
  const inRow = el => { if (!el || el.matches('form, fieldset, body, html')) return false; const style = getComputedStyle(el); return /flex|grid/.test(style.display) && !/column/.test(style.flexDirection) && el.children.length > 1; };
  const fieldBox = control => {
    let box = control;
    for (let level = 0; level < 6; level++) {
      const parent = box.parentElement;
      if (!parent || parent.matches('form, fieldset, label, body, html')) break;
      if ([...parent.querySelectorAll('input:not([type=hidden]), select, textarea, [role=combobox]')].some(other => !box.contains(other))) break;   // a row that also holds another field (a phone's number beside its country)
      const row = inRow(parent);
      if (!row && (parent.textContent.trim() !== box.textContent.trim() || parent.getBoundingClientRect().height > box.getBoundingClientRect().height + 8)) break;   // a wrapper that adds words (its label) or height is past the field
      box = parent;
    }
    return box;
  };
  const moreChoices = [];
  let armedSeq = 0;
  let openedLast = null;   // the menu our own press opened last
  const armCombo =(field, fullAnswer, opts = {}) => {
    // A menu that takes several choices gets them joined by " && " (the AI's answer for a `multiple` field): the first is picked now, the rest arm the same menu again after it.
    const [answer, ...rest] = String(fullAnswer).split(' && ').map(part => part.trim()).filter(Boolean);
    const el = D.byId(field) || D.one(`[name="${CSS.escape(field)}"]`);
    if (!el || answer === undefined) return false;
    // A button menu already showing the answer is not pressed again: a press can land on a neighbour. Why (A260, 23 Dec 2026, live): a phone's country, set by the typed +41, was
    // picked again, the press took "St. Helena +290", and that country's shorter format cut the number. -> 'shown', truthy: nothing waits for a press.
    if (!rest.length && el.matches('button') && norm(el.textContent) === norm(answer)) {
      el.setAttribute('data-jobadabra-picked', String(el.textContent).toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''));   // the fill's own answer (page/read-back.js)
      return 'shown';
    }
    const control = comboControl(el); control.__jobadabraDisarm?.();   // armed again (Use in the app, a re-arm): the earlier answer's click handler goes
    const box = fieldBox(control);   // the whole field the person sees: the outline goes round it and the hint under it
    box.style.outline = '3px solid #b87400';
    box.style.outlineOffset = '2px';
    const badge = document.createElement('div');
    badge.className = 'jobadabra-badge';
    badge.textContent = `✈️ Click to choose: ${String(answer).split(' || ')[0]}`;
    badge.style.cssText = 'margin-top:4px;font:600 12px system-ui,sans-serif;color:#8a5700';
    const under = inRow(box.parentElement) ? box.parentElement : box;   // a field in a row with another (a phone's country): the hint goes under the row, not between them
    under.parentElement.insertBefore(badge, under.nextSibling);
    control.dataset.jobadabraArmed = labelOf(el) || field;
    if (opts.consent) control.dataset.jobadabraConsent = 'true';
    control.dataset.jobadabraArmedId = String(++armedSeq);   // which menu flow.js has passed over, whatever menus are disarmed meanwhile (__jobadabraNextCombo)
    const done = () => { box.style.outline = ''; badge.remove(); delete control.dataset.jobadabraArmed; delete control.dataset.jobadabraConsent; delete control.dataset.jobadabraArmedId; control.removeEventListener('mousedown', onOpen, true); };
    const onOpen = event => {
      if (!event.isTrusted) return;
      // Each opening is a try in the menu's one attempt log (page/attempts.js): one that failed on this state is not made again, and a menu gets a few in all, then it is
      // given up and left to the person once (12 Oct 2026: the 6th try in a row on one dropdown). Not allowed: disarmed, the suggestion stays for the person.
      const attemptLog = window.__jobadabraAttempts;
      openedLast = el;
      if (attemptLog && !attemptLog.mayTry(el, 'pick')) { window.__jobadabraLastPick = {asked: String(answer).split(' || ')[0], got: '', opened: false, found: false, refused: true, choices: []}; done(); return; }   // refused: never read as a pick (combo-click.js)
      const before = attemptLog ? attemptLog.stateOf(el) : '';
      // clean-code-ok: Why (1 Nov 2026, rename to Jobadabra): only the old name in this function was renamed; its complexity is unchanged
      setTimeout(async () => { window.__jobadabraPicking = true; let took = null; try {   // flow.js/combo-click.js waits for it: no second click while the page is still deciding
        if (opts.suggest) { took = await suggestPick(el, answer, control, badge, done); return; }   // a box that only takes a suggestion the page offers (page/suggest-box.js)
        menu = el;
        let option = null, kind = '';
        if (opts.consent) {
          let choices = [];
          for (let waited = 0; waited < 1500 && !choices.length; waited += 150) { await sleep(150); choices = realOptions().map(o => clean(o.textContent)).filter(Boolean).slice(0, 300); }
          const choice = choices.length ? await need({kind: 'choose', label: labelOf(el) || '', asked: answer, choices, consent: true}) : '';
          const matches = choice ? realOptions().filter(o => clean(o.textContent) === choice) : [];
          option = matches.length === 1 ? matches[0] : null;
        } else option = matchOption(answer);
        if (!option && !opts.consent) {
          // The menu as it opened (before typing filters it): for the fill-failure report's snapshot (snapshot.js).
          try { (window.__jobadabraMenuSnapshots ||= {})[control.dataset.jobadabraArmed] = window.__jobadabraSnapshot?.({field: el.id || el.name}); } catch {} var shown = []; for (let w = 0; w < 1500 && !shown.length; w += 150) { await sleep(150); shown = optionNodes().map(o => clean(o.textContent)).filter(Boolean).slice(0, 300); } option = matchOption(answer); var menuAsOpened = shown.slice();   // the menu's own choices once drawn (a slow menu: Coop, 8 Oct 2026)
          // Long menus (countries, cities) show only their first entries: type the answer to filter, which the menu accepts once your click has opened it; search-as-you-type fields (Location) load suggestions from the server: type the first part, wait for them.
          const typed = el.tagName === 'INPUT';   // the value setter below is an input's own: on a button it throws, and the pick was lost
          if (!option && typed) Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(answer).split(' || ')[0].split(',')[0].trim());
          if (!option && typed) el.dispatchEvent(new Event('input', {bubbles: true}));
          for (let waited = 0; waited < 4000 && !option && (typed || menuAsOpened.length); waited += 250) { loadMoreOptions(); await sleep(250); option = matchOption(answer); }
          // Nothing matched the answer's text, scrolled to ("Yes" asked, "I have the right to work here" offered): the AI picks the choice that means the same from the menu as it opened; the filter text goes first so they are all shown again.
          if (!option && menuAsOpened.length) {
            const searchable = !!searchBoxOf(el);   // a box the menu searches as you type, its own or its popup's (A186, a phone's 250 countries behind a button): what it showed may be only the start of its list (searchFor)
            const reply = await need({kind: 'choose', label: labelOf(el) || '', asked: String(answer).split(' || ')[0], choices: menuAsOpened, ...(searchable ? {searchable, tried: []} : {})});
            const choice = typeof reply === 'string' ? reply : reply?.choice || '';
            if (!choice && reply?.searches?.length) { const found = await searchFor(el, answer, reply.searches); option = found.option; kind = found.kind; if (found.shown.length) shown = found.shown; }
            if (choice) { kind = pickKind(reply); if (typed) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ''); el.dispatchEvent(new Event('input', {bubbles: true})); } for (let waited = 0; waited < 2000 && !option; waited += 250) { await sleep(250); option = chosenOption(optionNodes(), choice); } }
          }
          // A type-to-search box ignores that scripted typing (its options come from a server after real keystrokes, so it showed none when it opened): the extension types for real. A menu that did show its choices is asked about by meaning above, not typed at again and again.
          const box = !option && !menuAsOpened.length && searchBoxOf(el);
          if (box) { const found = await typeToSearch(el, answer); option = found.option; kind = found.kind; if (found.shown.length) shown = found.shown; }
        }
        // Picked only when the page shows it (page/menu-pick.js); what was seen goes to flow.js clickCombos and the fill card's reason (observed, not assumed: 9 Oct 2026).
        const opened = el.getAttribute('aria-expanded') === 'true' || optionNodes().length > 0;   // before the pick closes it
        took = option ? await (window.__jobadabraMenuPick?.({el, option, control, readValue: comboValue, multiple: !!el.closest('[class*="is-multi"], [aria-multiselectable="true"]')}) ?? ((globalThis.__jobadabraPress?.(option) || option.click()), {selectedAfter: true, trusted: false})) : {selectedAfter: false, trusted: false};
        window.__jobadabraLastPick = {asked: opts.consent && option ? clean(option.textContent) : String(answer).split(' || ')[0], got: option ? clean(option.textContent) : '', kind: option ? kind || 'exact' : '', same: option ? !!window.__jobadabraValueClass?.fits?.(String(answer).split(' || ')[0], clean(option.textContent)) : null, opened, found: !!option, seen: (shown || []).length, choices: option ? [] : (shown || []).slice(0, 8).map(text => text.slice(0, 60)),
          peek: option ? '' : Array.from(D.all('[class*="menu-notice"], [class*="menu-list"], [role="listbox"]')).filter(n => !/iti__|country/.test(String(n.className))).map(n => clean(n.textContent).slice(0, 30)).slice(0, 3).join(' | '), ...took};   // choices, peek: the form's own wording of a menu nothing matched (its choices, or its "No options" notice), for the log; never the answer
        if (took.selectedAfter) { el.setAttribute('data-jobadabra-picked', clean(option.textContent).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, 160)); window.__jobadabraReadBack?.notePicks(el, [option.textContent]); done(); if (rest.length) moreChoices.push([field, rest.join(' && ')]); return; }   // the fill's own pick, for the one reader's mismatch (page/read-back.js)
        badge.textContent = suggested(answer); if (!option) window.__jobadabraMenuMissed?.(el, shown);   // page/propose.js: no text left in the box; its choices go to the app
      } finally { menu = null; window.__jobadabraPicking = false; attemptLog?.note(el, 'pick', before, !!took?.selectedAfter); } }, 120);
    };
    control.addEventListener('mousedown', onOpen, true); control.__jobadabraDisarm = done;
    return true;
  };

  // For "Fill drop-down menus too": the next armed dropdown, scrolled into view, as viewport coordinates
  // for a real click (sent by the extension through Chrome's debugger), or null when none is left.
  // skip: the ids of the menus already passed over (flow.js), or how many to pass. By id: a failed menu disarmed by the sweep below shifted every later one, so a count
  // passed over the next menu unclicked (27 Oct 2026, fair round form 102: School missed, then Degree was never clicked). The spot carries the menu's id.
  window.__jobadabraNextCombo = async (skip = 0) => {
    while (moreChoices.length) { const [field, answer] = moreChoices.shift(); armCombo(field, answer); }
    window.__jobadabraFillKit.confirmPhoneCountry?.();
    // A menu whose attempt log refuses another opening (page/attempts.js) is disarmed here, before it is counted and clicked: its suggestion stays for the person.
    for (const armed of D.all('[data-jobadabra-armed]')) {
      const box = armed.matches('input, select') ? armed : armed.querySelector('input[role=combobox], input, select');
      if (box && window.__jobadabraAttempts && !window.__jobadabraAttempts.mayTry(box, 'pick')) armed.__jobadabraDisarm?.();
    }
    const armed = Array.from(D.all('[data-jobadabra-armed]'));
    const control = Array.isArray(skip) ? armed.find(one => !skip.includes(one.dataset.jobadabraArmedId)) : armed[skip];
    if (!control) return window.__jobadabraFillKit.recheckPhoneCountry?.() ? window.__jobadabraNextCombo(skip) : null;   // every pick made: the phone's country is read back (page/phone-country.js)
    control.scrollIntoView({block: 'center', behavior: 'instant'});
    await sleep(120);
    const spot = window.__jobadabraAim?.at(control, {left: 40});   // a list still open over the menu: the press is not made (page/aim.js hits)
    return {x: -1, y: -1, ...spot,
      label: control.dataset.jobadabraArmed, id: control.dataset.jobadabraArmedId || ''};
  };
  // After the country menu is picked: where to type the national number (the widget adds the prefix).
  window.__jobadabraPhoneSpot = async () => {
    const phone = window.__jobadabraPhone;
    const el = phone && (D.byId(phone.field) || D.one(`[name="${CSS.escape(phone.field)}"]`));
    if (!el) return null;
    el.scrollIntoView({block: 'center', behavior: 'instant'});
    await sleep(120);
    return {field: phone.field, x: -1, y: -1, ...window.__jobadabraAim?.at(el, {left: 30}), text: phone.national};
  };
  // The label of a menu we opened, to pick or to read its choices (page/menu-lists.js), whose list still stands over the form; '' when none: the extension closes it. Never a list the person opened.
  // Why (24 Dec 2026, seen live): a list read before the fill stood open from then on in 12 of 63 fills and covered the next question, which stayed empty. The page's own events did not close it; what kept it open is not known.
  window.__jobadabraLeftOpen = async () => {
    if (window.__jobadabraPicking) return null;
    const open = el => !!el?.isConnected && el.getAttribute('aria-expanded') === 'true' && !!el.getClientRects().length;
    const el = [openedLast, ...D.all('[data-jobadabra-menu-read]')].find(open);
    if (!el) return null;
    // Measured on a public form: with the cursor out of its box unnoticed, such a list ignores Escape and a real press beside it; the cursor in and out again closes it, as does a real press on its own box (`x`, `y`).
    el.focus({preventScroll: true}); el.blur();
    await sleep(60);
    const control = comboControl(el), {width} = control.getBoundingClientRect();
    return {label: labelOf(el) || 'a menu', closed: !open(el), ...(open(el) ? {x: -1, y: -1, ...window.__jobadabraAim?.at(control, {left: Math.max(4, width - 14)})} : {})};
  };
  window.__jobadabraArmedCount = () => { window.__jobadabraFillKit.confirmPhoneCountry?.(); return D.all('[data-jobadabra-armed]').length; };
  Object.assign(window.__jobadabraFillKit, {DIAL, dialOf, armCombo});
})();

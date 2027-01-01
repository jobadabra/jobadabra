// The panel's reading of the form (read only): each question's text, which are required, which are filled, find by label, and the amber flash that points at one.
// Owns fields(), question(), find(), flash() and the knockout / agreement word lists the panel draws with. Injected before review.js (panel-files.js), shared as
// window.__jobadabraPanelForm (a content script has no imports). Guarded by app-core/test/panel-widgets, option-groups, control-marks, aria-hidden-select,
// select-chosen and desktop/test/typed-match, extension-files (the knockout words agree with the app's).
(() => {
  // Why (7 Nov and 22 Dec 2026): an employer can use the same question text, so only our own object identity marks the check; a tab's next page injects these files again into the same document
  // while the panel keeps the reader it first took, so the set is one per document, or the owner's robot check read as a question.
  const syntheticCaptchas = window.__jobadabraCaptchaFields ||= new WeakSet();   // words-ok: private display identity, never page classification
  /** Read private synthetic identity without changing canonical labels, matcher inputs or serialized field keys. */
  let badges = 0;   // the invisible checks' corner badges the last read of the fields passed over
  const noteBadge = is => { badges += is ? 1 : 0; return is; };
  const isSyntheticCaptcha = field => syntheticCaptchas.has(field);   // words-ok: private display identity, never page classification
  const SKIP = ['hidden', 'submit', 'button', 'reset', 'search', 'image'];
  // Questions a hiring system can be set to reject on by themselves (recruiters on r/recruiting, 2025-26: work authorisation, sponsorship, location or
  // office attendance, a required licence or language). Marked first, because a wrong or rushed answer here decides more than anything else on the form.
  const KNOCKOUT = /authori[sz]ed to work|authori[sz]ation|right to work|legally (eligible|entitled)|sponsor|visa|work permit|citizen|relocat|willing(ness)? to (work|commute|come|travel)|on-?site|in[- ]office|office (days|attendance)|days (a|per) week|reside|currently located|security clearance|licen[sc]e/i;
  const AGREE = /agree|consent|acknowledg|terms|privacy|policy|arbitrat|certif|attest|pledge/i;
  const clean = text => window.__jobadabraRequired.clean(text);
  const norm = text => clean(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const visible = el => !!(el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');

  // ---- reading the form (read only) ----
  function question(el) {
    const byIds = (el.getAttribute('aria-labelledby') || '').split(/\s+/).map(id => document.getElementById(id)?.textContent).filter(Boolean).join(' ');
    const own = byIds || el.getAttribute('aria-label') || Array.from(el.labels || [], label => window.__jobadabraRequired.read(label)).join(' ') || (el.type !== 'hidden' && window.__jobadabraLabelBefore?.(el)) || '';
    const legend = window.__jobadabraRequired.read(fieldsetTitle(el.closest('fieldset')) || (['radio', 'checkbox'].includes(el.type) ? window.__jobadabraRequired.rowTitle(el) : null));
    if (['checkbox', 'radio'].includes(el.type) && legend) return clean(legend);
    if (clean(own)) return clean(own);
    if (legend) return clean(legend);
    const above = window.__jobadabraTitleAbove(el, 'label, legend, [class*=label], [class*=question]', 4);   // the nearest title before it that no other control owns (page/label-before.js)
    if (above) return clean(above);   // the element: a star and its spoken twin are no words of it
    return clean(window.__jobadabraPartName?.(el) || el.name || el.id);
  }
  // A fieldset's title: its <legend>, or (Ashby) a <label> whose `for` points at no control. Ashby marks a required radio group only
  // by a "*" its CSS draws after that title (no attribute), so the class and the drawn "*" count too.
  const fieldsetTitle = set => set && (set.querySelector('legend') ||
    Array.from(set.querySelectorAll('label')).find(l => !l.control && !l.querySelector('input, select, textarea')));
  const titleRequired = title => !!title && (window.__jobadabraRequired.has(title) || /required/i.test(String(title.className || '')) ||
    String(getComputedStyle(title, '::after').content || '').includes('*'));
  const required = el => window.__jobadabraRequired.marked(el) ||
    [...(el.labels || [])].some(label => window.__jobadabraRequired.has(label)) ||
    (['checkbox', 'radio'].includes(el.type) && titleRequired(fieldsetTitle(el.closest('fieldset')) || window.__jobadabraRequired.rowTitle(el))) ||
    (el.tagName === 'BUTTON' && !el.labels?.length && titleRequired(window.__jobadabraTitleAbove(el, 'label, legend')));   // a menu named by a label the page did not tie to it
  // A control's state (a box, a menu, a picklist's chip, a choice, an upload slot that shows its file as a chip) is read by the one reader the fill and the judges use too
  // (page/read-back.js, injected before this file): one truth per control, never a copy that drifts (12 Oct 2026, Ashby: the fill said 8 filled, the panel 5/10 left).
  // A required custom control the readers in fields() do not know (a slider, a switch, a rich-text box): nothing says what it should hold, so it is
  // left for the person until its own state differs from the one first seen. Without it the panel said "Ready to submit" over an unanswered question.
  const firstState = new WeakMap();
  const widgetState = el => [...['aria-valuenow', 'aria-checked', 'aria-pressed', 'aria-selected'].map(name => el.getAttribute(name)), clean(el.textContent),
    el.querySelector('[aria-selected=true], [aria-checked=true]') ? 1 : 0].join('|');
  // A choice field's own option names, as the person sees them (a menu's placeholder, an empty value, is none): the app holds a detail it proposes to them
  // (review-payload.js `choices`; owner's 0.9.71 retest A07: Geneva offered for a yes/no question). Only a complete list, every name whole: a longer menu (countries) or a longer name reports none,
  // so a proposal past a cut is never refused (review of #4928).
  const SENT = {count: 300, name: 80};   // what review-payload.js sends: a name past it could read the same as another (review of #4928)
  const whole = (names, {count, name}) => (names.length <= count && names.every(item => item.length <= name) ? names : null);
  const choiceNames = (options, limit = SENT) => whole([...new Set(options.map(option => clean(option.labels?.[0]?.textContent || option.getAttribute?.('aria-label') || option.textContent || option.value || '')).filter(Boolean))], limit);
  const isMenu = el => el.matches(window.__jobadabraReadBack.MENU);   // a menu drawn as a button or a box: its choices are in the page, or kept on it by the fill (page/menu-lists.js)
  const choicesOf = (el, group, limit = SENT) => (group ? choiceNames(group.options, limit) : el.tagName === 'SELECT' ? choiceNames([...el.options].filter(option => option.value !== ''), limit)
    : isMenu(el) ? (names => (names.length ? whole(names, limit) : null))(window.__jobadabraReadBack.choicesOf(el)) : null);
  // A letter typed in the text box beside its upload answers that one field: the empty upload slot is no second question.
  // Only a box shown as that same question; a box with its own name leaves a missing CV listed.
  function dropAnsweredUploads(groups) {
    for (const {control, filled, label} of [...groups.values()]) {
      const shared = control?.tagName === 'TEXTAREA' && filled ? window.__jobadabraSharedLabel?.(control) : null;
      if (shared?.owner.type === 'file' && norm(label) === norm(shared.text) && !groups.get(shared.owner)?.filled) groups.delete(shared.owner);
    }
  }
  const noQuestion = (el, menus) => (el.tagName === 'BUTTON' ? !menus.has(el) : SKIP.includes(el.type)) || el.disabled;   // a button counts only when it is a menu
  const answered = el => (el.tagName === 'BUTTON' ? window.__jobadabraReadBack.answered(el) : window.__jobadabraReadBack.holds(el));
  // An answer of ours made for another place (permit-wait.js): the question is open until this place has its own. Returns `entries`, those ones marked unfilled.
  function openStale(entries) {
    for (const entry of entries) {
      const at = entry.control || entry.el, held = at.matches?.('[data-jobadabra-stale]') ? at : at.querySelector?.('[data-jobadabra-stale]');
      if (held && window.__jobadabraReadBack?.writtenByUs(held) !== false) entry.filled = false;
    }
    return entries;
  }
  function fields() {
    const groups = new Map(), menus = new Set(window.__jobadabraReadBack.customSelects(visible));   // a menu drawn as a <button> is a question, as the fill reads it, never a button to skip
    for (const el of document.querySelectorAll('input, textarea, select, button[aria-haspopup=listbox], [role=combobox]:not(input):not(textarea):not(select)')) {   // a select-only combobox is a <div role=combobox> holding its shown choice (page/read-back.js selectOnly)
      const slot = el.type === 'file' && !visible(el) ? window.__jobadabraReadBack.shownSlot(el) : null; if (noQuestion(el, menus) || window.__jobadabraReadBack.hiddenAway(el) || !(visible(el) || slot)) continue;   // a CV slot whose input the page hides counts by its visible zone (page/read-back.js)
      const group = ['checkbox', 'radio'].includes(el.type) ? window.__jobadabraOptionGroups?.groupOf(el) : null;   // one question is one row, however its options are named (page/option-groups.js, shared with the replay's truth reader)
      const key = group ? group.key : el;
      const filled = answered(el);   // the one reading (page/read-back.js): a box holding only a country code is empty, an upload slot by the file it shows
      const named = group?.box && window.__jobadabraOwnName?.(group.box);   // a group that names itself (aria-labelledby / aria-label: a UI5 radio group): that is the question, not the first option's own label
      const entry = groups.get(key) || {el: slot || el, label: named ? clean(named.text) : group && !group.box ? clean(window.__jobadabraTitleAbove(el, 'label, legend, [class*=label], [class*=question]', 4)?.textContent) || question(el) : question(el), required: false, filled: false, ai: false, byUs: false};   // the zone is what a person sees and is shown
      entry.required ||= required(el) || !!(group?.box && (group.box.getAttribute('aria-required') === 'true' || (named?.el && window.__jobadabraRequired.has(named.el))));   // the group's own mark: aria-required on it, or the star in the title it names itself by
      entry.ai ||= el.hasAttribute('data-jobadabra-ai'); entry.suggested ||= el.dataset.jobadabraSuggested || ''; entry.guess ||= !!el.dataset.jobadabraGuess; entry.wants ||= el.dataset.jobadabraWants || ''; entry.options ||= el.dataset.jobadabraOptions || '';   // page/propose.js: proposals, reported with what is left (the app's rows)
      entry.cause ||= el.dataset.jobadabraCause || ''; entry.differs ||= el.hasAttribute('data-jobadabra-differs'); entry.gaveUp ||= el.getAttribute('data-jobadabra-gaveup') || ''; entry.byUs ||= el.hasAttribute('data-jobadabra-filled') || el.hasAttribute('data-jobadabra-ai'); entry.category ||= el.dataset.jobadabraCategory || '';   // the AI's reading, any language (page/categories.js)
      entry.choices ||= choicesOf(el, group); entry.control ||= el; entry.group ||= group;
      entry.waits ||= el.dataset.jobadabraWaits || '';
      entry.draft ||= el.dataset.jobadabraDraft || '';   // page/fill-marks.js: text we drafted that the person has not yet read
      entry.changed ||= !!window.__jobadabraTypedChanged?.(el); entry.filled ||= filled && !entry.changed && !entry.draft;   // a box the page changed after we typed it is not filled (page/typed-check.js)
      groups.set(key, entry);
    }
    dropAnsweredUploads(groups);
    // A robot check (reCAPTCHA, hCaptcha, Turnstile) lives in a frame the form's inputs don't include: its answer is the hidden
    // response box those widgets keep in the page. Ticked by you, never by us; until then the form is not ready (8 Oct 2026, Migros).
    // The box around a check's response that holds nothing else the person fills: a form or section around it is never the check.
    const checkBox = box => (box.parentElement && !box.parentElement.querySelector('input:not([type="hidden"]), select, textarea:not([name$="captcha-response"]), button') ? box.parentElement : null);   // words-ok: the check's own response box, the selector of the loop below
    // Why (23 Dec 2026, A221; owner: "Yes, ignore the badge (Recommended)"): an invisible check parks a badge in a corner of the window, its answer empty until the page is sent; listed as a check, a filled form
    // could never be Ready. The badge is proven, never assumed (review of #5264: a visible box or puzzle can be a bare pinned frame too): a small frame whose own address says it is the invisible kind, pinned in a
    // bottom corner, its box holding no field, button or words of the page's own. Anything else, or anything that cannot be read, is a check.
    const cornerBadge = (frame, box) => {
      let pinned = box.parentElement;
      while (pinned && pinned !== document.body && getComputedStyle(pinned).position !== 'fixed') pinned = pinned.parentElement;
      if (!pinned || pinned === document.body || frame.tagName !== 'IFRAME' || !/[?&]size=invisible(&|$)/.test(frame.getAttribute('src') || '')) return false;
      const size = frame.getBoundingClientRect(), at = pinned.getBoundingClientRect();
      const cornered = at.bottom >= window.innerHeight - 40 && (at.right >= window.innerWidth - 20 || at.left <= 20);
      return size.width <= 270 && size.height <= 80 && cornered && !pinned.textContent.trim() && !pinned.querySelector('input:not([type="hidden"]), select, textarea:not([name$="captcha-response"]), button');   // words-ok: the check's own response box, as below
    };
    badges = 0;
    for (const box of document.querySelectorAll('textarea[name$="captcha-response"], input[name="cf-turnstile-response"]')) {
      // Why (A166, owner live on 0.9.89, 22 Dec 2026): a check may draw its frame in a closed shadow root, out of any query's reach; then the
      // visible box that holds it stands for the check, so it is listed and the form is not ready before it is done.
      const frame = box.parentElement?.querySelector('iframe') || box.closest('div')?.querySelector('iframe') || checkBox(box);
      if (!frame || !visible(frame) || noteBadge(cornerBadge(frame, box))) continue;
      const entry = {el: frame, label: 'Confirm you are not a robot', required: true, filled: !!String(box.value || '').trim(), ai: false, byUs: false};
      syntheticCaptchas.add(entry);   // words-ok: private display identity, never page classification
      groups.set(box, entry);
    }
    // Yes/No questions drawn as two toggle buttons (Ashby: aria-pressed, with a visually hidden checkbox no one sees): one field, filled when one of the two is pressed, required
    // as its title says; the checkbox inside the pair is that same question, never a second row (13 Oct 2026: each was listed twice; recorded yes-no-pair-counted-once-1).
    const pairs = new Map();
    for (const button of document.querySelectorAll('button[aria-pressed]')) {
      if (!/^(yes|no)$/i.test((button.textContent || '').trim()) || !visible(button)) continue;
      if (!pairs.has(button.parentElement)) pairs.set(button.parentElement, []);
      pairs.get(button.parentElement).push(button);
    }
    // What the fill marked on a question's own box (page/fill-report.js markFilled, page/propose.js), or on the one control inside it (`own`).
    // Why (A86, 21 Dec 2026): a Yes/No of two buttons read neither, so the app said "by you" of one we pressed, and an answer we only suggested was not shown.
    const marksOf = (box, own = {}) => ({byUs: !!own.byUs || box.hasAttribute('data-jobadabra-filled'), suggested: own.suggested || box.dataset.jobadabraSuggested || '', guess: !!own.guess || !!box.dataset.jobadabraGuess, options: own.options || box.dataset.jobadabraOptions || ''});
    for (const [box, buttons] of pairs) {
      const named = buttons.length > 1 && window.__jobadabraGroupTitle(box);   // two buttons; its own accessible name, else the nearest title before it no other control owns (page/label-before.js)
      if (!named) continue;
      const inner = [...groups].filter(([, entry]) => entry.el !== box && box.contains(entry.el)), title = named.el;
      inner.forEach(([key]) => groups.delete(key));   // what the fill marked on the checkbox (by us, suggested) stays with the question
      groups.set(box, {...inner[0]?.[1], el: box, label: clean(named.text), ...marksOf(box, inner[0]?.[1]), ai: false, choices: choiceNames(buttons),
        required: /required/i.test(title.className) || window.__jobadabraRequired.has(title),
        filled: buttons.some(button => button.getAttribute('aria-pressed') === 'true')});
    }
    // An ARIA radio group (role=radiogroup > role=radio, a hidden aria-hidden input inside each option): one question, however the options are drawn. The loop above skips the
    // aria-hidden inputs (react-select's helpers), so without this row the fill sees the question and the panel never counts it (Starling, 17 Oct 2026: 4 required Yes/No left,
    // panel "4 left" against 8). Filled when an option reads as on; required as the group or an option says, or its title shows the mark.
    // A group named only by a label link is the same question (the fill's reader marks it, page/radios.js namedGroups; hybrid fill move 1): its options are its children, on by an aria state or the fill's chosen mark.
    for (const box of document.querySelectorAll('[role=radiogroup], [data-jobadabra-named-group]')) {
      const options = [...(box.matches('[role=radiogroup]') ? box.querySelectorAll('[role=radio]') : box.children)].filter(option => option.tagName !== 'INPUT' && visible(option));
      if (options.length < 2 || !visible(box) || [...groups.values()].some(entry => entry.el === box || box.contains(entry.el))) continue;
      const named = window.__jobadabraOwnName?.(box) || window.__jobadabraGroupTitle?.(box);
      if (!named) continue;
      groups.set(box, {el: box, choices: choiceNames(options), label: clean(named.text), ai: box.hasAttribute('data-jobadabra-ai'), ...marksOf(box),
        required: box.getAttribute('aria-required') === 'true' || options.some(option => option.getAttribute('aria-required') === 'true') || (!!named.el && window.__jobadabraRequired.has(named.el)),
        filled: options.some(option => option.getAttribute('aria-checked') === 'true' || option.getAttribute('aria-pressed') === 'true' || option.dataset.jobadabraChosen === '1' || !!option.querySelector('input[type=radio]:checked'))});
    }
    const known = [...groups.values()];
    for (const {el} of window.__jobadabraSkeleton?.widgets(document, visible) || []) {
      if (known.some(entry => entry.el === el || entry.el?.contains?.(el) || el.contains(entry.el))) continue;   // a field the readers above already count
      const named = (el.getAttribute('aria-labelledby') || '').split(/\s+/).map(id => document.getElementById(id)?.textContent || '').join(' ');
      if (el.getAttribute('aria-required') !== 'true' && !window.__jobadabraRequired.has(named)) continue;
      const state = widgetState(el);
      if (!firstState.has(el)) firstState.set(el, state);
      groups.set(el, {el, label: question(el), required: true, filled: state !== firstState.get(el), ai: false, custom: true});   // custom: still a miss for reportMisses
    }
    // Required questions the page shows that none of the readers above read (page/coverage.js): left for you until answered, told apart at Submit.
    const cover = window.__jobadabraCoverage;
    if (cover) {
      const read = [...groups.values()].map(entry => entry.label);
      for (const item of cover.unread(document, read, visible)) {   // an ARIA radio group is read by the fill (page/radios.js): not unread, and its marks count
        const aria = item.area.matches?.('[role=radiogroup]') ? item.area : item.area.querySelector?.('[role=radiogroup]');
        groups.set(item.area, {el: item.area, label: item.question, required: true, filled: !item.shared && cover.answered(item.area), ai: false, unread: !aria, suggested: aria?.dataset.jobadabraSuggested || '', guess: !!aria?.dataset.jobadabraGuess, options: aria?.dataset.jobadabraOptions || ''});
      }
    }
    return openStale([...groups.values()]);
  }
  function find(label, list = fields()) {
    const wanted = norm(label);
    if (!wanted) return null;
    const exact = list.find(f => norm(f.label) === wanted);
    if (!exact && String(label).length === 120 && list.filter(f => norm(f.label).includes(wanted)).length > 1) return null;   // a cut key two questions share shows neither (A114)
    return exact || list.find(f => norm(f.label).includes(wanted) || (norm(f.label).length > 8 && wanted.includes(norm(f.label))))
      || byWords(wanted, list);
  }
  // Claude shortens questions ("Rationale or evidence for the high school selections" for "Please share your rationale
  // or evidence for the high school performance selections above…"): the field sharing most of its words, if at
  // least 70% of them and 3 or more.
  const WORD = /[\p{L}\p{N}]{3,}/gu;
  const STOP = new Set(['the', 'and', 'for', 'you', 'your', 'are', 'with', 'this', 'that', 'what', 'have', 'did', 'how', 'please', 'which']);
  function byWords(wanted, list) {
    const words = [...new Set(wanted.match(WORD) || [])].filter(word => !STOP.has(word));
    if (words.length < 2) return null;
    let best = null, bestShare = 0, bestCount = 0;
    for (const field of list) {
      const label = norm(field.label);
      const count = words.filter(word => label.includes(word)).length;
      if (count / words.length > bestShare) { best = field; bestShare = count / words.length; bestCount = count; }
    }
    return bestShare >= 0.7 && bestCount >= 3 ? best : null;
  }
  // The page's highlight for fields (one stylesheet, added once, shared by fill.js and review.js): a soft amber ring
  // and glow instead of a hard border or outline. "review": an answer the AI wrote (pulses 3 times, then stays soft);
  // "flash": the field the panel or the app pointed at (pulses, removed after a few seconds).
  const glowStyle = () => {
    if (document.getElementById('jobadabra-glow-style')) return;
    const style = document.createElement('style');
    style.id = 'jobadabra-glow-style';
    style.textContent = `
      @keyframes jobadabra-pulse { 0%, 100% { box-shadow: 0 0 0 2px rgba(245,158,11,.45), 0 0 10px 2px rgba(245,158,11,.18); }
        50% { box-shadow: 0 0 0 3px rgba(245,158,11,.75), 0 0 22px 6px rgba(245,158,11,.35); } }
      .jobadabra-review { box-shadow: 0 0 0 2px rgba(245,158,11,.45), 0 0 10px 2px rgba(245,158,11,.18) !important;
        animation: jobadabra-pulse 1.4s ease-in-out 3; transition: box-shadow .3s ease; }
      .jobadabra-flash { box-shadow: 0 0 0 3px rgba(255,178,36,.8), 0 0 24px 6px rgba(255,178,36,.35) !important;
        animation: jobadabra-pulse 1s ease-in-out 3; transition: box-shadow .3s ease; }
      @media (prefers-reduced-motion: reduce) { .jobadabra-review, .jobadabra-flash { animation: none; } }`;
    document.head.append(style);
  };
  function flash(el, {nearest = false} = {}) {
    // At once, so where the field landed is known. `nearest`: a field already in view stays where it is; one that had to move goes to the middle.
    // Why (A202, 22 Dec 2026, seen live on 0.9.97): "nearest" alone left it on the window's bottom edge, right under our panel, which then did not fold.
    const topOf = () => el.getBoundingClientRect?.().top, before = topOf();
    if (nearest) el.scrollIntoView({behavior: 'instant', block: 'nearest', inline: 'nearest'});
    if (!nearest || topOf() !== before) el.scrollIntoView({behavior: 'instant', block: 'center'});
    window.__jobadabraPanelYield?.(el.closest('fieldset') || el);   // the panel never sits on the field it points at (panel-yield.js)
    const target = el.closest('fieldset') || el;
    glowStyle();
    target.classList.remove('jobadabra-flash');
    void target.offsetWidth;  // restart the pulse when the same field is shown again
    target.classList.add('jobadabra-flash');
    setTimeout(() => target.classList.remove('jobadabra-flash'), 3500);
    // The cursor goes into text fields only: a dropdown would open its menu, a box would look ticked-by-us.
    if (!['checkbox', 'radio', 'file'].includes(el.type) && el.getAttribute('role') !== 'combobox' && el.tagName !== 'SELECT') el.focus({preventScroll: true});
  }
  window.__jobadabraPanelForm = {KNOCKOUT, AGREE, clean, norm, visible, question, fields, choicesOf, find, flash, isSyntheticCaptcha, cornerBadges: () => badges};   // words-ok: private display identity, never page classification
})();

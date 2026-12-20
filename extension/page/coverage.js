// Coverage: the questions a form SHOWS as required that the form reader did not read. The reader (page/fill.js, the panel in
// review.js) knows only the shapes it was taught; the page's own required marks ("*", a "required" class, a "*" drawn by CSS)
// say what it needs whatever its shape. A marked question no read field claims is a reading miss: it is listed for the person
// and reported, so a new layout teaches the product on its first visit instead of passing silently (Colonist on Ashby, 5 Oct
// 2026: two required radio groups were neither filled nor listed). Read only: it never changes the page. Loaded by the panel,
// the fill and the form lab (jobadabra-lab lab/form-lab.mjs), and by the tests (module.exports).
(() => {
  const clean = text => window.__jobadabraRequired.clean(text);
  const norm = text => clean(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // Where a question's title can be. Options' own labels are not marked required, so they never count.
  const TITLE = 'label, legend, [class*=question-title], [class*=questionTitle], [class*=field-label], [class*=fieldLabel], [class*=label], [class*=title], h3, h4, h5';
  const CONTROL = 'input:not([type=hidden]):not([type=submit]):not([type=button]), textarea, select, [role=radio], [role=checkbox], [role=combobox], [role=switch], [role=slider], [role=listbox], [role=textbox], [contenteditable=true], button[aria-pressed]';

  // The page says this title's question is required: a trailing "*", a "required" class, a "*" drawn before/after it, or a
  // marker element inside it.
  function marked(title, view) {
    if (window.__jobadabraRequired.has(title)) return true;
    if (/(^|[\s_-])required([\s_-]|$)/i.test(String(title.className?.baseVal ?? title.className ?? ''))) return true;
    if ([...title.querySelectorAll('[class*=required], [aria-label*=required i], abbr[title*=required i]')].some(mark => !window.__jobadabraRequired.hiddenIn(mark, title))) return true;   // a marker the page hides is not shown
    try {
      for (const pseudo of ['::after', '::before']) if (String(view.getComputedStyle(title, pseudo).content || '').includes('*')) return true;
    } catch { /* no styles (a test DOM) */ }
    return false;
  }
  // The question's area: its fieldset, else the nearest ancestor (5 levels up) that holds a control; null for a heading with
  // no control near it (a section title). An area that holds another required title is shared, so the title's own row is used.
  function areaOf(title) {
    const set = title.closest('fieldset');
    if (set && set.querySelector(CONTROL)) return set;
    for (let up = title.parentElement, i = 0; up && i < 5; up = up.parentElement, i++) {
      if (up.querySelector(CONTROL)) return up;
    }
    return null;
  }
  const kindsIn = area => [...new Set([...area.querySelectorAll(CONTROL)].map(el => el.getAttribute('role') || (el.tagName === 'INPUT' ? el.type || 'text' : el.tagName.toLowerCase())))].slice(0, 4);

  // An upload field that shows its file: the page drew a chip (a file name and a remove button) where its buttons were and dropped its own input, so the title has no control near it and its
  // area would climb to the whole form. The field is the widest box around the title (up to 5 levels) that holds no control; one that shows a file name is the upload step's slot
  // (page/upload.js reads it, by the file it shows), never a question the reader missed. A title with a control in its own field never gets here.
  function emptyField(title) {
    let box = title.parentElement, field = null;
    for (let up = 0; box && up < 5 && !box.querySelector(CONTROL); box = box.parentElement, up++) field = box;
    return field;
  }
  function showsFile(title) {
    const field = emptyField(title);
    return !!field && !!window.__jobadabraReadBack?.namesIn?.(field.innerText ?? field.textContent ?? '').length;
  }
  // read: the labels the reader has for this form (field labels, group questions). shown(el): is it visible. Returns
  // [{question, kinds, area, title, shared}] for each required-marked question with a control near it that no read label names.
  const unread = (doc, read, shown) => audit(doc, read, shown).filter(item => !item.read);
  // Every required-marked question with a control near it, each with read: true/false. The share read is the reader's coverage
  // (the form lab reports it per board, day by day: the number that shows whether reading gets better).
  function audit(doc, read, shown = () => true) {
    const view = doc.defaultView || doc.ownerDocument?.defaultView || globalThis;
    const labels = (read || []).map(norm).filter(Boolean);
    const claimed = q => labels.some(l => l === q || (q.length >= 8 && l.length >= 8 && (l.includes(q) || q.includes(l))));
    const out = [], areas = new Set(), seen = new Set(), titles = [];
    for (const title of doc.querySelectorAll(TITLE)) {
      if (title.closest('#jobadabra-review-host, .jobadabra-badge, [id^=jobadabra]')) continue;
      // A label wrapping its own control ("I agree *") is that control's label, read with it.
      if (title.querySelector(CONTROL) || !shown(title) || !marked(title, view)) continue;
      const question = clean(title);   // the element, so a star and its spoken twin are no words of it ("Email", never "Email * (required)": a filled Email read as a second, unread question)
      const q = norm(question);
      if (q.length < 3 || question.length > 200 || seen.has(q)) continue;
      titles.push(title);
      if (showsFile(title)) continue;
      const area = areaOf(title);
      const live = area ? [...area.querySelectorAll(CONTROL)].filter(shown) : [];
      // An upload alone (the CV, a cover letter file) is the CV step's, listed by the panel on its own.
      if (!live.length || areas.has(area) || live.every(el => el.type === 'file')) continue;
      seen.add(q);
      areas.add(area);
      out.push({question: question.slice(0, 120), kinds: kindsIn(area), area, title, read: claimed(q)});
      if (out.length >= 40) break;
    }
    out.push(...drawn(doc, claimed, shown, out));
    // An area that holds another required question's title is shared (a recorder's title with no control of its own climbs to the form): its controls answer THEIR questions, so
    // whether this one is answered is unknown, never "yes" (13 Oct 2026: a required recorder was traced filled because the form's first name box held a value).
    for (const item of out) item.shared = !item.own && titles.some(other => other !== item.title && item.area.contains(other));
    return out;
  }
  // Controls the site draws itself that say "required" on themselves (aria-required), with no starred title over them. Why (20 Dec 2026): nothing listed such a box, so the report said "0 left" while the check
  // before Submit held the job for it. Named by its own name, else the only words beside it ('' when there are none). own: the box is its own area; a title's question over it is that question.
  const DRAWN = '[role=checkbox], [role=switch], [role=slider], [role=textbox], [role=listbox], [contenteditable=true]';
  function wordsBeside(el) {
    for (let box = el.parentElement, up = 0; box && up < 4 && !box.matches('form, body, main'); box = box.parentElement, up++) {
      if ([...box.querySelectorAll(CONTROL)].some(other => other !== el && !el.contains(other) && !window.__jobadabraReadBack?.hiddenAway(other))) return '';   // the see-through input behind a drawn box is the same question
      const found = clean(box);
      if (found) return found;
    }
    return '';
  }
  function drawn(doc, claimed, shown, titled) {
    // A title is over the box only when the box is the one control of its area: the area of a title with a field of its own can be the whole form.
    const over = (item, el) => item.area.contains(el) && [...item.area.querySelectorAll(CONTROL)].every(other => other === el || el.contains(other) || !shown(other));
    return [...doc.querySelectorAll(DRAWN)].filter(el => el.getAttribute('aria-required') === 'true' && !el.matches('input, select, textarea') && shown(el) && !titled.some(item => over(item, el)))
      .map(el => ({el, question: (window.__jobadabraOwnName?.(el)?.text || wordsBeside(el)).slice(0, 120)}))
      .map(({el, question}) => ({question, kinds: [el.getAttribute('role') || 'textbox'], area: el, title: el, own: true, read: claimed(norm(question))})).slice(0, 40);
  }
  // A drawn box by its role: a list by its chosen option, a slider by its value, a text box by its text, every other one only when it says it is ticked. Words drawn inside a box are no answer.
  const TYPED = /^(text|textarea|email|tel|url|number|search|date|month|week|time|datetime-local)$/;   // an input whose value is typed, not a tick box's "on" or a hidden token (Claude review on #5022)
  const drawnAnswered = el => {
    const role = el.getAttribute('role');
    if (role === 'listbox') return !!el.querySelector('[role=option][aria-selected=true], [role=option][aria-checked=true]');
    if (role === 'slider') return !!(el.getAttribute('aria-valuetext') || el.getAttribute('aria-valuenow'));
    if (role === 'textbox' || !role) return !!String(el.textContent || '').trim() || [...el.querySelectorAll('input, textarea')].some(input => TYPED.test(input.type || 'text') && !!String(input.value || '').trim());   // a drawn box around a text input: its typed value (#5017)
    return el.getAttribute('aria-checked') === 'true';
  };
  // Is the question in this area answered now: a ticked choice, a typed value, a pressed button, a picked option.
  function answered(area) {
    for (const el of area.querySelectorAll(CONTROL)) {
      if (el.matches('input[type=radio], input[type=checkbox]')) { if (el.checked) return true; continue; }
      if (el.matches('input, textarea')) { if (window.__jobadabraBoxGiven ? window.__jobadabraBoxGiven(el.value) : String(el.value || '').trim()) return true; continue; }
      if (el.matches('select')) { if (window.__jobadabraChosen ? window.__jobadabraChosen(el) : el.selectedIndex > 0) return true; continue; }   // a real choice (browser-form-fastpath.js)
      if (el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-checked') === 'true') return true;
    }
    return !!area.querySelector('[class*=single-value], [class*=multi-value], [aria-selected=true]');
  }

  const api = {unread, audit, answered: area => (area.matches(DRAWN) ? drawnAnswered(area) : answered(area)), marked, norm, emptyField, TITLE};
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else window.__jobadabraCoverage = api;
})();

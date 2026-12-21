// What the page asks that a list of its inputs does not say, for the two readers that decide whether a form is finished: the judges' sketch (account-fill.js accountSketch) and the check before an
// automatic send (background-submit.js requiredComplete). Built only from the shared readers: the required mark (required-mark.js), a control's state (read-back.js), a group's title (label-before.js)
// and the marked questions (coverage.js). Structure only: no word, no language, no site; what a question means stays with the AI. Read only.
// Invariants: choices() and uploads() never say "given" without the page's own sign (a pressed button, our file's name shown); open() names only questions KNOWN to be empty, so a shape this
// reader cannot read never holds a finished form. Guard: desktop/integration/extension/asked-fields.test.mjs.
(() => {
  if (window.__jobadabraAsked) return;
  const D = window.__jobadabraDeep || {all: s => [...document.querySelectorAll(s)], one: s => document.querySelector(s), byId: id => document.getElementById(id)};   // also inside open shadow roots (page/deep-dom.js)
  const R = window.__jobadabraRequired, back = window.__jobadabraReadBack, cover = window.__jobadabraCoverage;
  const FIELDS = 'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=image]):not([type=reset]), select, textarea';
  const shown = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.closest('[id^=jobadabra]');
  // The "*" a person sees: in the words, or drawn by the page's style before or after them. A class name alone is no mark here ("not-required" holds the word too).
  const starred = el => !!el && (R.has(el) || ['::before', '::after'].some(part => String(getComputedStyle(el, part).content || '').includes('*')));
  const on = el => ['aria-pressed', 'aria-checked'].some(name => el.getAttribute(name) === 'true');

  // Questions drawn as two or more press buttons side by side (Yes/No): [{box, inputs, label, required, given}]. A hidden or helper box inside is the same question, and "No" leaves it unticked.
  const choices = () => {
    const groups = Map.groupBy([...D.all('button[aria-pressed]')].filter(button => shown(button) && !button.closest('[role=toolbar]')), button => button.parentElement);
    return [...groups].filter(([, buttons]) => buttons.length > 1).map(([box, buttons]) => {
      const title = window.__jobadabraGroupTitle(box);
      return title && {box, inputs: [...box.querySelectorAll(FIELDS)], label: R.clean(title.text), required: box.getAttribute('aria-required') === 'true' || starred(title.el), given: buttons.some(on)};
    }).filter(Boolean);
  };

  // Upload fields we gave a file to that hold no control any more (the page drew the file's chip where its buttons were): [{box, label, required, given}]. given: the field shows our file's name.
  // A redrawn field lost our mark: it is found by its title, and only while it shows the name.
  const uploads = () => {
    const names = new Set([...(window.__jobadabraAttached || []), ...[...D.all('[data-jobadabra-file]')].map(el => el.dataset.jobadabraFile)].filter(Boolean));
    const shows = box => [...names].some(name => back.shownText(box).includes(name)), rows = [];   // never by a name the page's own error holds
    const titles = [...D.all(cover.TITLE)].filter(el => shown(el) && !shows(el) && R.clean(el));
    const add = (box, title) => {
      if (!box || !title || box.querySelector(FIELDS) || rows.some(row => row.box.contains(box) || box.contains(row.box))) return;
      rows.push({box, label: R.clean(title), required: starred(title) || !!box.querySelector('[aria-required=true]') || box.closest('[aria-required]')?.getAttribute('aria-required') === 'true', given: shows(box), beside: back.newWords([box], [R.clean(title)], [...names])});
    };
    for (const box of D.all('[data-jobadabra-file]')) if (shown(box)) add(box, titles.find(title => box.contains(title)));
    for (const title of titles) { const box = names.size ? cover.emptyField(title) : null; if (box && shows(box)) add(box, title); }
    return rows;
  };

  // One starred control that is empty for sure. A choice is judged with its siblings (one of a group is enough) unless its own label carries the star; a file stays the check's own rule.
  const emptyControl = el => {
    if (el.type === 'file' || back.stateOf(el) !== 'empty' || ![...(el.labels || [])].some(starred)) return false;
    return el.type !== 'radio' || !el.name || ![...D.all('input[type=radio]')].some(other => other.name === el.name && other.form === el.form && other.getRootNode?.() === el.getRootNode?.() && other.checked);
  };
  // The starred questions the page shows that are known to be unanswered, by their words: [label]. Empty: nothing known is missing.
  const open = () => [...new Set(openRows().map(row => row.label))];
  // The same, each with `pick`: answered by choosing (a pair, a menu, a group of options), not by typing or by one tick.
  // Why (#4879): the send proof needs each tree's own legends, even when another tree repeats the same question.
  // The panel supplies only its own read labels, so its coverage comparison must stay in the tree it read.
  const auditQuestions = () => [document, ...(D.shadowRoots?.() || [])].flatMap(root => cover.audit(root, [], shown));
  const openRows = () => {
    const pairs = choices(), inPair = el => pairs.some(pair => pair.box.contains(el));
    const missing = pairs.filter(pair => pair.required && !pair.given).map(pair => ({label: pair.label, pick: true}));
    for (const el of D.all(FIELDS)) if (shown(el) && !el.disabled && !back.hiddenAway(el) && !inPair(el) && emptyControl(el)) missing.push({label: R.clean(el.labels[0]), pick: el.matches('select, [role=combobox], [type=radio]')});
    // A question whose star is on its title (a legend over radios or boxes): open when every control of its own area is a choice and none is on.
    for (const item of auditQuestions()) {
      if (item.shared || !starred(item.title)) continue;
      const own = [...item.area.querySelectorAll(`${FIELDS}, [role=radio], [role=checkbox], [aria-pressed]`)].filter(el => shown(el) && !inPair(el));
      const choice = el => el.matches('input[type=radio], input[type=checkbox], [role=radio], [role=checkbox]');
      if (own.length && own.every(choice) && !own.some(el => el.checked || on(el) || el.dataset.jobadabraChosen === '1')) missing.push({label: item.question, pick: own.length > 1});
    }
    return missing;
  };
  // Menus drawn with no input of their own: [{el, label, required, proven, state}]. Why (13 Dec 2026, seen live): four such menus, empty, were in nobody's list, so a form missing them read as complete.
  // Invariants: proven only for our own pick, still shown (page/read-back.js ownPick), the one thing the send check takes; state "filled" also for a choice the page showed among its options, and '' (not
  // known) for any other words, which may be a placeholder. A box beside the menu proves
  // nothing about it: it may be another question. Required: aria-required, any star in its own label (a label names one control, so a star with a tail is no legend), a starred
  // title over menus only, the words right before a menu no label names, or its own class. Why (21 Dec 2026, coordinator 27, from a real form): the last two were missing here while the fill knew them, so a
  // form with empty required menus read as complete in every mode.
  const ANY_STAR = /[*\u2217\uFF0A\u2731\u2733]/;
  const OTHERS = `${FIELDS}, ${back.MENU}`;
  // The words right before a menu, in its own row: never another control's label, never past another question. A select the page hides beside the menu is the same question (aria-hidden).
  const wordsBefore = el => {
    const other = node => node !== el && !node.contains(el) && node.getAttribute('aria-hidden') !== 'true' && shown(node);
    const holds = box => (box.matches(OTHERS) && other(box)) || [...box.querySelectorAll(OTHERS)].some(other);
    for (let node = el, up = 0; node?.parentElement && up < 4; node = node.parentElement, up++) {
      for (let prev = node.previousElementSibling; prev; prev = prev.previousElementSibling) {
        if (holds(prev)) return null;
        if (R.clean(prev)) return prev.control && prev.control !== el ? null : prev;
      }
      if (holds(node.parentElement)) return null;
    }
    return null;
  };
  // A class of its own that is the word itself; "not-required" is another class.
  const classed = el => ['required', 'is-required'].some(name => el.classList.contains(name));
  const menus = () => {
    const titled = auditQuestions().filter(item => !item.shared && starred(item.title));
    const alone = area => [...area.querySelectorAll(`${FIELDS}, [role=radio], [role=checkbox], [aria-pressed]`)].every(el => !shown(el));
    return [...D.all(back.MENU)].filter(el => shown(el) && !el.disabled && !el.closest('[role=toolbar]')).map(el => {
      const labels = [...(el.labels || []), ...String(el.getAttribute('aria-labelledby') || '').split(/\s+/).map(id => R.reference(el, id))].filter(Boolean);
      const title = titled.find(item => item.area.contains(el) && alone(item.area));
      const beside = labels.length ? null : wordsBefore(el), proven = back.ownPick(el);
      return {el, label: R.clean(labels[0] || title?.title || el.getAttribute('aria-label') || beside || ''), required: el.getAttribute('aria-required') === 'true' || labels.some(label => starred(label) || ANY_STAR.test(label.textContent)) || !!title || starred(beside) || classed(el),
        proven, state: proven || back.answered(el) ? 'filled' : String(el.textContent || '').trim() ? '' : 'empty'};
    });
  };
  // The required menus not proven answered, by their words. Apart from open(): that one names only what is known to be empty, and this may stop a menu the person or the site answered.
  const unproven = () => menus().filter(menu => menu.required && !menu.proven).map(menu => menu.label);
  // Every required question an untouched form shows that a list of its inputs does not say, for the readiness check: [{label, pick}]. Why (13 Dec 2026, seen live): the check listed typed boxes only, so a form
  // with six required menus was promised as "can be applied automatically" and the fill stopped at the first one.
  const questions = () => {
    const picked = [...D.all('select, [role=combobox]')].filter(el => shown(el) && !el.disabled && R.marked(el)).map(el => ({label: R.clean(el.labels?.[0] || el.getAttribute('aria-label') || ''), pick: true}));
    return [...openRows(), ...menus().filter(menu => menu.required && menu.state !== 'filled').map(menu => ({label: menu.label, pick: true})), ...picked].filter(row => row.label);
  };
  // filesShown(ms): resolves {waited, shown} once every file we attached shows in its field, or after `ms`. Why (13 Dec 2026, the practice app): a field that shows the CV's name 6 s after the attach was judged
  // in between as "the CV is missing", so a finished form went back to the person. The page's own change ends the wait; `ms` counts once per field, so one that never shows its file is not waited for again.
  const since = new WeakMap();
  const pending = ms => uploads().filter(row => !row.given).some(({box}) => {
    if (!since.has(box)) since.set(box, Date.now());
    return Date.now() - since.get(box) < ms;
  });
  const filesShown = ms => new Promise(resolve => {
    const from = Date.now();
    if (!pending(ms)) { resolve({waited: 0, shown: uploads().every(row => row.given)}); return; }
    let look = 0;
    const end = () => { seen.disconnect(); clearTimeout(limit); clearTimeout(look); resolve({waited: Date.now() - from, shown: uploads().every(row => row.given)}); };
    const seen = new MutationObserver(() => { look ||= setTimeout(() => { look = 0; if (!pending(ms)) end(); }, 100); });   // a busy page is read at most ten times a second
    const limit = setTimeout(end, ms);
    seen.observe(document.documentElement, {subtree: true, childList: true, characterData: true, attributes: true});
  });
  window.__jobadabraAsked = {choices, uploads, open, menus, unproven, questions, filesShown};
})();

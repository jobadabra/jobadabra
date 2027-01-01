// Rung 0 of the fill ladder: THE state of each control (spec docs/superpowers/specs/2026-10-12-fill-ladder.md, amendment 4 "one truth per control"). One reader for every control kind,
// loaded in both worlds (the panel's list in background.js, the fill kit's PAGE_FILES in page-files.js, and before every judges' sketch: account-fill.js sketchOf), so the panel's left
// count (review.js), the fill's end read (fill-read.js describeForm, flow.js), the judges' sketch (account-fill.js), the audit (browser-form-fastpath.js), coverage.js and the upload
// operator (upload.js) read the same state of the same control; they used to keep copies that drifted (12 Oct 2026, Ashby: the fill said "8 filled, 1 left", the panel "5/10 left").
// stateOf(el) -> committed (holds a value: the one the fill typed, when it typed one) | mismatch (the fill typed, the box holds something else) | empty | unknown (only the extension's
// own mark says a file went in: the slot shows no file). An upload slot is read by what it shows: the file in its input, or a file name shown in the slot's own area (a custom uploader
// clears input.files and shows the file as a chip), never by the extension's mark alone. pass() is the fill's end read once the page settled: it writes each state on its control
// (data-jobadabra-r0; unreachable when a dialog or a big fixed layer is drawn at the control's centre) and returns the states. Values never leave the page. Guard: app-core/test/read-back.test.js.
(() => {
  if (window.__jobadabraReadBack) return;
  const D = window.__jobadabraDeep || {all: s => [...document.querySelectorAll(s)], one: s => document.querySelector(s), byId: id => document.getElementById(id)};   // also inside open shadow roots (page/deep-dom.js)
  const visible = el => !!(el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
  const textOf = el => el?.innerText ?? el?.textContent ?? '';
  // aria-hidden marks a helper input (react-select's "required" input) that is no field; a select that still holds choices is the field a menu library hides beside its own box (Select2).
  const hiddenAway = el => el.getAttribute('aria-hidden') === 'true' && !(el.tagName === 'SELECT' && el.options.length > 1);
  // The site's own box (its header search): in the page's header, navigation or footer, outside every form, on a page whose questions are in a form. Never a question (A187, 22 Dec 2026).
  const siteChrome = el => !el.form && !!el.closest?.('header, nav, footer, [role=banner], [role=navigation], [role=search], [role=contentinfo]') && !el.closest?.('dialog, [role=dialog]')
    && [...(document.forms || [])].some(form => form.elements.length > 2);
  const own = el => !!el.closest?.('[id^=jobadabra], [id^=jobadabra]');   // the extension's own panel
  // A file name: a stem that starts with a letter or digit, then its extension ("cv.pdf"); a format hint ("(.pdf, .docx, max 5 MB)") holds no name.
  const FILE_NAMES = /[\p{L}\p{N}][^\s\\/]*\.(?:pdf|docx?|rtf|txt|odt)\b/giu;
  const namesIn = text => [...new Set(String(text || '').match(FILE_NAMES) || [])];

  // A menu holds an answer when its selected option is a real choice: text, not disabled or hidden, a value that is not, on the first option, empty or a placeholder sentinel
  // (0, -1); further down 0 is an answer ("Number of children" 0; #331). Not "any index but the first": a menu with no blank first option starts on a real choice (easytemp, 9 Oct 2026).
  const chosen = el => (o => !!o && !o.disabled && !o.hidden && !!o.text.trim() && !(o.index === 0 && /^(|0|-1)$/.test(o.value)))(el.options[el.selectedIndex]);
  // A custom dropdown's choice (its own value is only typed search text): react-select's chip in its own container, else in the field's own area up 4 boxes (never into another
  // field's), or a hidden input a <label for> points to there (a type-to-search picklist; SuccessFactors, 8 Oct 2026), else a chip in the nearest "container" that holds no other
  // field (a wrapper around the whole form is not this field's: its chips are other fields'). -> the element that holds it, or null.
  const CHIP = '[class*=single-value], [class*=multi-value]', FIELDS = 'input:not([type=hidden]), select, textarea';
  // A select-only combobox that is no input (ARIA's pattern, OpenUI5's sap.m.Select: <div role=combobox> holding the shown choice, and a hidden input with its key beside it): its own
  // words ARE the choice. A key beside it that is empty means the first, "nothing chosen" item is the one shown ("No Selection"): empty. Structure only; no word is read.
  const selectOnly = el => {
    if (el.matches('input, textarea, select') || !String(el.textContent || '').trim()) return null;
    const keys = [...(el.parentElement?.querySelectorAll('input[type=hidden], input[aria-hidden=true]') || [])];
    return keys.length === 1 && !String(keys[0].value || '').trim() ? null : el;
  };
  // A picker whose search box is a plain input and whose choice stands beside it as a chip (Workday's multi-select: "Switzerland (+41)" in a list of selected items, 16 Oct 2026):
  // the box's own field area (up while no other field lives there) holds a shown option that is selected (aria-selected=true) or a chip (an option with no aria-selected at all, which
  // a menu's choices always carry). Never while a menu is open there (aria-expanded=true): its options are choices, not the value. Structure only; no word is read.
  const chipOf = el => {
    let box = el;
    while (box.parentElement && box.parentElement !== document.body && box.parentElement.querySelectorAll(FIELDS).length <= 1) box = box.parentElement;
    if (box === el || box.querySelector('[aria-expanded=true]') || el.getAttribute('aria-expanded') === 'true') return null;
    return [...box.querySelectorAll('[role=option]')].find(option => visible(option) && String(option.textContent || option.getAttribute('aria-label') || '').trim() &&
      (option.getAttribute('aria-selected') === 'true' || !option.hasAttribute('aria-selected'))) || null;
  };
  const comboValue = el => {
    const own = el.closest('[class*=select__container]')?.querySelector(CHIP);
    if (own) return own;
    if (!el.matches('input, textarea, select') && String(el.textContent || '').trim()) return selectOnly(el);   // shown words: the choice (or the placeholder item); none: the chip search below
    for (let box = el.parentElement, i = 0; box && i < 4 && box.querySelectorAll(FIELDS).length <= 1; box = box.parentElement, i++) {
      const found = box.querySelector(CHIP) || [...box.querySelectorAll('input[type=hidden][id]')].find(hidden => hidden.value && hidden.getRootNode().querySelector(`label[for="${CSS.escape(hidden.id)}"]`));
      if (found) return found;
    }
    const container = el.closest('[class*=container]');
    return (container && container.querySelectorAll(FIELDS).length <= 1 ? container.querySelector(CHIP) : null) || ownText(el);
  };
  // A search box with no chip and no key shows its choice as its own text. That counts only while it shows the very option the fill picked, its list closed: any other
  // text in it is search text (A203, 22 Dec 2026: a picked Location read as empty, was tried until given up, and "Use" was then refused).
  const ownText = el => (el.tagName === 'INPUT' && el.getAttribute('aria-expanded') !== 'true' && !!el.value && el.getAttribute('data-jobadabra-picked') === alnum(el.value).slice(0, 160) ? el : null);
  // An upload slot whose input the page hides (display:none: react-dropzone draws its own zone, 12 Oct 2026 widget zoo): its visible area, the nearest shown box around the
  // input that holds no other field (at most 4 up), or null. The panel and the judges count such a slot by it, so the CV the fill attached there is never invisible to them.
  const shownSlot = input => {
    for (let box = input.parentElement, i = 0; box && i < 4; box = box.parentElement, i++) {
      if ([...box.querySelectorAll(FIELDS)].some(other => other !== input && other.type !== 'file')) return null;
      if (visible(box)) return box;
    }
    return null;
  };
  // The file this extension attached to a slot (page/upload.js marks the input and the slot with its name), if any. The mark outlives the file: an input that holds another one now has the person's own
  // replacement, and ours is gone (Codex on #4992: a DOCX chosen over our refused PDF still read as the PDF, so the CV stayed missing).
  const ours = input => {
    const mark = input.dataset?.jobadabraInputFile || input.closest?.('[data-jobadabra-file]')?.dataset.jobadabraFile || '', now = input.files?.[0]?.name;
    return now && now !== mark ? '' : mark;
  };
  // What an upload slot shows: its area up from the input while no other visible control lives there (at most 10 boxes), and the slot this extension marked when it attached.
  const slotAreas = input => {
    let box = input;
    for (let i = 0; i < 10 && box.parentElement; i++) {
      const up = box.parentElement;
      if ([...up.querySelectorAll('input, textarea, select')].some(other => other !== input && other.type !== 'file' && other.type !== 'hidden' && visible(other))) break;
      box = up;
    }
    const marked = input.closest?.('[data-jobadabra-file]');
    return marked && !box.contains(marked) ? [box, marked] : [box];
  };
  // Where a page says something went wrong, by its own structure: an alert, or what a field names as its error. A file name there is no file: "cv.pdf is larger than 2 MB" read as the CV attached (20 Dec 2026).
  const alarmsIn = area => {
    const named = [...D.all('[aria-errormessage]')].flatMap(el => String(el.getAttribute('aria-errormessage')).split(/\s+/)).filter(Boolean);
    return [...area.querySelectorAll('[role=alert], [role=alertdialog], [aria-live=assertive]'), ...[...area.querySelectorAll('[id]')].filter(el => named.includes(el.id))].filter(el => !el.querySelector('input, select, textarea'));
  };
  /** The words an area shows outside its alarms: where a file name counts as a file shown. */
  const shownText = area => alarmsIn(area).reduce((text, alarm) => text.replace(textOf(alarm), ' '), textOf(area));
  const slotText = input => slotAreas(input).map(shownText).join(' ');
  // The pieces of text an area shows, a button's or a link's own words apart ("Remove", "Replace"): [words].
  const piecesIn = area => {
    const found = [], walk = document.createTreeWalker(area, 4);   // 4: text nodes
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const text = node.textContent.replace(/\s+/g, ' ').trim(), el = node.parentElement;
      if (text && el && visible(el) && !own(el) && !el.closest('button, a, [role=button], script, style, option')) found.push(text.slice(0, 160));
    }
    return found;
  };
  /**
   * The words of an area that were not there before the file went in, its file names and bare sizes ("3.2 MB") apart: what the page may be saying about the file, '' when nothing.
   * No rule here knows what they mean: the form judge reads them (desktop/lib/form-judge.js). `before`: the pieces seen first; `names`: our own files' names.
   */
  const newWords = (areas, before = [], names = []) => [...new Set(areas.flatMap(piecesIn))].filter(text => !before.includes(text))
    .map(text => names.filter(Boolean).reduce((rest, name) => rest.split(name).join(' '), text).replace(FILE_NAMES, ' ').replace(/\s+/g, ' ').trim())
    .filter(text => /\p{L}/u.test(text) && !/^\P{L}*\d\P{L}*\p{L}{1,2}\P{L}*$/u.test(text)).join(' ').slice(0, 240);
  // The file names the slot showed at first sight, kept on its input: written by the first reader in either world, and by page/upload.js before it attaches anything.
  const baseline = input => {
    if (!input.hasAttribute('data-jobadabra-names-first')) input.setAttribute('data-jobadabra-names-first', JSON.stringify(namesIn(slotText(input)).slice(0, 8)));
    if (!input.hasAttribute('data-jobadabra-words-first')) input.setAttribute('data-jobadabra-words-first', JSON.stringify(slotAreas(input).flatMap(piecesIn).slice(0, 60)));
    return firstOf(input, 'names');
  };
  const firstOf = (input, what) => { try { return JSON.parse(input.getAttribute(`data-jobadabra-${what}-first`)) || []; } catch { return []; } };
  // The file a slot is about: the one this extension attached, else the one in the input (the person's own choice carries no mark of ours, and a page refuses it just the same).
  const about = input => ours(input) || input.files?.[0]?.name || '';
  /** What the page wrote beside an upload slot since a file went in (newWords), '' when nothing or when no file did. */
  const besideFile = input => (about(input) ? (baseline(input), newWords(slotAreas(input), firstOf(input, 'words'), [about(input)])) : '');
  // The page itself calls the field wrong: by its mark, or by its own error on the field (never by "required" and empty, which says nothing of a chip the page drew).
  const refused = input => input.getAttribute('aria-invalid') === 'true' || !!input.validity?.customError;
  // Whether the field's own list of types (`accept`) takes our file, by its name's ending and its type. No list, or one that names no type: everything.
  const MIME = {pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', rtf: 'application/rtf', txt: 'text/plain', odt: 'application/vnd.oasis.opendocument.text'};
  const takes = (input, name, type = '') => {
    const list = String(input.getAttribute('accept') || '').toLowerCase().split(',').map(item => item.trim()).filter(Boolean), end = /\.([a-z0-9]+)$/i.exec(name || '')?.[1]?.toLowerCase();
    if (!list.length || !end) return true;
    const kinds = [type.toLowerCase(), MIME[end]].filter(Boolean);
    return list.some(item => (item.includes('/') ? item === '*/*' || kinds.includes(item) || item.endsWith('/*') && kinds.some(kind => kind.startsWith(item.slice(0, -1))) || item.split('/')[1].split(/[-.+]/).includes(end) : item.replace(/^\*?\./, '') === end));
  };
  // committed: the input holds a file, or the slot shows the file this extension attached, or a file name that was not there at first sight (a chip the uploader drew).
  // unknown: only the extension's own mark says a file went in, or the slot showed a name from the start (an example in a hint, a file attached before anyone looked):
  // never counted as filled (cc's review of #507, 12 Oct 2026: "Accepted: resume.pdf" in an empty slot read as a CV). empty: nothing at all (a format hint alone).
  // Why (20 Dec 2026, coordinator 27: "a CV counts as in only when the page shows it accepted it"): a field the page marks wrong, or one that does not take our file's type, is unknown too, whatever it holds.
  const fileState = input => {
    if ((input.files?.length || ours(input)) && (refused(input) || !takes(input, ours(input)))) return 'unknown';
    if (input.files?.length) return 'committed';
    const first = baseline(input), name = ours(input), text = slotText(input), shown = namesIn(text);
    if ((name && text.includes(name)) || shown.some(found => !first.includes(found))) return 'committed';
    return name || shown.length ? 'unknown' : 'empty';
  };
  /** For the check before an automatic Submit only: a hidden field that holds the file while its slot shows neither the file nor anything new says nothing to a person, so it proves nothing. */
  const fileSilent = input => {
    if (!input.files?.length || (visible(input) && getComputedStyle(input).opacity !== '0')) return false;
    return !slotText(input).includes(about(input)) && !besideFile(input);
  };
  /** Why a file that went in does not count as in, or was kept out for its type (page/upload.js fitting), in a fixed word for the log, never a page word or a file name: 'wrong_type' | 'marked_invalid' | 'emptied' | 'shows_nothing', or '' when it does. */
  const fileWhy = input => (!about(input) ? (input.hasAttribute('data-jobadabra-wrong-type') ? 'wrong_type' : '') : !takes(input, ours(input)) ? 'wrong_type' : refused(input) ? 'marked_invalid' : fileState(input) !== 'committed' ? 'emptied' : fileSilent(input) ? 'shows_nothing' : '');
  // A box: empty when it holds nothing or only a calling code (page/typed-check.js); mismatch when the fill typed it and it holds something else now.
  const boxState = el => {
    if (!(window.__jobadabraBoxGiven ? window.__jobadabraBoxGiven(el.value) : !!String(el.value ?? '').trim())) return 'empty';
    const typed = el.getAttribute('data-jobadabra-typed');
    return typed && window.__jobadabraTypedSame && !window.__jobadabraTypedSame(typed, el.value) ? 'mismatch' : 'committed';
  };
  // The fill picked one option (data-jobadabra-picked: its letters and digits, page/browser-form-fastpath.js, page/fill-menus.js) and the menu shows another: the page set it
  // back to its own (cc's review of #507: a country menu on the page's default read as answered).
  const alnum = text => String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const pickedOther = (el, shown) => { const picked = el.getAttribute('data-jobadabra-picked'), now = alnum(shown); return !!picked && now !== picked && !(/^\d{1,4}$/.test(now) && /\d+$/.exec(picked)?.[0] === now); };   // a picker that shows the picked option's calling code only ("Switzerland +41" -> "+41") is that option; the whole code, so "+1" is never "+41"
  // What a custom dropdown shows of its choice: a chip's words; for a labelled hidden input, which holds a key ("688", SuccessFactors), the words in the box itself. A pick
  // counts as kept only when the box shows it: an empty box beside a key proves nothing (cc, 14 Oct 2026). Since ad30229 the key itself was compared with the picked option,
  // so every correct pick read as another one (Breitling: Country and language left). Guard: app-core/test/picklist-hidden-key.test.js.
  const comboShown = (el, value) => (value.type === 'hidden' ? el.value : value.textContent || value.value);
  // What the fill's own marks say of a control: gaveUp, its attempt log is spent (page/attempts.js); real, rung 0 typed it for real, kept or lost (page/fill-verify.js).
  // The words a filled question shows, by the field id the form reader gave it (A157, 22 Dec 2026: a place the applicant chose goes with the open questions, extension/filled-context.js):
  // a menu's chosen option, a custom dropdown's choice, a radio group's checked option, a box's text; '' for anything empty or else.
  const shownFor = id => {
    const radio = id.startsWith('radio:') && [...document.getElementsByName(id.slice(6))].find(each => each.type === 'radio' && each.checked);
    if (radio) return String(radio.labels?.[0]?.textContent || radio.value || '');
    const el = document.getElementById(id) || document.getElementsByName(id)[0];
    if (!el || stateOf(el) !== 'committed') return '';
    if (el.tagName === 'SELECT') return el.options[el.selectedIndex]?.text || '';
    if (el.getAttribute('role') === 'combobox') { const value = comboValue(el); return value ? String(comboShown(el, value) || '') : ''; }
    return ['checkbox', 'radio', 'password', 'file'].includes(el.type) || el.tagName === 'TEXTAREA' ? '' : String(el.value || '');
  };
  const marksOf = el => ({...(el.hasAttribute('data-jobadabra-gaveup') ? {gaveUp: true} : {}), ...(el.getAttribute('data-jobadabra-real') ? {real: el.getAttribute('data-jobadabra-real')} : {})});
  // Why (27, 23 Dec 2026): a list took its catch-all for the person's words and nobody could say which box takes them; with the next answer the run went on and could send without them. Such a list
  // (page/propose.js __jobadabraOwe) is not answered while it shows that choice and none of the boxes that may take the words holds what the person typed there themselves: a text of our fill or of the page may be the answer to another question. Their own pick in the list (personPick) settles it.
  const unsaid = el => !!el.dataset?.jobadabraUnsaid && alnum(comboShown(el, comboValue(el)) || el.value || el.textContent) === el.dataset.jobadabraUnsaid
    && !D.all('[data-jobadabra-maybe]').some(box => box.dataset.jobadabraMaybe === el.dataset.jobadabraOwes && 'jobadabraByHand' in box.dataset && String(box.value || '').trim());
  document.addEventListener?.('input', event => {
    const box = event.composedPath()[0];
    if (event.isTrusted && box?.dataset?.jobadabraMaybe && !document.documentElement.hasAttribute('data-jobadabra-driving')) box.dataset.jobadabraByHand = '';
  }, true);
  /** Whether a list shows a catch-all whose words are in no box yet (unsaid, or a known box that is still empty): the kept form does not keep that choice as an answer (desktop/ready-fill/live.mjs), so a reopened form asks it again. */
  const wordsOut = el => unsaid(el) || !!el.dataset?.jobadabraOwes && D.all('[data-jobadabra-owed]').some(box => JSON.parse(box.dataset.jobadabraOwed)[0] === el.dataset.jobadabraOwes && window.__jobadabraRequired?.owed(box) && !String(box.value || '').trim());
  // The calling code in a text ("Romania +40" -> "40"), and the one a menu shows as its choice; '' when none. A phone's country menu that shows another code than the number's (data-jobadabra-phone-dial,
  // page/phone-country.js) is not answered: the number under it would reach nobody (A301, 24 Dec 2026).
  const dialIn = text => /\+\s?(\d{1,4})(?!\d)/.exec(String(text ?? ''))?.[1] || '';
  const dialShown = el => dialIn(el.tagName === 'SELECT' ? el.options[el.selectedIndex]?.text : el.matches(MENU) ? el.textContent : (value => (value ? comboShown(el, value) : ''))(comboValue(el)));
  const wrongDial = el => { const dial = el.getAttribute?.('data-jobadabra-phone-dial'), shown = dial && dialShown(el); return !!shown && shown !== dial; };
  const stateOf = el => (el && (unsaid(el) || wrongDial(el)) ? 'mismatch' : readState(el));
  // A choice as it stands: none, another than the fill picked, or kept.
  const choiceState = (el, value, shown) => { if (!value) return 'empty'; return pickedOther(el, shown()) ? 'mismatch' : 'committed'; };
  const readState = el => {
    if (!el) return 'empty';
    if (el.type === 'file') return fileState(el);
    if (el.type === 'checkbox' || el.type === 'radio') return el.checked ? 'committed' : 'empty';
    if (el.tagName === 'SELECT') return choiceState(el, chosen(el), () => el.options[el.selectedIndex]?.text);
    if (el.getAttribute('role') === 'combobox') { const value = comboValue(el); return choiceState(el, value, () => comboShown(el, value)); }
    const state = boxState(el);
    if (state !== 'empty' || el.type === 'password' || el.tagName === 'TEXTAREA') return state;
    const chip = chipOf(el);
    return !chip ? state : pickedOther(el, chip.textContent || chip.getAttribute('aria-label')) ? 'mismatch' : 'committed';
  };

  // The options of the list tied to `box`: the one it names, else the one inside the closest wrapper that holds this box and no other; [] when neither. Stricter than listOf below on purpose: a pick must not come from a neighbour's list.
  const tiedOptions = box => {
    const named = box?.getRootNode?.().getElementById?.(box.getAttribute('aria-controls') || box.getAttribute('aria-owns') || '');
    for (let up = box?.parentElement, list = named; up || list; up = up?.parentElement, list = null) {
      const found = list || (up.querySelectorAll('input[role=combobox]').length === 1 && up.querySelector('[role=listbox]'));
      if (found) return [...found.querySelectorAll('[role=option]')];
    }
    return [];
  };

  // The person's own pick in such a box (A204: the same reading, for a city they choose in the page) is marked as the fill's picks are: a real press on an option, or Enter,
  // while its list is open, and then what the box shows once the list has closed. Enter counts only for a highlighted option or a text that is one of the options: a bare search text left in the box is not a pick.
  const personPick = event => {   // also ends `unsaid`
    if (!event.isTrusted || !(event.type === 'keydown' ? event.key === 'Enter' : event.composedPath()[0]?.closest?.('[role=option]'))) return;
    const box = D.all('input[role=combobox][aria-expanded=true]')[0];
    // Only the box's own list counts (Gitar on #5250: another open list holding the same words is no pick); a box no list can be tied to counts nothing.
    const offered = event.type === 'keydown' && !box?.getAttribute('aria-activedescendant') ? tiedOptions(box).map(option => alnum(option.textContent)) : null;
    if (box) setTimeout(() => { if (box.value && box.getAttribute('aria-expanded') !== 'true' && (!offered || offered.includes(alnum(box.value)))) { box.setAttribute('data-jobadabra-picked', alnum(box.value).slice(0, 160)); delete box.dataset.jobadabraUnsaid; } }, 300);
  };
  for (const type of ['mousedown', 'keydown']) document.addEventListener?.(type, personPick, true);

  // A menu drawn as a button or a box, no input in it (<button role=combobox>, <div aria-haspopup=listbox>): its words are its choice or its placeholder, and nothing in the page's structure says which.
  const MENU = ':is([role=combobox], [aria-haspopup=listbox]):not(input, select, textarea):not(:has(input:not([type=hidden]), select, textarea))';
  const words = el => alnum(el.textContent).slice(0, 160), oursShown = el => !!words(el) && el.getAttribute('data-jobadabra-picked') === words(el);
  // Is the question of such a menu answered, as far as the fill can tell? Why (13 Dec 2026): a placeholder's words read as a choice, so the fill called the menu filled and never answered it. Our pick
  // and words once seen among its own options (choiceThere) are an answer; any other words are still to answer, and a hidden value beside it proves nothing (it may be a form's token). Every other control: its state.
  const answered = el => (!el.matches(MENU) ? stateOf(el) === 'committed'
    : !wrongDial(el) && (oursShown(el) || (!!words(el) && el.getAttribute('data-jobadabra-choice-there') === words(el))));
  // With its list open: do the words it shows name one of its options, not picked by us? Then the site or the person chose it: noted, and the fill never changes it. An option that is disabled or has an
  // empty value is the list's own placeholder.
  const choiceThere = (el, options) => {
    if (!el.matches?.(MENU) || !words(el) || oursShown(el)) return false;
    const real = options.filter(option => option.getAttribute('aria-disabled') !== 'true' && ![option.getAttribute('data-value'), option.getAttribute('value')].includes(''));
    if (!real.some(option => words(option) === words(el))) return false;
    el.setAttribute('data-jobadabra-choice-there', words(el));
    return true;
  };
  // The fill's operators (page/controls.js, page/press-real.js) saw their option shown in such a menu: what it shows now is our pick.
  const notePick = el => { if (el.matches(MENU)) el.setAttribute('data-jobadabra-picked', words(el)); };
  // Our own fill's choice in a custom menu, still shown there: the one answer the check before an automatic send (background-submit.js requiredComplete) takes from a menu whose search box is empty.
  // Why (13 Dec 2026, owner: "Only our own answer (Recommended)", "Keep handing it back (Recommended)"): a finished form with such a menu always went back to the person. Invariants: the option we
  // marked when the pick took, read again from the page, one shown choice, the menu closed; a placeholder, another choice, two choices, or one made by the site or by hand is never ours.
  const ownPick = el => {
    const picked = el.getAttribute('data-jobadabra-picked');
    if (!picked || el.getAttribute('aria-expanded') === 'true') return false;
    if (el.matches(MENU)) return visible(el) && oursShown(el);
    if (el.getAttribute('role') !== 'combobox') return false;
    const value = comboValue(el), beside = value?.parentElement?.querySelectorAll(CHIP) || [];
    return !!value && visible(value) && [...beside].filter(chip => !value.contains(chip)).length === 0 && stateOf(el) === 'committed';
  };

  // Something drawn over the control's centre that is a dialog or a fixed layer over most of the window, and does not hold the control (structure only, as extension/on-top.js).
  const DIALOG = '[role=dialog], [role=alertdialog], [aria-modal=true], dialog[open]';
  const covered = el => {
    const box = el.getBoundingClientRect(), x = box.left + box.width / 2, y = box.top + box.height / 2;
    if (!box.width || !box.height || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return false;   // off screen: nothing is drawn there to ask
    const top = document.elementFromPoint(x, y);
    if (!top || own(top) || el.contains(top) || top.contains(el) || [...(el.labels || [])].some(label => label.contains(top))) return false;
    for (let node = top; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      const layer = node.matches(DIALOG) || (getComputedStyle(node).position === 'fixed' && (b => b.width * b.height >= 0.4 * innerWidth * innerHeight)(node.getBoundingClientRect()));
      if (layer) return !node.contains(el);
    }
    return false;
  };
  // Until the page has been still for quietMs (our own marks and panel do not count), at most maxMs.
  const settle = (quietMs, maxMs) => new Promise(resolve => {
    let last = Date.now();
    const started = last, watch = new MutationObserver(records => { if (records.some(record => !own(record.target.nodeType === 1 ? record.target : record.target.parentElement || document.body) && !String(record.attributeName || '').startsWith('data-jobadabra'))) last = Date.now(); });
    watch.observe(document.documentElement, {subtree: true, childList: true, attributes: true, characterData: true});
    const tick = () => { if (Date.now() - last >= quietMs || Date.now() - started >= maxMs) { watch.disconnect(); resolve(); } else setTimeout(tick, 100); };
    setTimeout(tick, 100);
  });
  const SKIP = ['hidden', 'submit', 'button', 'image', 'reset'];
  // The fill's end read: every control of the page (a file input even when the page hides it behind its own button), its state written on it. -> [{field, type, state, file?}]
  const pass = async ({quietMs = 700, maxMs = 2000} = {}) => {
    await settle(quietMs, maxMs);
    const rows = [];
    for (const el of D.all('input, select, textarea')) {
      if (SKIP.includes(el.type) || el.disabled || own(el) || (el.type !== 'file' && !visible(el))) continue;
      let state = stateOf(el);
      if (state !== 'committed' && el.type !== 'file' && covered(el)) state = 'unreachable';
      el.setAttribute('data-jobadabra-r0', state);
      rows.push({field: el.id || el.name || '', type: el.type === 'file' ? 'file' : el.getAttribute('role') === 'combobox' ? 'combobox' : el.tagName === 'SELECT' ? 'select' : el.type || 'text', state,
        ...(el.type === 'file' && ours(el) ? {file: ours(el)} : {}), ...marksOf(el)});
    }
    return rows;
  };
  window.__jobadabraChosen = chosen;   // the name the audit and coverage.js call it by
  // Custom dropdowns that are no input (<div role=combobox>, <button aria-haspopup=listbox>): fields the form reader and the audit both list, shown and not wrapping a real control
  // (a combobox that holds its own input is read through the input). The list they open sits in the page, named by aria-controls or beside the trigger.
  // The trigger's own wrapper holds its real field: one box beside it in a wrapper that is no form or fieldset (a trigger set straight in a form among its other boxes is the question
  // itself: widget zoo custom-select-1, a div combobox named by aria-labelledby, was never read).
  const ownField = el => { const up = el.parentElement; return !!up && !up.matches('form, fieldset') && up.querySelectorAll('input:not([type=hidden]), select, textarea').length === 1; };
  const customSelects = shown => [...D.all('div[role=combobox], button[role=combobox], button[aria-haspopup=listbox]')]
    .filter(el => shown(el) && !el.disabled && !hiddenAway(el) && !el.querySelector('input:not([type=hidden]), select, textarea') && !ownField(el));   // nor one whose own wrapper holds the real field (Workday's Phone Device Type button + its text input): that input is the question
  const listOf = el => (el.getAttribute('aria-controls') && window.__jobadabraRequired?.reference(el, el.getAttribute('aria-controls'))) || el.parentElement?.parentElement?.querySelector('[role=listbox]');
  const optionsOf = el => Array.from(listOf(el)?.querySelectorAll('[role=option]') || []);
  // A menu whose list is in the page only while open: what the fill read there once (page/menu-lists.js), kept on the control.
  const listed = el => { try { return JSON.parse(el.getAttribute('data-jobadabra-listed') || '[]'); } catch { return []; } };
  const choicesOf = el => {
    const now = optionsOf(el).map(o => String(o.textContent || '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 301);   // one past what panel-form.js takes as a whole list, so a longer one still reads as cut
    return now.length ? now : listed(el);
  };
  // A text box that searches a list (an input with role=combobox): its choices are what the fill read with nothing typed (page/menu-lists.js), never what the list shows now, which is what the typed words left of it.
  // Such a list may hold more than it shows before a search, so its choices are offered to the person and never taken for all there are (panel-form.js choicesOf leaves them out).
  const searchLists = shown => D.all('input[role=combobox]').filter(el => shown(el) && !el.disabled && !el.readOnly && !hiddenAway(el));
  // The menu says it takes several choices: its list is multi-selectable (now, or when the fill read it).
  const takesSeveral = (el, options = optionsOf(el)) => el.hasAttribute('data-jobadabra-several') || !!(options[0]?.closest('[aria-multiselectable=true]') || listOf(el)?.matches('[aria-multiselectable=true]'));
  // Does this control hold a value our fill wrote, still as we left it? For a declaration left for the person (background-submit.js declared_without_fact). The words it shows are compared with our pick in a
  // menu, else with what markFilled stamped (page/fill-report.js); no note of either: our fill's mark decides. A menu that takes several choices is ours while one of our picks is among the ones it shows now; a menu whose words name none of its choices ("3 selected") cannot tell, so it stays ours.
  const severalAt = el => takesSeveral(el) || !!el.closest('[class*="is-multi"]');
  // Our picks, each by its letters and digits (data-jobadabra-picks): data-jobadabra-picked holds one option, or a whole menu's words.
  const picksOf = el => { try { return JSON.parse(el.getAttribute('data-jobadabra-picks') || '[]'); } catch { return []; } };
  // What a chip can say: its text pieces and every run of neighbouring ones joined, so "No" is read in a chip that also holds a button named "Remove" (20 Dec 2026), and never in "None of these".
  const chipNames = chip => {
    const pieces = [], walk = chip.ownerDocument.createTreeWalker(chip, 4 /* text nodes */);
    while (walk.nextNode()) { const piece = alnum(walk.currentNode.data); if (piece) pieces.push(piece); }
    return new Set(pieces.flatMap((_, from) => pieces.slice(from).map((__, more) => pieces.slice(from, from + more + 1).join('').slice(0, 160))));
  };
  const chipsOf = el => {
    const chip = el.matches(MENU) ? null : comboValue(el);
    return chip?.matches(CHIP) ? [...chip.parentElement.querySelectorAll(CHIP)].filter(one => !one.parentElement.closest(CHIP)).map(chipNames) : [];
  };
  const minePicks = el => [...picksOf(el), el.getAttribute('data-jobadabra-picked')].filter(Boolean);
  // Our pick read in its own chip right after it was made: from then on a chip that no longer names it was replaced (data-jobadabra-picks-read).
  const notePicks = (el, texts) => {
    const now = texts.map(text => alnum(text).slice(0, 160));
    el.setAttribute('data-jobadabra-picks', JSON.stringify([...new Set([...picksOf(el), ...now])]));
    if (chipsOf(el).some(names => now.some(pick => names.has(pick)))) el.setAttribute('data-jobadabra-picks-read', '');
  };
  // The choices the words of a menu name, read against its own list.
  const choicesShown = el => {
    let left = alnum(shownOf(el));
    return choicesOf(el).map(alnum).filter(Boolean).sort((a, b) => b.length - a.length).filter(choice => {   // the longest first: "No" is not read in "None of these"
      const there = left.includes(choice);
      left = left.replace(choice, ' ');
      return there;
    });
  };
  // Is one of our picks among the choices shown? A chip or words that name no choice of the menu cannot tell, and then it stays ours.
  const oursAmong = el => {
    const chips = chipsOf(el), mine = minePicks(el);
    if (!chips.length) { const now = choicesShown(el); return !now.length || now.some(choice => mine.includes(choice.slice(0, 160))); }
    if (chips.some(names => mine.some(pick => names.has(pick)))) return true;
    const known = choicesOf(el).map(choice => alnum(choice).slice(0, 160));
    return known.length ? !chips.every(names => known.some(choice => names.has(choice))) : !el.hasAttribute('data-jobadabra-picks-read');
  };
  const shownOf = el => {
    if (el.tagName === 'SELECT') return chosen(el) ? el.options[el.selectedIndex]?.text : '';
    if (el.matches(MENU)) return el.textContent;
    const value = el.value ? null : comboValue(el);
    return el.value || (value ? comboShown(el, value) : el.getAttribute('aria-valuetext')) || '';
  };
  const ourMark = el => el.hasAttribute('data-jobadabra-filled') || el.hasAttribute('data-jobadabra-typed');
  const tickOfOurs = el => {
    const on = el.type === 'radio' && el.name ? [...el.getRootNode().querySelectorAll('input[type=radio]')].find(other => other.name === el.name && other.form === el.form && other.checked) : el.checked && el;
    return !!on && (on.dataset.jobadabraGave === undefined ? ourMark(on) : on.dataset.jobadabraGave === 'true');
  };
  const writtenByUs = el => {
    if (el.type === 'checkbox' || el.type === 'radio') return tickOfOurs(el);
    if (el.matches('[role=radiogroup], [data-jobadabra-group]')) { const now = window.__jobadabraFillKit?.radioOps?.chosenOf(el).slice(0, 160); return now === undefined || (!!now && el.dataset.jobadabraGave === now); }   // the page's own buttons: no reader here is no proof it is theirs
    const shown = shownOf(el), gave = alnum(el.dataset.jobadabraGave);
    if (!alnum(shown)) return false;
    if (el.hasAttribute('data-jobadabra-picked')) return severalAt(el) ? oursAmong(el) : !pickedOther(el, String(shown).slice(0, 320)) || chipsOf(el).some(names => minePicks(el).some(pick => names.has(pick)));
    return gave ? gave === alnum(String(shown).slice(0, 160)) : ourMark(el);
  };
  window.__jobadabraReadBack = {dialIn, dialShown, writtenByUs, notePicks, customSelects, searchLists, listed, choicesOf, optionsOf, takesSeveral, stateOf, MENU, answered, wordsOut, choiceThere, notePick, ownPick, holds: el => stateOf(el) === 'committed', chosen, hiddenAway, siteChrome, comboValue, takes, fileState, fileWhy, fileSilent, besideFile, newWords, shownText, baseline, namesIn, shownSlot, pass, shownFor};
})();

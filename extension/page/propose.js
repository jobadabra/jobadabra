// Runs in the application page (main world) before fill.js. Two things for the app's "Needs your attention" rows (owner, 8 Oct 2026:
// the proposed answers were lost when Apply moved from Claude to the extension):
//  - mark(): a field the fill left empty carries what the fill proposed for it (data-jobadabra-suggested: a kit, Profile or Claude
//    answer the field did not take, a dropdown that needs your click) or the contact detail it asks for (data-jobadabra-wants: phone…).
//    The panel (review.js) reads these marks and reports them with what is left.
//  - "Use" in the app: the panel passes it to the worker (fill-flow.js), which calls __jobadabraFillOne(label, value) here: the field
//    with that label is filled through the extension's own fill (__jobadabraExtensionFill), never by the panel.
(() => {
  if (window.__jobadabraProposeLoaded) return;
  window.__jobadabraProposeLoaded = true;
  const D = window.__jobadabraDeep || {all: s => [...document.querySelectorAll(s)], one: s => document.querySelector(s), byId: id => document.getElementById(id)};   // also inside open shadow roots (page/deep-dom.js)
  const clean = text => window.__jobadabraRequired.clean(text).toLowerCase();   // the required star before or after the words (SuccessFactors: "* Titre de civilité")
  const elOf = field => (String(field).startsWith('radio:') ? ariaOps()?.nativeOptions(String(field).slice(6))[0] || null
    : String(field).startsWith('aria:') ? D.byId(String(field).slice(5)) || D.one(`[data-jobadabra-group="${CSS.escape(String(field).slice(5))}"]`)   // page/radios.js
    : D.byId(field) || D.one(`[name="${CSS.escape(String(field))}"]`));

  window.__jobadabraMarkProposal = (row, answer, key) => {
    const el = elOf(row.field);
    if (!el || row.filled || row.legal) return;
    if (row.options?.length) el.dataset.jobadabraOptions = JSON.stringify(row.options.slice(0, 300));   // a select's choices: the app proposes one of them
    if (answer?.value) el.dataset.jobadabraSuggested = String(answer.value).split(' || ')[0].slice(0, 200);
    if (answer?.use === 'propose') el.dataset.jobadabraGuess = '1';   // the AI's likely answer, not a stated fact: the app says so
    else if (key) el.dataset.jobadabraWants = key;
  };

  // A menu opened by your click had no choice matching the answer (fill.js armCombo): the text typed to filter it goes, so the box
  // is not left holding a word the form doesn't offer ("Monsieur" in a Madam/Sir menu, 8 Oct 2026); the choices it showed are kept for
  // the app, which proposes the one that means the same.
  window.__jobadabraMenuMissed = (el, shown = []) => {
    if (el?.tagName === 'INPUT') {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '');
      el.dispatchEvent(new Event('input', {bubbles: true}));
    }
    if (el && shown.length) el.dataset.jobadabraOptions = JSON.stringify(shown.slice(0, 300));
  };
  // The whole wording first. A label of exactly 120 characters is a cut key saved before the app carried the whole question (A114): it names a field only when one field begins with it.
  const find = async label => {
    const all = (await window.__jobadabraDescribeForm?.()) || [], exact = all.filter(item => clean(item.label) === clean(label));
    const rows = String(label).length !== 120 ? exact : all.filter(item => clean(String(item.label).slice(0, 120)) === clean(label));
    return rows.length === 1 && !rows[0].legal ? rows[0] : null;
  };
  // A phone field by its type or autocomplete token; inputmode only picks the keyboard, so a phone field may ask for digits too (Codex on #4907).
  const phoneControl = el => el?.type === 'tel' || !!el?.autocomplete?.split(/\s+/).some(token => token === 'tel' || token.startsWith('tel-'));
  // Why (19 Dec 2026, owner on #4907: "Field declares it"): a field takes the plain amount only when it says it holds a number: a number control, or a text
  // control whose pattern accepts digits only. A digit keyboard (inputmode) alone declares nothing: phones, postal codes and ids use it, so guessing from the answer's text kept breaking.
  const digitsPattern = el => /^(?:\\d|\[0-9\])(?:[+*]|\{\d+(?:,\d*)?\})$/.test(el?.getAttribute?.('pattern') || '');   // words-ok: an HTML pattern's shape, not page words
  const numeric = el => el?.type === 'number' || (el?.type === 'text' && digitsPattern(el) && !phoneControl(el));
  const NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const GROUPED = /^([+-]?\d{1,3})([, '’\u00a0\u202f])\d{3}(?:\2\d{3})*(?:\.\d+)?$/;
  const AMOUNT = String.raw`([+-]?(?:\d[\d,.'’ \u00a0\u202f]*|\.\d+))`;
  const UNIT = String.raw`(?:\s*(?:/\s*|per\s+)(?:hour|day|week|month|year))?(?:\s+(?:gross|net))?(?:\s+\([^()\d]+\))?`;   // words-ok: the person's own salary wording (Jobadabra's salary format), stripped to one amount; it reads no page text and decides nothing
  const PREFIX = new RegExp(String.raw`^([A-Z]{3})\s+${AMOUNT}${UNIT}$`, 'i');
  const SUFFIX = new RegExp(String.raw`^${AMOUNT}\s*([A-Z]{3})${UNIT}$`, 'i');
  // Why (18 Dec 2026, QA N09): a numeric control needs the single amount while the user's salary wording retains its currency and period.
  const plainAmount = text => NUMBER.test(text) ? text : GROUPED.test(text) ? text.replace(/[, '’\u00a0\u202f]/g, '') : '';
  function amountFor(value) {
    const text = String(value).trim();
    const prefix = text.match(PREFIX), suffix = prefix ? null : text.match(SUFFIX);
    const currency = prefix?.[1] || suffix?.[2];
    if (!currency) return plainAmount(text);
    if (!Intl.supportedValuesOf?.('currency').includes(currency.toUpperCase())) return '';
    const amount = (prefix?.[2] || suffix?.[1]).trim();
    // A lone dot with three trailing digits can be decimal or thousands punctuation in formatted pay.
    return /^[+-]?\d{1,3}\.\d{3}$/.test(amount) ? '' : plainAmount(amount);
  }
  function valueFor(el, value) {
    if (!numeric(el)) return String(value);
    const amount = amountFor(value);
    if (!amount || (el.type === 'text' && !/^\d+$/.test(amount))) return '';
    // Why (18 Dec 2026, QA N09): a refusal must leave the user's field available for a valid answer.
    const probe = el.cloneNode?.();
    if (probe) { probe.value = amount; if (probe.value !== amount || !probe.validity.valid) return ''; }
    return amount;
  }
  const canonicalAmount = value => {
    if (/e/i.test(value)) return value.toLowerCase();   // preserve an already valid number without evaluating it at limited precision
    const [whole, decimal = ''] = value.replace(/^\+/, '').split('.');
    const digits = whole.replace(/^(-?)0+/, '$1') || '0';
    const fraction = decimal.replace(/0+$/, '');
    return `${digits === '-' ? '-0' : digits}${fraction ? '.' + fraction : ''}`.replace(/^-0$/, '0');
  };
  const normalized = text => String(text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  // A phone mask may insert separators. Preserve digit order, country prefixes, and all other characters.
  const compactPhone = text => /^\+?[\d\s().-]+$/.test(text) ? text.replace(/[\s().-]/g, '') : '';
  const samePhone = (el, expected) => {
    if (!phoneControl(el)) return false;
    const kept = compactPhone(el.value);
    return /\d/.test(kept) && kept === compactPhone(expected);
  };
  const ariaOps = () => window.__jobadabraFillKit?.radioOps;
  const fieldElement = ({field, type}) => {
    if (type === 'checkbox') return window.__jobadabraFillKit?.boxOf(field);
    if (String(field).startsWith('radio:')) return ariaOps()?.nativeOptions(String(field).slice(6)).find(option => option.checked) || null;
    if (String(field).startsWith('aria:')) return ariaOps()?.groupOf(String(field).slice(5));
    return elOf(field);
  };
  const checkboxKept = (el, answer) => {
    const {wantsChecked, wantsUnchecked} = window.__jobadabraFillKit;
    return !el.indeterminate && (el.checked ? wantsChecked(answer) : wantsUnchecked(answer));
  };
  const accepts = (row, el, value) => {
    if (!el?.isConnected || el.validity?.valid === false || el.getAttribute('aria-invalid') === 'true') return false;
    // The group element carries no value. Use the same named option and selection reader as the fill operator.
    if (String(row.field).startsWith('aria:')) {
      const radios = ariaOps(), option = radios?.optionOf(el, value);
      return !!option && radios.isOn(option);
    }
    // Why (#4891): a checkbox's value is unchanged by clicking it, and an explicit no is answered while unchecked.
    if (el.type === 'checkbox') return checkboxKept(el, value);
    const read = window.__jobadabraReadBack;
    if (!read?.answered(el)) return false;
    // A number control normalises what it holds (0100 reads 100); a text control is compared as written, so leading zeros count (#4907 review).
    if (el.type === 'number' && NUMBER.test(value)) return NUMBER.test(el.value) && canonicalAmount(el.value) === canonicalAmount(value);
    const expected = normalized(value);
    if (el.tagName === 'SELECT') return [el.value, el.options[el.selectedIndex]?.text].some(item => normalized(item) === expected);
    if (el.type === 'radio') return ariaOps()?.nativeOptionOf(String(row.field).slice(6), value) === el;
    if (el.hasAttribute('data-jobadabra-picked') && read.ownPick(el)) {
      return el.getAttribute('data-jobadabra-picked') === expected.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 160);
    }
    return normalized(el.value) === expected || samePhone(el, expected);
  };
  // A dropdown clicked by the worker is checked on the page again before its answer can be learned.
  window.__jobadabraOneKept = async (label, value) => {
    const row = await find(label);
    if (!row) return false;
    const el = fieldElement(row), wanted = valueFor(el, value);
    // A menu the extension clicked (fill-one.js asks only after the click reported a match) may show a longer option than was typed, "Zurich, Switzerland" for "Zurich": the page's own shown pick counts.
    const clicked = () => el.getAttribute('aria-invalid') !== 'true' && window.__jobadabraReadBack?.ownPick?.(el) === true;
    return !!wanted && (accepts(row, el, wanted) || clicked());
  };
  /** The empty text boxes that follow a menu, by name, nearest first, at most 5: where the app's AI looks for the one that takes what the menu's catch-all does not say (fill-one.js). */
  window.__jobadabraBoxesAfter = async label => {
    const menu = fieldElement(await find(label) || {}), all = (await window.__jobadabraDescribeForm?.()) || [];
    return !menu ? [] : all.filter(item => ['text', 'textarea'].includes(item.type) && item.label && !item.legal).map(item => ({label: item.label, el: elOf(item.field)}))
      .filter(({el}) => el && !String(el.value || '').trim() && menu.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).slice(0, 5).map(item => item.label);
  };
  /** The box named `box` did not take the words that the menu named `label` could not hold: it stays an open question while that menu shows `chose` (page/required-mark.js owed). `box` '': one of `maybe` takes them, so the menu itself stays open (page/read-back.js unsaid). */
  window.__jobadabraOwe = async (label, box, chose, maybe = []) => {
    const at = async name => fieldElement(await find(name) || {}), menu = await at(label), shows = String(chose).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (!menu) return false;
    menu.dataset.jobadabraOwes ||= String(performance.now());
    const owed = box && await at(box);
    if (owed) { owed.dataset.jobadabraOwed = JSON.stringify([menu.dataset.jobadabraOwes, shows]); return true; }
    for (const name of maybe) { const one = await at(name); if (one) one.dataset.jobadabraMaybe = menu.dataset.jobadabraOwes; }
    menu.dataset.jobadabraUnsaid = shows;
    return true;
  };
  // The stage a Use missed at, one fixed code for the log (never the answer).
  const missWhy = (result, current, row, armed) => (result?.error ? 'fill-error' : result?.held ? 'page-held' : current?.field !== row.field ? 'field-moved' : armed ? 'menu-armed' : 'not-held');
  // Which refusal a fill-error was (A216): the page is stopped (a hand-over, Stop), its helpers did not load, or the type of what was thrown.
  const errorKind = result => (result.stopped ? 'stopped' : result.errorKind || 'not-loaded');
  /** What a text box of `row` holds before the person's Use replaces it; '' for any other control. */
  const standing = row => { const el = elOf(row.field); return ['TEXTAREA', 'INPUT'].includes(el?.tagName) && !row.custom && !['combobox', 'radio', 'checkbox', 'file'].includes(row.type) ? String(el.value || '') : ''; };
  /** The page did not take the person's text (A297): the one that stood there is put back by the fill's own writer, so a refusal leaves the box neither empty nor half typed. */
  const putBack = (row, was) => { if (was.trim() && elOf(row.field)?.value !== was) window.__jobPilottoFillKnownFields?.([{field: row.field, value: was}]); };
  // A write count alone is only an attempt. Verify that the same control still holds the requested value.
  window.__jobadabraFillOne = async (label, value, person = false) => {
    try {
      const row = await find(label);
      // `why`: one fixed code for the log, never the answer (A164: "could not fill one field asked from the app" named no cause).
      if (!row) return {ok: false, why: 'no-field'};
      if (!value || !window.__jobadabraExtensionFill) return {ok: false, why: value ? 'no-fill' : 'no-value'};
      if (window.__jobadabraFillKit?.holdValues?.([{value}]).held.length) return {ok: false, why: 'value-refused'};   // A229: our own mark is no answer
      const wanted = valueFor(fieldElement(row), value);
      if (!wanted) return {ok: false, why: 'value-refused'};
      // The person's own press is a new try: what the fill's own tries used up on this control (page/attempts.js) does not refuse it.
      for (const mark of ['data-jobadabra-tried', 'data-jobadabra-gaveup']) fieldElement(row)?.removeAttribute?.(mark);   // (a group or a stand-in may be no element)
      const was = person ? standing(row) : '';
      const result = await window.__jobadabraExtensionFill([{field: row.field, value: wanted, source: 'you, from Jobadabra', ...(person ? {pressed: true} : {})}], {}, null, '', false);
      const el = fieldElement(row);
      const current = await find(label);
      const ok = !result?.error && !result?.held && current?.field === row.field && accepts(row, el, wanted);
      if (ok) delete el.dataset.jobadabraSuggested;
      if (ok && person) delete el.dataset.jobadabraDraft;   // the person pressed Use: a draft of ours is read (A205); an automatic refill never reads it for them
      // Chrome's page translation rewrites the form's words, but not the answers.
      const armed = !!el?.closest('[data-jobadabra-armed]');
      const why = ok ? '' : missWhy(result, current, row, armed);
      if (!ok && !armed) putBack(row, was);
      return {ok, armed, ...(why ? {why} : {}), ...(why === 'fill-error' ? {kind: errorKind(result)} : {}), ...(armed ? {label: row.label} : {}),   // the armed menu is read back under the field's own words
        translated: /\btranslated-(ltr|rtl)\b/.test(document.documentElement.className)};
    } catch { return {ok: false, why: 'threw'}; }
  };
})();

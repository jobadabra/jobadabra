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
  const elOf = field => (String(field).startsWith('radio:') ? D.one(`[name="${CSS.escape(String(field).slice(6))}"]`)
    : String(field).startsWith('aria:') ? D.byId(String(field).slice(5)) || D.one(`[data-jobadabra-group="${CSS.escape(String(field).slice(5))}"]`)   // page/radios.js
    : D.byId(field) || D.one(`[name="${CSS.escape(String(field))}"]`));

  window.__jobadabraMarkProposal = (row, answer, key) => {
    const el = elOf(row.field);
    if (!el || row.filled || row.legal) return;
    if (row.options?.length) el.dataset.jobadabraOptions = JSON.stringify(row.options.slice(0, 60));   // a select's choices: the app proposes one of them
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
    if (el && shown.length) el.dataset.jobadabraOptions = JSON.stringify(shown.slice(0, 60));
  };
  const find = async label => {
    const rows = ((await window.__jobadabraDescribeForm?.()) || []).filter(item => clean(item.label) === clean(label));
    return rows.length === 1 && !rows[0].legal ? rows[0] : null;
  };
  const normalized = text => String(text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  // A phone mask may insert separators. Preserve digit order, country prefixes, and all other characters.
  const compactPhone = text => /^\+?[\d\s().-]+$/.test(text) ? text.replace(/[\s().-]/g, '') : '';
  const samePhone = (el, expected) => {
    if (el.type !== 'tel' && !el.autocomplete?.split(/\s+/).some(token => token === 'tel' || token.startsWith('tel-'))) return false;
    const kept = compactPhone(el.value);
    return /\d/.test(kept) && kept === compactPhone(expected);
  };
  const ariaOps = () => window.__jobadabraFillKit?.radioOps;
  const fieldElement = ({field, type}) => {
    if (type === 'checkbox') return window.__jobadabraFillKit?.boxOf(field);
    if (String(field).startsWith('radio:')) return D.one(`input[name="${CSS.escape(String(field).slice(6))}"]:checked`);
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
    const expected = normalized(value);
    if (el.tagName === 'SELECT') return [el.value, el.options[el.selectedIndex]?.text].some(item => normalized(item) === expected);
    if (el.type === 'radio') return [el.value, ...Array.from(el.labels || [], label => label.textContent)].some(item => normalized(item) === expected);
    if (el.hasAttribute('data-jobadabra-picked') && read.ownPick(el)) {
      return el.getAttribute('data-jobadabra-picked') === expected.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 160);
    }
    return normalized(el.value) === expected || samePhone(el, expected);
  };
  // A dropdown clicked by the worker is checked on the page again before its answer can be learned.
  window.__jobadabraOneKept = async (label, value) => {
    const row = await find(label);
    return !!row && accepts(row, fieldElement(row), value);
  };
  // A write count alone is only an attempt. Verify that the same control still holds the requested value.
  window.__jobadabraFillOne = async (label, value) => {
    try {
      const row = await find(label);
      if (!row || !value || !window.__jobadabraExtensionFill) return {ok: false};
      const result = await window.__jobadabraExtensionFill([{field: row.field, value: String(value), source: 'you, from Jobadabra'}], {}, null, '', false);
      const el = fieldElement(row);
      const current = await find(label);
      const ok = !result?.error && !result?.held && current?.field === row.field && accepts(row, el, value);
      if (ok) delete el.dataset.jobadabraSuggested;
      // Chrome's page translation rewrites the form's words, but not the answers.
      return {ok, armed: !!el?.closest('[data-jobadabra-armed]'),
        translated: /\btranslated-(ltr|rtl)\b/.test(document.documentElement.className)};
    } catch { return {ok: false}; }
  };
})();

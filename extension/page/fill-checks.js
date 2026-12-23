// The form filler's checkboxes (split from page/fill.js, 9 Oct 2026): one box set to yes/no, the option of a checkbox group that is one
// question, and the consents ticked only when you allowed it (never otherwise: the LEGAL floor). Needs page/fill-labels.js first.
// Guarded by desktop/test/unit/extension/fill-categories.test.js.
(() => {
  if (window.__jobadabraFillChecksLoaded) return;
  window.__jobadabraFillChecksLoaded = true;
  const D = window.__jobadabraDeep || {all: s => [...document.querySelectorAll(s)], one: s => document.querySelector(s), byId: id => document.getElementById(id)};   // also inside open shadow roots (page/deep-dom.js)
  const {LEGAL, clean, norm, visible, labelOf, questionOf} = window.__jobadabraFillKit;

  // Match one requested choice against the group's visible options, then read back the result.
  // An option the person unticked (`kept`: desktop/lib/kept-boxes.js), or one put back so on this page: its question is theirs.
  const untickedBox = (box, kept) => ('jobadabraTheirs' in box.dataset && !box.checked) || (kept || []).some(each => !each.given && each.checked === false && each.key === (box.id || box.name) && each.value === box.value && each.words === boxWords(box));
  const checkGroupOption = (boxes, answer) => {
    const want = norm(answer), words = want.split(/\W+/).filter(w => w.length > 3);
    if (!want) return false;
    const score = b => { const l = norm(labelOf(b)); return l === want ? 3 : (l.includes(want) || want.includes(l)) ? 2 : words.some(w => l.includes(w)) ? 1 : 0; };
    const best = boxes.reduce((a, b) => (score(b) > score(a) ? b : a), boxes[0]);
    if (!best.isConnected || best.disabled || !score(best)) return false;
    if (!best.checked) (globalThis.__jobadabraPress?.(best) || best.click());
    return best.checked;
  };

  // Multiple choices use the answer protocol's same separator as a multi-select menu.
  const pickCheckboxOption = (field, answer) => {
    const group = window.__jobadabraCheckboxQuestions().find(each => each.field === field);
    if (!group) return null;
    const choices = String(answer).split(' && ').map(choice => choice.trim()).filter(Boolean);
    let allChecked = choices.length > 0;
    for (const choice of choices) {
      if (!checkGroupOption(group.boxes, choice)) allChecked = false;
    }
    return allChecked;
  };

  // The fixed answer of a two-state control is "checked" or "unchecked" (app-core/src/extension.js); yes/true and no/false are the same two, spelled the other way.
  // Anything else (empty, another language) is neither: it is never read as "no".
  const wantsChecked = answer => /^(checked|yes|true)$/i.test(answer);
  const wantsUnchecked = answer => /^(unchecked|no|false)$/i.test(answer);
  // Why (#4879): a repeated id or name in another component cannot identify which box to change.
  const boxOf = field => {
    if (!field) return null;
    const matches = D.all('input[type=checkbox]').filter(box => box.id === field || box.name === field);
    return matches.length === 1 ? matches[0] : null;
  };
  const setCheckbox = (field, answer) => {
    const box = boxOf(field);
    if (!box || LEGAL.test(`${questionOf(box)} ${labelOf(box)}`)) return false;
    const want = wantsChecked(answer);
    if (box.checked !== want) (globalThis.__jobadabraPress?.(box) || box.click());
    return box.checked === want;
  };

  // Every word the box is asked with, uncut: the same words are the proof that it is the same agreement.
  const boxWords = box => clean([questionOf(box), ...[...(box.labels || [])].map(label => label.textContent), box.getAttribute('aria-label')].filter(Boolean).join(' | '));
  // The boxes the person's own click or key set, as they left them: no script's click counts, ours or the site's, nor the driver's (extension/input-gap.js).
  // Why (Codex on #5049, 21 Dec 2026): a reworded box that came back empty, ticked and cleared again by them, looked untouched, so their job waited for good.
  const byTheirHand = new WeakMap();
  window.addEventListener?.('click', event => {
    const box = event.composedPath()[0];
    if (event.isTrusted && box?.matches?.('input[type=checkbox]') && !document.documentElement.hasAttribute('data-jobadabra-driving')) byTheirHand.set(box, {checked: box.checked, words: boxWords(box)});
  }, true);
  /** Whether the box stands as the person's own click left it, with the words it had then. */
  const setByHand = box => { const left = byTheirHand.get(box); return !!left && left.checked === box.checked && left.words === boxWords(box); };
  // The groups of the page's own choices (page/radios.js) that the person's own press left with nothing chosen: one that held a choice before the press and none once the page had handled it.
  // Why (Codex on #5060, 21 Dec 2026): any press in the group counted, so a site that reset the group after the person chose "Yes" passed for the person clearing it, and their kept answer was deleted.
  const clearedByHand = new WeakSet(), pressed = new Map();   // pressed: group -> what it showed before a press the page may still be handling
  // Read once the page's own handlers have run: right after the press, or at a form read that comes before that.
  const settlePresses = () => {
    for (const [group, before] of pressed) if (before && !window.__jobadabraFillKit.radioOps.chosenOf(group)) clearedByHand.add(group);
    pressed.clear();
  };
  window.addEventListener?.('click', event => {
    if (!event.isTrusted || document.documentElement.hasAttribute('data-jobadabra-driving')) return;
    const ops = window.__jobadabraFillKit.radioOps, groups = new Set(ops.ariaFields().map(({field}) => ops.groupOf(field.slice(5))));   // the very groups choicesNow reads: one of plain buttons with its own id has no mark
    const group = event.composedPath().find(el => groups.has(el));
    if (!group) return;
    clearedByHand.delete(group);
    pressed.set(group, ops.chosenOf(group));
    setTimeout(settlePresses, 0);
  }, true);
  /**
   * Each question answered with the page's own buttons (Yes/No buttons, drawn radios; page/radios.js), as a row of the kept form's snapshot (desktop/ready-fill/live.mjs): the words chosen, '' for none.
   * Why (21 Dec 2026, seen live): only inputs, menus and text areas were read, so a "Yes" pressed for the person was lost at a restart and their ready form came back with the question open.
   */
  const choicesNow = () => (settlePresses(), window.__jobadabraFillKit.radioOps.ariaFields()).map(({field, label}) => {
    const group = window.__jobadabraFillKit.radioOps.groupOf(field.slice(5));
    if (!group) return null;
    const value = window.__jobadabraFillKit.radioOps.chosenOf(group);
    if (value) clearedByHand.delete(group);   // chosen again since: a later reset is the site's
    const gave = group.dataset.jobadabraGave, ours = gave !== undefined && gave === value.slice(0, 160);
    return {id: field, name: field, type: 'choice', label: label.slice(0, 300), value, shown: value, ours, declares: ours ? group.dataset.jobadabraDeclares || '' : '', emptied: clearedByHand.has(group) || undefined};
  }).filter(Boolean);
  /**
   * Puts back the boxes as the person had left them on this form before it was reopened (`boxes`: [{key, value, words, checked}], desktop/lib/kept-boxes.js).
   * Invariant: a box is pressed only when exactly one on the page has the same id or name, the same value and word for word the same text; changed words are asked again. Each box once, so a
   * later pass never undoes what the person did since. -> how many now stand as they were. Guard: app-core/test/kept-boxes.test.js.
   */
  const putBackBoxes = boxes => {
    let back = 0;
    for (const kept of boxes || []) {
      const same = D.all('input[type=checkbox]').filter(box => kept.words && (box.id || box.name) === kept.key && box.value === kept.value && boxWords(box) === kept.words);
      const [box] = same, label = box?.labels?.[0];
      if (same.length !== 1 || box.disabled || 'jobadabraTheirs' in box.dataset || !(visible(box) || (label && visible(label)))) continue;
      box.dataset.jobadabraTheirs = '';
      if (kept.given) box.dataset.jobadabraGiven = `${kept.checked ? 1 : 0}${String(kept.given).slice(1)}`;   // the person's answer to a several-choice question (page/tick-ask.js): it stays theirs on this page too
      const target = visible(box) ? box : label;
      if (box.checked !== kept.checked) (globalThis.__jobadabraPress?.(target) || target.click());
      if (box.checked === kept.checked) back += 1;
    }
    return back;
  };

  // Tick every visible terms/privacy/consent box and hand Submit to the user (the extension never submits).
  // Why (owner, 23 Dec 2026, "All, never ask"): certifications and agreements such as arbitration too, for everyone with the setting on; the word floor that refused "certify" is gone, and a statement of
  // fact arrives here as an agreement only when a saved line states it (app-core/src/declared-facts.js). A text cut at the shared limit (required-mark.js) was not read whole: it stays the person's.
  const readWhole = text => { const words = clean(text); return !!words && (window.__jobadabraCut || String)(words) === words; };
  const tickConsents = () => {
    window.__jobadabraHandOver?.();
    const ticked = [];
    for (const box of D.all('input[type=checkbox]')) {
      const text = `${questionOf(box)} ${labelOf(box)}`;
      // Sites often hide the real checkbox behind a drawn one: then its label is what's on screen.
      const label = box.labels?.[0] || box.closest('label');
      // The AI's reading of the box decides (any language, page/categories.js marks it): "legal" read as an agreement is a consent, a data notice or a legal statement to accept;
      // any other kind (a knockout, a demographic question) is the person's choice. An unread or rejected control stays for the person.
      const consent = box.dataset?.jobadabraCategory === 'legal' && box.dataset?.jobadabraConsentReading === 'agreement';
      if (box.checked || 'jobadabraTheirs' in box.dataset || !consent || !readWhole(text) || !(visible(box) || (label && visible(label)))) continue;
      (globalThis.__jobadabraPress?.((visible(box) ? box : label)) || (visible(box) ? box : label).click());
      if (!box.checked && label && visible(box)) (globalThis.__jobadabraPress?.(label) || label.click());
      if (box.checked) box.dataset.jobadabraTicked = '';   // ours, by the Consent setting: never kept as the person's tick
      if (box.checked) ticked.push(clean(String(questionOf(box) || labelOf(box)).replace(/\S*(_|\[\])\S*/g, ' ')).slice(0, 90));
    }
    return ticked;
  };
  // A Yes/No consent drawn as radios or buttons: the option the AI chose is pressed by the operator an answer uses, with the consent allowance (A163).
  const pickConsentRadio = item => {
    const ops = window.__jobadabraFillKit.radioOps;
    window.__jobadabraHandOver?.();
    if (item.field.startsWith('aria:')) return ops.pickAriaRadio(item.field.slice(5), item.value, true) === true;
    return item.field.startsWith('radio:') && ops.pickRadio(item.field.slice(6), item.value, true) === true;
  };
  // Consent choices use the same saved authorization as tickConsents. Meaning comes only from the validated AI kind, never option count or words.
  // The row an AI-read agreeing consent belongs to, or null (not an agreement, already answered, a text not read whole, several choices).
  const consentRowOf = (item, form) => {
    const row = form.find(each => each.field === item.field);
    const agrees = item.category === 'legal' && item.use === 'kind' && item.consent === true && !!item.value;
    return row && agrees && !row.filled && readWhole(row.label) && !row.multiple ? row : null;
  };
  // A consent shown as a menu or a select; true when it was answered, false when not, null when its control is not there to press.
  const pickConsentMenu = (item, row) => {
    const el = D.byId(item.field) || D.one(`[name="${CSS.escape(item.field)}"]`);
    if (!el || !visible(el) || el.disabled || el.getAttribute('aria-disabled') === 'true') return null;
    if (row.type === 'combobox' || row.custom) return window.__jobadabraFillKit.armCombo(item.field, 'Accept this notice, statement or agreement', {consent: true}) ? 'armed' : null;
    if (row.type !== 'select' || el.tagName !== 'SELECT') return null;
    const choices = Array.from(el.options).filter(option => option.text.trim() === item.value && option.value !== '' && !option.disabled && !option.hidden);
    if (choices.length !== 1) return null;
    window.__jobadabraHandOver?.();
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(el, choices[0].value);
    el.dispatchEvent(new Event('input', {bubbles: true})); el.dispatchEvent(new Event('change', {bubbles: true}));
    el.setAttribute('data-jobadabra-picked', item.value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''));
    return window.__jobadabraReadBack?.holds(el) ? 'filled' : null;
  };
  // Consent choices use the same saved authorization as tickConsents. Meaning comes only from the validated AI kind, never option count or words.
  const fillConsentChoices = (all, form, enabled) => {
    const result = {filled: [], armed: []};
    for (const control of D.all('[data-jobadabra-consent]')) if (!enabled) control.__jobadabraDisarm?.();
    if (!enabled) return result;
    for (const item of all || []) {
      const row = consentRowOf(item, form);
      if (!row) continue;
      const done = row.type === 'radio' ? (pickConsentRadio(item) ? 'filled' : null) : pickConsentMenu(item, row);
      if (done) result[done].push(row.field);
    }
    return result;
  };
  Object.assign(window.__jobadabraFillKit, {pickCheckboxOption, untickedBox, setCheckbox, wantsChecked, wantsUnchecked, boxOf, boxWords, choicesNow, setByHand, putBackBoxes, tickConsents, fillConsentChoices});
})();

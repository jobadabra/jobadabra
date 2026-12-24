// The form filler's reader (split from page/fill.js, 9 Oct 2026): every question on the visible page with its choices (__jobadabraDescribeForm),
// the page's text, checkbox groups that are one question, and your contact details placed by label (built-in patterns, then the service's
// meanings). No applicant values are read. Needs page/fill-labels.js first. Guarded by app-core/test/fill-learning.test.js, aliases.test.js.
(() => {
  if (window.__jobadabraFillReadLoaded) return;
  window.__jobadabraFillReadLoaded = true;
  const D = window.__jobadabraDeep || {all: s => [...document.querySelectorAll(s)], one: s => document.querySelector(s), byId: id => document.getElementById(id)};   // also inside open shadow roots (page/deep-dom.js)
  const {LEGAL, asksQuestion, clean, labelOf, questionOf, questionBox, fieldsetTitle, titleRequired, visible, isCombo, radioOps} = window.__jobadabraFillKit;
  // Every ARIA group from the radio up to the question's own box (page/option-groups.js), middle ones too; never a wrapper beyond it (Gitar on #4583).
  const between = el => { const top = questionBox(el), out = []; for (let g = el.closest('[role=radiogroup], [role=group]'); g && top && top.contains(g); g = g.parentElement?.closest('[role=radiogroup], [role=group]')) out.push(g); return out; };

  const PROFILE_LABELS = [
    ['first_name', /first\s*name|given\s*name|vorname|prénom/i],
    ['last_name', /last\s*name|family\s*name|surname|nachname|nom de famille/i],
    ['full_name', /^\s*(full\s*)?name\s*\*?\s*$|full\s*name/i],
    ['email', /e-?mail/i],
    ['phone', /phone|mobile|telefon|téléphone/i],
    ['linkedin', /linked\s*in/i],
    ['github', /github/i],
    ['website', /website|portfolio|personal\s*(site|page)/i],
    ['location', /^\s*(current\s*)?(location|city)\b/i],
    ['street', /^\s*(street(\s*address)?|strasse|stra\u00dfe|rue|address(\s*line\s*1)?)\s*\*?\s*$/i],
    ['postal_code', /\b(npa|postal\s*code|post\s*code|zip(\s*code)?|plz|code postal)\b/i],
    ['place_of_origin', /place\s*of\s*origin|heimatort|lieu d.origine/i],
    ['birth_date', /date\s*of\s*birth|birth\s*date|birthday|geburtsdatum|date de naissance/i],
  ];
  // A label that names both parts of a name is the whole name ("Preferred First & Last Name", "Vor- und Nachname", "Nom et prénom"), also beside a first-name box. Only until the AI has read
  // the box (fill-plan.js planContact): Why (12 Dec 2026, benchmark round 49029595611, form 103 run 3): the AI gave no reading of it, and the pattern above typed the last name alone.
  const bothNames = label => /\b(first|given)\b|(?<!\p{L})vor(-|name)|pr[ée]nom/iu.test(label) && /(last|family)\s*name|surname|nachname|(?<!\p{L})nom(?!\p{L})/iu.test(label);
  const wholeName = profile => String(profile.full_name || (profile.first_name && profile.last_name ? `${profile.first_name} ${profile.last_name}` : ''));   // '' = half a name saved: the box is left
  const TEXT_TYPES = ['text', 'email', 'tel', 'url', 'number', 'textarea'];

  // A phone split into boxes (16 Oct 2026, Workday "My Information": the whole "+41795550123" went into the calling-code picker, the number box and the extension box).
  // Which part each phone-labelled box takes is decided by STRUCTURE, no label words: a box inside a picker (its own field wrapper holds a listbox, a popup or a combobox) is the
  // calling code; the group then reads code | number | extension, so the first plain box after it is the number and any further one the extension. A phone with no picker
  // keeps the whole number in every box it had (two numbers, home and mobile, are not parts). A box the pack names "phone_extension" is a pack meaning's job (data).
  const fieldBox = el => {   // the widest ancestor that holds this control and no other
    let box = el;
    while (box.parentElement && box.parentElement !== document.body && box.parentElement.querySelectorAll('input, select, textarea').length <= 1) box = box.parentElement;
    return box;
  };
  const isPicker = el => !!(el.getAttribute('aria-haspopup') || el.getAttribute('role') === 'combobox' || el.closest('[role=combobox], [aria-haspopup]') ||
    fieldBox(el).querySelector('[role=listbox], [role=combobox], [aria-haspopup]'));
  // -> Map field -> 'code' | 'number' | 'extension' for the phone-labelled boxes of the rows.
  const phoneParts = rows => {
    const boxes = rows.filter(row => TEXT_TYPES.includes(row.type) && PROFILE_LABELS[4][1].test(row.label || '') && !asksQuestion(row.label))
      .map(row => ({row, el: D.byId(row.field) || D.one(`[name="${CSS.escape(row.field)}"]`)})).filter(item => item.el);
    const parts = new Map();
    const split = boxes.length > 1 && boxes.some(item => isPicker(item.el));   // one box with its country list in its own wrapper (intl-tel-input) is the whole phone, not a code box
    let numbers = 0;
    for (const {row, el} of boxes) parts.set(row.field, !split ? 'number' : isPicker(el) ? 'code' : ++numbers === 1 ? 'number' : 'extension');
    return parts;
  };
  // -> the text this box takes of the saved phone, '' for a box that takes none.
  const phoneFor = (part, phone) => {
    const compact = String(phone).replace(/[\s().-]/g, '');
    const dial = window.__jobadabraFillKit.dialOf?.(compact) || '';
    if (part === 'extension') return '';
    if (part === 'code') return dial;
    return part === 'split-number' ? compact.slice(dial.length).replace(/^0+/, '') : String(phone);
  };

  // Meanings from the service ("Heimatort" -> place_of_origin; extension/alias-schema.js, whose aliasKey this copies as a plain script, a test
  // keeps them agreeing). Asked only when no built-in pattern above matched, so the service can add meanings but never override these.
  const aliasFor = label => {
    const text = clean(label).toLowerCase().replace(/\*+/g, '').replace(/\((optional|required|erforderlich|obligatoire)\)/g, '').replace(/^\s*\d+[.)]\s+/, '').replace(/[\s:;,.?!-]+$/g, '').trim();
    if (text.length < 3 || text.length > 100 || /@|https?:|www\./.test(text)) return null;
    for (const item of window.__jobadabraAliases || []) {
      if (item && item.key && !/^(resume|cover_letter)$/.test(item.key) && item.phrase && (text === item.phrase || ` ${text} `.includes(` ${item.phrase} `))) return item;
    }
    return null;
  };
  // A place box that holds text the fill never typed, and that disagrees with the saved place: the page's own guess, not an answer (benchmark form 106,
  // 27 Oct 2026: Workable fills "Address" from the visitor's IP, "Des Moines, United States of America", and the saved street never went in). Only the
  // person's places: a page can guess where a visitor is, but a name, e-mail or phone it holds came from the person's own account there and is kept.
  // A box the fill typed on this page before (the person may have changed it since) is never a guess. Agreeing text (another spelling, the city part) is kept.
  const PLACE_KEYS = ['location', 'street', 'postal_code'];
  const fold = text => (window.__jobadabraFold?.(text) ?? String(text ?? '').toLowerCase()).replace(/[^\p{L}\p{N}]/gu, '');   // letters and digits, accents dropped (Zürich = Zurich; page/fold-text.js)
  const pageGuess = (row, profile) => {
    const key = (PROFILE_LABELS.find(([name, pattern]) => profile[name] && pattern.test(row.label || row.field)) || [])[0];
    if (!PLACE_KEYS.includes(key) || asksQuestion(row.label)) return false;
    const el = D.byId(row.field) || D.one(`[name="${CSS.escape(row.field)}"]`);
    if (!el || el.tagName === 'SELECT' || window.__jobadabraTypedHere?.(el)) return false;
    const forms = typeof profile.location_forms === 'string' ? profile.location_forms.split(',') : profile.location_forms || [];
    const saved = [profile[key], ...(key === 'location' ? [String(profile.location).split(',')[0], ...forms] : [])].filter(Boolean);
    return !saved.some(value => window.__jobadabraTypedSame(fold(value), fold(el.value)));
  };
  // Contact details by field label, for the fields every board names differently.
  // clean-code-ok: Why (1 Nov 2026, rename to Jobadabra): only the old name in this function was renamed; its complexity is unchanged
  window.__jobadabraProfileEntries = (rows, profile, taken = []) => {
    const used = new Set(taken);
    const entries = [];
    window.__jobadabraAliasUsed = {};   // field -> the phrase that placed it (reported as counts, never the answer)
    const parts = phoneParts(rows), split = [...parts.values()].includes('code');
    for (const row of rows) {
      if (row.legal || used.has(row.field) || !TEXT_TYPES.includes(row.type)) continue;
      const guess = row.filled && pageGuess(row, profile);
      if (row.filled && !guess) continue;
      if (asksQuestion(row.label)) continue;   // a sentence is a question for the AI, whatever detail it names
      if (/middle|maiden|nick/i.test(row.label || '')) continue;  // "Preferred first name" = your first name
      const whole = bothNames(row.label || '');
      const match = whole ? ['full_name'] : PROFILE_LABELS.find(([key, pattern]) => profile[key] && pattern.test(row.label || row.field));
      const alias = match ? null : aliasFor(row.label);
      const key = match ? match[0] : alias && profile[alias.key] ? alias.key : '';
      if (!key) continue;
      if (key === 'full_name' && !whole && rows.some(r => /first\s*name/i.test(r.label))) continue;
      const part = key === 'phone' ? parts.get(row.field) || 'number' : '';
      const value = key === 'phone' ? phoneFor(part === 'number' && split ? 'split-number' : part, profile.phone) : whole ? wholeName(profile) : String(profile[key]);
      if (!value) { used.add(row.field); continue; }   // the extension box: nothing to type, and no other detail takes it
      entries.push({field: row.field, value, ...(guess ? {pageGuess: true} : {}), ...((profile._fromCv || []).includes(key) ? {fromCv: true} : {})});   // a detail you left empty, from your CV (desktop/lib/server-contact.js withCvFallback): shown "check it"
      if (alias) window.__jobadabraAliasUsed[row.field] = alias.phrase;
      used.add(row.field);
    }
    return entries;
  };

  // Every question on the visible page, with the choices it offers. No applicant values.
  // settled: read at the end of a fill (flow.js), when a real choice on the first option is an answer ("Monsieur"); before it, a page's preselected first
  // option is still asked (the AI answers it: "Célibataire" may be wrong for you).
  // clean-code-ok: Why (1 Nov 2026, rename to Jobadabra): only the old name in this function was renamed; its complexity is unchanged
  window.__jobadabraDescribeForm = async (settled = false) => {
    const fields = [];
    const controls = Array.from(D.all('input, textarea, select')).filter(el => visible(el) && !window.__jobadabraReadBack.siteChrome(el) &&
      !el.disabled && !window.__jobadabraReadBack.hiddenAway(el) &&
      !['hidden', 'submit', 'button', 'reset', 'search', 'file', 'image'].includes(el.type));
    const radiosByGroup = radioOps.nativeGroups(), keyOf = radioOps.nativeKeys(radiosByGroup);
    const groups = new Set(), visibleControls = new Set(controls);
    let unnamed = 0;
    for (const el of controls) {
      // A field with neither id nor name (Ashby's location box) gets one, so it can be answered and filled like any other.
      if (!el.id && !el.name && el.type !== 'radio' && el.type !== 'checkbox') el.id = `jp-field-${++unnamed}`;
      if (el.type === 'radio') {
        const key = keyOf.get(el);
        if (!key || groups.has(key)) continue;
        groups.add(key);
        const radios = radiosByGroup.get(key.slice(6)).filter(radio => visibleControls.has(radio));
        const question = questionOf(el) || labelOf(el);
        fields.push({field: key, label: question, type: 'radio',
          required: radios.some(r => r.required || r.getAttribute('aria-required') === 'true') || titleRequired(fieldsetTitle(el.closest('fieldset')) || window.__jobadabraRequired.rowTitle(el))
            || [el.closest('[role=radiogroup], [role=group]'), questionBox(el), ...between(el)].some(group => !!group && (group.getAttribute('aria-required') === 'true' || window.__jobadabraRequired.has(window.__jobadabraOwnName(group)?.el))),   // its nearest group, or the question's own group (page/option-groups.js, as the panel reads it; #4576)
          options: radios.map(labelOf), filled: radios.some(r => r.checked), legal: LEGAL.test(question)});
      } else if (el.type === 'checkbox') {
        const label = labelOf(el);
        const question = questionOf(el);
        fields.push({field: el.id || el.name, label: question && question !== label ? `${question}: ${label}` : label,
          type: 'checkbox', required: el.required || window.__jobadabraRequired.marked(el), filled: window.__jobadabraReadBack.holds(el), legal: LEGAL.test(`${question} ${label}`)});
      } else if (isCombo(el)) {
        fields.push({field: el.id || el.name, label: labelOf(el), type: 'combobox',
          required: window.__jobadabraRequired.marked(el), filled: window.__jobadabraReadBack.holds(el),
          legal: LEGAL.test(labelOf(el)), ...(el.closest('[class*="is-multi"], [aria-multiselectable="true"]') ? {multiple: true} : {})});   // a menu that takes several choices (react-select's is-multi, aria-multiselectable): the AI is told, and every choice is picked (page/fill-menus.js armCombo)
      } else {
        const type = el.tagName === 'SELECT' ? 'select' : el.tagName === 'TEXTAREA' ? 'textarea' : el.type || 'text';
        fields.push({field: el.id || el.name, label: labelOf(el), type, required: window.__jobadabraRequired.marked(el),
          ...(type === 'select' ? {options: Array.from(el.options).map(o => clean(o.text)).filter(Boolean)} : {}),
          filled: window.__jobadabraReadBack.holds(el) && (type !== 'select' || settled || !window.__jobadabraAtPageDefault?.(el)), legal: LEGAL.test(labelOf(el))});   // the one reading (page/read-back.js): a box the page changed after we typed it is not filled
      }
    }
    fields.push(...radioOps.ariaFields());   // ARIA radio groups (page/radios.js)
    // Custom dropdowns that are no input (<div role=combobox>, <button aria-haspopup=listbox>): a question with choices like a native select. Their list sits in the page,
    // named by aria-controls or beside the trigger; the operator (page/controls.js) picks by the question or the id. Before, only the coverage audit saw them
    // ("question on the page not read"), so nothing was ever asked (jobs.ch "Disponibilité", "Permis de travail", 20 Oct 2026).
    for (const el of window.__jobadabraReadBack.customSelects(visible)) {
      if (!el.id && !el.name) el.id = `jp-field-${++unnamed}`;
      const options = window.__jobadabraReadBack.choicesOf(el);
      fields.push({field: el.id || el.name, label: labelOf(el), type: 'select', custom: true, required: el.getAttribute('aria-required') === 'true' || window.__jobadabraRequired.marked(el)
          || (!el.labels?.length && titleRequired(window.__jobadabraTitleAbove?.(el, 'label, legend'))),
        ...(options.length ? {options} : {unlisted: true}), ...(window.__jobadabraReadBack.takesSeveral(el) ? {multiple: true} : {}), filled: window.__jobadabraReadBack.answered(el), legal: LEGAL.test(labelOf(el))});
    }
    return fields.filter(f => f.field).map(f => { const hint = hintOf(f); return hint ? {...f, hint} : f; });
  };

  // The form's own help text under a box, tied to it by aria-describedby ('If "no", list "N/A"'): it goes to the AI with the question. Never an error or an alert, a hidden text or the label again.
  const hintOf = ({field, label}) => {
    const el = window.__jobadabraDeep?.byId(field) || document.getElementById(field), errors = (el?.getAttribute('aria-errormessage') || '').split(/\s+/);
    const parts = (el?.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && !errors.includes(id)).map(id => window.__jobadabraRequired.reference(el, id));
    const said = clean(parts.filter(part => part && visible(part) && !part.closest('[role=alert], [aria-live=assertive]')).map(part => part.textContent).join(' ')).slice(0, 300);
    return said && !String(label || '').includes(said) ? said : '';
  };

  // What each control holds after a fill, for the person's own record (Reports → Form fills; app-core/src/fill-values.js): never a password, a one-time code or a card. Apart from
  // describeForm, so no value ever reaches the AI's sketch of the form, a snapshot or a log.
  const PRIVATE_BOX = /one-time-code|password|^cc-/i;
  const unread = el => !visible(el) || el.disabled || ['hidden', 'submit', 'button', 'reset', 'search', 'file', 'image', 'password'].includes(el.type) || PRIVATE_BOX.test(el.getAttribute('autocomplete') || '');
  // -> [its question, what it holds], or null for an unticked box or a menu on its placeholder.
  const heldBy = el => {
    if (el.tagName === 'SELECT') { const picked = el.options[el.selectedIndex]; return picked?.value ? [labelOf(el), clean(picked.text)] : null; }
    if (el.type !== 'radio' && el.type !== 'checkbox') return [labelOf(el), el.value];
    if (!el.checked) return null;
    const label = labelOf(el), question = questionOf(el);
    if (el.type === 'radio') return [question || label, label];
    return [question && question !== label ? `${question}: ${label}` : label, 'Yes'];
  };
  // A document by its file's name only: the file the slot holds, else one of ours the page shows there (it may take the file and drop the box).
  const fileIn = slot => slot.input?.files?.[0]?.name || [...(window.__jobadabraAttached || [])].find(name => (slot.el.innerText || slot.el.textContent || '').includes(name)) || '';
  const filesHeld = () => { try { return (window.__jobadabraUpload?.slots() || []).filter(slot => slot.filled).map(slot => [slot.title || 'Upload', fileIn(slot)]); } catch { return []; } };
  window.__jobadabraFieldValues = () => {
    const menus = window.__jobadabraReadBack.customSelects(visible).filter(el => window.__jobadabraReadBack.answered(el)).map(el => [labelOf(el), clean(el.innerText || '')]);
    const boxes = Array.from(D.all('input, textarea, select')), codes = new Set((window.__jobadabraCodeGroups?.(boxes.filter(visible)) || []).flat());   // a code the site sent (page/code-boxes.js): one letter a box, its boxes named "2", "3"
    return [...boxes.filter(el => !unread(el) && !codes.has(el)).map(heldBy).filter(Boolean), ...menus, ...filesHeld()]
      .map(([label, value]) => ({label, value: String(value ?? '').trim().slice(0, 2000)})).filter(each => each.label && each.value);
  };

  // Each statement the consent setting accepted here (page/fill-report.js), and whether it still stands as we left it; one whose control is gone from the page says nothing.
  const acceptedNow = () => [...(window.__jobadabraAccepted || new Map())].flatMap(([label, controls]) => (controls.length && controls.every(el => el.isConnected)
    ? [{label, value: '', accepted: controls.some(el => window.__jobadabraReadBack.writtenByUs(el))}] : []));
  const heldNow = () => [...window.__jobadabraFieldValues(), ...acceptedNow()];

  // The same reading at the last press of a button, taken before the site answers it: a form may empty itself or leave at once (A211, extension/held-at-send.js). One listener a page.
  if (!window.__jobadabraHeldAtPress) {
    let last = {at: 0, values: []};
    const note = event => { if (event.target?.closest?.('button, input[type=submit], [role=button]')) try { last = {at: Date.now(), values: heldNow()}; } catch { /* the press goes on; the reading at Send is tried again */ } };
    document.addEventListener?.('click', note, true);
    window.__jobadabraHeldAtPress = () => (Date.now() - last.at < 3000 ? last.values : heldNow());
  }

  window.__jobadabraPageText = () => clean(document.body?.innerText || '').slice(0, 12000);

  // Identify the question by its controls' container or shared name, never by its displayed words.
  const groupIds = new WeakMap(), usedGroupIds = new Set();
  const checkboxVisible = box => visible(box) && !box.disabled && !window.__jobadabraReadBack.hiddenAway(box);
  const checkboxGroups = () => {
    const grouped = new Map();
    for (const box of D.all('input[type=checkbox]').filter(checkboxVisible)) {
      const root = box.getRootNode(), group = window.__jobadabraOptionGroups.groupOf(box, root);
      if (!group || group.options.some(option => option.type !== 'checkbox')) continue;
      const anchor = group.options.find(option => option.form === box.form && option.getRootNode() === root);
      if (!anchor) continue;
      if (!grouped.has(anchor)) grouped.set(anchor, {box: group.box, boxes: []});
      grouped.get(anchor).boxes.push(box);
    }
    return grouped;
  };
  const checkboxGroupField = (anchor, question) => {
    if (!groupIds.has(anchor)) {
      const base = `group:${question}`;
      let field = base, suffix = 1;
      while (usedGroupIds.has(field)) field = `${base}:${++suffix}`;
      groupIds.set(anchor, field);
      usedGroupIds.add(field);
    }
    return groupIds.get(anchor);
  };
  window.__jobadabraCheckboxQuestions = () => {
    const fields = [], required = window.__jobadabraRequired;
    for (const [anchor, {box, boxes}] of checkboxGroups()) {
      const question = questionOf(boxes[0]);
      if (!question || boxes.length < 2 || boxes.some(option => option.dataset.jobadabraCategory === 'legal' || LEGAL.test(`${question} ${labelOf(option)}`))) continue;
      fields.push({field: checkboxGroupField(anchor, question), question, label: question, type: 'checkbox-group',
        options: [...new Set(boxes.map(labelOf))], multiple: true, boxes, members: boxes.map(option => option.id || option.name),
        filled: boxes.some(option => option.checked), legal: false,
        required: box?.getAttribute('aria-required') === 'true' || titleRequired(fieldsetTitle(box)) ||
          titleRequired(box && window.__jobadabraOwnName(box)?.el) || titleRequired(required.rowTitle(boxes[0])) || boxes.some(required.marked)});
    }
    return fields;
  };
  Object.assign(window.__jobadabraFillKit, {PROFILE_LABELS, TEXT_TYPES, aliasFor, phoneParts});
})();

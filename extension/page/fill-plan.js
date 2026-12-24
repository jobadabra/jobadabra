// Plans matched answers and fills plain fields, choices and armed menus in their original page order.
// Invariants: answer order is preserved; only existing field operators write, and consent authorization stays with fillPage.
(() => {
  if (window.__jobadabraFillPlanLoaded) return;
  window.__jobadabraFillPlanLoaded = true;
  const D = window.__jobadabraDeep || {all: s => [...document.querySelectorAll(s)], one: s => document.querySelector(s), byId: id => document.getElementById(id)};   // also inside open shadow roots (page/deep-dom.js)
  const {norm, asksQuestion, PROFILE_LABELS, DIAL, dialOf, phoneParts, armCombo, radioOps, setCheckbox, pickCheckboxOption} = window.__jobadabraFillKit;

  // Strip reminder lines before choosing answers that may be typed.
  const prepareAnswers = (all) => {
    // Why (#2198, owner): a reminder line in a value is never typed (page/fill-marks.js splitReminders): the rest is typed, the reminders go with the answer; nothing left = the AI's reading only.
    for (const a of all || []) if (typeof a.value === 'string' && /•\s*Add:/.test(a.value)) {
      const {text, remind} = window.__jobadabraFillKit.splitReminders(a.value);
      Object.assign(a, {value: text, remind: [...(a.remind || []), ...remind]}, text ? (a.draft ? {draft: 'outline'} : {}) : {use: 'kind', draft: undefined});
    }
    const answers = (all || []).filter(a => a.use !== 'propose' && a.use !== 'kind');
    return answers;
  };

  // Match kit checkbox answers by their whole question.
  const matchCheckboxGroups = (answers, form, rowOf) => {
    // Kit answers name fields as the job board does (question_123[]); a checkbox group is matched by its question.
    for (const item of answers) {
      if (rowOf[item.field] || !item.question) continue;
      const groups = form.filter(row => row.type === 'checkbox-group' && norm(row.question) === norm(item.question));
      if (groups.length === 1) item.field = groups[0].field;
    }
  };

  // Match regenerated field ids only to one unclaimed question.
  const matchQuestions = (all, form, rowOf) => {
    // The ids the AI was asked about are gone when the page re-created its controls in between (SAP UI5 gives every re-created control a new generated id): the answer
    // goes to the one row with the same question. Counts only, for the log: how many answers there were, how many found a row, how many by their question, how many none.
    const reach = {asked: 0, matched: 0, byQuestion: 0, lost: 0};
    for (const item of (all || []).filter(a => a.use !== 'kind')) {
      reach.asked++;
      if (rowOf[item.field]) { reach.matched++; continue; }
      const rows = item.question ? form.filter(row => row.type !== 'checkbox-group' && norm(row.label || '') === norm(item.question)) : [];
      if (rows.length === 1 && !(all || []).some(other => other !== item && other.field === rows[0].field)) { item.field = rows[0].field; reach.byQuestion++; } else reach.lost++;
    }
    return reach;
  };

  // A proposal for a menu whose choices the fill read is one of them, or it is none: a place offered for a yes/no question stays the person's question (19 Dec 2026, owner's 0.9.72 test).
  const offered = (row, value) => !row?.custom || !row.options?.length || String(value ?? '').split(' && ').every(part => row.options.some(option => norm(option) === norm(part)));

  // Describe the form and categories before matching answers and proposals.
  // `kept`: what the app kept of this form; page/fill-theirs.js decides from it which answers stand, and `open` are the rows any other source may still fill.
  const describePlan = async (given, kept, profile, keptBoxes) => {
    const {givenBox, untickedBox, boxOf} = window.__jobadabraFillKit;
    window.__jobadabraFillKit.clearOurMarks?.(document);
    const read = prepareAnswers(given);
    let proposedOf = {};   // built below, once the answers' fields are matched to the rows
    const form = await window.__jobadabraDescribeForm();
    for (const row of form) if (row.type === 'checkbox' && givenBox(boxOf(row.field), keptBoxes)) row.given = true;
    for (const {boxes, members: _members, ...group} of window.__jobadabraCheckboxQuestions()) form.push({...group, ...(boxes.some(box => givenBox(box, keptBoxes)) ? {given: true} : boxes.some(box => untickedBox(box, keptBoxes)) ? {unticked: true} : {})});
    const rowOf = Object.fromEntries(form.map(row => [row.field, row]));
    window.__jobadabraMarkCategories?.([...read, ...(given || []).filter(a => a.use === 'kind')], rowOf);   // the AI's reading, any language: legal never filled (page/categories.js)
    matchCheckboxGroups(read, form, rowOf);
    const reach = matchQuestions(given, form, rowOf), {all, held, heldValues} = window.__jobadabraFillKit.personFirst(given, form, kept, new Set(window.__jobadabraProfileEntries(form, profile || {}).map(entry => entry.field)));
    window.__jobadabraFillKit.chain?.offered({given, all, held, stopped: heldValues, first: !!kept});   // why each answer was taken or not (page/answer-chain.js)
    proposedOf = Object.fromEntries(all.filter(a => a.use === 'propose' && offered(rowOf[a.field], a.value)).map(a => [a.field, a]));
    return {form, open: form.filter(row => !held.has(row.field)), held, rowOf, reach, proposedOf, all, answers: prepareAnswers(all)};
  };

  // Prefer the AI contact reading while preserving edits made by the person.
  // `held`: the fields the person's answers hold. They still show what the boxes beside them are (a phone's calling code, a first name), so the details are read from the whole form and only then left out.
  const planContact = (answers, form, profile, held = new Set()) => {
    // Why (#2200, owner): the AI's reading of what a contact box means wins over the quick step's label pattern (owner, 27 Oct 2026; form 103 "Preferred First & Last Name" typed "Tester"):
    // where its answer disagrees, the AI's is typed, now (the pattern's entry is dropped) or over the box the quick step typed earlier (data-jobadabra-contact), never over the person's edit.
    const alnum = text => String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const byAI = Object.fromEntries(answers.filter(a => a.use === 'fill' && typeof a.value === 'string' && a.value.trim() && !/^(your details|standard answer)/.test(a.source || '')).map(a => [a.field, a.value]));
    const sameReading = (a, b) => a === b || (/^\d{8,}$/.test(a) && /^\d{8,}$/.test(b) && a.slice(-8) === b.slice(-8));   // strict: "Tester" is not "Ada Tester" (a containment test would say it is)
    const disagrees = (field, value) => byAI[field] !== undefined && !sameReading(alnum(value), alnum(byAI[field]));
    const contact = window.__jobadabraProfileEntries(form, profile || {}).filter(entry => !held.has(entry.field) && !disagrees(entry.field, entry.value));
    for (const row of form.filter(each => !held.has(each.field))) {
      const el = row.filled && D.byId(row.field), typed = el?.getAttribute?.('data-jobadabra-typed');
      if (typed && el.hasAttribute('data-jobadabra-contact') && disagrees(row.field, typed)) row.filled = false;
    }
    const contactFields = new Set(contact.map(entry => entry.field)), fromCvFields = new Set(contact.filter(entry => entry.fromCv).map(entry => entry.field));
    window.__jobadabraFillKit.chain?.details(contact);
    return {contact, contactFields, fromCvFields};
  };

  // Choose plain fields, leaving legal and custom controls to their own operators.
  const planPlain = (answers, rowOf, contactFields) => {
    const plain = [];
    for (const item of answers) {
      const row = rowOf[item.field];
      // Why (A297, 24 Dec 2026): the person's own Use (`pressed`, page/propose.js) replaces what stands in a text box, our draft most of all; any other answer only ever goes in an empty one.
      if (!row || (row.filled && !item.pressed) || row.legal || contactFields.has(item.field)) continue;
      if (['combobox', 'radio', 'checkbox'].includes(row.type) || row.custom) continue;   // a custom dropdown is operated by page/controls.js below
      plain.push({field: item.field, value: item.value});
    }
    return plain;
  };

  // Mark contact writes and ask for review when replacing a page guess.
  const markContact = (contact, typed, rowOf, review) => {
    for (const entry of contact) if ((typed.filled || []).includes(entry.field)) (D.byId(entry.field) || D.one(`[name="${CSS.escape(entry.field)}"]`))?.setAttribute('data-jobadabra-contact', '');   // typed by the quick step: the AI's reading may replace it
    // A place the page had guessed, now the saved one: the person checks it (page/fill-read.js pageGuess). The page's old text never leaves the page.
    for (const entry of contact) if (entry.pageGuess && (typed.filled || []).includes(entry.field)) review.push(`Check: ${rowOf[entry.field]?.label || entry.field} (it held the page's own text before the fill; your saved one is in now)`);
  };

  // Rearm text lost on blur as suggestions and adjust the count in sequence.
  const rearmLostText = async (contact, plain, typed, rowOf, armed, filled) => {
    // A box that empties itself when focus leaves took text it was not offered (a job board's own place widget takes only one of its suggestions): armed as a type-to-search box, typed for real
    // and chosen by meaning when its click comes (page/suggest-box.js, page/fill-menus.js suggestPick).
    for (const entry of await (window.__jobadabraSuggest?.lostOnBlur([...contact, ...plain], typed.filled || []) ?? [])) {
      if (armCombo(entry.field, entry.value, {suggest: true})) { armed.push(rowOf[entry.field]?.label || entry.field); filled = Math.max(0, filled - 1); }
    }
    return filled;
  };

  // Set a radio or checkbox answer with the existing field-kind operator.
  const pickAnswerChoice = (row, item) => {
    if (row.type === 'radio') return item.field.startsWith('aria:') ? radioOps.pickAriaRadio(item.field.slice(5), item.value) : radioOps.pickRadio(item.field.slice(6), item.value);
    if (row.type === 'checkbox') return setCheckbox(item.field, item.value);
    if (row.type === 'checkbox-group') return pickCheckboxOption(row.field, item.value);
    return null;
  };

  // Record a choice miss or a low-confidence review without changing its fill count.
  const recordChoiceResult = (ok, row, item, todo, review) => {
    if (ok === false) todo.push(`Pick "${item.value}" for: ${row.label}`);
    if (ok !== false && item.confidence && item.confidence !== 'high') {
      review.push(`Check: ${row.label}${item.note ? ` (${item.note})` : ''}`);
    }
  };

  // Fill answer choices in answer order, recording misses and review hints.
  const fillAnswerChoices = (answers, rowOf, armed, todo, review) => {
    let filled = 0;
    for (const item of answers) {
      const row = rowOf[item.field];
      if (!row || row.filled || row.legal) continue;
      let ok = null;
      if (row.type === 'combobox') { if (armCombo(item.field, item.value)) armed.push(row.label); continue; }
      else ok = pickAnswerChoice(row, item);
      if (ok === true) filled += 1;
      recordChoiceResult(ok, row, item, todo, review);
    }
    return filled;
  };

  // A menu the page draws itself, typed 'select' (a button with a listbox), that the menu operator (page/controls.js) left empty: its list may only show on a real click, or only what is typed into its
  // search box, so it is armed like any other menu (A164, 22 Dec 2026). After the operator, never before: a menu it filled has nothing left to click (Claude review on #5203).
  const armUnpicked = (answers, rowOf, armed) => {
    for (const item of answers) {
      const row = rowOf[item.field];
      if (!row?.custom || row.type === 'combobox' || row.filled || row.legal) continue;
      const el = D.byId(item.field) || D.one(`[name="${CSS.escape(item.field)}"]`);
      if (el && !window.__jobadabraReadBack.answered(el) && armCombo(item.field, item.value)) armed.push(row.label);
    }
  };

  // Arm unanswered voluntary demographic menus with their decline choices, but none in `undecided` (an answer is on its way, or is offered to the person). -> how many of those there are.
  const armDemographics = (form, answers, answered, armed, undecided = new Set()) => {
    let waiting = 0;
    // Voluntary demographic questions with no answer: pick the menu's decline option, whatever it's called.
    const DEMOGRAPHIC = /gender|race|ethnic|veteran|disabilit|sexual orientation|transgender|pronoun/i;
    const DECLINE = "I don't wish to answer || I do not wish to answer || Decline to self-identify || Decline to self identify || " +
      "Prefer not to say || Decline to answer || I do not want to answer || Choose not to disclose || I choose not to disclose || Not specified";
    for (const row of form) {
      if (row.type !== 'combobox' || row.filled || row.legal || answered.has(row.field) || !(row.demographic || DEMOGRAPHIC.test(row.label || ''))) continue;
      // A decline is for the sensitive categories: a REQUIRED menu the AI called demographic without one of them (a salutation: Mr./Ms./Diverse) has no decline choice, so it is
      // the person's own choice, never armed with the decline words (SuccessFactors Title, 15 Oct 2026: the hint read "Click to choose: No Selection", the menu's placeholder).
      if (row.required && !DEMOGRAPHIC.test(row.label || '')) continue;
      if (undecided.has(row.field)) { waiting += 1; continue; }
      if (armCombo(row.field, DECLINE)) { armed.push(row.label); answers.push({field: row.field, value: 'Decline to self-identify', source: 'standard answer (demographics)'}); answered.add(row.field); }
    }
    return waiting;
  };

  // Arm the unanswered country menu from the saved phone prefix.
  // `held`: the fields the person's answers hold (page/fill-theirs.js). A number of theirs, or one they cleared, is never typed over later (flow.js types __jobadabraPhone for real, after the fill).
  const armPhoneCountry = (form, profile, answers, answered, armed, held = new Set()) => {
    const dial = dialOf(profile?.phone);
    const phoneRow = form.find(row => row.type === 'tel' || (/phone|mobile/i.test(row.label || '') && !asksQuestion(row.label) && phoneParts(form).get(row.field) === 'number'));
    window.__jobadabraPhone = null;
    if (dial && phoneRow && !held.has(phoneRow.field)) {
      const country = form.find(row => row.type === 'combobox' && /^\s*country\b/i.test(row.label || '') && !answered.has(row.field));
      const armedCountry = country && armCombo(country.field, DIAL[dial]);
      if (armedCountry) {
        armed.push(country.label); answers.push({field: country.field, value: DIAL[dial], source: 'your details (phone prefix)'});
        answered.add(country.field);
        if (armedCountry === true) window.__jobadabraPhone = {field: phoneRow.field, national: String(profile.phone).replace(/\s/g, '').slice(dial.length)};
      }
    }
  };

  // Arm unanswered profile menus without putting a phone number in a phone-part menu.
  const armProfileMenus = (form, profile, answers, answered, armed) => {
    for (const row of form) {
      if (row.type !== 'combobox' || row.filled || row.legal || answered.has(row.field) || asksQuestion(row.label)) continue;
      const [key] = PROFILE_LABELS.find(([name, pattern]) => profile?.[name] && pattern.test(row.label || row.field)) || [];
      if (key === 'phone') continue;   // a menu of a phone's other part (device type, calling code: the country path above arms it): never the whole number
      if (key && armCombo(row.field, String(profile[key]))) { armed.push(row.label); answers.push({field: row.field, value: profile[key], source: 'your details'}); }
    }
  };

  Object.assign(window.__jobadabraFillKit, {prepareAnswers, describePlan, planContact, planPlain, markContact, rearmLostText, fillAnswerChoices, armUnpicked, armDemographics, armPhoneCountry, armProfileMenus});
})();

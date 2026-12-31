// Runs in the application page (main world) after browser-submit-guard.js and browser-form-fastpath.js.
// Describes the form (labels, types, options; never your values), fills answers of every field type,
// attaches the CV, and shows what is left in a panel on the page. It never clicks Submit; consent
// controls require the saved authorization and an explicit validated AI agreement reading.
// Its helpers come first, each a concern of its own (FILL_FILES in extension/page-files.js): fill-labels.js (names, LEGAL), fill-read.js (the
// reader), fill-menus.js (dropdowns), fill-checks.js (checkboxes, consents), fill-marks.js (the AI glow), shared through window.__jobadabraFillKit.
(() => {
  if (window.__jobadabraFillLoaded) return;
  window.__jobadabraFillLoaded = true;
  const D = window.__jobadabraDeep || {all: s => [...document.querySelectorAll(s)], one: s => document.querySelector(s), byId: id => document.getElementById(id)};   // also inside open shadow roots (page/deep-dom.js)
  const {LEGAL, clean, norm, once, sleep, visible, labelOf, questionOf, radioOps, putBackBoxes, tickConsents, fillConsentChoices, markAttention,
    describePlan, planContact, planPlain, markContact, rearmLostText, fillAnswerChoices, armUnpicked, armDemographics, phoneCountryFirst, armPhoneCountry, confirmPhoneCountry, armProfileMenus,
    buildTrace, nameOf, markReviewAnswers} = window.__jobadabraFillKit;

  const letterBoxes = () => Array.from(D.all('textarea')).filter(el => visible(el) && window.__jobadabraUpload.fileKind(`${el.id} ${el.name} ${labelOf(el)}`, window.__jobadabraAliases || []) === 'cover_letter');

  // The same visible manual-entry shape drives filling and missing-letter observation.
  const manualLetterButton = () => {
    const heading = Array.from(D.all('label, legend, h3, h4, div')).find(el => visible(el) && /^\s*cover\s*letter\s*\*?\s*$/i.test(el.textContent || ''));
    return heading && Array.from(heading.parentElement.querySelectorAll('button, a')).find(el => visible(el) && /enter manually|type it|paste/i.test(el.textContent || ''));
  };

  // Optional cover letter: a textarea labelled Cover letter, or behind an "Enter manually" button.
  // fileIn: the letter's file is on the form, so no box is opened for a second copy (a box the page already shows is still its own field and is filled).
  const fillCoverLetter = async (letter, fileIn) => {
    const find = () => letterBoxes()[0];
    let box = find();
    if (!box) {
      const manual = !fileIn && manualLetterButton();
      if (!manual) return false;
      (globalThis.__jobadabraPress?.(manual) || manual.click());
      for (let i = 0; i < 10 && !box; i++) { await sleep(150); box = find(); }
    }
    if (!box || String(box.value || '').trim()) return false;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, letter);
    box.dispatchEvent(new Event('input', {bubbles: true}));
    box.dispatchEvent(new Event('change', {bubbles: true}));
    return true;
  };

  // Run generic control operators sequentially and record their fingerprints.
  const fillControls = async (answers, todo) => {
    let filled = 0;
    // Controls the form reader above does not set (pressable Yes/No groups, custom dropdowns, date pickers): the generic
    // operators (page/controls.js) get the same answers, act only on a control an answer was matched to, and verify each.
    const operated = await window.__jobadabraControls.fill(answers, {skip: question => LEGAL.test(question)}).catch(() => []);
    for (const result of operated) {
      if (result.unmatched || result.kept) continue;   // a control no answer fit: only counted for learning (page/controls.js), no row to the person; kept: it already holds the site's or the person's choice
      if (result.ok && result.missing) todo.push(`Not among the choices: ${result.missing.join(', ')} (${result.question})`);   // a menu of several answers: what it does not offer is said, never forced
      if (result.ok) filled += 1; else todo.push(`Pick "${result.value}" for: ${result.question}${result.why ? ` (${result.why})` : ''}`);
    }
    // Which kind of control and fingerprint worked or not: no question, no answer.
    window.__jobadabraOperatedQuestions = operated.filter(result => !result.unmatched).map(result => result.question);
    window.__jobadabraOperated = operated.map(({kind, fp, recipe, ok, why}) => ({kind, fp, recipe: recipe || 0, ok, why: why || ''}));
    return filled;
  };

  // Keep attachment evidence and upload fingerprints for this and later passes.
  const recordUploads = (uploads, resume) => {
    // What a pass on this page attached, by meaning: its slot's title. A field the page redraws after the file went in has no slot for a while (the live chip came 4.5 s
    // or more after the file), so a later pass then keeps the file as given; a slot that comes back empty is a slot again, and the upload above gives it the file.
    const given = window.__jobadabraUploadsGiven ||= {};
    for (const item of uploads) if (item.ok && item.meaning && item.label) given[item.meaning] = item.label;
    const resumeAttached = uploads.some(item => item.meaning === 'resume' && item.ok) || (!uploads.some(item => item.meaning === 'resume') && !!given.resume);
    const letterFileAttached = uploads.some(item => item.meaning === 'cover_letter' && item.ok);
    // Which letter this extension put in (kept for later passes; a file the person chose names none): the fill record shows it (owner, 18 Oct 2026).
    if (uploads.some(item => item.meaning === 'cover_letter' && item.ok && !item.why) && resume?.coverLetterFile) window.__jobadabraLetterGiven = resume.coverLetterFile.tailored ? 'this job\'s letter' : 'your base letter';
    window.__jobadabraOperated = [...(window.__jobadabraOperated || []), ...uploads.filter(item => item.ok !== undefined)
      .map(({fp, recipe, ok, why}) => ({kind: 'upload', fp, recipe: recipe || 0, ok, why: why || ''}))];
    // Wordings nobody knew (no text of yours: the slot's own title), for the service to give a meaning once.
    window.__jobadabraUnknownUploads = uploads.filter(item => item.why === 'wording unknown' && item.label).map(item => item.label);
    return {given, resumeAttached, letterFileAttached, letterIn: letterFileAttached || !!given.cover_letter};   // letterIn: the file went in on this pass or an earlier one
  };

  // Collapse native radio options into their described question row.
  const auditRadio = (row, rowOf, seenGroups, groups) => {
    const options = groups.get(row.field.slice(6));
    if (!row.field.startsWith('radio:') || !options) return [row];
    if (seenGroups.has(row.field)) return [];
    seenGroups.add(row.field);
    const described = rowOf[row.field];
    return [{...row, label: described?.label || questionOf(options[0]) || row.label, filled: options.some(radio => radio.checked),
      required: row.required || !!described?.required}];
  };

  // Collapse checkbox options while keeping a single checkbox question label.
  const auditCheckbox = (row, groupOf, seenGroups) => {
    const q = row.type === 'checkbox' && groupOf.get(row.field);
    if (!q) return [row];
    const boxes = Array.from(D.all('input[type=checkbox]')).filter(b => questionOf(b) === q);
    if (boxes.length < 2) return [{...row, label: q}];
    if (seenGroups.has(q)) return [];
    seenGroups.add(q);
    return [{...row, field: `group:${q}`, label: q, filled: boxes.some(b => b.checked), required: boxes.some(b => b.required) || row.required}];
  };

  // Audit visible fields and preserve the reader category decisions.
  const auditFields = (form, rowOf) => {
    // One row per checkbox group (not per option); legal boxes named by their question, not their id.
    const groupOf = new Map();
    for (const b of D.all('input[type=checkbox]')) {
      const q = questionOf(b);
      if (q) groupOf.set(b.id || b.name, q);
    }
    const seenGroups = new Set(), nativeGroups = radioOps.nativeGroups();
    const after = window.__jobPilottoAuditVisibleFields(radioOps.nativeKeys(nativeGroups)).flatMap(row => row.type === 'radio'
      ? auditRadio(row, rowOf, seenGroups, nativeGroups) : auditCheckbox(row, groupOf, seenGroups));
    // Required questions the page shows that nothing above read (page/coverage.js): a layout the reader doesn't know. Each is
    // listed for you, counted as required, and traced as a reading failure, so it is reported (with its HTML) and learned.
    after.push(...radioOps.ariaRows(form));   // not in the audit (no <input>): listed, and counted when picked
    // Legal is decided once, by the form reader (and the AI's reading of it): the audit has its own word floor, and a row it missed must not fall to
    // "no answer" (11 Oct 2026, Datadog: an attestation the reader marked legal, so never asked, was traced as "no answer in the kit").
    for (const row of after) if (rowOf[row.field]?.legal) row.legal = true;
    for (const row of after) if (rowOf[row.field]?.custom && rowOf[row.field].required) row.required = true;   // a menu named by a label the page did not tie to it: its mark is there
    for (const row of after) for (const kind of ['written', 'demographic', 'unanswered']) if (rowOf[row.field]?.[kind]) row[kind] = true;
    return after;
  };

  // Append required unread questions and mark their page areas.
  const addUnreadQuestions = (after, form, uploads, given) => {
    const unread = [];
    if (window.__jobadabraCoverage) {
      // Every pass reads the whole page again, so its marks replace the last pass's: a question that appeared during one fill and was answered by the next kept its mark, and Full automation
      // (background-submit.js unreadRequired) held the job for ever (A01 2/2, 20 Dec 2026). One still unread is marked again below.
      for (const area of D.all('[data-jobadabra-unread]')) area.removeAttribute('data-jobadabra-unread');
      // Read = asked about: the described fields and the widgets an operator answered. Not the audit's rows: a field can be on
      // the page (and in the audit) without its question ever having been asked.
      // The upload slots' titles too (page/upload.js): their own rows say filled or left, even while the page redraws a field after the file went in.
      const read = [...form.map(row => row.label), ...(window.__jobadabraOperatedQuestions || []), ...uploads.map(item => item.label).filter(Boolean), ...Object.values(given)];
      for (const item of window.__jobadabraCoverage.unread(document, read, visible)) {
        if (!item.own) item.area.setAttribute('data-jobadabra-unread', item.question);   // a box that says "required" itself is read by the check before Submit: ticked by the person, it holds nothing
        unread.push(item);
        const same = item.question && after.find(row => norm(row.label) === norm(item.question));
        if (same) Object.assign(same, {required: true, unread: true});
        else after.push({field: `unread:${item.question || unread.length}`, label: item.question, type: item.kinds[0] || '', required: true,
          filled: !item.shared && window.__jobadabraCoverage.answered(item.area), legal: LEGAL.test(item.question), unread: true});
      }
    }
  };

  // List required answers and attachment tasks, excluding armed and legal questions.
  const addOpenTasks = (after, resumeAttached, answers, rowOf, resume, todo) => {
    const open = after.filter(row => row.required && !row.filled);
    if (open.some(row => row.field === 'resume') && !resumeAttached) todo.unshift('Upload your CV');
    const armedFields = new Set(answers.filter(a => rowOf[a.field]?.type === 'combobox').map(a => a.field));
    for (const row of open.filter(r => r.field !== 'resume' && !r.legal && !armedFields.has(r.field))) {
      const title = once(nameOf(row, rowOf));
      // A file is attached, never answered; a required letter slot with no letter says where to write one (no base-letter fallback without its switch).
      todo.push(row.type !== 'file' ? `Answer: ${title}` : row.field === 'cover_letter' && !resume?.coverLetterFile
        ? 'Attach a cover letter: write this job\'s letter in its preparation kit, then press Fill again' : `Attach: ${title}`);
    }
    return armedFields;
  };

  // Tick authorized agreement checkboxes and update the audited legal rows.
  const acceptCheckboxConsents = (after) => {
    const consented = tickConsents();
    for (const row of after) if (row.legal && consented.length) row.filled = row.filled || !!D.byId(row.field)?.checked;
    return consented;
  };

  // Return legal choices and the labels of agreements ticked with authorization.
  const legalTasks = (after, consented) => {
    const readable = text => clean(String(text || '').replace(/\S*(_|\[\])\S*/g, ' ')) || text;
    const legal = [...after.filter(row => row.legal && !row.filled).map(row => `Your choice (legal): ${readable(row.label)}`),
      ...consented.map(text => `Ticked for you: ${text}`)];
    return legal;
  };

  // Mark letter upload slots and delivery failures without changing their contents.
  const markLetterSlots = (resume) => {
    for (const slot of (window.__jobadabraUpload.slots?.() || [])) if (window.__jobadabraUpload.meaningOf(slot, window.__jobadabraAliases || []) === 'cover_letter') for (const el of new Set([slot.el, slot.input].filter(Boolean))) { el.setAttribute('data-jobadabra-letter', '1'); el.toggleAttribute('data-jobadabra-letter-error', !!(resume?.coverLetterFile && !slot.filled)); }
  };

  // Prepend missing or failed letter messages in their original priority order.
  const letterProblems = (resume, coverLetter, uploads, coverLetterStatus, manualLetter, letterGiven, todo) => {
    const needsSetup = (manualLetter || letterBoxes().length || uploads.some(item => item.meaning === 'cover_letter')) && coverLetterStatus && !coverLetterStatus.ready && !letterGiven;
    if (needsSetup) todo.unshift(`Important: cover letter — ${coverLetterStatus.reason} ${coverLetterStatus.action} in Jobadabra → Profile → Cover letter, then Fill again.`);
    const letterUploadFailed = resume?.coverLetterFile && uploads.some(item => item.meaning === 'cover_letter' && !item.ok);
    if (letterUploadFailed) todo.unshift('Important: cover letter upload did not keep the file. Attach the letter manually from Jobadabra, then check the form again.');
    const textMissing = coverLetter && (manualLetter && !letterGiven || letterBoxes().some(el => !String(el.value || '').trim()));
    if (textMissing) todo.unshift('Important: cover letter was available but the text box did not keep it. Paste it from Jobadabra → Profile → Cover letter, then check the form again.');
    // Why (18 Dec 2026, QA N01): a requested letter's setup or delivery warning was visible while Full automation could authorize a send.
    document.documentElement.toggleAttribute('data-jobadabra-letter-pending', Boolean(needsSetup || letterUploadFailed || textMissing));
  };

  // What happened with the letter, for the log (fill-tab-inputs.js), none when the page asks for no letter: fixed words, no text of it.
  const letterLine = (resume, coverLetter, uploads, fileIn) => {
    const boxes = letterBoxes(), manual = manualLetterButton();
    if (!manual && !boxes.length && !uploads.some(item => item.meaning === 'cover_letter')) return null;
    const file = fileIn ? 'attached' : resume?.coverLetterFile ? 'not attached' : 'none';
    if (!coverLetter) return {file, text: 'none'};
    if (boxes.some(el => String(el.value || '').trim())) return {file, text: 'in the box'};
    return {file, text: boxes.length ? 'box empty' : manual ? 'box not opened' : 'no box'};
  };

  // Mark letter surfaces and report optional letter readiness after consents.
  const checkCoverLetter = (resume, coverLetter, uploads, letterFileAttached, todo) => {
    // Why (2026-10-27, owner): an optional letter is still important setup; employer requiredness must never hide the missing letter.
    const coverLetterStatus = resume?.coverLetterStatus || null;
    const letterGiven = letterFileAttached || letterBoxes().some(el => String(el.value || '').trim());
    const manualLetter = manualLetterButton();
    manualLetter?.setAttribute('data-jobadabra-letter-manual', '1');
    manualLetter?.toggleAttribute('data-jobadabra-letter-error', !!coverLetter && !letterGiven);
    for (const box of letterBoxes()) box.setAttribute('data-jobadabra-letter', '1');
    markLetterSlots(resume);
    letterProblems(resume, coverLetter, uploads, coverLetterStatus, manualLetter, letterGiven, todo);
    return coverLetterStatus;
  };

  // answers: [{field, value, question?, confidence?, note?}] merged by the extension (AI + kit). `asked`: the fields whose AI answer is still on its way (the first pass of two).
  const fillPage = async (fromFill, profile, resume, coverLetter = '', acceptConsents = false, asked = []) => {
    if (!('__jobPilottoGuardActive' in window)) return {error: 'The page helpers did not load; nothing was filled.'};
    if (window.__jobadabraStopped) return {error: 'Stopped by you.', stopped: true};
    // The AI's likely answers it was not told (use: "propose", app-core/src/extension.js): shown to you as proposals, never typed.
    // A kind only (use: "kind", no value): the AI's reading of a legal question, marked below and never filled (app-core/src/extension.js answerForm).
    // The popup guard (page/guard-gate.js): between the stages a layer that opened over the form is closed by the extension, or the fill is held and types nothing more.
    let held = false;
    const gate = async () => { if (!held && await (window.__jobadabraGate?.() ?? true) === false) held = true; return !held; };
    const {form, open, held: theirs, rowOf, reach, proposedOf, all, answers} = await describePlan(fromFill, resume?.keptAnswers, profile, resume?.keptBoxes);   // the person's own answers first (page/fill-theirs.js): no other source is given their fields
    const phonePlan = phoneCountryFirst(form, profile, all, answers, theirs);   // the menu beside the phone goes by the number, never by another source (page/phone-country.js)
    const {contact, contactFields, fromCvFields} = planContact(answers, form, profile, theirs);
    const todo = [], review = [], armed = []; D.all('.jobadabra-badge').forEach(badge => badge.remove());
    const consentChoices = await gate() ? fillConsentChoices(all.filter(answer => !theirs.has(answer.field)), form, acceptConsents) : {filled: [], armed: []};
    armed.push(...consentChoices.armed.map(field => rowOf[field]?.label || field));
    let filled = consentChoices.filled.length;
    const plain = planPlain(answers, rowOf, contactFields);
    const typed = window.__jobPilottoFillKnownFields([...contact, ...plain]);
    filled += (typed.filled || []).length;
    markContact(contact, typed, rowOf, review);
    filled = await rearmLostText(contact, plain, typed, rowOf, armed, filled);
    filled += fillAnswerChoices(answers, rowOf, armed, todo, review);
    const answered = new Set([...answers.map(a => a.field), ...theirs]);
    // Why (A277, 23 Dec 2026): a decline clicked before the AI had answered kept the person's own saved answer out; so did one clicked over an answer proposed to them.
    const undecided = new Set([...(asked || []), ...Object.keys(proposedOf)]);
    const declinesWait = armDemographics(open, answers, answered, armed, undecided);
    armPhoneCountry(phonePlan, form, answers, answered, armed, theirs);
    armProfileMenus(open, profile, answers, answered, armed);
    if (window.__jobadabraControls && await gate()) filled += await fillControls(answers, todo);
    armUnpicked(answers, rowOf, armed);
    if (armed.length) todo.unshift(`Click the ${armed.length} highlighted dropdown(s); each picks its answer when opened`);
    // The files (page/upload.js): each upload slot is operated by what it asks for; a miss is reported by fingerprint like any control's.
    const uploads = !(await gate()) ? [] : await window.__jobadabraUpload.fill({resume: resume?.data ? resume : null, coverLetter: resume?.coverLetterFile || null, own: resume?.ownFiles || []}).catch(() => []);
    const {given, resumeAttached, letterFileAttached, letterIn} = recordUploads(uploads, resume);
    if (letterFileAttached) filled += 1;
    await gate();   // after the upload's own waits: a layer the page opened meanwhile
    if (coverLetter && !held && !theirs.has(letterBoxes()[0]?.id || letterBoxes()[0]?.name) && await fillCoverLetter(coverLetter, letterIn)) filled += 1;
    if (resume?.keptBoxes && await gate()) filled += putBackBoxes(resume.keptBoxes);
    await sleep(300);
    confirmPhoneCountry();   // a country the site picked from the number is ours before the report reads the menu, not "not taken" (31 Dec 2026)
    const after = auditFields(form, rowOf);
    addUnreadQuestions(after, form, uploads, given);
    const armedFields = addOpenTasks(after, resumeAttached, answers, rowOf, resume, todo);
    let consented = [];
    if (acceptConsents) {
      consented = acceptCheckboxConsents(after);
      filled += consented.length;
    }
    const legal = legalTasks(after, consented);
    const coverLetterStatus = checkCoverLetter(resume, coverLetter, uploads, letterFileAttached, todo);
    const unfilledRequired = after.filter(row => row.required && !row.filled && !(row.field === 'resume' && resumeAttached)).length;
    const trace = buildTrace(after, all, answers, {rowOf, fromCvFields, contactFields, proposedOf, armedFields}, resumeAttached, resume);
    window.__jobadabraValueClass?.mark([...contact, ...answers]);   // each answered control's kind of value, never the value: the fill check and the repair see it (page/value-class.js)
    const summary = {letter: letterLine(resume, coverLetter, uploads, letterIn), coverLetterStatus, reach, filled, unfilledRequired, starred: window.__jobadabraRequired.starred(document), contact: contact.length, resumeAttached, trace, operated: window.__jobadabraOperated || [], unknownUploads: window.__jobadabraUnknownUploads || [], todo: [...new Set([...todo, ...review, ...legal])].slice(0, 25)};
    markReviewAnswers(answers, rowOf, contactFields, summary);
    const letterBox = letterBoxes()[0];
    if (coverLetter && letterBox?.value) markAttention(letterBox.id || letterBox.name, 'Cover letter');
    summary.declinesWait = declinesWait;   // voluntary menus left for the AI's answer: the later pass runs for them even when it answered nothing
    summary.held = held;   // a layer the extension could not close: nothing more was typed (flow.js turns it into the held result)
    return summary;
  };
  // The built-in error types: the only words of a thrown error a log may carry (its message can quote the page or the answer).
  const ERROR_KINDS = new Set(['TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'InvalidStateError', 'NotFoundError', 'SecurityError', 'Error']);
  // The page fill never throws into the extension: a control it did not expect is a page error, said with where it happened (flow.js shows it, never "moved to another tab").
  window.__jobadabraExtensionFill = async (...args) => {
    try {
      const result = await fillPage(...args);
      // Chrome hands the extension null for a result it cannot copy (a DOM node, a function inside it): the keys that cannot go are dropped and named, the rest is kept.
      try { if (typeof structuredClone === 'function') structuredClone(result); return result; } catch {
        const lost = Object.keys(result || {}).filter(key => { try { structuredClone(result[key]); return false; } catch { return true; } });
        const kept = Object.fromEntries(Object.entries(result || {}).filter(([key]) => !lost.includes(key)));
        return {...kept, pageError: `the result held something that cannot be copied: ${lost.join(', ')}`, unclonable: lost};
      }
    } catch (error) {
      const where = String(error?.stack || '').split('\n').slice(0, 4).map(line => line.trim()).join(' | ');
      return {error: `the fill failed on this page: ${error?.message || error}`, pageError: where, errorKind: ERROR_KINDS.has(error?.name) ? error.name : 'other', filled: 0, trace: [], todo: []};
    }
  };
})();

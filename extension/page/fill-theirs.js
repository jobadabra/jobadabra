// The one order of the answers a fill may type: what the person did by hand, then the value kept from the earlier fill, then the kit, the saved details, the AI and the standard choices.
// But a value the app itself typed from Your details is no edit of theirs: today's detail takes its place (A309, 24 Dec 2026: an old phone number came back after the person had changed it).
// Every writer of page/fill.js (details, plain fields, choices, menus, operated controls, the letter) fills only what this leaves it. Pure but for the page's own memory of what was kept.
// Why (20 Dec 2026, coordinator 27: "One shared function decides this order, not a check in each place"): a refill typed the kit's answer over the person's and into a field they had cleared.
// Invariant: a field the person cleared is offered and never filled. Guard: app-core/test/fill-person-wins.test.js.
(() => {
  if (window.__jobadabraTheirsLoaded) return;
  window.__jobadabraTheirsLoaded = true;
  const norm = text => window.__jobadabraFold(text).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // Why (A229, seen live 22-23 Dec 2026): the kit's "❓" was typed as the day rate, kept, and typed again: our own mark is no answer, whoever offers it (app-core/test/our-marks.test.js).
  const OUR_MARK = /\((?:new|guess|two answers:[^()]*)\)|❓/i;
  const marked = value => typeof value === 'string' && OUR_MARK.test(value);
  // No letter and no digit in it ("—"): no answer of ours; the person's own "-" is theirs.
  const saysNothing = value => typeof value === 'string' && value.trim() !== '' && !/[\p{L}\p{N}]/u.test(value);
  const ours = el => el.dataset.jobadabraGave !== undefined && el.dataset.jobadabraGave === String(el.value).slice(0, 160);
  /** Empties the text boxes that hold one of our marks (an older build typed it) or a drafted answer gone old (A230); the question is then open again. Only a box that still holds what we put there (fill-report.js markFilled's stamp): what the person typed or changed is never touched. */
  const clearOurMarks = root => {
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) clearOurMarks(el.shadowRoot);
      if (!(el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' && ['text', 'search', 'tel', 'url', 'number', ''].includes(el.getAttribute('type') || '')) || !ours(el) || !(marked(el.value) || old(el.value))) continue;
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
      Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, '');
      for (const type of ['input', 'change']) el.dispatchEvent(new Event(type, {bubbles: true}));
    }
  };
  // A drafted answer whose date has passed (flow.js sets the list per fill, A230). Short values ("5", "Yes") are too common to tell apart by value.
  const old = value => String(value ?? '').length >= 6 && (window.__jobadabraOldValues || []).includes(String(value));
  /**
   * THE check every value passes before a page takes it, whatever offers it (kit, saved details, earlier fill, the AI, the drawer): `answers` in, {passed, held}. `held`: [{field, question, source, reason}],
   * never the value; reason 'our_mark', 'says_nothing' (A330), or 'old_date' for an earlier fill's value the kit now marks old. An answer of kind only ('kind') types nothing and passes. A new reason to hold a value is added here.
   */
  const holdValues = answers => {
    const why = answer => (answer.use === 'kind' ? '' : marked(answer.value) ? 'our_mark' : !answer.mine && saysNothing(answer.value) ? 'says_nothing' : answer.source === 'the earlier fill' && !answer.mine && old(answer.value) ? 'old_date' : ''), all = answers || [];
    return {passed: all.filter(answer => !why(answer)), held: all.filter(why).map(answer => ({field: answer.field, question: answer.question || answer.label || '', source: answer.source || '', reason: why(answer)}))};
  };
  const OWN = 'you, from Jobadabra';   // page/propose.js: the person's press on one question, newer than anything kept

  // A kept answer's row: its field with its question, else the one row with that question. A radio group's row is named radio:<name> (page/fill-read.js).
  const rowFor = (form, each) => {
    const asks = row => norm(row.label || row.question) === norm(each.label), own = form.find(row => [each.field, `radio:${each.field}`].includes(row.field) && (!norm(each.label) || asks(row)));
    const same = norm(each.label) ? form.filter(asks) : [];
    return own || (same.length === 1 ? same[0] : null);
  };

  // One detail in two spellings: the same letters and figures, or a phone number with and without its code.
  const bare = text => String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), sameDetail = (a, b) => bare(a) === bare(b) || (/^\d{8,}$/.test(bare(a)) && /^\d{8,}$/.test(bare(b)) && bare(a).slice(-8) === bare(b).slice(-8));
  /**
   * What an earlier fill's value (`each`, not the person's) does in a field Your details would fill with `today`: 'detail' = the app typed it from Your details (`each.by`, desktop/lib/changed-facts.js named), so today's detail is typed;
   * 'ask' = nobody recorded who typed it and today's differs, so today's is offered; '' = it stays (the AI's or the kit's reading of the box, or the same value).
   */
  const overDetail = (each, today) => (each.mine || today === undefined ? '' : each.by === 'details' ? 'detail' : !each.by && !sameDetail(each.value, today) ? 'ask' : '');

  const workTableSays = (each, answers) => !!each.held && answers.some(answer => answer.computed === 'work_table' && answer.use === 'fill');
  const ownAnswer = (answers, field) => answers.some(answer => answer.field === field && answer.source === OWN);
  const onlyOffered = (answers, field) => answers.map(answer => (answer.field === field && answer.use !== 'kind' ? {...answer, use: 'propose'} : answer));
  const todayOffered = (row, each, details) => ({field: row.field, value: details.get(row.field), question: each.label, source: 'your details', confidence: 'low', use: 'propose', category: 'contact'});
  // An earlier fill's value takes the place of the kit's and the details' only: any other question goes through the answer call, which gives the same value back once checked (app-core/src/kept-recheck.js).
  // `once`: read by a build that did not read a knockout twice, so a kit answer that is only offered stays offered: the old value is not typed in its place.
  const leftToOthers = (each, given, inDetails) => !each.mine && (given.some(answer => answer.source !== 'kit' || (each.once && answer.use === 'propose')) || !(given.length || inDetails));

  /** Whether a checkbox belongs to an answer the person gave in the app's drawer (page/tick-ask.js): marked on this page, or kept from the form before it was reopened (`kept`: desktop/lib/kept-boxes.js). */
  const givenBox = (box, kept) => !!box && ('jobadabraGiven' in box.dataset || (kept || []).some(each => each.given && each.key === (box.id || box.name)));

  /** `all`: the fill's answers; `form`: its rows (`given`: a question of checkboxes the person answered in the drawer, givenBox; `unticked`: one with an option they unticked); `kept`: what the app kept (a later pass gives none and goes by the first one's); `details`: the fields the saved details would fill, field -> today's value. -> {all, held: the fields no other source may fill}. */
  const personFirst = (all, form, kept, details = new Map()) => {
    if (kept) window.__jobadabraTheirs = kept;
    const held = new Set(), mine = [], offeredNow = holdValues(all);
    let rest = offeredNow.passed;
    // A question of checkboxes in which they unticked an option: offered, never filled (A80b, 21 Dec 2026: a restart now fills our own ticked answers again).
    for (const {field} of form.filter(row => row.unticked && !ownAnswer(rest, row.field))) { held.add(field); rest = onlyOffered(rest, field); }
    for (const {field} of form.filter(row => row.given && !ownAnswer(rest, row.field))) { held.add(field); rest = rest.filter(answer => answer.field !== field); }
    const earlier = holdValues((window.__jobadabraTheirs || []).map(kept => ({...kept, source: 'the earlier fill'})));
    for (const each of earlier.passed) {
      const row = rowFor(form, each), given = row && rest.filter(answer => answer.field === row.field);
      if (!row || held.has(row.field) || ownAnswer(rest, row.field)) continue;
      // A declaration left for the person ('held') holds back the kit and the AI, never the work-rights table's own answer: the person's fact (app-core/src/work-answer.js; met live, 22 Dec 2026).
      if (workTableSays(each, given)) continue;
      if (each.cleared) { held.add(row.field); rest = onlyOffered(rest, row.field); continue; }
      const over = overDetail(each, details.get(row.field));
      if (over === 'ask') { held.add(row.field); rest = [...rest.filter(answer => answer.field !== row.field), todayOffered(row, each, details)]; }
      if (over || leftToOthers(each, given, details.has(row.field))) continue;
      held.add(row.field);
      rest = rest.filter(answer => answer.field !== row.field);
      mine.push({field: row.field, value: each.value, question: each.label, source: each.mine ? 'you' : 'the earlier fill', confidence: 'high', use: 'fill', category: 'normal', ...(each.draft && !each.mine ? {draft: each.draft} : {})});
    }
    return {all: [...mine, ...rest], held, heldValues: [...offeredNow.held, ...earlier.held]};
  };
  Object.assign(window.__jobadabraFillKit, {personFirst, holdValues, givenBox, clearOurMarks});
})();

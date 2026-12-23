// Ticks one agreement on a held page for the person, who read its whole text in the app's drawer and ticked it there, or sets the options they picked there (background-apply.js answerHeld is the only caller).
// Why (owner, 19 Dec 2026, asked via AskUserQuestion: "Tick in the drawer", for every agreement, "I certify" too).
// Invariants: only a real checkbox, found by the key the page's report gave it (page/open-asks.js), still the same question with exactly the text the person read (an agreement asked as options: still an agreement by the report's own words, still offering exactly the options the person saw, and only the one they picked is pressed); it presses nothing else: no submit or
// navigation button, no link, and of an option agreement only the one option the person picked, never a default; picks are the form's own options word for word, all of them or none, and the boxes are then the person's (data-jobadabra-given: no fill sets them after, page/fill-theirs.js); no fill, AI or Full automation calls it. Extension's own world, after page/open-asks.js. Guards: desktop/test/guards/safety/held-answer-no-press.test.js, desktop/integration/extension/held-agreement-tick.test.mjs.
(() => {
  if (window.__jobadabraTickAsk) return;
  const identity = text => window.__jobadabraPanelForm.clean(text).slice(0, 120).toLowerCase();   // the app keeps 120 characters of a label (desktop/lib/review.js)
  // The one field the report named `key`, still the same question.
  const fieldOf = ({key, label}) => {
    const found = key && label ? window.__jobadabraPanelForm.fields().filter(field => (field.control || field.el)?.dataset?.jobadabraKey === key) : [];
    return found.length === 1 && identity(found[0].label) === identity(label) ? found[0] : null;
  };
  const set = (box, want) => { if (box.checked !== want) globalThis.__jobadabraPress(box); };
  const settled = () => new Promise(resolve => setTimeout(resolve, 300));   // a page that draws its box again, or takes the tick off, does so in its own handlers
  const boxOf = ask => {
    const field = ask.text ? fieldOf(ask) : null, box = field && (!field.group || window.__jobadabraLoneBox(field)) ? field.control || field.el : null;
    if (!box?.matches('input[type=checkbox]') || box.disabled) return null;
    const [now] = window.__jobadabraOpenAsks([{...field, filled: false, draft: false}], () => true);   // read again at this moment: the page may say something else than the person read
    return now?.key === ask.key && now.text === ask.text ? box : null;
  };
  // The boxes of a several-choice question as the report offers them now (page/open-asks.js `pickable`), or null.
  const optionsOf = ask => {
    const field = fieldOf(ask), [now] = field ? window.__jobadabraOpenAsks([{...field, filled: false, draft: false}], () => false) : [];
    return now?.pickable ? window.__jobadabraPickBoxes(field) : null;
  };
  // The option elements of an agreement asked as one of several options (radios, Yes/No buttons), as the report offers them now: [{name, option}] or null.
  const choicesOf = ask => {
    const field = fieldOf(ask), agrees = label => window.__jobadabraPanelForm.AGREE.test(label);   // the report's own words for an agreement: a radio that is no agreement is never pressed here
    const [now] = field ? window.__jobadabraOpenAsks([{...field, filled: false, draft: false}], agrees) : [];
    const kit = window.__jobadabraFillKit, el = field && (field.control || field.el), group = field?.group;
    const read = Array.isArray(ask.options) ? ask.options.map(String) : null;   // the options the person saw: the page must still offer exactly these
    if (!now || now.key !== ask.key || now.type !== 'radio' || !now.agreement || !el || !read || read.length !== now.options.length || read.some((name, at) => name !== now.options[at])) return null;
    const options = group?.options || kit?.radioOps?.nativeOptions?.(el.name) || [];
    return options.length === now.options.length ? options.map((option, at) => ({name: now.options[at], option})) : null;
  };
  /** Whether this document holds the agreement `ask` {key, label, text}, the several-choice question {key, label, picks}, or the option agreement {key, label, choose}. Reads only. */
  window.__jobadabraHasAsk = ask => !!(ask.picks ? optionsOf(ask) : ask.choose ? choicesOf(ask)?.some(({name}) => name === ask.choose) : boxOf(ask));
  /** Presses the option `ask.choose` (the form's own words) of an agreement and reads it back after the page's own scripts ran. -> true when the page kept it. */
  window.__jobadabraChooseAsk = async ask => {
    const found = choicesOf(ask)?.filter(({name}) => name === ask.choose);
    if (found?.length !== 1) return false;
    const {option} = found[0];
    globalThis.__jobadabraPress(option);
    await settled();
    return option.isConnected && (option.checked === true || option.getAttribute('aria-checked') === 'true' || option.getAttribute('aria-pressed') === 'true');
  };
  /** Sets that box to `ask.tick` and reads it back after the page's own scripts ran. -> true when the page kept it. */
  window.__jobadabraTickAsk = async ask => {
    const box = boxOf(ask), want = ask.tick === true;
    if (!box) return false;
    set(box, want);
    await settled();
    return box.isConnected && box.checked === want;
  };
  /** Sets the question's boxes to exactly `ask.picks` (the form's own option names) and reads all of them back. -> true when the page kept every one; else false, with the boxes as they were before. */
  window.__jobadabraPickAsk = async ask => {
    const options = optionsOf(ask), picks = new Set(ask.picks), before = options?.map(({box}) => box.checked);
    if (!options || !picks.size || [...picks].some(pick => !options.some(({name}) => name === pick))) return false;
    // Unticked first: a question with a most ("up to 3") has room for the new ones. One at a time: a page that keeps its own list has taken one before the next.
    const put = async wanted => { for (const on of [false, true]) for (const [at, {box}] of options.entries()) if (wanted(at) === on) { set(box, on); await null; } await settled(); };
    const want = at => picks.has(options[at].name), kept = wanted => options.every(({box}, at) => box.isConnected && box.checked === wanted(at));
    await put(want);
    if (!kept(want)) { await put(at => before[at]); return false; }
    const when = Date.now();
    for (const [at, {box}] of options.entries()) { delete box.dataset.jobadabraTicked; box.dataset.jobadabraTheirs = ''; box.dataset.jobadabraGiven = `${want(at) ? 1 : 0}.${when}`; }   // the ones left empty too: the whole answer is theirs, and the mark says what it was (desktop/lib/kept-boxes.js, desktop/ready-fill/live.mjs, page/fill-checks.js putBackBoxes)
    return true;
  };
})();

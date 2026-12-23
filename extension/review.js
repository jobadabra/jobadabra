// The Jobadabra panel, only on a tab the desktop app opened (bottom right). Collapsed: a pill with a progress ring and what's
// left ("3 left", green "Ready to submit"). Open: the job, what Claude is doing on it, the progress, one Fill button,
// what's left for you (click one: the page scrolls to it), and Open in Jobadabra.
// App first: the job, its Apply with Claude session and the form's state are shared with the Jobadabra app both
// ways (the agreements you tick here are ticked off there; "Show it in the form" there scrolls here). Without the
// app it still shows the form's progress, and fills through the extension's own connection.
// The panel itself never types, ticks or clicks anything in the form: filling goes through the extension's fill.
// This file owns the panel's state, drawing, fill button and the sync with the app. Its parts are injected before it (panel-files.js): panel-form.js reads the form,
// panel-markup.js is the styles and markup, panel-learn.js reports what the person did. They share window.__jobadabraPanel* (a content script has no imports).
(() => {
  const t = (...args) => window.__jobadabraPanelI18n.t(...args);
  const displayStep = text => window.__jobadabraPanelI18n.step(text);
  // Once per page, but a copy left behind by an extension reload (its chrome.runtime is gone) gives way to the new one.
  if (window.__jobadabraReviewAlive?.() || ['PanelI18n', 'RequiredCount', 'Required', 'ReadBack', 'TitleAbove', 'GroupTitle', 'PanelForm', 'PanelMarkup', 'CoverLetterNotice', 'PanelLearn', 'PanelWritten', 'Overlay', 'PanelView', 'PanelTips', 'TopLayer'].some(name => !window['__jobadabra' + name] && (console.warn('Jobadabra panel: helper script missing:', name), true))) return;   // only some helper scripts ran (a reload with the tab open): draw nothing, say which, the next full injection mounts; the option grouping alone is soft
  window.__jobadabraReviewAlive = () => !!chrome.runtime?.id;
  let askedPassword = 0;
  const send = message => (chrome.runtime?.id ? chrome.runtime.sendMessage(message) : Promise.reject(new Error('reloaded')));
  // The desktop app is the only way onto a page. Anywhere else this script was injected (an old "every site"
  // registration, a reload) it draws nothing and listens for nothing.
  send({type: 'panelAllowed'}).then(answer => { if (answer?.ok) mount(answer.owned === true); }).catch(() => {});

  function mount(owned) {
  document.getElementById('jobadabra-review-host')?.remove();

  const MIN_FIELDS = 3;
  let sawAgreement = false, agreementPage = '';
  // A form the night filled, opened in the morning (ready-handoff.js marks the page): the panel says so instead of a new reading (owner, 18 Oct 2026: "Last night's fill is back").
  const night = () => document.documentElement.getAttribute('data-jobadabra-night') === '1';
  const MARK_WORDS = {get reading() { return night() ? 'Putting back last night\u2019s fill…' : 'Reading this page…'; }, other: 'This page shows no application', 'signing-in': 'Logging in…', 'signing-up': 'Creating your account…'};   // page-mark.js; a posting: the owner's own words
  const {KNOCKOUT, AGREE, fields, find, flash} = window.__jobadabraPanelForm;
  const NOTE = '.note:not(.trace-note)';

  // ---- the panel (its own shadow root: the page's styles can't touch it, it can't touch the page) ----
  const host = Object.assign(document.createElement('div'), {id: 'jobadabra-review-host'});
  host.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483646;pointer-events:none;';   // only the card and the pill take clicks (.jp > *)
  const root = host.attachShadow({mode: 'open'});
  root.innerHTML = window.__jobadabraPanelMarkup;
  const $ = selector => root.querySelector(selector);
  const jp = $('.jp'), card = $('.card'), pill = $('.pill');
  // While a fill step shows, the page is dimmed (panel-overlay.js) and the panel is centred, bigger, with what it is doing (owner, 19 Oct 2026); at the end the panel goes back to its corner.
  // ONE look: look(true) dims AND centres, look(false) does neither; nothing else turns either on or off, and when the worker's verdict lifts the dim (done, Stop, your turn:
  // apply-state.js) the step ends with it (owner, 27 Oct 2026: "everytime when the extension is working... it should be centered and there should be dark/glowing background").
  // Working = a step shows: the worker's fill steps (panelStep), this panel's own fill, and the page being read or routed (WORKING_MARKS). Not working: done, stopped, needs you, stuck, closed.
  const overlay = window.__jobadabraOverlay, HOME = host.style.cssText, steps = [];
  const WORKING_MARKS = ['reading', 'posting', 'opening', 'signing-in', 'signing-up'];  let markStepWords = '';
  const place = working => { host.style.cssText = working ? 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483646;pointer-events:none;' : HOME; jp.classList.toggle('working', working); };
  // The Apply's state is the worker's (apply-state.js); this page draws it. applyWorking: the last thing the worker said (its answer at the first draw, then its pushes); this panel's own fill counts too.
  let applyWorking = false;
  // Why (2026-10-27, owner, dim-gap): one document observer restores the dim and this same panel together, including when the page replaces <html>. The worker's state stays unchanged.
  overlay.onRestore?.(() => { if (!host.isConnected && applyWorking && !host.hidden) document.documentElement.append(host); });
  const look = working => { const on = working && (applyWorking || filling) && !host.hidden; if (on) overlay.on(); else overlay.off(); place(on); };   // a closed panel (its X) has no Stop on the page: never dimmed (#1558)
  const stepShowing = () => $('.fill').classList.contains('is-busy');
  const markWorking = () => applyWorking && WORKING_MARKS.includes(document.documentElement.getAttribute('data-jobadabra-page') || '') && !stopped && !moved;
  // Why (2026-10-27, owner, replacing #2221's end gap and its timers): the look ends on the worker's verdict only; it reaches the overlay (panel-overlay.js), which tells this panel here.
  let workerStep = '';
  overlay.onLift?.(() => { applyWorking = false; if (stepShowing()) endStep(); else look(false); });
  const drawSteps = () => $('.steps').replaceChildren(...steps.slice(-6, -1).map(text => Object.assign(document.createElement('li'), {textContent: displayStep(text)})));
  const written = window.__jobadabraPanelWritten.start({send, alive: () => host.isConnected});   // Review my answer beside each written question's box (panel-written.js)
  window.__jobadabraClaude?.mount(root, send);   // the stuck page's Claude offer: its own script (panel-claude.js)
  const SHOW_TIPS = false;   // the tip line (Fact / Recruiters say / Tip / Worth trying) is off for now (owner, 15 Oct 2026: "hide, disable it, we'll get back to it"); true brings it back
  let stopped = false, stuckSince = 0, stepAt = 0, lastStuck = '', startedAt = 0;   // stopped: the person's Stop reached this page (stop.js), until they start again here (`started`); stuckSince/stepAt: which came last
  let receiptConfirmed = false, sendingSaid = 0;   // when the app last said a Send is running (A179)
  const SENDING_STALE_MS = 15000;
  let counts = {total: 0, left: 0}, moved = false, movedTab = null, open = false, shown = [], job = null, session = null, connection = null, build = null, claudeAsk = {}, filling = false, userMoved = false, cv = null, tipFor = null, coverLetterStatus = null;

  let waitsForPerson = false;
  let yielded = false;   // the card gave way to a field or a check (panel-yield.js): progress keeps it a pill; a card opened by any route, or a message that needs the person, ends that
  const setOpen = value => { open = value; if (open) yielded = false; card.hidden = !open; pill.setAttribute('aria-expanded', String(open)); if (open) render(); };   // the pill says whether the card is open (a screen reader, the replay's press)
  // Why (13 Nov 2026, owner, LinkedIn Easy Apply 4a: "3. As a pill (Recommended)", asked via AskUserQuestion with screenshots): above a page's modal dialog (panel-top-layer.js
  // moves the panel into it) the open card covers the dialog's own buttons (LinkedIn's Next), so there it shows as its pill until the person opens it; "above a modal" is panel-top-layer.js's isModal (false on a DOM that cannot read :modal; #4104).
  const inModal = () => !!window.__jobadabraTopLayer?.isModal(host.parentElement);   // no top layer: the panel is never moved into a modal
  let openedInModal = false;   // the person opened the card above this modal (the pill, or the app's "Show it in the form"): it stays open there
  // Why (A137, 22 Dec 2026, seen live on 0.9.87): in the app's hidden browser (`owned`) the person sees the page only in the live view, beside a drawer that lists the same questions; the card that
  // opened by itself on the job, on each step and on the app's "Show it in the form" covered the form there, so those leave it a pill. A note, a site's check or a stop still opens it (askOpen), as
  // everywhere: the person acts on the page itself there (A111, check-goes-on.test.mjs).
  const autoOpen = (asked = false) => { if ((asked || !owned) && !yielded && !open && (!inModal() || openedInModal)) setOpen(true); };   // every opening the panel does by itself goes through here
  window.__jobadabraTopLayer?.onMove(layer => { if (layer !== host) return; if (!inModal()) openedInModal = false; else if (open && !openedInModal) setOpen(false); });   // panel-top-layer.js moved it
  pill.onclick = () => { userMoved = true; setOpen(!open); openedInModal = open && inModal(); };
  const askOpen = () => { yielded = false; autoOpen(true); };   // Why (Claude review on #5132; A137): one fold must not keep a later note or check prompt in the pill, also in the hidden browser
  window.__jobadabraPanelYields?.({card, fold: () => { yielded = true; setOpen(false); }, wake: () => { if (yielded) askOpen(); }, busy: () => filling || stepShowing() || (applyWorking && !stopped)});
  $('.min').onclick = () => { userMoved = true; setOpen(false); openedInModal = false; };   // minimise: back to the pill
  // Out of the live view while the app's drawer shows this page beside its own list (27, 23 Dec 2026), or while a Send runs (A179); how it looks only.
  const away = window.__jobadabraPanelAway?.(() => outOfPicture());
  function outOfPicture() { jp.style.display = owned && (session?.sending || away?.()) ? 'none' : ''; }
  $('.x').onclick = () => { userMoved = true; setOpen(false); host.hidden = true; look(false); if (applyWorking) send({type: 'applyVerdict', verdict: 'your-turn'}).catch(() => {}); };   // close: the panel is out of the way until the page loads again; the overlay goes with it and a later step does not bring it back, as the Stop is on the panel (#1558)
  const stopButtons = [...root.querySelectorAll('.stop-btn, .pill-stop')], stopsBack = () => { for (const button of stopButtons) { button.disabled = false; button.textContent = t("panel.stop", 'Stop'); } };
  for (const button of stopButtons) button.onclick = event => { if (event.isTrusted) { button.disabled = true; button.textContent = t("panel.stopping", 'Stopping…'); const pressed = Date.now(); send({type: 'stop', reason: 'the Stop button in the panel'}).then(answer => { if (answer?.ok) stoppedHere(pressed); else { stopsBack(); note(t("panel.stopFailed", 'Stop did not finish. Press Stop again.')); } }, stopsBack); } };   // the one Stop (stop.js): in the live step row and beside the minimised pill
  // "Report", the one entry, in the footer of every state (owner, 16 Oct 2026): a popup on the panel (panel-report.js) that says what goes, takes a note and sends. A page script's click is ignored; a press that cannot open it says why.
  $('.report-btn').onclick = event => {
    if (!event.isTrusted) return;
    if (window.__jobadabraReport) window.__jobadabraReport.open();
    else note(t('report.unavailable','Report could not open on this page. Reload the page and try again.'));
  };

  // Chrome's debugging bar is explained once, where a fill starts, the first time a trace is kept (the trace: trace.js; owner, 16 Oct 2026).
  window.__jobadabraReport?.mount(root, send, state => { if (state?.enabled) window.__jobadabraReportOn = true; if (state?.tracing) traceOn(); });   // the first state answer: whether the switch is on, and whether a trace is kept (the bar note)
  const traceOn = async () => { const {traceBarSeen} = await chrome.storage.local.get('traceBarSeen').catch(() => ({})); if (!traceBarSeen) $('.trace-note').hidden = false; };
  $('.trace-note .got-it').onclick = () => { $('.trace-note').hidden = true; chrome.storage.local.set({traceBarSeen: true}).catch(() => {}); };

  const view = window.__jobadabraPanelView({$, jp, night, MARK_WORDS, KNOCKOUT, AGREE, flash, written, stoppedCard, send});

  // ---- drawing ----
  // Draw the current page state in the pill and, when open, the review card.
  function render(list = fields()) {
    if (receiptConfirmed) { look(false); host.remove(); return null; }
    // A179 (owner, 22 Dec 2026: "Yes, and hide it"): in the app's hidden browser the panel is out of the live view while a Send runs; how it looks only. The hiding lasts only while the app keeps
    // saying so: a crash, a hang or an error mid-Send brings the panel back, as not confirmed.
    if (session?.sending && Date.now() - sendingSaid > SENDING_STALE_MS) session = {...session, sending: false, sendTitle: '', resultUnknown: true};
    outOfPicture();
    const needsNow = document.documentElement.getAttribute('data-jobadabra-needs');
    const account = !!document.querySelector('input[type=password]');
    const manual = account ? [] : list.filter(field => field.required && !field.filled && (field.category === 'legal' || field.el?.type === 'checkbox' && AGREE.test(field.label)));
    requestPassword(account);
    // A sign-in page is too small for a panel, unless the AI says it needs the person, or the extension works on it: then the panel shows what it does (and Stop), centred over the dim.
    // Why (#4896): a small form that showed an agreement keeps reporting until it clears (ticking may remove the control); another address or a page with no fields left (a route change) lets the panel go.
    sawAgreement = list.length > 0 && (manual.length > 0 || (sawAgreement && agreementPage === location.href));
    if (manual.length) agreementPage = location.href;
    const keepForAgreement = sawAgreement && !account;
    if (list.length < MIN_FIELDS && !keepForAgreement && !needsNow && !stepShowing() && !markWorking()) { look(false); host.remove(); return null; }
    if (!host.isConnected) document.documentElement.append(host);
    const handed = handoff(needsNow);
    renderMark(handed);
    const progress = renderSummary(list, account, manual, needsNow);
    if (!open) return progress.state;
    // Why (#4896, page case next-step-consent): a manual agreement is named in the pill and progress line; only the AI's word (data-jobadabra-needs) opens the needs-you card, which hides Fill again.
    const heading = view.renderHeader({...progress, needsYou: needsNow || '', job, session, moved, movedTab, filling});
    view.renderProgress({...progress, moved, markStepWords, shown, session}, heading);
    const canTailor = view.renderFill({...progress, session, connection, cv, moved, filling});
    const knockouts = view.renderRemaining({...progress, moved, shown});
    renderTip(knockouts, canTailor);
    view.renderActions({session, connection, claudeAsk, needsYou: progress.needsYou, handed, stopped, needs: () => shown[0] && flash(shown[0].el), again: () => fill(false, 'check again')});
    view.renderFooter({connection, session, build});
    return progress.state;
  }

  // Request a visible account password at the original throttle before checking the panel's field minimum.
  function requestPassword(account) {
    // An empty password box is filled from the Keychain (asked again now and then; the value never comes to this panel). Asked BEFORE the
    // field count below: a sign-in page has two boxes (Coop's SuccessFactors, live run 8 Oct 2026), too few for a panel.
    if (account && Date.now() - askedPassword > 2000 && [...document.querySelectorAll('input[type=password]')].some(box => (!box.value || (box.hasAttribute('data-jobadabra-filled') && !document.documentElement.hasAttribute('data-jobadabra-account-pressed'))) && box.getClientRects().length)) {
      askedPassword = Date.now();
      send({type: 'sitePassword'}).catch(() => {});
    }
  }

  // Track the app's current stuck answer and hand a working step back to the person when needed.
  function handoff(needsNow) {
    // The person is needed (a captcha, a question the page asks) or the page is stuck: the step ends (no dim, the corner, no busy step row) so they can act. The app's "stuck" is
    // an older word than a step the extension showed after it (it handed the page over, then fields appeared and it went on: owner, 27 Oct 2026), and never ends this panel's own fill.
    const stuckNow = !!session?.stuck && !(session.live && ['running', 'input'].includes(session.status));
    const stuckWord = stuckNow ? String(session.stuck) : '';
    if (session && stuckWord !== lastStuck) { lastStuck = stuckWord; stuckSince = stuckWord ? Date.now() : 0; }   // from the app's answer changing, not from a sync that brought no session
    const handed = (!!needsNow && !filling) || stopped || (stuckNow && !filling && stepAt <= stuckSince);   // this panel's own fill (Check again, Fill again) reads the page anew: the AI's older "needs you" waits for its end
    waitsForPerson = handed;   // the re-check after the person's edit (panel-recheck.js) asks this
    // Why (2026-10-27, red CI on #2281): only the worker says stopped; this page's own stopped flag is stale while a restart is on its way, and a verdict sent from it ended the restarted run.
    if (handed && !stopped && stepShowing() && applyWorking) send({type: 'applyVerdict', verdict: 'your-turn'}).catch(() => {});   // the person must act: a verdict, which the worker answers by lifting every page
    return handed;
  }

  // Draw the worker's routing words without changing who owns the working look.
  function renderMark(handed) {
    // The extension reading or routing a page (page-mark.js: reading, posting, opening, signing-in/up) is working like a fill: the same layer and one step row, ending when the mark moves on.
    const markNow = document.documentElement.getAttribute('data-jobadabra-page') || '';
    const markWorks = applyWorking && WORKING_MARKS.includes(markNow) && !handed && !moved;
    if (markWorks && !filling) { const words = MARK_WORDS[markNow] || 'Apply button detected. Redirecting…'; if (markStepWords !== words) { const first = !markStepWords; markStepWords = words; const was = stepped; showStep(words); stepped = was; if (first && !userMoved) autoOpen(); } }
    // Why (#2221, owner 27 Oct 2026; now by the one state owner): the mark moved on: only its words end, never the look: a fill step still running under it (the worker's, or this panel's fill) gets its row back, and the dim and
    // the centring stay until the worker's verdict (owner: "flashes (very short moments) when the extension panel moves from center to bottom right"; "we keep it like that until we have a very clear verdict").
    else if (markStepWords) { markStepWords = ''; if (workerStep || filling) showStep(workerStep || 'Reading the form…'); }   // the mark moved on: the step's words only; the look stays until the verdict
  }

  // Draw the cover-letter notice and return the original missing-letter value.
  function renderLetter(list, account) {
    const letterAsked = list.some(f => f.el?.getAttribute('data-jobadabra-letter') === '1') || Array.from(document.querySelectorAll('[data-jobadabra-letter-manual]')).some(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
    const letterGiven = list.some(f => f.el?.getAttribute('data-jobadabra-letter') === '1' && f.filled);
    const failedManual = Array.from(document.querySelectorAll('[data-jobadabra-letter-manual][data-jobadabra-letter-error]')).find(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
    const letterRejected = list.find(f => f.el?.hasAttribute('data-jobadabra-letter-error') && !f.filled) || (failedManual && {el: failedManual});
    const letterMissing = !account && letterAsked && !letterGiven && (letterRejected || coverLetterStatus && !coverLetterStatus.ready);
    $('.letter-setup').hidden = moved || !letterMissing;
    // Why (2026-10-27, owner; names renamed 1 Nov 2026): keep each letter status truthful while sharing the same compact notice and routing setup through the app.
    const letterCopy = window.__jobadabraCoverLetterNotice(coverLetterStatus, !!letterRejected);
    $('.letter-title').textContent = letterCopy.title;
    $('.letter-reason').textContent = letterMissing ? letterCopy.reason : '';
    $('.letter-action').textContent = letterCopy.action;
    $('.letter-action').onclick = event => letterRejected ? flash(letterRejected.el) : ask(event.currentTarget, t("panel.opening", 'Opening…'), {type: 'panelOpenApp', session: 'setup:cover-letter'}, APP_DOWN());
    return letterMissing;
  }

  // Count the needed fields, draw the collapsed summary and return the facts for the open card.
  function renderSummary(list, account, manual, needsNow) {
    // An answer Claude wrote that is now empty (marked amber) still needs you, required or not.
    written.update(list);
    const needed = list.filter(f => f.required || f.ai || f.changed || f.draft);
    shown = needed.filter(f => !f.filled);
    const letterMissing = renderLetter(list, account);
    // Why (14 Nov 2026; QA N11; A135, 22 Dec 2026): the ring and bar share required-count.js, plus a cover letter the form waits on. A known agreement or page veto can still require the person even when every counted answer is full.
    const fields = window.__jobadabraRequiredCount(list.map(f => ({required: f.required, filled: f.filled, type: f.el?.type, blocks: !!(f.ai || f.changed || f.draft)})));
    // A135 (owner, 22 Dec 2026, via coordinator 27, AskUserQuestion: "Ship, and count it (Recommended)"): a cover letter the form asks for and the app has not got ready is one more left in the one count.
    const tally = letterMissing ? {...fields, total: fields.total + 1, left: fields.left + 1} : fields;
    const total = needed.length, left = shown.length, pageMark = needsNow ? '' : (m => (['form', 'account', 'sign-up'].includes(m) ? '' : m || 'reading'))(document.documentElement.getAttribute('data-jobadabra-page') || ''), ready = !moved && !pageMark && total > 0 && left === 0 && !session?.resultUnknown && !letterMissing, needsYou = needsNow || manual[0]?.label || '';
    counts = {total: tally.total, left: tally.left, ...(letterMissing ? {letter: true} : {})};   // Why (A172): the stopped note reads total − left as the answers held, which the filled required ones still are; `letter` lets the app count a letter the form waits on
    const done = tally.total ? Math.round(100 * (tally.total - tally.left) / tally.total) : 0;
    const readyWords = view.drawPill({moved, pageMark, ready, needsYou, total: session?.resultUnknown && !tally.left ? 0 : tally.total, left: tally.left, done, account, job, session, letterMissing});
    // A fill running (this panel's, Claude's, the popup's) or over: a field filled after it is yours.
    const busy = filling || (session?.live && session.status === 'running') || $('.fill').classList.contains('is-busy');
    jp.classList.toggle('busy', busy);   // the Stop beside the minimised pill shows while a fill runs
    const over = filledOnce || ['done', 'input'].includes(session?.status);
    return {state: {list, left, total, count: counts, busy, over, account, manual, needsYou}, tally,   // count: the one N of M the app's steps and drawer say (A98)
       total: tally.total, left: tally.left, pageMark,   // `state` is the app's report (review-payload.js); total/left beside it are what the panel draws
       ready, needsYou, done, readyWords};
  }

  // Keep the original preferred tip and request it only when tips are enabled.
  function renderTip(knockouts, canTailor) {
    // One tip at the bottom, about what the form is at: knockout questions left, no tailored CV yet, else the CV. Click for the next one.
    const prefer = knockouts ? 'knockout' : canTailor && !cv.tailored ? 'tailor' : 'cv';
    if (SHOW_TIPS && tipFor !== prefer && connection?.connected) { tipFor = prefer; askTip(); }
  }

  // ---- actions ----
  // What the fill is doing, shown in the button. It ends on the worker's verdict, with no timer (owner, 27 Oct 2026; was a 45 s safety net).
  let filledOnce = false, stepped = false;
  function showStep(text) {
    stepped = true;
    $('.step-hint').textContent = /^check/i.test(text) ? t("panel.checkHint", 'Checking whether any fields need your input.') : /^(reading this page|putting back)/i.test(text) ? t("panel.findHint", 'Looking for the application on this page.') : /^(apply button|logging in|creating your)/i.test(text) ? t("panel.routeHint", 'Taking you to the application form.') : t("panel.countsHint", 'Counts update as new fields appear.');   // our own step words, each with its sub-line (mockups 01/02)
    if (steps.at(-1) !== text) { if (steps.includes(text)) steps.splice(steps.indexOf(text), 1); steps.push(text); drawSteps(); }   // "Done so far" never repeats the step now on
    stepAt = Date.now();
    look(true);
    const button = $('.fill');
    button.classList.add('is-busy');
    button.setAttribute('aria-busy', 'true');
    button.title = displayStep(text);
    $('.fill .label').textContent = displayStep(text);
  }
  function endStep(redraw = true) {
    workerStep = '';
    look(false); steps.length = 0; drawSteps();
    const button = $('.fill');
    button.classList.remove('is-busy');
    button.removeAttribute('aria-busy');
    button.title = '';
    if (stepped) filledOnce = true;  // a fill ran here (this button, Claude's session or the popup) and is over
    $('.fill .label').textContent = filledOnce ? t("panel.fillAgain", 'Fill again') : t("panel.fill", 'Fill this form');
    if (redraw) render();
  }
  async function fill(force = false, by = 'fill') {   // by: which press, for the log
    filling = true; stopped = false; startedAt = Date.now();   // the person's own start: this page works again (the worker clears its Stop and the page's: stop.js startTab)
    $(NOTE).hidden = true;
    stoppedCard(false);
    showStep('Reading the form…');
    render();
    const result = await send({type: 'panelFill', url: session?.url || job?.url || location.href, force, by}).catch(error => ({ok: false, error: error.message}));
    filling = false;
    filledOnce = true;
    endStep();
    if (result?.ineligible) note(t('panel.notFilled','Not filled: {reason}',{reason:result.note}), true);
    else if (!result?.ok && /^Stopped by you/.test(result?.error || '')) { stopped = true; stoppedCard(true); }   // the person's Stop: a calm state, not a failure (mockup 03)
    else if (!result?.ok) note(t('panel.fillFailed', 'Couldn’t fill: {reason}', {reason:result?.errorDisplay ? t(result.errorDisplay.key,result.errorDisplay.key,result.errorDisplay.values) : result?.error || t('panel.tryAgain','try again')}));
    else if (result.sharedNote) note(result.sharedNote);   // the service changed how a control was filled: say so
    render();
  }
  // 03 Stopped by you: a pause tile with how many fields hold values, the rest in "Left for you", and one way to read the form again (owner mockup, 19 Oct 2026).
  function stoppedCard(on) {
    $('.stopped').hidden = !on;
    $('.recheck').hidden = !on;
    if (on) $('.stopped .s-text').textContent = t('panel.stoppedCount','{count} required fields currently contain values.',{count:Math.max(0,counts.total-counts.left)});
  }
  $('.recheck').onclick = () => { stoppedCard(false); fill(false, 'check after stop'); };
  // 04 Your action needed: the page waits for the person (the AI's word in data-jobadabra-needs): a warm card, Show on form (scrolls to the first thing left), Check again (reads the form now).
  $('.verify .v-show').onclick = () => { const field = shown.find(each => each.label === $('.verify .v-title').textContent) || shown[0]; if (field) flash(field.el); };
  // Check again reads the form again like Check form again: the fill runs (what the person did is kept, what is left is filled) and, at its end, the AI judges the page anew (messages-panel.js
  // panelFill). It only redrew the panel before, and the AI's "needs you" stayed until the page claimed every field filled (owner, 27 Oct 2026: "clicking "check again" does nothing").
  $('.verify .v-again').onclick = () => fill(false, 'check again');
  // The note line, never the debugging-bar note above it (both are .note): since 516e3fb every note went into that box, under its "Got it", and Fill anyway sat in a box that stayed hidden (27 Oct 2026).
  function note(text, anyway = false) {
    $(NOTE).hidden = false;
    $(`${NOTE} span`).textContent = text;
    $('.anyway').hidden = !anyway;
  }
  $('.fill').onclick = () => fill();
  $('.anyway').onclick = () => fill(true);
  const askTip = window.__jobadabraPanelTips({send,host:location.hostname,prefer:()=>tipFor,text:$('.tip-text'),box:$('.tip'),label:evidence=>view.renderTipLabel(evidence)});
  $('.tip').onclick = askTip;
  // Every control that asks the app something goes through ask(): it says it is working on the panel, and says so on the panel when the app did not answer (a silent control looks dead).
  async function ask(button, busyText, message, failText) {
    const label = button.textContent;
    button.disabled = true; button.textContent = busyText;
    const answer = await send(message).catch(() => null);
    button.disabled = false; button.textContent = label;
    if (!answer?.ok) note(failText);
    return answer;
  }
  const APP_DOWN = () => t("panel.openFailed", 'Jobadabra is not answering: open the app, then try again.');
  $('.go-there').onclick = () => Number.isInteger(movedTab) && send({type: 'panelGoTab', tab: movedTab}).catch(() => {});
  $('.open-app').onclick = event => session && ask(event.currentTarget, t("panel.opening", 'Opening…'), {type: 'panelOpenApp', session: session.id}, APP_DOWN());
  // The extension's fill reports its steps here (instead of a floating box).
  chrome.runtime.onMessage.addListener((message, _, reply) => {
    if (message?.type !== 'panelStep') return false;
    if (!host.isConnected) { reply({shown: false}); return false; }
    // Why (2026-10-27, minimized Stop; 13 Nov 2026, owner, Easy Apply 4a: "3. As a pill"): a progress update must keep the person's chosen pill visible, with its Stop button, and above a page's modal it opens nothing by itself (autoOpen).
    if (message.text) { workerStep = message.text; applyWorking = true; showStep(message.text); if (!userMoved) autoOpen(); }
    else workerStep = '';   // the fill's last step said nothing more; the end is the worker's verdict (applyState)
    reply({shown: true});
    return false;
  });

  // Stop reached this page (stop.js): the step ends (no dim, the corner), the Stop buttons come back, and the panel says "Stopped by you" with Check form again, until the person
  // starts again here (`started`: the Fill, Check form again, the popup's Apply on this page). The app's "stopped" goes with it (its next answer says so too).
  // `at`: when the Stop happened; a Stop older than the person's last start here (its answer arriving late) changes nothing.
  function stoppedHere(at = Date.now()) {
    if (at < startedAt) return;
    if (stopped && !stepShowing()) { stopsBack(); return; }
    stopped = true; markStepWords = ''; endStep(false); stopsBack(); $(NOTE).hidden = true; stoppedCard(true);
    if (!host.hidden) askOpen();
    render();
  }
  // Why (1 Nov 2026, #2812): the answer tells stop.js a script of ours is on this page, so a page that refused the Stop mark here still fails the Stop.
  chrome.runtime.onMessage.addListener((message, _, reply) => {
    if (message?.type === 'stopped') { stoppedHere(Number(message.at) || Date.now()); reply({stopped: true}); }
    else if (message?.type === 'started') { startedAt = Math.max(startedAt, Date.now()); stopped = false; stoppedCard(false); stopsBack(); if (session?.stuck === 'stopped') session = {...session, stuck: ''}; stuckSince = 0; lastStuck = ''; render(); }
    return false;
  });

  // A note from the extension's worker (page-notes.js): the panel's own note line, so the page never shows a second box beside it.
  chrome.runtime.onMessage.addListener((message, _, reply) => {
    if (message?.type !== 'panelNote') return false;
    if (!host.isConnected) { reply({shown: false}); return false; }
    note(String(message.text || ''), !!message.anyway); askOpen();
    reply({shown: true});
    return false;
  });

  // Why (2026-10-27, owner: "we start with dark/glow and the panel in the middle, and keep it until a clear verdict"): the first draw is the worker's state, whatever it takes to answer (no 800 ms race that fell
  // back to the finished look): working draws the dim and the centred panel with the step now ("Starting…" before the first); a verdict draws the finished look. No worker answer at all (the extension is gone) draws it too.
  const stepFirst = send({type: 'panelApply'}).then(answer => {
    if (answer?.state !== 'working') return;   // the host is not on the page yet (the first render attaches it): the look is drawn into it all the same
    applyWorking = true;
    const was = stepped; showStep(answer.text || 'Starting…'); if (!answer.text) stepped = was;
    askOpen();
  }).catch(() => {});
  // The worker's state changes reach the panel here (a lift also reaches it through the overlay, panel-overlay.js): working draws, a verdict is drawn by endStep.
  chrome.runtime.onMessage.addListener(message => {
    if (message?.type !== 'applyState') return;
    if (message.state === 'working') { applyWorking = true; if (!stepShowing() && host.isConnected) { const was = stepped; showStep(workerStep || 'Starting…'); stepped = was; autoOpen(); } }
  });

  const learn = window.__jobadabraPanelLearn.start({send, alive: () => host.isConnected, form: window.__jobadabraPanelForm, mine: {box: $('.mine'), list: $('.mine-list')}});

  // ---- in step with the app ----
  let watch = [], timer = null, busy = false, jobAsked = '';
  const fillResults = [];
  async function reportReview(state) {
    const payload = window.__jobadabraReviewPayload(state, watch, {agree: AGREE, find});
    const sentResults = fillResults.slice(0, 30);
    if (sentResults.length) payload.fillResults = sentResults;
    const reply = await send({type: 'review', payload});
    if (reply?.matched) fillResults.splice(0, sentResults.length);
    return reply;
  }
  function sendFill(fill) {
    send({type: 'panelFillOne', ...fill}).catch(() => null).then(result => {
      if (!fill.request) return;
      fillResults.push({request: fill.request, ok: result?.ok === true});
      setTimeout(sync, 50);
    });
  }
  function runReviewCommands(commands, list) {
    // The app asked to see this form (and maybe one field): this tab comes forward, then the field.
    for (const command of commands) {
      // The app asked this page to reload itself: the repair for a page whose panel died with an older extension
      // instance (an uninstall/reinstall leaves it unable to answer). This panel is alive, so it can do it.
      if (command.reload) { Promise.resolve(send({type: 'panelReloading'})).catch(() => {}).then(() => location.reload()); return true; }
      if (command.close) { send({type: 'panelCloseTab'}).catch(() => {}); return true; }
      if (command.fill) { sendFill(command.fill); continue; }
      send({type: 'panelShowTab'}).catch(() => {});
      if (!open && !owned) { setOpen(true); openedInModal = inModal(); }   // the person's own "Show it in the form" in the app; in the hidden browser the live view scrolls to the field, the card stays a pill
      if (command.focus) {
        const field = find(command.focus, list);
        if (field) flash(field.el);
        send({type: 'focusResult', found: !!field}).catch(() => {});
      }
    }
    return false;
  }
  async function sync() {
    if (!chrome.runtime?.id) { host.remove(); clearInterval(tick); return; }  // this copy was replaced by a reload
    await stepFirst;   // the worker's answer about the step on this page comes before the first draw (above)
    const state = render();
    if (!state || busy) return;
    learn.reportMisses(state.list);
    learn.showMine();
    busy = true;
    try {
      const reply = await reportReview(state);
      if (reply?.session?.sending) sendingSaid = Date.now();
      moved = !!reply?.moved; movedTab = Number.isInteger(reply?.tab) ? reply.tab : null;
      // Why (21 Dec 2026, Haystack QA): the receipt can be known while the confirmation request still waits for Applied to save.
      if (reply?.receiptConfirmed) { receiptConfirmed = true; render([]); return; }
      session = reply && 'session' in reply ? reply.session : session?.resultUnknown || session?.sendTitle ? session : null; claudeAsk = {takeover: reply?.claudeTakeover !== false, help: !!reply?.claudeHelp, always: !!reply?.claudeAlways, auto: !!reply?.claudeAuto, consent: !!reply?.claudeConsent}; claudeAsk.aiStopped = reply?.aiStopped || null;   // the app's Claude readiness and choices (lib/claude-ready.js)
      cv = reply?.cv || null;
      coverLetterStatus = reply?.coverLetterStatus || null;
      if (reply?.theme === 'light' || reply?.theme === 'dark') jp.dataset.theme = reply.theme; else delete jp.dataset.theme;   // the app's setting, live; 'system' or no app: the system's (panel-markup.js)
      const before = JSON.stringify(watch);
      watch = Array.isArray(reply?.watch) ? reply.watch : [];
      if (runReviewCommands(reply?.commands || [], state.list)) return;
      // The job once per page (and again when a session matched): title, stage, kit.
      const wanted = session?.url || location.href;
      // The job's details load on the side (Notion can be slow or busy): the check-in, and the app's "show this
      // form", never wait for them.
      if (jobAsked !== wanted) {
        jobAsked = wanted;
        send({type: 'panelBuild'}).then(answer => { build = answer; render(); }).catch(() => {});
        send({type: 'panelJob', url: wanted}).catch(() => ({connected: false})).then(answer => {
          connection = answer;
          // The app answered with an error (Notion busy): ask again in 30 s instead of never on this page.
          if (connection?.retry) setTimeout(() => { if (jobAsked === wanted) jobAsked = ''; }, 30000);
          job = connection?.job || null;
          // Open by itself the first time on a job it knows (you can close it; it stays closed).
          if ((job || session) && !userMoved) autoOpen();
          render();
        });
      }
      render();
      if (JSON.stringify(watch) !== before) setTimeout(sync, 50);
    } catch { /* the app is closed: the panel still shows the form's progress */ } finally { busy = false; }
  }
  const soon = () => { clearTimeout(timer); timer = setTimeout(sync, 400); };
  // A165: what the person picks or types on a page that waits for them is judged again (nothing is filled, A176), so the app's list and Send follow it.
  // Silent: a busy or unsure AI is asked once more and nothing is said. Only an app that cannot be reached is said on the panel (and unsaid once it answers), so an old count is never left without a word.
  let saidDown = false;
  const recheck = (again = false) => send({type: 'panelCheck'}).catch(() => null).then(answer => {
    if (!answer || answer.down) { saidDown = true; note(APP_DOWN()); return; }
    if (answer.ok && saidDown) { saidDown = false; $(NOTE).hidden = true; }
    if (!answer.ok && !again) setTimeout(() => { if (waitsForPerson && !filling && !stopped) recheck(true); }, 15000);
  });
  const afterEdit = window.__jobadabraRecheckAfterEdit?.({run: () => recheck(), waiting: () => waitsForPerson, busy: () => filling || stopped});
  for (const kind of afterEdit?.events || []) document.addEventListener(kind, afterEdit, {capture: true, passive: true});
  document.addEventListener('input', soon, true);
  document.addEventListener('change', soon, true);
  if (document.documentElement) new MutationObserver(soon).observe(document.documentElement, {childList: true, subtree: true, attributes: true, attributeFilter: ['data-jobadabra-needs']});   // a need taken back (a check passed) leaves the card at once
  window.__jobadabraPanelI18n.bind(root);
  window.__jobadabraPanelI18n.onChange(async () => {
    // Invariant: locale redraw shares sync's first-state gate; unknown is never a verdict that lifts the early overlay.
    await stepFirst;
    if (!chrome.runtime?.id) return;
    render(); drawSteps(); stoppedCard(!$('.stopped').hidden);
    if (stepShowing()) { $('.fill .label').textContent = displayStep(steps.at(-1) || ''); $('.fill').title = $('.fill .label').textContent; }
    else $('.fill .label').textContent = filledOnce ? t('panel.fillAgain','Fill again') : t('panel.fill','Fill this form');
    for (const button of stopButtons) button.textContent = button.disabled ? t('panel.stopping','Stopping…') : t('panel.stop','Stop');
  });
  const tick = setInterval(sync, 2000);
  sync();
  }
})();

// Own the hidden browser's Apply tabs in the installed extension so a hand-off keeps the very same live tab.
import {atWall} from './check-wall.js';

const KEY = 'backgroundApplySessions';
const MODES = new Set(['fill', 'auto', 'read']);   // read: a triage read, which looks at the form and never fills it (lib/triage-reader.js)
// The browser may have persisted a gate before its report reached the app. Honor that evidence even after its tab is gone.
const recoveryRefusal = row => row?.attempt ? 'submission_outcome_unknown' : row?.manualRequired ? row.manualReason || 'needs_user' : '';

// Why (18 Dec 2026, QA N04): a question is looked for by its own place on the page, and last by its checklist label, which is the panel's own (23 Dec 2026). Probe every document before focusing so a repeated question cannot target the wrong control.
// A label cannot tell two fields of one name apart, and a field with no name has none: `way` says what to go by (WAYS), in the app's own `place` of that open question (desktop/renderer/asked-items.js).
function placedField(label, place, way, focus) {
  const panel = globalThis.__jobadabraPanelForm;
  if (!panel) return 0;
  const identity = text => panel.clean(text).slice(0, 120).toLowerCase(), all = panel.fields(), shown = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const found = {
    key: () => all.filter(field => (field.control || field.el).dataset?.jobadabraKey === place.key),
    // The letter's own box, else the button that opens it (page/fill.js checkCoverLetter marks both).
    letter: () => { const box = all.find(field => field.el.getAttribute('data-jobadabra-letter') === '1'), button = [...document.querySelectorAll('[data-jobadabra-letter-manual]')].find(shown); return box ? [box] : button ? [{el: button}] : []; },
    unnamed: () => { const open = all.filter(field => !field.label && field.required && !field.filled); return open.length ? [open[place.unnamed - 1] || open[0]] : []; },
    label: () => {
      const wanted = identity(label);
      const same = wanted ? all.filter(field => panel.clean(field.label).toLowerCase() === panel.clean(label).toLowerCase()) : [];
      return same.length && String(label).length !== 120 ? same : wanted ? all.filter(field => identity(field.label) === wanted) : [];   // the whole wording first, then the cut key; 120 characters may be a cut key (A114)
    },
  }[way]();
  if (focus && found.length === 1) panel.flash(found[0].el, {nearest: true});
  return found.length;
}
/** The ways to look for a field, the surest first: a page that drew the field anew lost its key, so its label is asked next. */
const WAYS = (label, place) => [place?.key && 'key', place?.letter && 'letter', place?.unnamed && 'unnamed', label && !place?.unnamed && 'label'].filter(Boolean);

// The site's check, brought into view with our panel off it (A208). By structure only: another site's frame standing in the page's fullest form; a form's own drawn-as-text check is one of its
// fields. It only scrolls: nothing is pressed, typed or read inside the frame. -> true when one was found.
function showCheck() {
  const panel = globalThis.__jobadabraPanelForm;
  const elsewhere = frame => { try { return !!frame.src && new URL(frame.src, location.href).origin !== location.origin; } catch { return false; } };
  const shown = frame => { const box = frame.getBoundingClientRect(); return box.width >= 200 && box.height >= 40 && frame.checkVisibility({visibilityProperty: true, opacityProperty: true}); };
  const fields = frame => frame.closest('form')?.querySelectorAll('input:not([type=hidden]), select, textarea').length || 0;
  const [frame] = [...document.querySelectorAll('iframe')].filter(each => elsewhere(each) && shown(each)).sort((one, two) => fields(two) - fields(one));
  const check = frame || panel?.fields().find(field => panel.isSyntheticCaptcha(field))?.el;
  if (!check) return false;
  check.scrollIntoView({block: 'center', behavior: 'instant'});
  globalThis.__jobadabraPanelYield?.(check);
  return true;
}

// Codex on #4935: the writer (page/propose.js find) matches the field's whole label, and placedField compares the first 120 characters; the one field found gives back its own whole label.
function namedFieldWhole(label) {
  const panel = globalThis.__jobadabraPanelForm;
  if (!panel) return {count: 0, label: ''};
  const identity = text => panel.clean(text).slice(0, 120).toLowerCase();
  const wanted = identity(label);
  const same = wanted ? panel.fields().filter(field => panel.clean(field.label).toLowerCase() === panel.clean(label).toLowerCase()) : [];
  const matches = same.length && String(label).length !== 120 ? same : wanted ? panel.fields().filter(field => identity(field.label) === wanted) : [];   // the whole wording first, then the cut key; 120 characters may be a cut key (A114)
  return {count: matches.length, label: matches.length === 1 ? String(matches[0].label || '') : ''};
}

/** A held Background or Full automation form's question hand-over, which the person's answer in the app may lift (resumeAfterAnswer): never a bot check, a press (attempt) or a read.
 * Why (owner, 19 Dec 2026, asked in session fa: "Yes, carry on (Recommended)"): Full automation goes on after the answer; its Submit stays the Mac's one gate (background-apply-store.js reserve). */
// Our own hand-off reason ids that are never a question (a Stop, a Cancel, a sign-in, a press not confirmed, a page that could not be read); the app lifts only incomplete_or_uncertain.
// THEIRS: the person's own turn, or a press. OURS: our failure to read or judge, which an answer cannot lift but a reopening can (desktop/lib/background-continue.js UNFINISHED).
const THEIRS = ['stopped', 'cancelled', 'sign_in_required', 'submission_outcome_unknown'], OURS = ['judgment_unavailable', 'page_unavailable'];   // words-ok: our own hand-off reason ids, not page knowledge
const NOT_A_QUESTION = new Set([...THEIRS, ...OURS]);
// A form the app holds for the person and opens again by itself (`held`): its hand-over is known, so only what the app may not have heard keeps it theirs: a possible press, a bot check, a sign-in, a Stop.
const heldRefusal = row => row?.attempt || THEIRS.includes(row?.manualReason) || /^(captcha_|bot_check|opened_in_)/.test(row?.manualReason || '') ? recoveryRefusal(row) : '';   // words-ok: our own hand-off reason prefixes, not page knowledge
/** Why a start does not go on over this session's kept row, '' when it does: any hand-over for a page cut off mid-run (`resumed`), only the person's own turn for a held form (`held`). */
const startRefusal = (row, {held, resumed}) => { if (held === true) return heldRefusal(row); return resumed === true ? recoveryRefusal(row) : ''; };
const answerable = row => !!row && (row.mode === 'fill' || row.mode === 'auto') && !row.attempt && !!row.manualRequired && !String(row.manualReason || '').startsWith('captcha_') && !NOT_A_QUESTION.has(String(row.manualReason || ''));   // words-ok: our own hand-off reason prefix, not page knowledge

/** Whether a session id is a triage read: a tab opened only to look at a form, which is no application (the row is kept before its tab opens). */
export async function isRead(session, {chrome = globalThis.chrome} = {}) {
  if (!session || !chrome?.storage?.local?.get) return false;
  const kept = await chrome.storage.local.get(KEY).catch(() => null);
  return kept?.[KEY]?.[String(session)]?.mode === 'read';
}

/** Keep one persistent browser-window record per application session; never clear a manual CAPTCHA override automatically. */
export function createBackgroundSession({chrome = globalThis.chrome, parseMark} = {}) {
  const all = async () => (await chrome.storage.local.get(KEY))[KEY] || {};
  const save = async rows => chrome.storage.local.set({[KEY]: rows});

  // Why (13 Dec 2026, live): a site that redirects to an address with a #part of its own takes the mark off the tab; asked by the address alone, the tab of a read that had ended was never closed.
  /** True when `tab` is this session's: its address names the session or, when it names none, the extension bound the tab to it and the tab was not let go (tab-identity.js bindMark, background.js forget). */
  async function owns(tab, session) {
    const id = String(session), named = [tab?.url, tab?.pendingUrl].filter(Boolean).map(address => parseMark(address)).filter(Boolean);   // pendingUrl (2026-10-30, g2's G4 step, #2624): a page whose response is still held has not committed
    if (!tab || named.length) return named.includes(id);
    const bound = `session:${tab.id}`, armed = `armed:${tab.id}`, kept = await chrome.storage.session?.get([bound, armed]) || {};
    return kept[bound] === id && kept[armed] === true;
  }

  let tail = Promise.resolve();
  const serial = work => { const result = tail.then(work); tail = result.catch(() => {}); return result; };
  async function start(command) { const result = await serial(() => startOne(command)); if (result.manualRequired && result.reason === 'captcha_runtime' && !result.revealedAt) await reveal(command.session); return result; }
  async function startOne({session, url, mode, restored = false, resumed = false, held = false}) {
    const id = String(session || ''), target = String(url || '');
    if (!id || !target || !MODES.has(mode) || typeof parseMark !== 'function' || parseMark(target) !== id) return {ok: false, error: 'invalid background session'};
    const rows = await all(), old = rows[id];
    const refusal = startRefusal(old, {held, resumed});
    if (refusal) return {ok: false, reason: refusal};
    const recovery = {...(resumed === true ? {resumed: true} : {}), ...(restored === true ? {reopened: true} : {})};   // reopened: the page puts back the person's own boxes (page/fill-checks.js)
    const live = old && Number.isInteger(old.tab) ? await chrome.tabs.get(old.tab).catch(() => null) : null;
    // A form the app reopened after a restart (desktop/lib/kept-forms.js): its tab died with the old browser, and this profile still holds its row. Only then is the row
    // dropped and the form opened afresh; any other session whose tab is gone still goes back to the person.
    if (old && !live && restored === true) delete rows[id];
    else if (old) {
      // Why (21 Dec 2026, coordinator 27: two CI reds, #5027 and main 51a89162): for a moment while a new tab takes its first address Chrome gives it none at all, neither `url` nor `pendingUrl`, and it is not bound yet. A second
      // poll then called the tab it had just opened gone and handed a healthy job to the person. No address says nothing about whose tab it is: the row's own tab stays, and the next poll reads its address.
      const unnamed = live && !live.url && !live.pendingUrl;
      if (!live || (!unnamed && !(await owns(live, id)))) return {ok: false, error: 'The owned application tab is no longer open.'};
      if (recovery.resumed && old.resumed !== true) { rows[id] = {...old, ...recovery}; await save(rows); }
      // A runtime challenge must remain visible across worker/app restarts; preflight challenges stay queued for manual review.
      return {ok: true, reused: true, manualRequired: old.manualRequired === true, reason: old.manualReason || '', revealedAt: old.revealedAt || 0, window: old.window, tab: old.tab};
    }
    const tabs = await chrome.tabs.query({});
    let tab = tabs.find(each => parseMark(each.url) === id) || null;
    let win = tab ? await chrome.windows.get(tab.windowId).catch(() => null) : null;
    if (!tab) {
      rows[id] = {session: id, mode, url: target, ...recovery, manualRequired: false, state: 'starting', startedAt: Date.now()};
      await save(rows);
      // Why (2026-10-28, measured): a minimized headless tab repainted 2 of 5 page changes, a normal unfocused one all 5; the live view needs every frame.
      win = await chrome.windows.create({url: target, focused: false}).catch(() => null);
      tab = win?.tabs?.[0] || null;
    }
    if (!win || !tab) return {ok: false, error: 'hidden browser window could not be opened'};
    rows[id] = {session: id, mode, window: win.id, tab: tab.id, url: target, ...recovery, manualRequired: false, startedAt: Date.now()};
    await save(rows);
    return {ok: true, reused: !!tabs.find(each => parseMark(each.url) === id), window: win.id, tab: tab.id};
  }

  async function requireManual(session, reason = 'needs_user', since = 0) { return serial(() => manualOne(session, reason, since)); }
  // `since`: when this hand-over began. One the person's pass of a check overtook speaks of the page before it, and holds nothing (-> false).
  async function manualOne(session, reason, since = 0) {
    const id = String(session || ''), rows = await all(), row = rows[id];
    if (!row || (since && row.resumedAt >= since)) return false;
    if (row.manualRequired) return true;
    rows[id] = {...row, manualRequired: true, manualReason: String(reason).slice(0, 80), manualAt: Date.now(), checkDone: false, told: false};
    await save(rows);
    return true;
  }

  async function focusField(tabId, session, label, place) {
    if (!chrome.scripting?.executeScript) return false;
    const look = (target, way, focus) => chrome.scripting.executeScript({target: {tabId, ...target}, func: placedField, args: [label, place || {}, way, focus]}).catch(() => []);
    for (const way of WAYS(label, place)) {
      const matches = (await look({allFrames: true}, way, false)).filter(frame => frame.result > 0);
      const documentId = matches.length === 1 && matches[0].result === 1 ? matches[0].documentId : '';
      if (!documentId) continue;
      if (!(await owns(await chrome.tabs.get(tabId).catch(() => null), session))) return false;
      return (await look({documentIds: [documentId]}, way, true))[0]?.result === 1;
    }
    return false;
  }

  /** The one document of this session's owned tab with exactly one field named `label` (namedFieldWhole), for an answer the person gave in the app: {tabId, documentId, frameId, label: the field's whole label}, or null when the
   * tab is not this session's, is gone, or the label names no field or more than one (never a guess between two). frameId: 0 for the tab's top page. */
  async function fieldIn(session, label) {
    const row = (await all())[String(session || '')];
    const tab = row && label && chrome.scripting?.executeScript ? await chrome.tabs.get(row.tab).catch(() => null) : null;
    if (!tab || typeof parseMark !== 'function' || !(await owns(tab, session))) return null;
    const frames = await chrome.scripting.executeScript({target: {tabId: tab.id, allFrames: true}, func: namedFieldWhole, args: [label]}).catch(() => []);
    const matches = (frames || []).filter(frame => frame?.result?.count > 0);
    const one = matches.length === 1 && matches[0].result.count === 1 ? matches[0] : null;
    return one ? {tabId: tab.id, documentId: one.documentId, frameId: one.frameId ?? 0, label: one.result.label || label} : null;
  }

  /** The one document of this session's owned tab that holds the agreement `ask` {key, label, text} with exactly that text, or the several-choice question {key, label, picks} (page/tick-ask.js) -> {tabId, documentId}, or null. */
  async function agreementIn(session, ask) {
    const row = (await all())[String(session || '')];
    const tab = row && chrome.scripting?.executeScript ? await chrome.tabs.get(row.tab).catch(() => null) : null;
    if (!tab || typeof parseMark !== 'function' || !(await owns(tab, session))) return null;
    const frames = await chrome.scripting.executeScript({target: {tabId: tab.id, allFrames: true}, func: wanted => globalThis.__jobadabraHasAsk?.(wanted) === true, args: [ask]}).catch(() => []);
    const matches = (frames || []).filter(frame => frame?.result === true);
    return matches.length === 1 ? {tabId: tab.id, documentId: matches[0].documentId} : null;
  }

  /**
   * After the person answered a held Background form's question in the app (Continue filling), lift that hand-over so the page is judged again and the run goes on.
   * Why (owner, 18 Dec 2026, via coordinator 27: Continue filling on a held page "must fill only the newly answered fields into that same page and then go on"): the one exception to the
   * sticky hand-over (patch). Never a bot check, never after a Submit press (attempt), never a read session: those stay the person's. -> true when lifted.
   */
  async function resumeAfterAnswer(session) {
    return serial(async () => {
      const id = String(session || ''), rows = await all(), row = rows[id];
      if (!answerable(row)) return false;
      rows[id] = {...row, manualRequired: false, manualReason: '', resumedAt: Date.now()};
      await save(rows);
      return true;
    });
  }

  /** The site refused the press and named what is missing (A169): a question hand-over again. The app keeps the used attempt, so nothing presses by itself. */
  async function refusedByPage(session) {
    return serial(async () => {
      const id = String(session || ''), rows = await all();
      if (!rows[id]) return false;
      rows[id] = {...rows[id], attempt: '', manualRequired: true, manualReason: 'incomplete_or_uncertain'};   // words-ok: our own hand-off reason id
      await save(rows);
      return true;
    });
  }

  /** After the person did the check or the sign-in on the held page (check-passed.js): that hand-over is lifted, as resumeAfterAnswer lifts a question's. `solved`: the page showed its check as done, so its first look does not hand the same form over for it. -> true when lifted. */
  async function resumeAfterCheck(session, solved = false) {
    return serial(async () => {
      const id = String(session || ''), rows = await all(), row = rows[id];
      if (!atWall(row)) return false;
      rows[id] = {...row, manualRequired: false, manualReason: '', resumedAt: Date.now(), checkDone: solved === true};
      await save(rows);
      return true;
    });
  }

  /** Reveal the verified owned tab. A named field also returns whether it was located and shown. */
  async function reveal(session, label = '', what = '', place = null) {
    const row = (await all())[String(session || '')];
    const tab = row ? await chrome.tabs.get(row.tab).catch(() => null) : null;
    const missing = label ? {ok: false, found: null} : false;
    if (!tab || typeof parseMark !== 'function' || !(await owns(tab, session))) return missing;
    const shown = await chrome.windows.update(tab.windowId, {state: 'normal', focused: true}).catch(() => null);
    if (shown) await patch(session, {revealedAt: Date.now()});
    if (what === 'check') await chrome.scripting?.executeScript({target: {tabId: tab.id}, func: showCheck}).catch(() => []);
    return label ? {ok: true, found: await focusField(tab.id, session, label, place)} : !!shown;
  }

  /** Bind a redirected tab to its CDP target. Null means ownership could not be checked. */
  async function targetsFor(sessions) {
    if (!chrome.debugger?.getTargets) return null;
    const rows = await all(), targets = await chrome.debugger.getTargets();
    const owned = [];
    for (const id of sessions) {
      const tabId = rows[id]?.tab;
      if (!Number.isInteger(tabId)) continue;
      const target = targets.find(entry => entry.type === 'page' && entry.tabId === tabId);
      if (!target) continue;
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (await owns(tab, id)) owned.push([id, target.id]);
    }
    return owned;
  }

  async function mayContinue(session) {
    const row = (await all())[String(session || '')];
    return !!row && row.manualRequired !== true && !row.reviewReady && !row.attempt;
  }

  async function inspect(session) { return (await all())[String(session || '')] || null; }

  async function observe(session, role, botCheck) {
    const row = await inspect(session);
    if (!row) return '';
    if (botCheck && !(row.checkDone && role === 'form')) return row.formSeen || row.attempt ? 'captcha_runtime' : 'captcha_preflight';
    if (role === 'account') return 'sign_in_required';
    if (role === 'form') await patch(session, {formSeen: true});
    return '';
  }

  async function patch(session, change) { return serial(async () => { const rows = await all(), id = String(session || ''); if (!rows[id]) return false; rows[id] = {...rows[id], ...change, manualRequired: rows[id].manualRequired === true}; await save(rows); return true; }); }
  async function closeSession(session) {
    const row = await inspect(session); if (!row) return false;
    await requireManual(session, 'cancelled');
    const tab = await chrome.tabs.get(row.tab).catch(() => null);
    if (!(await owns(tab, session))) return false;
    await chrome.tabs.remove(row.tab); return true;
  }
  /** Whether this session's hand-over is one the person's answer may lift (answerable), read without changing it: answerHeld asks before it lets the page take an answer. */
  const mayAnswer = async session => answerable((await all())[String(session || '')]);

  return {start, requireManual, reveal, fieldIn, agreementIn, mayAnswer, resumeAfterAnswer, refusedByPage, resumeAfterCheck, targetsFor, mayContinue, inspect, observe, patch, closeSession, all};
}

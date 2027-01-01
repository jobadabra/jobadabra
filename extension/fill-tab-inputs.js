// Prepares one tab's page and answers for the fill, keeping each run's state in its supplied context.
// Invariants: see extension/fill-flow.js.
import {recorded, withQuote} from './answer-chain.js';
import {displayText} from './display-cache.js';
import {apiFor, cachedAI, clearReadLists, NO_APP, NOT_CONNECTED} from './flow.js';
import {jobQuery} from './tab-identity.js';
import {kitForForm, kitStance} from './tab-pages.js';
import {takeEarly} from './early-answers.js';
import {withoutKitDrafts} from './drafts-later.js';
import {decide} from './log.js';
import {mayReadLists} from './left-open.js';
import {expandSections} from './sections.js';
import {PAGE_FILES} from './page-files.js';
import {HELD, clearBeforeFill, layerOnTop} from './dialog-after-fill.js';
import {closePopupOrLayer} from './consent.js';   // a cycle again (consent.js uses api and settings from here at run time)
import {pageStarted, isStopped} from './stop-state.js';
import {verdictFields} from './eligibility-verdict.js';
import {mayAcceptConsents} from './fill-settings.js';

// -> a held result, or undefined after opening sections and injecting the page files.
export async function prepareFillPage({tab, config}) {
  // Nothing is typed under a dialog: what covers the form's controls is closed first (the AI's non-agreeing button, kept), or the fill is held and the person told (dialog-after-fill.js).
  const gate = await clearBeforeFill(tab.id, {close: closePopupOrLayer, look: layerOnTop});
  if (gate.closed.length) decide('fill', 'closed a dialog before the fill', {label: gate.closed[0].slice(0, 40), tab: tab.id});
  if (gate.held) return {held: true, layer: gate.layer, note: HELD, usd: 0};
  await expandSections(tab);   // collapsed sections open first, so their fields are read (a no-op when consider already did: sections.js marks what it opened)
  // No Submit guard for the extension: it never submits, and the user presses Submit themselves.
  await chrome.scripting.executeScript({target: {tabId: tab.id}, world: 'MAIN', args:[displayText('tooltip.written'),displayText('menu.suggested')], func: (writtenByAI,suggested) => { window.__jobadabraNoGuard = true; window.__jobadabraDisplayWords = {writtenByAI,suggested}; }});
  await chrome.scripting.executeScript({target: {tabId: tab.id}, world: 'MAIN', files: PAGE_FILES});
  await chrome.scripting.executeScript({target: {tabId: tab.id, allFrames: true}, files: ['guard-bridge.js']}).catch(() => {});   // the gate's isolated-world half (guard-bridge.js); without it the fill never waits
  await loadRecipes(tab, config);
  await loadAliases(tab, config);
  await pickUpload(tab, config);
}

// Loads the optional control recipes before reading the form.
async function loadRecipes(tab, config) {
  // Recipes for the kinds of control on this form, asked of the app by fingerprint (it asks the site, and remembers). A recipe
  // only configures a generic operator; no recipe, or no answer, and the operators work with their own defaults.
  try {
    const prints = await chrome.scripting.executeScript({target: {tabId: tab.id}, world: 'MAIN', func: () => window.__jobadabraControls?.fingerprints?.() || []})
      .then(rows => rows?.[0]?.result || []);
    if (prints.length) {
      const found = await apiFor(tab.id, config, '/extension/recipes', {method: 'POST', body: JSON.stringify({fingerprints: prints})});
      await chrome.scripting.executeScript({target: {tabId: tab.id}, world: 'MAIN', args: [found?.recipes || {}], func: recipes => { window.__jobadabraRecipes = recipes; }});
    }
  } catch { /* recipes are a bonus: the operators work without them */ }
}

// Loads the optional label meanings before reading the form.
async function loadAliases(tab, config) {
  // Label meanings from the service (extension/alias-schema.js), asked of the app which asks the site and remembers: the filler uses them
  // only for a question no built-in pattern placed. No answer, and the built-in patterns work as before.
  try {
    const packs = await apiFor(tab.id, config, '/extension/aliases', {method: 'POST', body: '{}'});
    await chrome.scripting.executeScript({target: {tabId: tab.id}, world: 'MAIN', args: [Array.isArray(packs?.aliases) ? packs.aliases.slice(0, 2000) : []], func: aliases => { window.__jobadabraAliases = aliases; }});
  } catch { /* aliases are a bonus */ }
}

// Loads the optional CV upload choice before reading the form.
async function pickUpload(tab, config) {
  // Two or more upload slots that could take the CV (the page's own "import my details from my CV" feature has a file input of its own): the app's AI names the one that takes the
  // CV as a document, from their titles, kept (upload-pick.js). No answer: the operator behaves as before. page/upload.js reads window.__jobadabraUploadChoice.
  try {
    const titles = await chrome.scripting.executeScript({target: {tabId: tab.id}, world: 'MAIN', func: () => window.__jobadabraUpload?.cvCandidates?.() || []}).then(rows => rows?.[0]?.result || []);
    const picked = titles.length > 1 ? (await apiFor(tab.id, config, '/extension/pick-upload', {method: 'POST', body: JSON.stringify({titles})}))?.title : '';
    await chrome.scripting.executeScript({target: {tabId: tab.id}, world: 'MAIN', args: [picked || ''], func: title => { window.__jobadabraUploadChoice = title ? {resume: title} : null; }});
  } catch { /* the choice is a bonus: the operator works without it */ }
}

// -> the supplied or freshly fetched contact details and CV, with the original connection errors.
export async function resolveFillContact({tab, config, job, early, debug, usesApp}) {
  // Contact details and CV come from the Jobadabra app each time (it's the one place they live).
  return early || await apiFor(tab.id, config, `/extension/me?${await jobQuery(tab, job)}`).catch(error => {
    // No app or no connection: stop, rather than fill a form without your name and CV.
    if (usesApp(config) && (!error.status || error.status === 401)) throw new Error(error.status ? NOT_CONNECTED : NO_APP);
    debug.errors.push(`details from the app: ${error.message}`);
    return null;
  });
}

// A fill only: menus that list their choices only while open are opened once and read, so the AI is asked with them (page/menu-lists.js). Nothing is picked, and no list stays open: it would cover the questions under it (left-open.js).
async function readClosedMenus({tab, step, inPage}) {
  if (!await mayReadLists(chrome.storage.local, tab.url)) return;
  const menus = await inPage(tab.id, () => window.__jobadabraReadMenus?.()).catch(() => null);
  if (!menus?.opened && !menus?.stopped) return;
  step('read the choices of closed menus');
  decide('fill', 'opened menus to read their choices', menus).catch(() => {});
  if (menus.stopped) await clearReadLists(tab).catch(() => {});
}

// -> an eligibility stop, or updates the run's answers and pending AI without awaiting that answer.
export async function resolveFillAnswers(run) {
  const {tab, config, useAI, hasKit, withKit, reuse, me, debug, step, readForm, openQuestions, askAnswers} = run;
  let {answers, ai, later, pendingAI, force, kitSkips, kitAnswers, offers = []} = run;
  // The best of both, like an Apply with Claude session: the kit's answers first (drafted when the kit was made),
  // then Claude only for the questions they don't cover, so nothing is left empty that could be answered. A form
  // the kit covers fully costs nothing (no call when nothing is open).
  if (useAI) {
    await readClosedMenus(run);
    const form = await readForm(tab);
    step('read the form');
    debug.form = (form || []).map(({field, label, type, required, filled, legal, options}) =>
      ({field, label, type, required, filled, legal, options: (options || []).slice(0, 300)}));
    ({kitAnswers, offers, answers} = kitForForm(run, form));   // never a declaration about the person
    ({answers, kitDrafts: run.kitDrafts} = withoutKitDrafts(answers, form));   // the kit's own texts wait for their check (drafts-later.js)
    const {fromKit, contact, open} = await openQuestions(tab, form, kitAnswers, me, config);
    // With a kit, applying was the user's decision (they prepared it): no eligibility stop, and no waiting: everything
    // known fills at once, and Claude answers what's left afterwards (below), while you already see the form filled.
    kitSkips = kitStance({kitAnswers, hasKit, matched: fromKit.size}).skipEligibility;
    if (kitSkips) force = true;
    const cached = reuse && !withKit ? await cachedAI(tab, open, config.testMode) : null;
    if (withKit) {
      later = open;
    } else if (cached) {
      ai = cached;
      if (!ai.eligible && !force && config.checkEligibility !== false) return {ineligible: true, note: ai.eligibility_note || '', usd: 0, ...verdictFields({ai})};
      const byAI = new Set(ai.answers.map(a => a.field));
      answers = [...ai.answers.map(a => withQuote(a, ai.kept_fields)), ...answers.filter(a => !byAI.has(a.field))];
    } else if (open.length) {
      run.contactFields = contact;
      debug.sentToClaude = open.map(f => f.field);
      // The fields your details and CV answer are filled at once; Claude's answers fill a second pass when they come, as after a kit (owner, 11 Oct 2026:
      // "fill them at once and let the AI fill the rest"; a "not eligible" answer then keeps what is filled and says so).
      const askedEarly = takeEarly(tab.id, tab.url, open);   // asked beside the page-kind ask (askEarly), when it was for these same questions
      debug.earlyAnswers = !!askedEarly;
      pendingAI = askedEarly ? askedEarly.then(found => found || askAnswers(tab, config, open)) : askAnswers(tab, config, open);
      pendingAI.catch(() => {});
      later = open;
    }
  }
  Object.assign(run, {answers, ai, later, pendingAI, force, kitSkips, kitAnswers, offers});
}

// -> the menu-wording adapter shared by both fill passes.
export function rememberedFillChoices({tab, debug, me}) {
  // A menu answer this site showed under another wording is given as the menu's own choice (desktop/lib/menu-choices.js: "+41" -> "Suisse").
  // Every pass's answers: the first ones here, Claude's later ones below.
  const host = new URL(tab.url).hostname;
  const labelKey = text => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  // -> the same list with this site's remembered menu wording applied.
  const useRemembered = list => {
    for (const answer of list) {
      const field = (debug.form || []).find(f => f.field === answer.field);
      const known = field && (me?.menuChoices || []).find(c => (host === c.host || host.endsWith(`.${c.host}`)) && labelKey(c.label) === labelKey(field.label) && labelKey(c.value) === labelKey(answer.value));
      if (known) Object.assign(answer, {value: known.choice, note: 'the choice this site\'s menu uses for it'});
    }
    return list;
  };
  return useRemembered;
}

// Records the form even when AI is off, before choosing remembered answers.
export async function recordFillForm({tab, debug, inPage}) {
  if (!debug.form) {  // filled from the kit: still record the form as read, for the run log
    const seen = await inPage(tab.id, () => window.__jobadabraDescribeForm()).catch(() => []);
    debug.form = (seen || []).map(({field, label, type, required, filled, legal, options}) =>
      ({field, label, type, required, filled, legal, options: (options || []).slice(0, 300)}));
  }
}

// What the person did by hand on this form, for the page to put back: the files they chose, and on a form the app reopened (`config.reopened`) the boxes they ticked or cleared.
// Their answers (desktop/lib/kept-theirs.js): all that was kept on a reopened form, only what they did by hand on the one still open.
// Always sent, an empty list too: it makes the page forget the last fill's list (page/fill-theirs.js), so the next job a site opens on the same page never gets this one's answers.
const keptOf = (config, kept) => (config.reopened === true ? kept?.values || [] : config.fillSession && kept?.session === config.fillSession ? kept.values.filter(each => each.mine || each.cleared) : []);
const theirsOf = (config, me) => ({keptAnswers: keptOf(config, me?.keptAnswers), ...(me?.ownFiles?.length ? {ownFiles: me.ownFiles} : {}), ...(config.reopened === true && me?.keptBoxes?.length ? {keptBoxes: me.keptBoxes} : {})});

// -> the first page summary, or a stop result before any menus or verification.
export async function fillKnownFields({tab, config, answers, ai, later = [], me, coverLetter, useRemembered, debug, inPage, withLetterFile}) {
  // The app cannot give this job's own CV or letter (desktop/lib/tailored-files.js): nothing is typed or uploaded, no older file of this browser's either.
  if (me?.filesStopped) { debug.errors.push(me.filesStopped); return {error: me.filesStopped, filled: 0, trace: [], todo: [me.filesStopped], usd: 0}; }
  useRemembered(answers);
  debug.answers = answers.map(recorded);
  debug.details = {coverLetterState: me?.coverLetterStatus?.state || 'unknown', coverLetterSource: me?.coverLetterStatus?.source || '', coverLetterFile: !!me?.coverLetterFile, fields: Object.keys(me?.contact || {}), source: me?.contactSource || null, cv: me?.resume?.name || null, tailoredCv: !!me?.resume?.tailored};
  if (me?.contactError) debug.errors.push(`your details: ${me.contactError}`);
  const letter = coverLetter || ai?.cover_letter || me?.coverLetterText || '';
  const summary = await pageStarted(tab.id).then(() => inPage(tab.id, (list, profile, resume, letter, consents, asked) => window.__jobadabraExtensionFill(list, profile, resume, letter, consents, asked),   // pageStarted: a start just now cleared the page's own Stop first (stop.js startTab)
    [answers, me?.contact || config.profile || {}, withLetterFile(me?.resume || config.resume || null, me?.coverLetterFile, me?.coverLetterStatus, theirsOf(config, me)), letter, mayAcceptConsents(config, me), later.map(field => field.field)]));
  // The page fill threw or returned nothing (a control it did not expect, or the page went away): said as it is, never read as a result (page/fill.js reports the error and where).
  if (!summary || summary.error) {
    const why = summary?.error || 'the fill failed on this page: the page returned nothing';
    if (!summary?.stopped && !isStopped()) decide('fill', 'the page fill failed', {error: String(why).slice(0, 200), at: String(summary?.pageError || '').slice(0, 300)}).catch(() => {});
    return {error: why, pageError: summary?.pageError || '', filled: 0, trace: [], todo: [], usd: 0};
  }
  if (summary.letter) decide('fill', 'cover letter', {...summary.letter, state: me?.coverLetterStatus?.state || 'unknown'}).catch(() => {});
  if (summary?.held) return {held: true, layer: await layerOnTop(tab.id), note: HELD, usd: 0};   // a layer opened mid-fill and nothing closed it: nothing more is typed (page/guard-gate.js)
  return {summary};
}

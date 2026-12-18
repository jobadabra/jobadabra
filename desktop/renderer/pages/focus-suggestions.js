// Focus → Suggestions and the Jobs bar: the calls to action that can wait, drawn as Up next's rows. The engine's entries (src/suggestions.py:
// today's insight, a rejection lesson, Your week, Analyze now, Tune) come first, then the Focus items that moved here, with their own buttons.
// Each entry's buttons run in one press (RUN); ⋯ holds Not now (14 days) and Not true, kept in the active store (lib/suggestion-answers.js).
// Spec: docs/superpowers/specs/2026-10-28-insights-with-actions-design.md (PR 1a). Guarded by test/unit/renderer/suggestions.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {copyField} from '../../i18n/display-copy.js';
import {el, moreButton, pill} from '../components.js';
import {icon} from '../icons.js';
import {SHOWN, barView, bySeverity, countWords, entryParts, focusRows, homeEntries, jobsEntries} from '../suggestions.js';
import {barEntries, groupDots, groupOf, groupTitle, noticeEntries, pausedEntries, summaryWords, toggleWords} from '../jobs-notices.js';
import {rescoreEntries} from '../rescore-entry.js';
import {knownOutdated, rescoring} from './rescore-run.js';
import {askRescore} from './score-first.js';
import {drawerRows, questionEntries, withQuestions} from '../question-entries.js';
import {skillEntries} from '../skill-entries.js';
import {jobsState} from './jobs-state.js';
import {NO_PLACE} from '../targets.js';
import {keepBlock, keptBlock} from '../late-blocks.js';
import {$, show} from './core.js';
import {shared} from './shared.js';
import {chosen, ownKeys} from '../ai-engine-view.js';
import {focusItems, loadFocus, openLink, prepAction} from './focus.js';
import {openJobPanel} from './job-panel.js';
import {loadJobs, showJobsIn, startSearch} from './jobs.js';
import {loadQuestions, questionsNow} from './jobs-questions.js';
import {openView} from './nav.js';
import {loadReports} from './reports.js';
import {funnelEntries} from './funnel-cards.js';
import {runCommand, startTailor} from './actions.js';
import {openActivity} from './activity.js';
import {openExtensionUpdate} from './extension-update.js';
import {openTune} from './tune.js';
import {toastMessage} from './startup.js';
import {pressDesktopAi, setDesktopAiSeams} from './desktop-ai.js';
import {wand} from '../magic.js';
import {bindHostedOffer, hostedEntries, turnedOnText} from '../hosted-suggestion.js';
import {turnOnAsked} from '../cloud-consent-ask.js';
import {emailField} from '../hosted-step-parts.js';
import {openAsk} from '../suggestion-ask.js';
import {notifyEntries, saveChoice} from '../notify-suggestion.js';
import {recruiterWaiting} from '../notify-detect.js';
import {setNotifyActions, setNotifyState} from './notify-commands.js';
import {linkedinEntries} from '../linkedin-words.js';
import {gmailEntries} from '../gmail-offer-words.js';
import {connectGmail, refreshGmail, view as gmailView} from './gmail-offer.js';
import {openLinkedinConsent, refreshLinkedin, view as linkedinView} from './linkedin-consent.js';

let pool = [];              // the engine's entries as last read (Focus's `suggestions`)
const ALL = 'jp.focus.suggestions.all';   // Show all stays as you left it (this Mac), like Actions' More
let showAll = (() => { try { return localStorage.getItem(ALL) === '1'; } catch { return false; } })();
const held = new Set();     // keys answered here: gone at once, before Focus is read again
let hiddenKeys = new Set(); // Strategy's rows answered anywhere (Focus's `suggestions_hidden`)

// A task that did not start says why where you pressed (a refusal, no AI credit), as Find jobs does.
const started = (what, result) => { if (result?.started) openActivity(true); else if (result?.text) toastMessage(t('pagesDynamicFocusInterviews.m169', {"what": what}), result.text.replace(/^⚠️\s*/, ''), NO_PLACE.itself, 'warn'); };

// One handler per actions[].do (suggestions.js DOES): what the button names, done in one press.
export const RUN = {
  turn_on_hosted: (_action, _event, row) => row.turnOn(),
  add_email: (_action, _event, row) => row.addEmail(),
  resend_confirm: async () => {
    const done = await window.pilot.notifyResend().catch(error => ({ok: false, error: error.message}));
    toastMessage(done?.ok ? t('pagesFocusReports.resent') : t('pagesFocusReports.notSent'), done?.ok ? t('pagesFocusReports.checkInbox') : done?.error || t('pagesCommon.minute'), NO_PLACE.itself, done?.ok ? 'good' : 'warn');
  },
  confirm_email: () => window.dispatchEvent(new Event('confirm-email-open')),   // the pop-up that waits for it (pages/confirm-email.js)
  open_notifications: () => import('./settings.js').then(({openSetting}) => openSetting('notify')),
  connect_gmail: () => connectGmail(),   // Settings' own button: one sign-in flow
  turn_on_linkedin: () => openLinkedinConsent({mode: 'turn-on'}),   // the same consent as Settings, the Find jobs ask and ⌘K
  // Its page when the store has one (as Focus's Insight card did), else the same thing here: Reports, or the job's Review tab.
  open_insight: (action, event) => (action.link ? openLink(action.link, event) : (openView('reports'), loadReports('insights'))),
  read_week: (action, event) => (action.link ? openLink(action.link, event) : (openView('reports'), loadReports('weekly'))),
  open_rejection: (action, event) => (action.link ? openLink(action.link, event)
    : (openView('jobs'), openJobPanel({url: action.url, title: action.title, company: action.company}, 'review'))),
  analyze: async () => started(t('pagesFieldsStatus.analyzeSearch'), await runCommand('weekly', null, {quiet: true})),
  tune: () => openTune(),
  find_jobs: () => { openView('jobs'); return startSearch(); },
  tailor: async () => started(t('pagesFieldsStatus.tailorCvs'), await startTailor({quiet: true})),
  // The next interview's prep kit, as its Up next row builds or opens it (pages/focus.js prepAction).
  prep: (_action, event) => {
    const next = focusItems().find(item => item.kind === 'prepare' && item.page_id);
    const kit = next && prepAction(next.company);
    if (kit) kit.run(event); else openView('interviews');
  },
  // Strategy's search rows (src/suggestions_search.py): their top option in one press, as Strategy's own button does it; See all opens the row
  // there with every option. Loaded when pressed: Strategy's page imports this one.
  change_search: (action, event) => {
    const button = event.currentTarget;
    return import('./strategy-suggestions.js').then(page => page.changeSearch(action, button, 'focus'));
  },
  // A site only you can open: read in your Chrome, the same press as Strategy's Open (changeSearch's visit).
  read_site: (action, event) => RUN.change_search(action, event),
  see_all: action => import('./strategy-suggestions.js').then(page => page.reviewSuggestion(action.row)),
  // The pay row (src/suggestions_pay.py): the jobs it names, listed in Jobs; the minimum salary opened for editing on Strategy.
  show_jobs: action => { openView('jobs'); showJobsIn(copyField(action, 'label').replace(/^Show /, ''), action.urls, 'focus'); },
  edit_minimum: () => import('./strategy-state.js').then(async ({showTab}) => { openView('strategy'); showTab('strategy-yours'); (await import('./strategy-cards.js')).openCard('goals'); }),
  // The Jobs drawers' rows (renderer/question-entries.js, PR 1c): each opens what its card opened.
  use_bank_skills: async action => { const result = await window.pilot.experienceAddSkills(action.skills); if (result?.ok) await loadBank(); else toastMessage(t('pagesFocusReports.addSkillsFailed'), result?.error || t('pagesCommon.tryAgain'), NO_PLACE.itself, 'warn'); },
  open_letter: () => import('./settings.js').then(({openSetting}) => openSetting('letter')),   // the cover letter is a setting, as the card's button did
  open_details: () => import('./question-review.js').then(review => review.openQuestionReview({queue: 'details'})),
  open_learned: () => import('./question-review.js').then(review => review.openQuestionReview({queue: 'learned'})),
  retry_questions: () => loadQuestions({force: true}).catch(() => {}),
  rescore: () => askRescore({search: startSearch, reload: loadJobs, toast: toastMessage}),   // the Score first dialog (owner, 9 Dec 2026); the start is only its own button
  copy_desktop_ai: () => pressDesktopAi(),   // the Claude or ChatGPT desktop app answers the questions (pages/desktop-ai.js)
  // The Jobs page's own notices (renderer/jobs-notices.js): what their banner's and callout's buttons did.
  show_stuck: () => document.dispatchEvent(new Event('jobs-show-stuck')),   // pages/jobs.js filters the list to them
  check_now: () => $('refresh').click(),   // Find jobs: the check scores what is not scored yet
  switch_ai: () => import('./settings.js').then(({openSetting}) => openSetting('ai')),
  update_extension: () => openExtensionUpdate(),   // the browser's extensions page and the step to take there (pages/extension-update.js)
  open_funnel: () => { openView('reports'); loadReports('funnel'); },   // the funnel advice item: Reports → Funnel, where the funnels live
  open_suggestions: () => { showAll = true; redraw(); openView('focus'); $('focus-suggestions')?.scrollIntoView({block: 'start'}); },   // where they live, opened to all: Always on or Analyze may be past the first 3
};

setDesktopAiSeams({answerEntry: (...given) => answerEntry(...given), answered: key => answered(key), focusIsRead: () => focusIsRead(), toast: (title, text, tone) => toastMessage(title, text, NO_PLACE.itself, tone)});
setNotifyActions({open: () => RUN.open_notifications(), confirm: () => RUN.confirm_email(), resend: () => RUN.resend_confirm(), code: async () => { await RUN.open_notifications(); window.dispatchEvent(new Event('notify-code-again')); }});   // ⌘K's commands run the cards' own buttons (pages/notify-commands.js)

/** Keeps a person's Not now / Not true for one entry; it leaves every place at once, and comes back if the store refuses it. */
export async function answerEntry(entry, state) {
  held.add(entry.key);
  redraw();
  const done = await window.pilot.suggestionAnswer({key: entry.key, title: entry.title, aside: entry.aside}, state).catch(error => ({ok: false, error: error.message}));
  if (!done?.ok) {
    held.delete(entry.key);
    redraw();
    toastMessage(t('pagesCommon.notSaved'), done?.error || t('pagesFocusReports.answerNotSaved'), NO_PLACE.itself, 'bad');
    return;
  }
  loadFocus();
}

const AI = new Set(['analyze', 'find_jobs', 'tailor', 'prep', 'read_site', 'check_now']);   // buttons that start AI work carry the wand (test/unit/renderer/wand-cursor.test.js)
const button = (label, className, run) => {
  const node = el('button', className, label);
  node.type = 'button';
  node.addEventListener('click', run);
  return node;
};
// The notification card's Send button opens the popup (renderer/suggestion-ask.js): it saves the address there (its confirm mail goes out), then the card asks again (`notify-changed`).
const askNotifyEmail = (entry, go) => () => openAsk({title: copyField(entry, 'title'), text: copyField(entry, 'detail'), go, draft: notifyDraft,
  field: () => emailField('suggestion-ask-email', t('pagesFieldsStatus.notifyWhere'), FIELD_HINT), words: {busy: t('pagesFieldsStatus.sendingLink'), failed: t('pagesPlans.saveFailed')},
  turnOn: given => window.pilot.notifySave(saveChoice(notifyContext.state, given.email)), onSuccess: sentTo => {
    toastMessage(t('pagesFocusReports.inboxCheck'), t('pagesDynamicFocusInterviews.m170', {"sentTo": sentTo}), NO_PLACE.itself, 'good');
    window.dispatchEvent(new Event('notify-changed'));
  }});
// Always on: a known address turns it on in the row's one press (no field); without one, the row's button opens the popup that asks for it.
async function hostedTurnedOn(sentTo) {
  hostedRead++;
  hostedContext.hosted.on = true;
  toastMessage(t('pagesFocusReports.alwaysOn'), await turnedOnText(sentTo), NO_PLACE.itself, 'good');
  redraw();
  window.dispatchEvent(new Event('always-on-turned-on'));   // the one question about what it opened (pages/always-on-confirm.js)
  loadNotifyOffer();   // the address is new and unconfirmed: the notification card asks again
}
function hostedOffer(entry, node, body) {
  if (entry.email) return bindHostedOffer({body, button: node, email: entry.email, emailField: () => null, draft: hostedDraft, turnOn: turnOnAsked, onSuccess: hostedTurnedOn});
  return () => openAsk({title: copyField(entry, 'title'), text: copyField(entry, 'detail'), go: node.textContent, draft: hostedDraft,
    field: () => emailField('suggestion-ask-email'), turnOn: turnOnAsked, onSuccess: hostedTurnedOn});
}

/**
 * One engine entry as an Up next row: icon, headline and badge, where it comes from, its buttons, and ⋯ (Not now, Not true, its evidence).
 * `bar` (the Jobs attention bar; owner, 8 Dec 2026): no badge and no coloured edge, the group heading says it; its first button is filled only when `lead`.
 */
export function entryRow(entry, {bar = false, lead = true} = {}) {
  const parts = entryParts(entry);
  const li = el('li', bar ? 'focus-item' : `focus-item tone-${parts.tone}`);
  li.dataset.suggestion = entry.kind;
  const round = el('span', 'focus-round');
  round.append(icon(parts.icon));
  const top = el('div', 'focus-top');
  top.append(el('span', 'focus-headline', parts.headline));
  if (!bar && parts.badge) top.append(pill(parts.badge, parts.tone, {dot: true}));
  const meta = el('div', 'focus-meta muted small');
  parts.meta.forEach((part, i) => { if (i) meta.append(el('span', 'sep', '·')); meta.append(el('span', '', part)); });
  const body = el('div', 'focus-body');
  body.append(top, meta);
  body.title = parts.evidence;
  const actions = el('div', 'focus-actions');
  const context = {};
  for (const [i, action] of entry.actions.entries()) {
    const node = button(copyField(action, 'label'), i || !lead ? 'secondary' : 'primary', event => RUN[action.do]?.(action, event, context));
    if (action.do === 'turn_on_hosted') { node.id = 'focus-hosted-on'; context.turnOn = hostedOffer(entry, node, body); }
    if (action.do === 'add_email') context.addEmail = askNotifyEmail(entry, node.textContent);
    actions.append(AI.has(action.do) ? wand(node) : node);
  }
  const more = [];
  if (entry.answers.includes('Not now')) more.push({icon: 'clock', label: t('pagesCommon.notNow'), title: t('pagesFocusReports.hide14'), run: () => answerEntry(entry, 'Not now')});
  if (entry.answers.includes('Not true')) more.push({icon: 'close', label: t('pagesCommon.notTrue'), title: t('pagesFocusReports.neverEvidence'), run: () => answerEntry(entry, 'Not true')});
  if (parts.evidence) more.push({icon: 'info', label: t('pagesFocusReports.evidence'), run: () => toastMessage(copyField(entry, 'title'), parts.evidence, NO_PLACE.itself, 'info')});
  if (more.length) actions.append(moreButton(more, t('pagesCommon.more')));
  li.append(round, body, actions);
  return li;
}

const shownPool = () => pool.filter(entry => !held.has(entry.key));
// Focus and the Jobs bar: the drawers' rows first (the blocking one at the top), then the engine's. A Not now leaves them at once (held) and stays gone (Focus's `suggestions_hidden`).
// Insight #6 (PR 2): the bank's skills against the target jobs on this screen; the bank is read once and again after "Use in my CVs".
let bank = null;
const loadBank = () => window.pilot.experienceGet().then(view => { bank = view; redraw(); }).catch(() => {});
const skillsNow = () => (bank ? skillEntries({jobs: jobsState.lastJobsData?.jobs, extraSkills: bank.extraSkills, mainSkills: bank.main?.skills, added: bank.added}) : []);
// Most severe first (suggestions.js SEVERITY): Cover letter, then the old scores, the details, what we learned.
const rowsNow = () => bySeverity(drawerRows([...rescoreEntries({count: knownOutdated().count, running: rescoring()}), ...questionEntries(questionsNow()), ...skillsNow()], {held, hidden: hiddenKeys}));
const FIELD_HINT = t('pagesAuditPunct.a22');   // Why (2 Nov 2026): Localized display keys preserve this rule: not Always on's hint "We send the daily matches here": this card promises no matches
let notifyContext = {state: null};
const notifyDraft = {};
// Read with the Focus load and again after Notifications saved (`notify-changed`): the website says whether the address is confirmed.
async function loadNotifyOffer() {
  try { notifyContext = {state: await window.pilot.notifyState()}; setNotifyState(notifyContext.state); redraw(); } catch { /* no card until the state can be read */ }
}
let hostedContext = {};
const hostedDraft = {};   // ephemeral form state for hosted:first-matches, shared by every redraw of the offer
let hostedRead = 0;
// Read only on a fresh Focus load, never on an internal redraw (typing, a verdict, or the asynchronous question rows).
async function loadHostedOffer() {
  const read = ++hostedRead;
  try {
    const hosted = await window.pilot.hostedState();
    const [jobs, runs] = hosted.available && !hosted.on && !hosted.skipped ? await Promise.all([window.pilot.jobs(), window.pilot.runs()]) : [null, null];
    if (read !== hostedRead) return;
    hostedContext = {hosted, jobs, runs: runs || {}};
    redraw();
  } catch { /* no offer until its state and matches can be read */ }
}
// The funnel's advice (Focus's funnel read, set by focus.js): one Suggestions item since the funnels moved to Reports (owner, 8 Dec 2026).
let funnelNow = null;
/** Focus's latest funnel, for its advice item; the next draw shows it. */
export const setFunnel = funnel => { funnelNow = funnel || null; };
const pausedNow = () => pausedEntries({settings: shared.state?.settings, engine: chosen(shared.state?.settings, !!ownKeys(shared.state).ANTHROPIC_API_KEY)});
const withRows = () => [...funnelEntries(funnelNow).filter(entry => !held.has(entry.key) && !hiddenKeys.has(entry.key)), ...notifyEntries({state: notifyContext.state, held, hidden: hiddenKeys}), ...hostedEntries({...hostedContext, held, hidden: hiddenKeys}), ...linkedinEntries({view: linkedinView, held, hidden: hiddenKeys}), ...gmailEntries({view: gmailView}), ...withQuestions(shownPool(), rowsNow())];
let lastArgs = null;
let questionsAsked = false;
/** The engine's entries for a home screen (Strategy's Tune row), answered ones left out. */
export const homeSuggestions = home => homeEntries(shownPool(), home);
/** Whether a Strategy row's key was answered (Not now, Not true), here or as Focus last read it. */
export const answered = key => held.has(key) || hiddenKeys.has(key);
/** Whether Focus has been read: until then a hidden (Not now) card cannot be told from a new one, so a page outside Focus draws none. */
export const focusIsRead = () => Boolean(lastArgs);

/** Focus's Suggestions section: entries, then the moved items drawn by Focus's own `card`; 3 shown, "Show all N" opens the rest in place. */
export function renderFocusSuggestions({entries, items, card, hidden, refreshHosted = true}) {
  pool = entries || [];
  hiddenKeys = new Set(hidden || []);
  lastArgs = {items, card};
  const waiting = refreshHosted && recruiterWaiting(items);   // a fresh Focus load only; pages/notify-moment.js offers the recruiter pop-up (an event: no import of a page, no cycle)
  if (waiting) window.dispatchEvent(new CustomEvent('focus-reply-waiting', {detail: waiting}));
  if (refreshHosted) { loadHostedOffer(); loadNotifyOffer(); refreshLinkedin().then(redraw).catch(() => {}); refreshGmail().catch(() => {}); }
  if (!bank) loadBank();
  if (!questionsAsked) { questionsAsked = true; loadQuestions().catch(() => {}); }   // Jobs' count: cached on this Mac, read again after 10 minutes (jobs-questions.js)
  const rows = focusRows([...pausedNow(), ...withRows()], items);
  show($('focus-suggestions'), rows.length > 0);
  const shown = showAll ? rows : rows.slice(0, SHOWN);
  $('focus-suggestions-list').replaceChildren(...shown.map(row => (row.entry ? entryRow(row.entry) : card(row.item))));
  $('focus-suggestions-count').textContent = countWords(shown.length, rows.length);
  const all = $('focus-suggestions-all');
  all.textContent = showAll ? t('pagesProfile.showFewer') : t('pagesDynamicFocusInterviews.m172', {"length": rows.length});
  show(all, rows.length > SHOWN);
  renderJobsSuggestions();
  window.dispatchEvent(new Event('suggestions-updated'));   // Strategy's Tune row, and its rows answered here
}
function redraw() { if (lastArgs) renderFocusSuggestions({entries: pool, hidden: [...hiddenKeys], ...lastArgs, refreshHosted: false}); }

// The bar opened in place (this run only): every item, grouped; folded, the most urgent item in full and "+N more".
let barOpen = false;
// Kinds that need no Focus read (counts this window already has), so a Focus that cannot be read must not hide them.
// Why (5 Nov 2026): the old-scores row is the one place that offers the re-score; 8 Dec 2026: the stuck and not-scored notices moved in beside it; 12 Dec 2026: the extension's version notice too; 14 Dec 2026: the paused AI's line, read from the settings.
const LOCAL = new Set(['ai-paused', 'rescore', 'stuck', 'unscored', 'extension']);

// Open: each group's heading, then its items (owner, 8 Dec 2026: "Replace the unlabelled coloured count badges with clear grouping").
// Only the first item's button is filled (owner, 8 Dec 2026); the rest are outlined.
const barRow = (entry, at) => entryRow(entry, {bar: true, lead: at === 0});
const groupedRows = entries => ['blocks', 'improves'].flatMap(group => {
  const rows = entries.filter(entry => groupOf(entry) === group);
  if (!rows.length) return [];
  const head = el('li', 'attention-group', groupTitle(group));
  head.dataset.group = group;
  return [head, ...rows.map(entry => barRow(entry, entries.indexOf(entry)))];
});

/** The one notice area on Jobs: every problem as an item, most urgent first (jobs-notices.js barEntries); folded to one row (summary, dots, the top item's button, Show all),
 * open in place to every item, grouped; the four states are suggestions.js barView's. */
let focusAsked = false, focusUnavailable = false;
export function renderJobsSuggestions() {
  const bar = $('jobs-suggestions');
  if (!bar) return;
  const found = [...pausedNow(), ...noticeEntries(), ...jobsEntries(withRows())];
  const entries = barEntries(!lastArgs && focusUnavailable ? found.filter(entry => LOCAL.has(entry.kind)) : found);
  const view = barView({focusRead: Boolean(lastArgs) || (focusUnavailable && entries.length > 0), unavailable: focusUnavailable, kept: keptBlock('jobs-suggestions'), entries});
  const open = barOpen && view.rest > 0;
  // QA #21: optional suggestions are folded into their own counter; the line names them only when nothing else is there.
  const named = entries.some(entry => entry.kind !== 'suggestions') ? entries.filter(entry => entry.kind !== 'suggestions') : entries;
  const shorts = view.rows ? named.map(entry => entry.short || copyField(entry, 'title')) : view.shorts;
  const dots = view.rows ? groupDots(entries) : view.dots;
  show(bar, view.shown);
  // Owner, 8 Dec 2026: "clicking anywhere on this bar it should expand/collapse" and "make `show less` better": the row stays as the bar's header in both
  // states with the same words; folded, only the dots and "Show all ▾" (owner, 8 Dec 2026: "Keep only \"show all\"": no copy of the top item's button); open, its toggle reads "Show less ▴" where "Show all ▾" was (no second link under the list).
  $('jobs-suggestions-row').classList.toggle('is-open', open);
  show($('jobs-suggestions-list'), open);
  show($('jobs-suggestions-dots'), !open);
  if (view.rows) {
    if (open) $('jobs-suggestions-list').replaceChildren(...groupedRows(entries));
    keepBlock('jobs-suggestions', {shown: entries.length > 0, count: entries.length, top: view.top, shorts, dots});
  }
  $('jobs-suggestions-dots').replaceChildren(...dots.map(groupDot));
  const more = $('jobs-suggestions-more');
  more.textContent = toggleWords(open);
  more.setAttribute('aria-expanded', String(open));
  show(more, view.rest > 0);
  $('jobs-suggestions-row').classList.toggle('is-toggle', view.rest > 0);
  fitSummary(shorts);   // open too: the header keeps the same words, so nothing jumps
  if (open && openAt) { bar.querySelector(`[data-group="${openAt}"], [data-suggestion="${openAt}"]`)?.scrollIntoView({block: 'nearest'}); openAt = ''; }
  // Why (#2382): Focus is read only when its view opens (nav.js), so the bar asks once; if it cannot be read (gated store, failure) the kept bar goes.
  if (!lastArgs && !focusAsked) { focusAsked = true; loadFocus().finally(() => { if (!lastArgs) { focusUnavailable = true; renderJobsSuggestions(); } }); }
}

// One line, never wrapping: as many items' words as fit, then "+N more" (owner, 8 Dec 2026); measured again when the window resizes.
let summaryShorts = [], watching = false;
function fitSummary(shorts) {
  summaryShorts = shorts;
  const line = $('jobs-suggestions-summary');
  if (!watching && globalThis.ResizeObserver) { watching = true; new ResizeObserver(() => { if (!$('jobs-suggestions-row').hidden) fitSummary(summaryShorts); }).observe(line); }
  const items = shorts.map(short => ({short}));
  for (let shown = items.length; shown >= 1; shown -= 1) {
    line.textContent = summaryWords(items, shown);
    if (line.scrollWidth <= line.clientWidth || shown === 1) break;
  }
  line.title = shorts.join(' · ');
}

// A group's counter: its number, the short word of what it counts, the full words as tooltip ("2 block applying"); a click opens the bar at that group.
let openAt = '';
function groupDot({group, tone, count, text, word}) {
  const dot = el('button', 'attention-dot');
  dot.append(el('span', `nav-badge tone-${tone}`, String(count)), ...(word ? [el('span', 'attention-word', word)] : []));   // QA #21: the number says what it counts, not only by its colour
  dot.type = 'button';
  dot.title = text;
  dot.setAttribute('aria-label', text);
  dot.addEventListener('click', () => { barOpen = true; openAt = group; renderJobsSuggestions(); });
  return dot;
}

/** The Jobs bar's first paint (pages/jobs.js init): folded, as last drawn, so the list below does not move when Focus is read (renderer/late-blocks.js). */
export function paintJobsSuggestionsFirst() { renderJobsSuggestions(); }   // kept paint is barView's first state, so one path draws it

/** Binds Show all and the Jobs bar's fold (once, at start-up). */
export function initSuggestions() {
  $('focus-suggestions-all').addEventListener('click', () => {
    showAll = !showAll;
    try { localStorage.setItem(ALL, showAll ? '1' : '0'); } catch { /* folded again next time */ }
    redraw();
  });
  // The whole row toggles (owner, 8 Dec 2026); its own buttons (a count dot, the top item's action) keep their press.
  $('jobs-suggestions-row').addEventListener('click', event => {
    const pressed = event.target.closest('button, a');
    if (pressed && pressed.id !== 'jobs-suggestions-more') return;
    if ($('jobs-suggestions-more').hidden) return;   // nothing more to show
    barOpen = !barOpen;
    renderJobsSuggestions();
  });
  document.addEventListener('ai-paused', () => { redraw(); renderJobsSuggestions(); });   // a run ended with the AI stopped, or answering again (pages/activity-panel.js)
  document.addEventListener('jobs-notices', renderJobsSuggestions);   // a notice's count changed (renderer/jobs-notices.js)
  document.addEventListener('rescore-ask', () => RUN.rescore());   // ⌘K's Re-score N (pages/nav.js): the same dialog as the row's button
  document.addEventListener('rescore-state', () => { if (lastArgs) redraw(); else renderJobsSuggestions(); });   // old scores read, or a re-score started or ended (pages/rescore-run.js)
  window.addEventListener('experience-changed', () => { loadBank(); });
  window.addEventListener('linkedin-changed', () => { if (lastArgs) redraw(); });
  window.addEventListener('gmail-changed', () => { if (lastArgs) redraw(); else renderJobsSuggestions(); });
  window.addEventListener('notify-changed', () => { loadNotifyOffer(); });
  window.addEventListener('hosted-changed', () => { if (lastArgs) loadHostedOffer(); });   // turned on from the dialog (pages/hosted-moment.js): the card goes
  document.addEventListener('questions-read', () => { if (lastArgs) redraw(); else renderJobsSuggestions(); });   // the count arrived, or changed
}

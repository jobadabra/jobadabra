// Session page: what Claude needs from you, and the form page in step.
import {rowPicks} from '../proposal-pick.js'; import {lineBox} from '../question-control.js';
import {shownQuestion} from '../full-question.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {outcomeLabel} from './session-outcomes.js';
import {el} from '../components.js';
import {resumeOffered} from '../claude-help.js';
import {renderSteps} from './session-steps.js';
import {replyOf, splitLabel, unbold} from '../session-message.js';
import {checkingTabs, chromePaused, chromeSilent, chromeWaiting, dockLinkSession, pageLine, silentPill, tabClosed, tabNotFound, stepShown} from '../session-state.js';
import {icon} from '../icons.js';
import {MAIN, asIcon, oneWorded, withGlyph} from '../row-actions.js';
import {sameQuestion} from '../labels.js';
import {answerOptions} from '../answer-options.js'; import {clearAnswers, queue, sendAnswer} from './need-send.js'; import {choiceButtons, choiceChips} from './need-choice.js'; import {proposalFor, proposedRow} from './need-proposal.js'; import {markKnockout} from './need-knockout.js';
import {shared} from './shared.js';
import {$} from './core.js';
import {openView} from './nav.js';
import {openSession, renderSessionPage} from './session-log.js';
import {firstLine, refreshSessions, renderDock, sessionCompany, sessionList} from './sessions.js';
import {toastMessage} from './startup.js';
import {showFormCard} from './session-form-card.js';
import {formCounts, listWords} from '../session-summary.js';
import {reasonFor} from '../reason-words.js';
import {wireSteps} from './session-step.js';
import {readyDrafts} from '../asked-items.js';
import {NO_PLACE, sessionPlace} from '../targets.js';

// Something only you can do, with its most likely action one click away: a judgement call (Claude's proposed
// answer, or another you saved for the same question) or an agreement (open the form to tick it).
// A handled row stays, marked done, until the page is closed.
// What you did on each row ("Done", "Looks right", ticked in the form), kept across a reload (⌘R) and a restart: in this
// window's local storage (a note of what you clicked, not data: Notion and the form hold the answers).
const KEPT = 'jobadabra.session-rows';
const keptRows = (() => { try { return JSON.parse(localStorage.getItem(KEPT) || '{}'); } catch { return {}; } })();
const keep = () => { try { localStorage.setItem(KEPT, JSON.stringify({handled: [...handled], synced: [...syncedDone], saved: [...savedAnswers], forgot: [...forgotten]})); } catch {} };
const remembered = (map, entries) => { for (const [key, value] of entries || []) map.set(key, value); return map; };
const handled = remembered(new Map(), keptRows.handled);  // `${session}|${text}` → what was done
const KEEP = /^(?:keep|leave|ok|fine|no change|looks right|as is|nothing)/i;
/** Explain when a session must resume before sending; live sessions need no warning. */
export const offline = item => (item.live === false ? t('pagesFinalLabels.resumeToSend') : '');
// The answers you already saved (Notion → Application Answers, the same page the Profile shows), for the rows that
// offer a choice: read once, on the side, the first time a row wants them. Offline or without Notion the row still
// offers Claude's own answer and "Change with Claude…".
let knownAnswers = [], answersAsked = false;
function loadAnswers() {
  if (answersAsked) return;
  answersAsked = true;
  window.pilot.standardAnswers().then(result => {
    if (!result?.ok) return;
    knownAnswers = (result.groups || []).flatMap(group => group.items || [])
      .filter(item => item?.question && item?.answer && !item.open && !item.guidance);
    if (knownAnswers.length && !$('ss-needs-card').hidden) renderSessionPage();
  }).catch(() => {});
}
// The answer you have for one question (this page's own memory first, then the ones saved in Notion).
const savedFor = question => (knownAnswers.find(item => sameQuestion(item.question, question)) || {}).answer || '';
// The row's badge: its place in the list (updateNeedsCount numbers the open ones), a tick once it's handled.
export const badge = () => el('span', 'ss-need-num', '');
// The row's two lines: a bold title, and under it Claude's own words about it (a judgement call's "**Pay:** below
// your minimum." reads as the title "Pay" and the line "below your minimum.").
function rowWords(need) {
  if (need.kind === 'ask') return {title: need.question || firstLine(need.text || '', 80), desc: need.why || ''};
  const {label, text} = splitLabel(need.text || '');
  const title = need.label || label || firstLine(text, 80);
  const desc = (need.label || label) ? text : text.slice(title.length).trim();
  return {title: unbold(title), desc: unbold(desc)};   // Claude's **bold** marks are not words to show (8 Oct 2026)
}
// A title keeps to one line (the row is a summary): the whole question on hover.
/** The tray's title and "View all": the session on screen, or the Sessions page when there is none. */
function openDockLink() {
  const id = dockLinkSession(sessionList, shared.openSessionId);
  if (id) openSession(id); else openView('sessions');
}
export function titleLine(text) {
  const node = el('b', 'ss-need-title', text);
  node.title = text;
  return node;
}
function doneRow(li, key, outcome) {
  handled.set(key, outcome);
  keep();
  li.classList.add('is-done');
  const number = li.querySelector('.ss-need-num');
  if (number) number.textContent = '✓';
  li.querySelector('.ss-need-actions')?.replaceChildren(el('span', 'small ss-need-outcome', `✓ ${outcomeLabel(outcome)}`));
  updateNeedsCount();
}
// The form page says every required field is filled (the extension's ring is green).
export const formReady = item => !formGone(item) && !!reviewStates.get(item.id)?.ready;
/** Whether its Chrome tab reported a form (the drawer counts from that report): pipelineStage's `formShown`, one fact for the row, the badge and the Jobs row (A03). */
export const formShown = item => formCounts(reviewStates.get(item.id)).hasForm;
// The form's Chrome tab was closed: the extension is reporting in and no open tab is this session's form (it was
// seen before, so a form never opened is not "closed"). Its cached count and "Ready to submit" are then stale.
// Still checking Chrome (just after the app started): the card shows a loading state, not the session's last state.
export const checkingTab = item => checkingTabs(item, shared.formsOpen, performance.now());
// Chrome reports, but no tab is known for the session after the first look: "Tab not found", with Open it again (neither open nor closed).
export const tabLost = item => tabNotFound(item, shared.formsOpen, performance.now());
// Chrome hasn't reported in time: nobody can say whether the session's tab is there.
export const silentChrome = item => chromeSilent(item, shared.formsOpen, performance.now());
// Chrome has not reported yet, but the app only just started: a neutral wait, not the warning.
export const waitingChrome = item => chromeWaiting(item, shared.formsOpen, performance.now());
// The session's tab is on a posting (or its Apply was just pressed): the extension marked it so, and the card says only that (owner, 15 Oct 2026: "Apply button detected. Redirecting…").
export const redirecting = item => stepShown(item, reviewStates.get(item?.id)) && !formGone(item) && !tabLost(item);   // a stop that needs the person keeps its own card   // a closed or lost tab redirects nothing (owner, 15 Oct 2026: "No tab open")
export const formGone = item => tabClosed(item, shared.formsOpen, !!reviewStates.get(item.id)?.total);
/** -> [text, tone] for the tab part of a session's status pill (checking, waiting, redirecting, unseen, lost); null when the tab says nothing and the caller goes on to the session's own state. One ladder for the Sessions list and the log header. */
export function tabStatus(item) {
  if (checkingTab(item)) return [t('pagesCommon.checking'), 'neutral'];
  if (chromePaused(item, shared.formsOpen)) return [t('pagesSession.chromePaused'), 'warn'];   // its page went silent while a fill or a Use runs (lib/review.js pausedTabs)
  if (redirecting(item)) return [pageLine(reviewStates.get(item.id)?.page, true), 'neutral'];
  if (waitingChrome(item)) return [t('pagesSession.waitingChrome'), 'neutral'];
  if (silentChrome(item)) return [silentPill(shared.formsOpen), 'warn'];
  if (tabLost(item)) return [t('pagesSession.tabMissing'), 'warn'];
  return null;
}
// What's left, said the way you act on it, from the open rows alone (session-summary.js listWords): the list's title ("Answer these 2") and, when the page's
// status is the list's (renderCards sets data-status), the status line under the title ("Your turn: 2 answers, then submit in Chrome"). One number, said twice at most.
// The split it counts (in the form, to check) is the title's tooltip: the rows themselves say which is which.
export function updateNeedsCount() {
  const card = $('ss-needs-card');
  const open = [...document.querySelectorAll('#ss-needs .ss-need:not(.is-done)')];
  const check = open.filter(li => li.classList.contains('is-confirm')).length, form = open.length - check;
  const detail = [form && t('pagesDynamicSessionReports.m347', {"form": form}), check && t('pagesDynamicSessionReports.m348', {"check": check})].filter(Boolean).join(' · ');
  const {manual = [], needs = ''} = reviewStates.get(shared.openSessionId) || {};
  const words = listWords({open: Math.max(open.length, manual.length), manual: manual.length, needs, kind: card.dataset.kind});
  const drafts = readyDrafts(sessionList.find(entry => entry.id === shared.openSessionId)?.background, reviewStates.get(shared.openSessionId)), unread = open.length > 0 && drafts.length === open.length;
  $('ss-needs-title').textContent = unread ? t('pagesNextStep.readDraftTitle', {count: open.length}) : card.dataset.kind === 'progress' ? t('pagesSessionSimple.progress') : words.title;
  $('ss-needs-title').title = detail;
  if (card.dataset.status === 'list') $('ss-next-title').textContent = words.status;
  // The open rows are the numbered list you work through, in order.
  open.forEach((li, i) => { const number = li.querySelector('.ss-need-num'); if (number) number.textContent = String(i + 1); });
  // Now: only what's still open. What was handled (by you or in the form) is the history, one click away.
  const done = document.querySelectorAll('#ss-needs .ss-need.is-done').length;
  // Expanded: the handled rows read as the history the footer counts, under the open ones.
  const list = $('ss-needs');
  if ($('ss-needs-card').classList.contains('show-history')) for (const li of list.querySelectorAll('.ss-need.is-done')) list.append(li);
  $('ss-needs-card').classList.toggle('is-all-done', !open.length);
  const history = $('ss-needs-history');
  history.hidden = !done;
  history.replaceChildren(icon('check'), el('span', '', t('pagesDynamicSessionReports.m349', {"done": done, count: done})));
  history.title = $('ss-needs-card').classList.contains('show-history') ? t('pagesSession.hideHandled') : t('pagesSession.showHandled');
  const head = $('ss-needs-card').querySelector('.ss-fact-head .icon');
  if (head && head.dataset.state !== String(!open.length)) { const glyph = icon(open.length ? 'alert' : 'check'); glyph.dataset.state = String(!open.length); head.replaceWith(glyph); }
}
export function smallButton(text, kind, run, title = '') {
  const button = el('button', `${kind} ss-need-button`, text);
  if (title) { button.disabled = true; button.title = title; }
  button.addEventListener('click', run);
  return button;
}
// Enter in a row's answer box presses its button (Use, Fill it in, Send), unless the button is off or an IME is composing.
// Review in form: always the row's last button; an icon beside another one (row-actions.js).
export const reviewButton = (item, label) => withGlyph(smallButton(t('pagesSession.reviewForm'), 'secondary is-review', event => showInForm(item, label, event.currentTarget)), 'external');
export function submitOnEnter(input, button) {
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || button.disabled || !button.isConnected) return;
    event.preventDefault();
    button.click();
  });
}
// ---- In step with the form page (the extension's ring, extension/review.js; lib/review.js) ----
export const reviewStates = new Map();  // session id → {left, total, ready, states: {watch id: ticked}}
const syncedDone = new Set(keptRows.synced || []);    // rows ticked off because the form said so (untick there: back here)
const watchId = text => `w${[...String(text)].reduce((hash, c) => (hash * 31 + c.codePointAt(0)) >>> 0, 7).toString(36)}`;
// The question to find in the form: the bold label Claude gave ("AI Policy for Application"), else its first words.
const agreeLabel = need => splitLabel(need.text).label || firstLine(need.text.replace(/\*\*/g, ''), 80).replace(/[:.]\s*$/, '');
const watching = new Map();      // session id → the JSON last sent, so it's sent when it changes only
// The rows the form page reports on: agreements (ticked?) and questions Claude couldn't answer (answered since?).
export function watchAgreements(item, needs) {
  const items = needs.map(need => ({id: watchId(need.text), label: need.kind === 'ask' ? need.question : agreeLabel(need)}));
  const json = JSON.stringify(items);
  if (watching.get(item.id) === json) return;
  watching.set(item.id, json);
  window.pilot.reviewWatch(item.id, items);
}
// The pill beside the step's title: what the form page says is left, or that it's ready to submit.
export function showFormState(item) {
  const state = reviewStates.get(item.id);
  showFormCard(item, state);
}
export function applyFormStates(item) {
  const state = reviewStates.get(item.id);
  if (!state) return;
  for (const li of document.querySelectorAll('#ss-needs .ss-need[data-watch]')) {
    const ticked = state.states?.[li.dataset.watch];
    const key = li.dataset.key;
    const outcome = li.classList.contains('is-ask') ? 'Filled in the form' : 'Ticked in the form';
    if (ticked === true && !li.classList.contains('is-done')) { syncedDone.add(key); doneRow(li, key, outcome); }
    if (ticked === false && syncedDone.has(key)) {  // unticked in the form: open again here
      syncedDone.delete(key);
      handled.delete(key);
      keep();
      renderSessionPage();
      return;
    }
  }
  showFormState(item);
}
// Required fields the form page says are still empty and Claude's message didn't list (reworded counts as listed:
// renderer/labels.js): the app finds them itself.
export function emptyFields(item, needs) {
  // What's left as the form's ring counts it (pending: required, or an answer Claude wrote that is empty again; an
  // extension before 0.8.12 sends only the required ones), and never fewer than its count: "16 / 17" beside "All
  // handled" was a contradiction.
  const state = reviewStates.get(item.id);
  if (state?.account) return [];   // a sign-in or sign-up page's empty fields are the account's, not the application's
  const listed = needs.flatMap(need => [agreeLabel(need), need.question, need.text]).filter(Boolean);
  const left = (state?.pending || state?.missing || []).filter(label => label && !listed.some(text => sameQuestion(text, label)));
  const unnamed = (state?.left || 0) - (state?.pending || state?.missing || []).length;
  // This synthetic label is an internal marker recognized by proposal-pick; translate only its visible title.
  if (unnamed > 0) left.push(`${unnamed} more field${unnamed === 1 ? '' : 's'}`);
  return left;
}
// Text we drafted from the person's facts and they have not read yet: its own words, in place of a reason it was left (extension/panel-written.js).
const draftNote = (state, label) => { const draft = (state?.drafts || []).find(one => sameQuestion(one.label, label)); return draft ? (draft.outline ? t('pagesAuditThird.a184') : t('pagesAuditThird.a185')) : ''; };
export function emptyRow(label, item) {
  const state = reviewStates.get(item.id);
  // Why (QA N13, 18 Dec 2026): manual agreements and personal commitments are answered in the employer form. The contact lookup has no answer for either.
  const choice = state?.personalChoices?.some(asked => sameQuestion(asked, label));
  const manual = state?.manual?.some(asked => sameQuestion(asked, label));
  const proposal = choice || manual ? null : proposalFor(item, label);
  if (proposal) return markKnockout(proposedRow(item, label, proposal), item, label);   // its answer, back (need-proposal.js)
  const li = el('li', 'ss-need is-empty'), body = el('div', 'ss-need-body'), actions = el('div', 'ss-need-actions');
  li.dataset.empty = label;
  const more = /^\d+ more fields?$/.test(label), name = label.replace(/^\s*\*\s*|\s*\*\s*$/g, '');
  body.append(titleLine(more ? t('pagesDynamicSessionReports.m350', {unnamed: Number.parseInt(label, 10), count: Number.parseInt(label, 10)}) : shownQuestion(state?.full, name)), el('span', 'ss-need-desc small', more
    ? t('pagesDynamicSessionReports.stillEmpty')
    : manual ? '' : draftNote(state, label) || reasonFor(reviewStates.get(item.id), label, sameQuestion) || t('pagesSession.sectionEmpty')));   // why the fill left it (reason-words.js)
  actions.append(more ? smallButton(t('pagesSession.openForm'), `${MAIN} is-review`, event => openForm(item, event.currentTarget))
    : smallButton(t('pagesSession.openInForm'), `${MAIN} is-review`, event => showInForm(item, label, event.currentTarget)));
  li.append(badge(), body, actions);
  return markKnockout(li, item, label);
}
// A problem with the extension: when Chrome runs an older copy than this app's, that's the likely cause; say how to
// fix it. The sentence comes from the app (server.staleExtension), so it is the same one a failed fill records.
export async function explainExtension(row) {
  const seen = await window.pilot.extensionSeen().catch(() => null);
  if (!seen?.note) return;
  row.append(el('div', 'small ss-check-more', t('pagesDynamicSessionReports.m352', {"note": seen.note})));
}
// While Chrome is being brought to the form: the button says so at once, then what's taking time.
export async function opening(button, work, {held = false} = {}) {
  const words = button?.querySelector('span') || button;
  const before = words?.textContent;
  if (button) button.disabled = true;
  if (words) words.textContent = t('pagesSession.opening');
  const slow = held ? null : setTimeout(() => { if (words) words.textContent = t('pagesSession.lookingTab'); }, 2000);
  try { return await work(); } finally {
    clearTimeout(slow);
    if (words) words.textContent = before;
    if (button) button.disabled = false;
  }
}
// Plain "Open in Chrome": one attempt. Chrome comes forward on that job's form tab; when no tab is it, the form opens again.
export async function openForm(item, button) {
  const result = await opening(button, () => window.pilot.showBrowser(item.url, sessionCompany(item), item.id), {held: !!item.background});
  await showHeldResult(item, result);
  return result?.went === 'none' ? reopenClosedTab(item, button) : result;
}
// Why (18 Dec 2026, QA N04 and #4894 review): reveal the owned preview (large for a field, in its place for a check, A208), or bring the recovery controls into view when the held tab is gone.
async function showHeldResult(item, result, label = '', keepPlace = false) {
  if (result?.went === 'window') {
    toastMessage(t('helperFlow.inWindowTitle'), '', sessionPlace(item), 'info');
    return true;
  }
  if (result?.went !== 'live') return false;
  if (result.taken) {
    shared.revealHeldPreview?.(item.id, false, keepPlace || (!!label && result.found === true));
    if (label && result.found !== true) toastMessage(t('pagesSession.notField'), t('pagesDynamicSessionReports.m353', {label}), sessionPlace(item), 'warn');
  } else {
    const closed = await shared.showHeldRecovery?.(item.id), gone = result.unavailable || closed;
    if (!gone) shared.revealHeldPreview?.(item.id);   // the page did not answer: the live view opens all the same, never a dead end
    toastMessage(t(gone ? 'pagesSession.formTabMissing' : label ? 'pagesSession.notField' : 'pagesSession.openFormFailed'), label && !gone ? t('pagesDynamicSessionReports.m353', {label}) : '', sessionPlace(item), 'warn');
  }
  return true;
}
// What this page holds from the session's form tab: rows you handled, the form's progress, the stuck flag, Claude's question.
const rowsOf = id => [...handled.keys(), ...syncedDone].filter(key => key.startsWith(`${id}|`));
export const staleState = item => !!(rowsOf(item.id).length || reviewStates.get(item.id)?.total || item.stuck || (item.kind !== 'form' && item.question));
// Every button that looks for the form's Chrome tab ends here when the tab is gone (Open in Chrome, Open filled form, Reopen
// form, Review in form, Open in form, Open the form): the form opens again in a new tab with the fill mark, and what the page
// held from the closed tab is cleared. No question (owner, 8 Oct 2026): the card already says it fills again from your kit.
export async function reopenClosedTab(item, button) {
  const result = await window.pilot.sessionReopen(item.id, staleState(item));   // not 'Looking for the form tab…' under the question
  if (result?.cancelled) return result;   // Not now in the first-Apply dialog
  if (result?.ok === false) { toastMessage(t('pagesSession.openFormFailed'), result.error || t('pagesCommon.tryAgain'), sessionPlace(item), 'bad'); return result; }
  if (result?.reset) {
    for (const key of rowsOf(item.id)) { handled.delete(key); syncedDone.delete(key); }
    keep();
    reviewStates.delete(item.id);
    clearAnswers(item.id);
  }
  if (result?.focused) toastMessage(t('pagesSession.tabFound'), t('pagesSessionHelp.formStillOpen'), NO_PLACE.outside, 'info');
  else toastMessage(t('pagesSession.formReopened'), t('pagesSessionHelp.formOpenedNew'), NO_PLACE.outside, 'info');
  await refreshSessions();
  renderSessionPage();
  return result;
}
/** "Solve the check" on a form open in the drawer: its page scrolls to the site's check, and the small view shows it from there (A208). Only the person solves it. */
export async function showCheck(item) {
  const result = await window.pilot.reviewFocus(item.id, '', item.url, sessionCompany(item), 'check');
  if (!await showHeldResult(item, result, '', true) && result?.went === 'none') await reopenClosedTab(item);
}
// Chrome comes forward on the form tab and the page scrolls to the field. When no page picked the request up, say why.
export async function showInForm(item, label, button, place = null) {
  const result = await opening(button, () => window.pilot.reviewFocus(item.id, label, item.url, sessionCompany(item), '', place), {held: !!item.background});
  if (await showHeldResult(item, result, label)) return;
  if (result?.taken) {
    if (result.found === false) toastMessage(t('pagesSession.notField'), t('pagesDynamicSessionReports.m353', {"label": label}), sessionPlace(item), 'warn');
    return;
  }
  if (result?.outdated) toastMessage(t('pagesSession.reloadExtension'), t('pagesDynamicSessionReports.m354', {extension: result.extension, latest: result.latest}) + t('pagesSessionHelp.reloadKeepAnswers'), {card: 'extension'}, 'warn');
  else if (result?.went === 'none') await reopenClosedTab(item, button);
  else if (result?.went !== 'tab') toastMessage(t('pagesSession.openedJob'), t('pagesDynamicSessionReports.m355', {"label": label}), NO_PLACE.outside, 'info');
  else toastMessage(t('pagesSession.scrollYourself'), t('pagesDynamicSessionReports.m356', {"label": label}), NO_PLACE.outside, 'warn');
}
/** An answer that did not go into the form: refused, or kept until the site's check is done (need-send.js sendAnswer). */
const sayUnsent = (sent, item) => toastMessage(t(sent.kept ? 'pagesSession.keptForCheck' : 'pagesSession.fillFailed'), sent.error || '', sessionPlace(item), sent.kept ? 'info' : 'bad');
export function needRow(need, item) {
  const key = `${item.id}|${need.text}`, li = el('li', `ss-need is-${need.kind}`);
  li.dataset.key = key;
  const body = el('div', 'ss-need-body');
  const {title, desc} = rowWords(need);
  body.append(titleLine(title));
  if (desc) body.append(el('span', 'ss-need-desc small', desc));
  const actions = el('div', 'ss-need-actions');
  // What an answer is about: the field's label, else the item itself. "this" alone told Claude nothing (8 Oct 2026: "Change this in the form: Yes").
  const name = need.label ? unbold(need.label) : `"${title}"`;
  const reply = need.kind !== 'agree' && replyOf(title);
  if (reply && resumeOffered()) {   // "Reply ok, and I'll click Create an account" (a reply to Claude: only with Claude help on, claude-help.js): one button that sends it, not a field to review
    actions.append(smallButton(t('pagesShortSettings.m315', {"reply": reply}), `${MAIN} is-answer`, () => { queue(item, key, reply, {last: true}); doneRow(li, key, `To send: ${reply}`); }, offline(item)));
    li.append(badge(), body, actions);
    if (handled.has(key)) doneRow(li, key, handled.get(key));
    return li;
  }
  if (need.kind === 'agree') {
    // Chrome comes forward on the form and the page scrolls to this field (extension/review.js picks it up).
    actions.append(smallButton(t('pagesCommon.done'), 'secondary is-answer', () => doneRow(li, key, 'Ticked in the form')), reviewButton(item, agreeLabel(need)));
    oneWorded(actions);
    li.dataset.watch = watchId(need.text);
  } else {
    // A judgement call: the proposal agrees in one click, Change… picks a saved answer or (Claude help on) takes your words (need-choice.js).
    loadAnswers();
    const choices = answerOptions(need, knownAnswers, {claude: resumeOffered()});   // "Change with Claude…" only with Claude help on
    const field = need.label ? unbold(need.label) : agreeLabel(need);
    const answer = async value => {   // your own answer (a saved one, or typed): into the form's field
      const sent = await sendAnswer(item, key, field, value, `${name}: ${value}`);
      if (sent.ok) doneRow(li, key, sent.outcome); else sayUnsent(sent, item);
    };
    const pick = chosen => {
      if (chosen.kind === 'saved') { answer(chosen.value); return; }
      // A recommendation that isn't "keep it as it is" is an instruction for Claude (with Claude help on), not just an acknowledgement.
      const change = !!need.recommended && !KEEP.test(need.recommended) && resumeOffered();
      if (change) queue(item, key, `${name}: ${chosen.value}`);
      doneRow(li, key, change ? `To send: ${chosen.value}` : KEEP.test(chosen.value) ? 'Checked' : `Agreed: ${chosen.value}`);
    };
    const change = () => {
      const before = [...actions.childNodes];
      const back = () => { li.classList.remove('is-asking'); actions.replaceChildren(...before); };
      const parts = choiceChips(choices, pick);
      let input = null;
      {   // say what it should be instead, in your own words
        input = el('input', 'ss-ask-input');
        input.placeholder = t('pagesDynamicSessionReports.m360', {"name": name});
        const send = () => { if (input.value.trim()) answer(input.value.trim()); };
        const sendButton = smallButton(t('pagesSession.send'), `${MAIN} is-answer`, send, offline(item));
        submitOnEnter(input, sendButton);
        input.addEventListener('keydown', event => { if (event.key === 'Escape') back(); });
        parts.push(input, sendButton);
      }
      li.classList.add('is-asking');   // the picker takes its own line under the text, not a corner of the row
      actions.replaceChildren(...parts, asIcon(smallButton(t('pagesCommon.cancel'), 'secondary', back), 'close'));
      (input || parts[0])?.focus();
    };
    const button = (text, run, role) => withGlyph(smallButton(text, `secondary is-${role}`, run, offline(item)), 'edit');
    actions.append(...choiceButtons(choices, {button, pick, change, field: need.label ? field : ''}));   // nothing to pick (Claude help off, nothing saved): Review in form alone
    // On the account step there is no application form yet: Review in form would open the page again in a new tab, without what Claude typed (12 Oct 2026).
    if (item.stage !== 'account') actions.append(reviewButton(item, agreeLabel(need)));
    oneWorded(actions);
  }
  li.append(badge(), body, actions);
  if (handled.has(key)) doneRow(li, key, handled.get(key));
  return li;
}
// A fact Claude couldn't find: its suggested answer (editable). Fill it in types it into the form AND keeps it for future forms, as
// "Use" does (owner, 27 Oct 2026: "maybe we should not ask the user... take the decision for him"; the Remember tick is gone);
// afterwards the row says so, with Forget = only this application (the job drawer's Undo, question-lists.js onlyThisJob).
const savedAnswers = remembered(new Map(), keptRows.saved);  // question → the answer saved (the page redraws often)
const forgotten = new Set(keptRows.forgot || []);           // questions you chose to keep for this application only
function savedLine(question) {
  const line = el('div', 'small ss-saved');
  if (forgotten.has(question)) { line.textContent = t('pagesSession.onlyApplication'); return line; }
  if (!savedAnswers.has(question)) return null;
  const forget = smallButton(t('pagesSession.forget'), 'secondary', async () => {
    forget.disabled = true;
    const result = await window.pilot.jobQuestionOnly(question);
    if (!result?.ok) { forget.disabled = false; forget.title = result?.error || t('pagesSession.forgetFailed'); return; }
    savedAnswers.delete(question); forgotten.add(question); keep();
    line.replaceWith(savedLine(question));
  });
  forget.title = t('pagesSession.onlyAnswer');
  line.append(t('pagesAuditThird.a186'), forget);
  return line;
}
const typedAsks = rowPicks();
export function askRow(need, item) {
  const li = el('li', 'ss-need is-ask');
  const body = el('div', 'ss-need-body');
  body.append(titleLine(need.question));
  if (need.why) body.title = need.why;   // why it is empty ("No source.") says nothing to do: on hover only (owner, 23 Dec 2026: "Hide as many details")
  const input = lineBox('', t('pagesCommon.yourAnswer'));
  input.classList.add('ss-ask-input');
  loadAnswers();
  const saved = savedAnswers.get(need.question) ?? savedFor(need.question);
  input.value = typedAsks.start(`${item.id}|${need.text}`, saved || need.suggested);   // a redraw builds a new box: what was typed lives beside it
  input.addEventListener('input', () => typedAsks.note(`${item.id}|${need.text}`, input.value));
  // The one click that unblocks it: Claude types the answer into the form.
  const key = `${item.id}|${need.text}`;
  li.dataset.key = key;
  li.dataset.watch = watchId(need.text);  // the form page says when it has an answer
  const actions = el('span', 'ss-need-actions');
  const done = value => {
    li.classList.add('is-done');
    const number = li.querySelector('.ss-need-num');
    if (number) number.textContent = '✓';
    actions.replaceChildren(el('span', 'small ss-need-outcome', `✓ ${value}`));
  };
  const fill = smallButton(t('pagesSession.fillIt'), 'secondary is-answer', async () => {
    const value = input.value.trim();
    if (!value) { input.placeholder = t('pagesSession.writeFirst'); input.focus(); return; }
    fill.disabled = true;
    const sent = await sendAnswer(item, key, need.question, value, `"${need.question}": ${value}`, value !== saved);
    if (!sent.ok) { fill.disabled = false; sayUnsent(sent, item); return; }
    handled.set(key, sent.outcome);
    keep();
    done(sent.outcome);
    updateNeedsCount();
    if (!sent.remembered && (!sent.confirmed || value !== saved || forgotten.has(need.question))) return;
    savedAnswers.set(need.question, value); forgotten.delete(need.question); keep();
    body.append(savedLine(need.question));
  }, offline(item));
  submitOnEnter(input, fill);
  actions.append(fill);
  if (item.stage !== 'account') actions.append(reviewButton(item, need.question));
  oneWorded(actions);
  const line = el('div', 'ss-ask-line');   // the buttons sit on the input's line (owner, 27 Oct 2026)
  line.append(input, actions);
  body.append(line);
  li.append(badge(), body);
  if (handled.has(key)) { done(handled.get(key)); const note = savedLine(need.question); if (note) body.append(note); }
  return markKnockout(li, item, need.question);
}
// Run at start-up, in the order the window has always done it (app.js calls each page's init in turn).
export async function init() {
  // The cards' header bars fold and unfold them: Filled answers' field list, the needs' history.
  const toggleHistory = () => {
    if ($('ss-needs-history').hidden) return;
    $('ss-needs-card').classList.toggle('show-history');
    updateNeedsCount();
  };
  $('ss-needs-history').addEventListener('click', toggleHistory);
  $('ss-needs-card').querySelector('.ss-fact-head').addEventListener('click', event => { if (!event.target.closest('a, button, input, select')) toggleHistory(); });
  $('ss-form-head').addEventListener('click', () => $('ss-form-card').classList.toggle('is-open'));   // Filled answers, folded
  // A window that just loaded (⌘R, a restart) asks for every form's last state: the app passes them on only when they
  // change, so without this the ticks from the form stayed away until something changed there.
  window.pilot.reviewStates().then(states => {
    for (const state of states || []) if (!reviewStates.has(state.id)) reviewStates.set(state.id, state);
    renderDock();
    if (!document.querySelector('.view[data-view="sessions"]').hidden) renderSessionPage();
  }).catch(() => {});
  window.pilot.onReview(state => {
    const before = reviewStates.get(state.id);
    const changed = JSON.stringify(before?.missing || []) !== JSON.stringify(state.missing || []) || before?.url !== state.url || before?.needs !== state.needs || JSON.stringify(before?.manual || []) !== JSON.stringify(state.manual || [])   // the header shows the tab's address
      || JSON.stringify(before?.proposals || []) !== JSON.stringify(state.proposals || []);   // answers proposed after the rows were drawn (the AI step is slower than the fill)
    reviewStates.set(state.id, {...state, seenAt: Date.now()});   // when it reached the window: Use settles only on a report newer than its press (use-attempt.js)
    const item = sessionList.find(entry => entry.id === state.id);
    // Ready to submit (or not any more), a form first reported, or its fields left changing: every pill and stage that shows it, in the dock and the sessions list (A03: the row reads them too).
    const facts = report => { const counts = formCounts(report); return [!!report?.ready, counts.hasForm, counts.left].join(); };
    if (item && facts(before) !== facts(state)) {
      renderDock();
      if (!document.querySelector('.view[data-view="sessions"]').hidden) { renderSessionPage(); return; }
    }
    if (changed && item && shared.openSessionId === state.id) renderSessionPage();
    if (item && shared.openSessionId === state.id && !document.querySelector('.view[data-view="sessions"]').hidden) {
      applyFormStates(item);
      showFormState(item);  // filled fields arrive while the session is still running
      renderSteps(item);    // and its "What happened" steps follow them (session-steps.js)
    }
  });
  document.querySelector('.sd-head').addEventListener('click', event => {
    if (event.target.closest('#sd-all')) return;
    if (event.target.closest('.sd-link')) { openDockLink(); return; }
    shared.dockOpen = !shared.dockOpen;
    renderDock();
  });
  $('sd-all').addEventListener('click', event => { event.preventDefault(); openDockLink(); });
  $('ss-new').addEventListener('click', () => openView('jobs'));
  $('ss-empty-jobs').addEventListener('click', () => openView('jobs'));  // the empty state's one action
}
wireSteps({formGone, formReady, formShown, reviewStates});   // the one step of an application, for every screen that names it

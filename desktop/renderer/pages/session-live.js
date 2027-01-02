// The Applying card of a hidden-browser session becomes its live page (spec 2026-10-27-background-apply-execution, step B; owner's live view design,
// 28 Oct 2026, mockup https://claude.ai/artifact/Lq3MeVUtavGRm8W2sZekPS): a Live strip (address, zoom, Expand), the page's picture with the required
// fields still empty framed, a note line, then the actions. Four states: Filling, A bot check needs you, Review, Ready to submit. Pictures, the page's
// facts and the dropdown/file asks come from main's 'liveEvent' (lib/live-view-handlers.js); the person's mouse and keys go back as liveInput.
// Guard: test/unit/renderer/session-live.test.js.
import {letterDropped, letterLeft} from '../letter-open.js';
import {oneCount} from '../session-steps-list.js';
import {noteContinue, stopHeldFor} from '../stop-guard.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, pill} from '../components.js';
import {icon} from '../icons.js';
import {$} from './core.js';
import {actionButton, drawActions} from './action-row.js';
import {shared} from './shared.js';
import {liveButtons, liveCard, recoveryLabel, sessionCard} from '../live-card.js';
import {buildStage, noteProgress, noteMoved, drawStage, showAsk} from './live-stage.js';
import {canSend, followWindow, isAway, liveLine, openAway, reviewOf, sendRead, showsReview, stillReady} from './ready-drawer.js';
import {onLeaveView} from './view-leave.js';
import {START, step, streaming} from '../live-view-state.js';
import {plainError} from '../run-warnings.js';
import {askedList, LETTER} from './asked-list.js';
import {checkOpens, filledCount, foldAnswered, paintFold, sendLater} from './live-parts.js';
import {askedItems, openNames, readyDrafts, spotOf, typedIn} from '../asked-items.js';
import {keyOf} from '../question-filter.js';
import {NO_PLACE, sessionPlace} from '../targets.js';
import {endSending, markSending, sending, sendingSince} from '../ready-sending.js';
import {drawerStatus} from '../drawer-status.js';
import {bandShown, statusBand} from './drawer-band.js';
import {asReopening, reopening} from '../reopening.js';
import {answersInPage} from '../answers-in-page.js';
import {buttonOf} from '../next-step.js';
import {leftClosed, openHere} from '../application-state.js';
import {noteDraft} from './drafts-seen.js';
import {answerInPage, keepAnswers} from './held-answer-press.js';
import {sentDay} from './session-sent-question.js';
import {holdNote} from '../send-hold.js';
import {paintEnding} from './session-ending.js';
import {paintIconActions} from './icon-actions.js';
import {pressed} from './press-watch.js';
import {heldButtons, heldHere, heldState} from './held-live.js';
import {sentList} from './sent-list.js';
import {codeButtons, codeCard, codeStatus} from './code-step.js';

let view = null;   // the one open live view: {id, root, img, marks, ask, w, h, facts, zoom, card, item, on}
let listening = false;
let clock = 0;   // the once-a-second redraw of the title while a card counts down; one at most

// What they picked or typed in this drawer before (A112: after a switch or a restart) is read from disk once, and the questions are drawn again with it. What was changed meanwhile wins.
async function loadDrafts(v) {
  const {drafts} = await Promise.resolve(window.pilot.sessionDrafts?.(v.item.id)).catch(() => null) || {};
  if (view !== v || !drafts || !Object.keys(drafts).length) return;
  keepTyped(v);
  v.typed = {...v.typed, ...drafts, ...v.picked};
  // The list is drawn again: the box the person is in (or was brought to) keeps the focus and its caret (Codex review on #5141).
  const here = document.activeElement, inside = v.asks?.answers().find(one => one.input === here || one.input?.contains?.(here)), caret = here?.selectionStart;
  v.asks = null;
  if (v.on) renderLive(v.item, v.on);
  const again = inside && v.asks?.answers().find(one => one.question === inside.question)?.input;
  if (again && again !== here) { again.focus?.(); if (caret != null) again.setSelectionRange?.(caret, caret); }
}
// The session's live view, built once per session and kept across redraws (its picture never reloads while the card redraws).
/** Expand or collapse the live page (its Expand button and Show it); the button's icon follows. */
function setExpanded(v, on) {
  v.root.classList.toggle('is-expanded', on);
  v.expand.replaceChildren(icon(on ? 'collapse' : 'maximize'), el('span', '', t(`pagesReadyReview.${on ? 'small' : 'large'}`)));
}
// Why (18 Dec 2026, QA N04; 22 Dec 2026, A134): a checklist shortcut, Show it and Open in form reveal the current picture on the same page and input state; an Open in form that found its field asks the opening to keep the place the page was scrolled to.
let keepPlaceFor = '';   // the session whose next opening follows an Open in form that found its field (A134)
function revealPreview(id, expand = false, keepPlace = false) {
  const current = view;
  if (current?.id !== id || !current.card?.live || current.state.kind === 'closed') return;
  if (isAway(id)) { openAway(current.item); return; }   // it is in its own window: that window comes forward
  keepPlaceFor = keepPlace ? id : '';
  dispatch(current, {type: 'watch'});
  keepPlaceFor = '';
  if (expand) setExpanded(current, true);
  current.root.scrollIntoView({block: 'nearest', inline: 'nearest'});
  current.screen.focus({preventScroll: true});
}
shared.revealHeldPreview = revealPreview;

// Why (#4894): a field shortcut reaches the closed form's existing recovery controls only after a fresh read confirms the held page is gone.
async function showHeldRecovery(id) {
  const current = view;
  if (current?.id !== id || !(current.card?.input || current.card?.kind === 'closed')) return false;
  const open = await readLivePage(current).catch(() => null);
  if (open !== false || view !== current || current.card?.kind !== 'closed') return false;
  const recovery = $('ss-actions').querySelector('button.primary');
  recovery?.scrollIntoView({block: 'nearest', inline: 'nearest'});
  recovery?.focus({preventScroll: true});
  return true;
}
shared.showHeldRecovery = showHeldRecovery;
/** What the page open in the drawer said, for the application `id`: {facts, closed}, or null when it is another's or none (pages/session-menu.js). */
export const openPage = id => (view?.id === id ? {facts: view.facts, closed: view.state.kind === 'closed'} : null);
/** Show it: the page kept for `id`, large, in its drawer. */
export const showHeld = id => revealPreview(id, true);
/** Show in a window: the page kept for `id`, in its own window; a page that is gone brings its card's way back into view. */
export const showInWindow = id => (view?.id === id && view.card?.live ? toWindow(view) : showHeldRecovery(id));

/** The drawer's card is the one source for whether a form's page is held in Jobadabra (A78): Details reads `shared.held`, and is drawn again once when it changes. */
function holdTold(id, held) {
  if (shared.held?.id === id && shared.held.live === held) return;
  shared.held = {id, live: held};
  queueMicrotask(() => document.dispatchEvent(new Event('applying-stage')));   // after this draw: redrawn from inside it, the view being drawn is closed under it
}

function viewFor(item) {
  if (view?.id === item.id) return view;
  closeLive();
  const expand = el('button', 'secondary live-zoom with-icon');
  const hide = Object.assign(el('button', 'secondary live-zoom live-hide', t('pagesCommon.hide')), {ariaLabel: t('pagesSession.hideLive')});
  const own = actionButton(t('pagesReadyReview.ownWindow'), 'secondary', () => toWindow(mine), 'external');
  own.classList.add('live-zoom');
  const stage = buildStage({id: item.id, buttons: [expand, own, hide], takes: () => !!mine.card?.input, streams: () => view === mine && streaming(mine.state),
    onPicture: () => { if (mine.state.kind === 'opening') dispatch(mine, {type: 'picture'}); }});   // the first painted picture ends the placeholder
  // state: what the view is doing (renderer/live-view-state.js, its one owner); checked: the card kind whose page was last asked about (livePage); drawn: the stage last drawn.
  const mine = Object.assign(stage, {expand, facts: null, item, state: START, checked: '', drawn: ''});
  setExpanded(mine, false);
  mine.picked = {};
  loadDrafts(mine);
  expand.onclick = () => setExpanded(mine, !mine.root.classList.contains('is-expanded'));
  hide.onclick = () => dispatch(mine, {type: 'hide'});
  view = mine;
  drawStage(view);
  return view;
}
// The live page in its own window: the same page, so the drawer only gives up the picture; it comes back when that window closes.
async function toWindow(v) {
  dispatch(v, {type: 'hide'});
  const result = await openAway(v.item);
  if (!result.ok) v.on?.problem?.(t('pagesReadyReview.windowFailed'), result.error || t('pagesCommon.tryAgain'));
  if (view === v) renderLive(v.item, v.on);
}
function fromWindow(session) {
  if (view?.id !== session) return;
  view.review?.read();   // the person may have changed the form there
  dispatch(view, {type: 'watch'});
  renderLive(view.item, view.on);
}
// The stage for the view's state (stageState): the picture, or a note saying what is going on; never a broken image. Drawn again only when it changes, so a press is not lost to a redraw.
// Every change of the view's state goes through here (renderer/live-view-state.js step); its effect is main's open (liveOpen, tagged with the ask's number) or close.
// The view of another session was already closed when this one was built (viewFor), so one streams at a time.
// One log line when the view's state or the Send's status moves (A108), with how many pictures were painted and dropped since the last line: codes and counts only (live-trace.js).
function trace(v, from, to, why, status = v.traced || '') {
  if (from === to && why !== 'status') return;
  window.pilot.liveTrace?.(v.id, {from, to, why, status, painted: v.painted || 0, dropped: v.dropped || 0})?.catch?.(error => console.warn('live view log line not written', String(error?.message || error)));   // a lost log line never touches the view
  v.painted = 0; v.dropped = 0;
}
const traceStatus = (v, kind) => { if (kind !== v.traced) { v.traced = kind; trace(v, v.state.kind, v.state.kind, 'status', kind); } };   // a line only when the Send's status moved
function dispatch(v, event) {
  const {state, effect} = step(v.state, event), wasClosed = v.state.kind === 'closed', wasShown = streaming(v.state);
  trace(v, v.state.kind, state.kind, event.type);
  v.state = state;
  if (effect === 'open') {
    const ask = state.ask, keepPlace = keepPlaceFor === v.id;   // read now: the open itself runs a moment later
    Promise.resolve().then(() => window.pilot.liveOpen(v.id, {keepPlace})).then(result => result || {ok: false}, error => ({ok: false, error: plainError(String(error?.message || error))}))
      .then(result => { if (view === v) dispatch(v, {type: 'answer', ask, ok: !!result.ok, closed: !!result.closed, error: result.error || '', filling: v.card?.kind === 'filling'}); });
  }
  if (effect === 'close') { if (!v.held) window.pilot.liveClose(v.id); v.pictures.clear(); }   // Hide on a form our server keeps open hides its picture only: Send still needs the connection
  if (!streaming(state) && v.root.classList.contains('is-expanded')) { setExpanded(v, false); }   // Expand's Collapse lives in the Live strip, hidden now
  v.root.classList.toggle('is-watching', streaming(state));
  drawStage(v);
  if (view === v && v.on && event.type !== 'done' && (wasClosed !== (state.kind === 'closed') || wasShown !== streaming(state))) (v.on.redraw || (() => renderLive(v.item, v.on)))();   // the page found gone (or back): the card, its buttons and the list under it follow
}
// Whether the hidden page exists, asked once per card kind (review, ready, a check…), never per redraw (lib/live-view-handlers.js livePage). A filling job is not asked:
// its page may open a moment after the card is drawn, and a new fill may bring back a page that was closed.
function checkPage(v, kind) {
  if (v.checked === kind) return;
  v.checked = kind;
  if (kind === 'filling') { dispatch(v, {type: 'filling'}); return; }
  readLivePage(v).catch(error => window.pilot.uiLog('live view: the page check failed', {error: String(error?.message || error)}).catch(() => {}));   // Watch live is still offered; its own answer says why
}
// A saved form being reopened has no picture yet, but its hidden page opens before the run says so: look every 2 s until the page is there, then the card offers Watch live (A95).
async function lookForPage(v, card) {
  if (!card.probe) { v.pageOpen = false; return; }
  if (v.looking || v.pageOpen) return;
  v.looking = true;
  try {
    while (view === v && v.card?.probe && !v.pageOpen) {
      const result = await window.pilot.livePage(v.id).catch(() => null);
      if (view !== v || !v.card?.probe) break;
      if (result?.open === true) { v.pageOpen = true; (v.on?.redraw || (() => renderLive(v.item, v.on)))(); break; }
      await new Promise(done => setTimeout(done, 2000));
    }
  } finally { v.looking = false; }
}
// A fresh field check supersedes the card's earlier page check if they overlap.
async function readLivePage(v) {
  const check = Symbol();
  v.pageCheck = check;
  const result = await window.pilot.livePage(v.id);
  if (view !== v || v.pageCheck !== check) return null;
  updateSaved(v, result?.savedAt);
  const open = result?.open ?? null;
  dispatch(v, {type: 'page', open, error: result?.error || '', filling: v.card?.kind === 'filling'});
  return open;
}
function updateSaved(v, at) {
  if (!Number.isFinite(at) || (v.savedAt !== undefined && at <= v.savedAt)) return;
  v.savedAt = at;
  const state = $('ss-next-state');
  state.textContent = savedMeta(v);
}
const savedMeta = v => [v.card?.meta, recoveryLabel(v.savedAt)].filter(Boolean).join(' · ');
// One event from main for the open view: a picture, the page's facts, or an ask.
// A picture is counted for the log line (A108): painted while the view streams, dropped otherwise. -> false for a picture that must not be painted.
function counted(v, message) {
  if (message.kind !== 'first' && message.kind !== 'frame') return true;
  const shown = streaming(v.state);
  if (shown) v.painted = (v.painted || 0) + 1; else v.dropped = (v.dropped || 0) + 1;
  return shown;
}
export function liveEvent({session, message} = {}) {
  if (!view || session !== view.id || !message) return;
  if (!counted(view, message)) return;
  if (message.kind === 'first') view.pictures.first(message);
  else if (message.kind === 'frame') view.pictures.frame(message);
  else if (message.kind === 'paste-rejected' && streaming(view.state)) {
    const hint = message.reason === 'number' ? 'pagesReadyTab.pastePlainNumber' : 'pagesReadyTab.pasteFocusField';
    view.on?.toast?.(t('pagesReadyTab.pasteRejected'), t(hint), NO_PLACE.itself, 'warn');
  } else if (message.kind === 'saved') { updateSaved(view, message.savedAt); view.review?.read(); }   // the person edited the page itself: the answers follow
  else if (message.kind === 'state') { heldState(view, message); renderLive(view.item, view.on); }   // a form our server keeps open
  else if (message.kind === 'needs') {
    view.facts = message; noteProgress(view, message);
    renderLive(view.item, view.on);   // Submit turns on, a count changes: the actions follow the page
  } else if (message.kind === 'closed') {
    view.checked = '';   // the next draw asks main whether the page is still there
    dispatch(view, {type: 'dropped'});
    renderLive(view.item, view.on);
  } else if (message.kind === 'moved') noteMoved(view);
  else if (message.kind === 'select' || message.kind === 'file') showAsk(view, message);
}
/** Close the open live view (another session shown, or none): the stream stops in main. */
export function closeLive() {
  clearInterval(clock);
  bandShown(null);
  if (!view) return;
  window.pilot.liveClose(view.id);
  view.pictures.clear();
  view = null;
}
onLeaveView('sessions', closeLive);   // Why (2026-10-28, B follow-up 1): going to another page closes the stream too, not only drawing another session
const button = actionButton;
function busyButton(text) {
  const node = Object.assign(actionButton(text, 'primary', () => {}), {disabled: true});
  node.prepend(el('span', 'spinner'));
  return node;
}
const KEEPS_USED = new Set(['filling', 'review', 'ready']);   // the card kinds a written field's "Filled in the page" stays on
const asksIfSent = card => card.kind === 'unsure' && !card.refused;   // a refused application is never asked "was it sent?" (A88)
/**
 * What the person typed in the drawer's boxes belongs to the open view (one per session), not to a block: a redraw while they type or while one field is written, or a card between that asks nothing
 * (the run going on, a bot check), never empties a box (A01: ae's journey; Codex review on #4971).
 */
const keepTyped = v => { v.typed = {...v.typed, ...typedIn(v.asks?.answers())}; };
/** How many questions this closed form's drawer still has an empty box for. */
const openIn = (v, item) => openHere(v.on?.formState?.(item.id) || item.background, v.typed).length;
async function keepDraft(v, item, question, value, why, was) {
  v.picked[question] = value ?? '';
  v.typed = {...v.typed, [question]: value ?? ''};
  noteDraft(item.id, question, value);
  if (view === v && v.card?.kind === 'closed' && v.card.asks && v.card.open !== openIn(v, item)) {   // each answer lowers the number, the last one turns Answer into Continue, here and on the row (A140)
    renderLive(v.item, v.on);
    document.dispatchEvent(new Event('applying-stage'));
  }
  const kept = await Promise.resolve(window.pilot.sessionDraft?.(item.id, question, value, why, was)).catch(error => ({ok: false, error: String(error?.message || error)}));
  if (!kept || kept.ok || v.draftWarned) return;
  v.draftWarned = true;   // once per open drawer: it is said, not repeated a letter
  v.on?.toast?.(t('pagesReadyTab.answerNotSaved'), kept.error || t('pagesCommon.tryAgain'), sessionPlace(item), 'bad');
}
// Why (Claude review on #4903): a held form's drawer is drawn again on every page event, and a new list would empty what the person typed; the same questions keep the same list.
function asksBlock(v, item, card, on) {
  const state = on?.formState?.(item.id) || item.background, letter = letterDropped(item.background, state), inView = streaming(v.state) ? v.finishing || '' : '', key = [item.id, card.kind, !!card.names, JSON.stringify(askedItems(state)), letter, inView, [...v.askedMemory?.refused?.keys() || []].join('|')].join('\n');
  if (v.asks && v.asksKey === key) return v.asks;
  v.asksKey = key;
  // A held page takes each answer as it is given; the run goes on after the last one. A closed form's answers go in with Fill it again.
  const write = answersInPage(item) && card.kind !== 'closed' ? async (asked, answer, {last}) => {
    const given = [{question: asked.label, ...(asked.whole ? {whole: asked.whole} : {}), ...answer, toldSaved: saved => { asked.saved = saved; v.asks?.showSaved?.(asked); }}];
    const result = await answerInPage(item, given, on, {more: !last});
    asked.landed = given[0].landed;
    if (asked.landed?.details?.ok === false && asked.landed.details.label) v.typed[asked.landed.details.label] ||= answer.value;   // the box is asked next: one press on Use
    return result;
  } : null;
  return askedList(state, {write, namesOnly: card.kind === 'unsure', pageOnly: !!card.names && !card.answers, letter, inView, showInPage: (label, asked) => finishAt(v, label, asked), onRefused: () => { if (view === v) renderLive(v.item, v.on); }, typed: v.typed, memory: v.askedMemory ||= {}, keep: (asked, value, why, was) => keepDraft(v, item, asked.label, value, why, was)});   // an answered row keeps its place until the drawer closes (A77)
}
/** "Finish in live preview": the live view opens at that field, and the row's button stays away while it stands there; Hide, or a view that did not open, brings it back. */
async function finishAt(v, label, asked) {
  v.finishing = spotOf(asked);
  await Promise.resolve(v.on?.showInPage?.(label === LETTER ? asked.shown : label, asked.place)).catch(() => {});
  if (view === v) renderLive(v.item, v.on);
}
/** The row's "Answer <question>" (session-log.js) opens the drawer on that field: scrolled to it and focused, once. The drawer's first draw uses it up, questions or not: kept, it would take the focus on a later open. */
function focusAsked(item, asks) {
  const wanted = shared.focusAsk;
  if (wanted?.id !== item.id) return;
  shared.focusAsk = null;
  if (!asks) return;
  const field = asks.answers().find(one => one.question === wanted.question)?.input || asks.next()?.input;
  // The drawer may still be opening: a box not shown yet cannot take focus, so it is tried again for up to ~1 s until it does (or the drawer is redrawn without it).
  const take = left => {
    if (!field?.isConnected) return;
    field.focus?.();
    if (document.activeElement === field) { field.scrollIntoView?.({block: 'center'}); return; }
    if (left) setTimeout(() => take(left - 1), 50);
  };
  take(20);
}
// The header, picture marks, note and actions for the current state; `actions` are the session's own (Open in my browser, Skip, Stop).
/**
 * Draws `nodes` as the children of `box` without taking out one that stays.
 * Why (20 Dec 2026, found by ar in the demo window): replaceChildren takes a node out and puts it back, which drops the keyboard cursor: a refresh stole it from a person typing an answer or in the live page.
 */
function drawInPlace(box, nodes) {
  for (const child of [...box.children]) if (!nodes.includes(child)) child.remove();
  nodes.forEach((node, at) => { if (box.children[at] !== node) box.insertBefore(node, box.children[at] || null); });
}

/** The review of the form open in the drawer, with what the form's report says of its questions and what a press in it does. */
function answersOf(v) {
  const form = () => v.on?.formState?.(v.id) || {};
  return reviewOf(v, {knockouts: () => form().knockouts, unread: () => readyDrafts(v.item.background, form()), waits: () => v.item.background?.state === 'ready_for_review' && !v.item.background.manualOverride, showLive: () => revealPreview(v.id), toast: (title, text, tone) => v.on?.toast?.(title, text, sessionPlace(v.item), tone),
    changed: () => { if (view === v) renderLive(v.item, v.on); }, needsYou: () => v.on?.redraw?.()});
}
/** The live page's place in the card: the picture, or one line when it is in its own window. */
function livePart(v, card) {
  if (card.kind === 'receipt') dispatch(v, {type: 'done'});   // confirmed: the site's own thank-you page stays as a picture, nothing streams
  if (!card.live && v.state.kind !== 'still') return [];
  return isAway(v.id) ? [liveLine(v.id)] : [v.root];
}
// Why (A208, owner, 22 Dec 2026: "Let's have always the same button with the same name, that does the same thing"): while the form's page is open, one button in the band's corner, in every state:
// Watch live, and Hide while the picture shows. Nothing for a page that is gone, in its own window, or confirmed sent.
function watchButton(v, card) {
  if (!card.live || isAway(v.id) || v.state.kind === 'closed' || v.state.kind === 'still') return null;
  const on = streaming(v.state), go = button(on ? t('pagesCommon.hide') : t('helperFlow.watchLive'), 'secondary', () => (!on && card.kind === 'check' && v.on?.showCheck ? v.on.showCheck() : dispatch(v, {type: on ? 'hide' : 'watch'})), on ? '' : 'eye');
  go.classList.add('small-button', 'ss-watch');
  return go;
}
// The band's status, with the questions still open by name: the form's own list, or else the fields the page shows empty.
function statusOf(v, item, card, form, drafts) {
  const boxes = (v.facts?.left || []).map(box => box.label), listed = v.asks ? new Set(askedItems(form).map(one => keyOf(one.label))) : new Set();
  return drawerStatus({background: item.background, card, pressedAt: sendingSince(item.id), facts: v.facts, count: oneCount(form), names: openNames(form, {drafts, boxes, letter: letterDropped(item.background, form) || !!letterLeft(item.id)}),   // A135: the letter counts too
    pageLeft: !v.asks || !!v.asks.pageLeft() || boxes.some(label => !listed.has(keyOf(label)))});   // A259: "here" only while every question left has its row below
}
/** The marks on the live picture where fields are left, and the line that names those the list does not. `form`: the form's report. */
function paintMarks(v, card, form) {
  // Why (16 Dec 2026, owner approved the render): with fields left the marks are numbered as the banner names them, so the person sees which box is which.
  const left = card.marks ? (v.facts?.left || []) : [];
  v.marks.replaceChildren(...left.map((box, at) => {
    const mark = Object.assign(el('span', 'live-mark'), {title: box.label, style: `left:${box.x * 100}%;top:${box.y * 100}%;width:${box.w * 100}%;height:${box.h * 100}%`});
    if (card.show) mark.append(el('b', 'live-mark-n', String(at + 1)));
    return mark;
  }));
  // A card that asks in the drawer already lists those fields and ends with Send: the banner names only the others, without "press the page's Submit".
  const listed = new Set(card.asks || card.names ? askedItems(form).map(one => keyOf(one.label)) : []);
  const others = left.map((box, at) => ({label: box.label, text: `${at + 1} ${box.label}`})).filter(one => !listed.has(keyOf(one.label))), list = others.map(one => one.text).join(' · ');
  v.left.hidden = !(card.show && others.length);
  v.left.replaceChildren(...(v.left.hidden ? [] : [el('span', '', card.asks || card.names ? t('pagesReadyTab.alsoOnPage', {list}) : t('helperFlow.thingsLeft', {count: others.length, list}))]));
}
/** The band and what belongs right under it: the e-mailed code's box (the live page then only when asked for), and what was sent. */
function bandParts(v, item, card, status) {
  const code = v.codeStep, sent = status.kind === 'sent' && sentList(item, {redraw: () => { if (view === v) renderLive(v.item, v.on); }, toast: v.on?.toast});
  const live = code && !streaming(v.state) && !isAway(v.id) ? [] : livePart(v, card);
  return [holdNote(item.background), statusBand(status, {id: item.id, watch: code ? null : watchButton(v, card)}), code?.root, ...live, sent].filter(Boolean);
}
function drawCard(item, on = view?.on) {
  const form = on?.formState?.(item.id) || item.background, drafts = readyDrafts(item.background, form);
  const letter = letterDropped(item.background, form), named = askedItems(form).filter(one => !drafts.includes(one.label)).length + (letter ? 1 : 0);   // what the drawer's one list asks: the number said is the number of its rows
  const v = viewFor(item), openCount = openHere(form, v.typed).length, leftCount = leftClosed(form, v.typed).length + letterLeft(item.id);   // A135: a letter not ready is one more left
  const card = heldHere(v, item, {current: () => view === v, redraw: () => renderLive(v.item, v.on)}) || sessionCard(item, {facts: v.facts, asks: named, open: openCount, left: leftCount, closed: v.state.kind === 'closed', linkOff: shared.formsOpen?.linkOff, pageOpen: !!v.pageOpen, check: form?.check === true, count: oneCount(form)});
  v.card = card; v.item = item;
  holdTold(item.id, card.live === true);
  $('ss-decision').className = `ss-next tone-${card.tone}`;
  $('ss-next-title').textContent = card.title;
  // Why (18 Dec 2026, coordinator 27 and QA N17): clear the previous session ticker so it cannot overwrite the current session status or its last recovery time.
  const state = $('ss-next-state'); delete state.dataset.since; delete state.dataset.prefix; state.textContent = savedMeta(v);
  $('ss-stage').replaceChildren(...(card.pill ? [pill(card.pill[0], card.pill[1], {dot: true})] : []));   // none: its title says the state already
  $('ss-form-state').replaceChildren();
  v.root.dataset.frame = card.frame;
  v.root.classList.toggle('is-filling', card.kind === 'filling');
  lookForPage(v, card);
  if (card.live && card.kind !== 'held') checkPage(v, card.kind);   // a queued job has no page yet: nothing to ask main for
  const step = codeCard(v, item, card, {current: () => view === v, redraw: () => renderLive(v.item, v.on), problem: (...said) => v.on?.problem?.(...said)}), code = step.code;   // the site asks for the code it e-mailed
  drawStage(v);
  v.filling.hidden = !card.filling;
  v.filling.replaceChildren(el('span', 'spinner'), el('span', '', t('pagesShortSettings.m306', {"filling": card.filling})));
  paintMarks(v, step.marks, form);
  // A closed form keeps what it still asked the person, with a box to answer each (asked-list.js): the row's "answer 1 question" has its answer here.
  // A field written from here stays said ("Filled in the page") while the same form goes on, is reviewed or is ready (A01); a new question draws a new block.
  keepTyped(v);
  const asks = card.asks || card.names ? asksBlock(v, item, card, on) : KEEPS_USED.has(card.kind) && v.asks?.used?.() ? v.asks : null;
  v.asks = asks;
  // One band says the state (owner, 21 Dec 2026): the card's own sentence is in it, so it is not repeated under the picture.
  // Why-changed: "Use the page's own Submit" / "Reading the page…" stood under the picture (Claude review on #4832) — owner, 21 Dec 2026: the band says the state, everything happens in the app and Send is a later step.
  const status = card.status || codeStatus(statusOf(v, step.item, card, form, drafts), code);
  traceStatus(v, status.kind);
  bandShown(status);
  $('ss-next-title').textContent = status.title;   // the hidden heading says what the band says
  const day = asksIfSent(card) ? (v.day ||= sentDay(item)) : null;   // kept with the view: an edited day survives a redraw
  const review = !status.working && showsReview(item, card) ? answersOf(v) : null;
  const folded = !!asks && asks.left() === 0 && !asks.busyRows().length;   // all answered: the rows move into the Details fold (owner, 23 Dec 2026)
  drawInPlace($('ss-question'), [...bandParts(v, item, card, status), ...(review ? [review.root] : []), ...(day ? [day] : []), ...(asks && !folded ? [asks] : [])]);
  foldAnswered(folded ? asks : null);
  focusAsked(item, asks);
  paintFold(review || status.kind === 'ready' ? 0 : filledCount(form));
  checkOpens(v, step.opens, {find: v.on?.findCheck || on?.findCheck, current: () => view === v && !isAway(v.id), watch: found => { keepPlaceFor = found ? v.id : ''; dispatch(v, {type: 'watch'}); keepPlaceFor = ''; }});
  clearInterval(clock);
  if (card.kind === 'countdown' && !item.background.sendWaits && !item.background.answerCheck) clock = setInterval(() => { if (view?.id === item.id && view.card?.kind === 'countdown') { const head = $('ss-question').querySelector('.status-title'); if (head) head.textContent = liveCard(item.background, v.facts).title; } }, 1000);
  return card;
}
/**
 * Draw a hidden-browser session's card (renderNextStep hands background sessions here) -> the card drawn. on: {open, again, skip, unsure() (the buttons of a pressed Submit without a confirmation), problem(title, text), redraw(), toast(title, text, place, tone), formState(id)} the session's own actions; the last two feed a closed card's questions (passed in: importing them here closes an import cycle).
 * Submit presses the page's own sending button through main (liveSubmit), which reads the page again first.
 */
export function renderLive(shown, on) {
  const item = asReopening(shown);   // from the press on Continue, not only once the store has answered (renderer/reopening.js)
  if (!listening) { listening = true; window.pilot.onLiveEvent(liveEvent); window.pilot.onReview?.(report => { if (view?.id === report?.id) view.review?.follow(report); }); followWindow(fromWindow); }
  const card = drawCard(item, on);
  view.on = on;
  // Why (owner, 17 Dec 2026, via coordinator 27: "only the most relevant shows, the rest is hidden"): one primary button; the rest are in the ⋯ (pages/session-menu.js, from the same live-card.js liveButtons).
  const asks = viewFor(item).asks;
  const {row} = liveButtons(card), reviewed = showsReview(item, card) ? view.review : null;   // null while a Send is at work: no row is drawn then
  if (reviewed) row.splice(0, row.length, 'send');
  const settled = status => status.kind === 'sending' || status.kind === 'sent';
  const stop = () => {
    const node = button(t('pagesCommon.stop'), 'secondary', async event => { event.currentTarget.disabled = true; await window.pilot.liveStop(item.id); });
    const held = stopHeldFor(item.id);   // A129: Stop takes Continue's place, so the second click of a double click must not reach it
    if (held) { node.disabled = true; setTimeout(() => { node.disabled = false; }, held); }
    return node;
  };
  // Why (A94, 21 Dec 2026, seen live): the press is marked at once, not once main answers, so no redraw in between draws a pressable Send again; a refusal unmarks it. While it is on its way the band says the step and no button is drawn.
  const press = async (act) => {
    markSending(item.id);
    renderLive(item, view.on);
    revealPreview(item.id, false, true);   // the person sees what goes on (owner, 22 Dec 2026); the page is not scrolled, so nothing moves under the press
    document.dispatchEvent(new Event('ready-sending'));
    const ok = await act().catch(error => { on.problem(t('pagesJobs.notSubmitted'), error.message || t('pagesCommon.tryAgain')); return false; });
    if (ok) return;
    endSending(item.id);
    document.dispatchEvent(new Event('ready-sending'));
    if (view?.id === item.id) renderLive(view.item, view.on);
  };
  const submit = () => button(t('pagesSession.submit'), 'primary', () => press(async () => {
    pressed('send', item.id);
    const result = await window.pilot.liveSubmit(item.id);
    if (!result?.ok) on.problem(t('pagesJobs.notSubmitted'), result?.error || t('pagesCommon.tryAgain'));
    return !!result?.ok;
  }));
  // Ready to send: Send, on once the answers above were read from the page with nothing required left; it sends those (ready-drawer.js).
  const send = () => Object.assign(button(t('pagesNextStep.buttonReviewSend'), 'primary', () => { const v = view; return stillReady(v, item.id) ? press(async () => (await sendRead(v, on.problem)).ok) : null; }, 'send'), {disabled: !canSend(reviewed)});
  const goOnWords = buttonOf(['Continue']);   // the row's own words for a closed form (next-step.js)
  // Continue (a closed form): the press turns it off until main answers; a refusal says why and the card stays as it was.
  const again = () => button(goOnWords, 'primary', async event => { event.currentTarget.disabled = true; noteContinue(item.id); await on.again?.(); });
  // Show it: the same held page, large, the fields left numbered and named (owner, 16 Dec 2026, approved as rendered); the person clicks and types on it as in the small view.
  const onPage = step => () => button(buttonOf([step]), 'primary', () => revealPreview(item.id, true));
  // Why (A202, 22 Dec 2026; 23 Dec): the button opened the form at its top. It goes to the one box left by name (that folds our panel off it, extension/panel-yield.js), and with nothing left to the page's sending button.
  const finishForm = () => button(card.full ? buttonOf(['ReviewSubmit']) : t('pagesSession.finishLive'), 'primary', () => {
    if (card.full) { revealPreview(item.id, true); window.pilot.liveShowSend?.(item.id); return; }   // nothing left: the page opens at its own sending button
    const items = askedItems(on.formState?.(item.id) || item.background), [left] = items, name = view?.facts?.left?.[0]?.label || left?.label;
    if (name && on.showInPage) on.showInPage(name, items.find(one => one.label === name)?.place); else revealPreview(item.id, true);
  }, 'eye');
  // In the row, Open in my browser is the one way on of a form our servers filled or whose form was never found; a closed one goes on here.
  const open = () => button(t('pagesSession.openBrowser'), ['served', 'noform', 'held'].includes(card.kind) ? 'primary' : 'secondary', on.open, 'external');
  // Fill it again on a closed form that still asks something: a page found open after all takes the answers in place (pages/held-answer-press.js, A01); a page that is gone keeps each answer by the app's own judgment (lib/answer-keeping.js: saved for next time, or with this form), then the form
  // is filled again in the background from its kept copy (lib/fill-again.js: it stops at Ready, nothing is pressed).
  const carryOn = () => button(goOnWords, 'primary', async event => {
    const pressed = event.currentTarget, open = view, given = asks.answers().filter(one => (one.picks ? one.picks.length : one.value));
    noteContinue(item.id);
    pressed.disabled = true;   // with nothing answered it still fills the form again: what is left is asked on the new page
    const inPage = given.length && answersInPage(item) ? await answerInPage(item, given, on) : 'gone';
    const taken = one => keepDraft(open, item, one.question, null, 'placed', one.value);   // saved or in the page: no draft any more (A112)
    if (inPage !== 'gone') { if (inPage === 'done') given.forEach(taken); pressed.disabled = inPage === 'done'; return; }
    const typed = given.filter(each => !each.picks && !each.choose);   // this form's own options, and a consent the person pressed, are never kept as an answer (Claude review on #5041): they are asked again
    if (!await keepAnswers(typed, on, item)) { pressed.disabled = false; return; }   // kept by the app's own judgment, no question (owner, 22 Dec 2026)
    typed.forEach(taken);
    await on.again?.();
  });
  // A closed form's Answer (A140): brings the person to the first empty box; it answers nothing itself.
  const answerHere = () => button(buttonOf(['AnswerNamed']), 'primary', () => {
    const [next] = openHere(on?.formState?.(item.id) || item.background, view.typed), input = asks.answers().find(one => one.question === next?.label)?.input;
    input?.scrollIntoView?.({block: 'center'});
    input?.focus?.();
  });
  const draw = {stop, submit, send, sendLater, fillAgain: again, signIn: onPage('SignIn'), finishForm, removeJob: () => button(buttonOf(['PostingClosed']), 'primary', () => on.skip?.()), cancelRun: () => button(buttonOf(['CancelRun']), 'primary', () => on.cancel?.()), openBrowser: open, sent: () => on.sent(), unsure: () => on.unsure(), continueFilling: carryOn, answerHere,
    renewLinkedin: () => button(t('pagesLinkedinServices.renewLabel'), 'primary', () => on.renewLinkedin?.()),
    lookAtForm: () => button(buttonOf(['Refused']), 'primary', () => revealPreview(item.id, true)), wasNotSent: () => button(t('pagesApplying.itWasNotSent'), 'secondary', () => on.notSent?.())};
  // While the app opens or sends, the band says so: no button that looks like the next step (owner, 21 Dec 2026: "\"continue\" loads forever").
  // Why (A209, 22 Dec 2026): the button went away on the press and the small icons slid under the pointer. So while an answer is awaited a button that cannot be pressed holds its place, with a spinner; the card of a form our server keeps open names that button itself (held-card.js heldBusy).
  Object.assign(draw, heldButtons(view, {watch: () => dispatch(view, {type: 'watch'}), show: () => revealPreview(item.id, true), problem: on.problem}));
  const now = card.status ? {} : drawerStatus({background: item.background, card, pressedAt: sendingSince(item.id)});
  const code = view.codeStep, actions = code?.root ? codeButtons(view, code, {current: () => view?.id === item.id, redraw: () => renderLive(view.item, view.on), problem: on.problem, watch: type => dispatch(view, {type})}) : now.busy || code?.sending ? [busyButton(t(card.kind === 'receipt' ? 'pagesApplying.receiptSaving' : 'pagesApplying.sendingButton'))]
    : reopening(item.id) || sending(item.id) || settled(now) ? [] : row.filter(name => name !== 'hint').flatMap(name => [].concat(draw[name]()));
  drawActions($('ss-actions'), actions);
  paintIconActions(item);
  paintEnding(item);
  return card;
}

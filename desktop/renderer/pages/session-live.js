// The Applying card of a hidden-browser session becomes its live page (spec 2026-10-27-background-apply-execution, step B; owner's live view design,
// 28 Oct 2026, mockup https://claude.ai/artifact/Lq3MeVUtavGRm8W2sZekPS): a Live strip (address, zoom, Expand), the page's picture with the required
// fields still empty framed, a note line, then the actions. Four states: Filling, A bot check needs you, Review, Ready to submit. Pictures, the page's
// facts and the dropdown/file asks come from main's 'liveEvent' (lib/live-view-handlers.js); the person's mouse and keys go back as liveInput.
// Guard: test/unit/renderer/session-live.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, liveDot, pill} from '../components.js';
import {icon} from '../icons.js';
import {$} from './core.js';
import {actionButton, drawActions} from './action-row.js';
import {shared} from './shared.js';
import {keyMessage, liveButtons, liveCard, recoveryLabel, toPage} from '../live-card.js';
import {onLeaveView} from './view-leave.js';
import {START, step, streaming} from '../live-view-state.js';
import {createLagMeter, createPictureSink, stageState} from '../live-frames.js';
import {plainError} from '../run-warnings.js';
import {askedList} from './asked-list.js';
import {askedItems, shortQuestion, readyDrafts} from '../asked-items.js';
import {keyOf} from '../question-filter.js';
import {NO_PLACE, sessionPlace} from '../targets.js';
import {markSending, sending} from '../ready-sending.js';
import {asReopening, reopening} from '../reopening.js';
import {answersInPage} from '../answers-in-page.js';
import {buttonOf} from '../next-step.js';
import {answerInPage} from './held-answer-press.js';

const ZOOMS = [50, 75, 100, 125, 150];

let view = null;   // the one open live view: {id, root, img, marks, ask, w, h, facts, zoom, card, item, on}
let listening = false;
let opening = null;   // the session whose Show in a window is opening (one at a time)
let clock = 0;   // the once-a-second redraw of the title while a card counts down; one at most

// The session's live view, built once per session and kept across redraws (its picture never reloads while the card redraws).
/** Expand or collapse the live page (its Expand button and Show it); the button's icon follows. */
function setExpanded(v, on) {
  v.root.classList.toggle('is-expanded', on);
  v.expand.replaceChildren(icon(on ? 'collapse' : 'maximize'));
}
// Why (18 Dec 2026, QA N04): a checklist shortcut and Show it both reveal the current picture, keeping the same page and its input state.
function revealPreview(id, expand = false) {
  const current = view;
  if (current?.id !== id || !current.card?.live || current.state.kind === 'closed') return;
  dispatch(current, {type: 'watch'});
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

function viewFor(item) {
  if (view?.id === item.id) return view;
  closeLive();
  const img = Object.assign(el('img', 'live-img'), {alt: t('pagesFinalLabels.livePage'), draggable: false});
  const marks = el('div', 'live-marks'), page = el('div', 'live-page'), screen = el('div', 'live-screen'), strip = el('div', 'live-strip');
  const empty = el('div', 'live-empty');
  const ask = el('div', 'live-ask'), filling = el('div', 'live-filling'), zoomText = el('span', 'live-zoom-text', '100%'), address = el('span', 'live-url', '');
  ask.hidden = true; filling.hidden = true;
  page.append(img, marks);
  screen.append(empty, page);
  screen.tabIndex = 0;
  const stage = el('div', 'live-stage');   // the strip and an ask stay put while the picture scrolls
  stage.append(screen, filling, ask);
  const zoomButton = (text, label, step) => Object.assign(el('button', 'secondary live-zoom', text), {ariaLabel: label, onclick: () => setZoom(step)});
  const expand = el('button', 'secondary live-zoom with-icon', icon('maximize'));
  expand.ariaLabel = t('pagesFinalLabels.expand');
  expand.onclick = () => setExpanded(view, !root.classList.contains('is-expanded'));
  const hide = Object.assign(el('button', 'secondary live-zoom', t('pagesCommon.hide')), {ariaLabel: t('pagesSession.hideLive'), onclick: () => dispatch(mine, {type: 'hide'})});
  strip.append(liveDot('live'), el('b', '', t('pagesSession.live')), address, el('span', 'live-gap'), zoomButton('−', t('pagesFinalLabels.zoomOut'), -1), zoomText, zoomButton('+', t('pagesFinalLabels.zoomIn'), 1), expand, hide);
  const left = el('div', 'alert tone-warn live-left');   // "2 things left: 1 … · 2 …" while fields are the person's (card.show)
  left.hidden = true;
  const root = el('div', 'live-view');
  root.append(strip, left, stage);
  // state: what the view is doing (renderer/live-view-state.js, its one owner); checked: the card kind whose page was last asked about (livePage); drawn: the stage last drawn.
  view = {id: item.id, root, img, marks, ask, filling, address, zoomText, screen, page, empty, expand, left, w: 0, h: 0, facts: null, zoom: 100, item, state: START, checked: '', drawn: ''};
  const mine = view;
  const lag = createLagMeter();
  let reported = Date.now();
  // Pictures reach the image only through the sink: the newest, once per display refresh (renderer/live-frames.js).
  mine.pictures = createPictureSink(img, requestAnimationFrame, message => {
    if (view !== mine || !streaming(mine.state)) return;   // a picture still in flight after Hide is not shown
    if (message.w && message.h) { mine.w = message.w; mine.h = message.h; }
    if (mine.state.kind === 'opening') dispatch(mine, {type: 'picture'});   // the first painted picture ends the placeholder
    lag.record(message.at);
    if (Date.now() - reported > 10000) { reported = Date.now(); window.pilot.uiLog('live view: picture age at paint (ms) and pictures a second', lag.take()).catch(() => {}); }   // the app log has the numbers when it feels slow
  });
  wireInput(view);
  drawStage(view);
  return view;
}
// The stage for the view's state (stageState): the picture, or a note saying what is going on; never a broken image. Drawn again only when it changes, so a press is not lost to a redraw.
function drawStage(v) {
  const state = stageState({kind: v.state.kind, note: v.state.note, input: !!v.card?.input});
  // One way to the page (via coordinator 27, 20 Dec 2026): where the card's main button opens it, Watch live did the same, only smaller. A failed open keeps it: its note names it.
  const step = v.card?.asks ? '' : v.card?.kind === 'check' ? 'SolveCheck' : {signIn: 'SignIn', finishForm: 'FinishForm'}[v.card?.step] || '';   // a card with questions: its main button is an answer, so Watch live stays
  if (state.kind === 'off' && !v.state.note && step) Object.assign(state, {action: '', text: t('pagesReadyTab.liveByButton', {button: buttonOf([step])})});
  v.address.textContent = plainError(v.facts?.address || '');
  const key = JSON.stringify(state);
  if (key === v.drawn) return;
  v.drawn = key;
  v.root.classList.toggle('is-empty', state.kind !== 'picture');
  v.root.dataset.stage = state.kind;
  if (state.kind === 'picture') { v.empty.replaceChildren(); return; }
  const lead = state.kind === 'waiting' ? el('span', 'spinner') : icon(state.kind === 'off' ? 'eye' : 'alert');
  const words = el('div', 'live-empty-words');
  words.append(el('b', 'live-empty-title', state.title), el('p', 'muted small', state.text));
  const parts = [lead, words];
  if (state.action) parts.push(button(state.action, 'secondary', () => dispatch(v, {type: 'watch'}), 'eye'));
  v.empty.replaceChildren(...parts);
}
// Every change of the view's state goes through here (renderer/live-view-state.js step); its effect is main's open (liveOpen, tagged with the ask's number) or close.
// The view of another session was already closed when this one was built (viewFor), so one streams at a time.
function dispatch(v, event) {
  const {state, effect} = step(v.state, event), wasClosed = v.state.kind === 'closed';
  v.state = state;
  if (effect === 'open') {
    const ask = state.ask;
    Promise.resolve().then(() => window.pilot.liveOpen(v.id)).then(result => result || {ok: false}, error => ({ok: false, error: plainError(String(error?.message || error))}))
      .then(result => { if (view === v) dispatch(v, {type: 'answer', ask, ok: !!result.ok, closed: !!result.closed, error: result.error || '', filling: v.card?.kind === 'filling'}); });
  }
  if (effect === 'close') { window.pilot.liveClose(v.id); v.pictures.clear(); }
  if (!streaming(state) && v.root.classList.contains('is-expanded')) { v.root.classList.remove('is-expanded'); v.expand.replaceChildren(icon('maximize')); }   // Expand's Collapse lives in the Live strip, hidden now
  v.root.classList.toggle('is-watching', streaming(state));
  drawStage(v);
  if (view === v && v.on && wasClosed !== (state.kind === 'closed')) (v.on.redraw || (() => renderLive(v.item, v.on)))();   // the page found gone (or back): the card, its buttons and the list under it follow
}
// Whether the hidden page exists, asked once per card kind (review, ready, a check…), never per redraw (lib/live-view-handlers.js livePage). A filling job is not asked:
// its page may open a moment after the card is drawn, and a new fill may bring back a page that was closed.
function checkPage(v, kind) {
  if (v.checked === kind) return;
  v.checked = kind;
  if (kind === 'filling') { dispatch(v, {type: 'filling'}); return; }
  readLivePage(v).catch(error => window.pilot.uiLog('live view: the page check failed', {error: String(error?.message || error)}).catch(() => {}));   // Watch live is still offered; its own answer says why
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
function setZoom(step) {
  if (!view) return;
  view.zoom = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(view.zoom) + step))];
  view.page.style.width = `${view.zoom}%`;
  view.zoomText.textContent = `${view.zoom}%`;
}
// The person's mouse, wheel and keys on the picture go to the page as theirs; while the fill runs they wait (the card says so).
const nativePasteKey = event => !event.altKey && (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v')
  || (event.shiftKey && event.key === 'Insert'));
function wireInput(v) {
  const send = message => { if (v.card?.input) window.pilot.liveInput(v.id, message); };
  const mouse = type => event => {
    if (!v.w || !v.h) return;
    const at = toPage(event.clientX, event.clientY, v.img.getBoundingClientRect(), v.w, v.h);
    send({t: 'mouse', type, ...at, button: type === 'mouseMoved' ? 'none' : 'left', buttons: event.buttons, clickCount: type === 'mouseMoved' ? 0 : 1});
  };
  let moved = 0;
  v.img.addEventListener('mousedown', event => { v.screen.focus(); mouse('mousePressed')(event); });
  v.img.addEventListener('mouseup', mouse('mouseReleased'));
  v.img.addEventListener('mousemove', event => { if (Date.now() - moved > 50) { moved = Date.now(); mouse('mouseMoved')(event); } });
  v.img.addEventListener('wheel', event => {
    if (!v.card?.input || !v.w) return;
    event.preventDefault();
    const at = toPage(event.clientX, event.clientY, v.img.getBoundingClientRect(), v.w, v.h);
    send({t: 'mouse', type: 'mouseWheel', ...at, deltaX: event.deltaX, deltaY: event.deltaY});
  }, {passive: false});
  v.screen.addEventListener('keydown', event => { if (v.card?.input && !event.metaKey && !nativePasteKey(event)) { event.preventDefault(); send(keyMessage(event)); } });
  v.screen.addEventListener('keyup', event => { if (v.card?.input && !event.metaKey && !nativePasteKey(event)) { event.preventDefault(); send(keyMessage(event, true)); } });
  v.screen.addEventListener('paste', event => {
    if (!v.card?.input || !streaming(v.state) || event.target !== v.screen) return;
    const text = event.clipboardData?.getData('text/plain');
    if (!text) return;
    event.preventDefault();
    send({t: 'paste', text});
  });
}
// The page asked for a choice the hidden browser cannot draw: a dropdown's list, or a file. The person answers here; nothing is picked for them.
function showAsk(v, message) {
  const done = () => { v.ask.hidden = true; v.ask.replaceChildren(); };
  if (message.kind === 'select') {
    const list = Object.assign(el('select', 'live-ask-list'), {size: Math.min(8, Math.max(2, message.options.length)), ariaLabel: message.label || t('pagesSession.chooseOne')});
    list.append(...message.options.map(option => Object.assign(el('option', '', option.label || option.value), {value: option.value, disabled: option.disabled, selected: option.value === message.value})));
    list.onchange = () => { window.pilot.liveInput(v.id, {t: 'choose', id: message.id, value: list.value}); done(); };
    v.ask.replaceChildren(el('b', '', message.label || t('pagesSession.chooseOne')), list, Object.assign(el('button', 'secondary', t('pagesCommon.cancel')), {onclick: done}));
  } else {
    const answer = choice => () => { window.pilot.liveInput(v.id, {t: 'file', id: message.id, choice}); done(); };
    v.ask.replaceChildren(el('b', '', t('pagesSession.pageFile')), Object.assign(el('button', 'primary', t('pagesSession.yourCv')), {onclick: answer('cv')}),
      Object.assign(el('button', 'secondary', t('pagesSession.chooseFile')), {onclick: answer('pick')}), Object.assign(el('button', 'secondary', t('pagesCommon.cancel')), {onclick: answer('')}));
  }
  v.ask.hidden = false;
}
function updateSaved(v, at) {
  if (!Number.isFinite(at) || (v.savedAt !== undefined && at <= v.savedAt)) return;
  v.savedAt = at;
  const state = $('ss-next-state');
  state.textContent = savedMeta(v);
}
const savedMeta = v => [v.card?.meta, recoveryLabel(v.savedAt)].filter(Boolean).join(' · ');
// One event from main for the open view: a picture, the page's facts, or an ask.
export function liveEvent({session, message} = {}) {
  if (!view || session !== view.id || !message) return;
  if ((message.kind === 'first' || message.kind === 'frame') && !streaming(view.state)) return;
  if (message.kind === 'first') view.pictures.first(message);
  else if (message.kind === 'frame') view.pictures.frame(message);
  else if (message.kind === 'paste-rejected' && streaming(view.state)) {
    const hint = message.reason === 'number' ? 'pagesReadyTab.pastePlainNumber' : 'pagesReadyTab.pasteFocusField';
    view.on?.toast?.(t('pagesReadyTab.pasteRejected'), t(hint), NO_PLACE.itself, 'warn');
  } else if (message.kind === 'saved') updateSaved(view, message.savedAt);
  else if (message.kind === 'needs') {
    view.facts = message;
    renderLive(view.item, view.on);   // Submit turns on, a count changes: the actions follow the page
  } else if (message.kind === 'closed') {
    view.checked = '';   // the next draw asks main whether the page is still there
    dispatch(view, {type: 'dropped'});
    renderLive(view.item, view.on);
  } else if (message.kind === 'select' || message.kind === 'file') showAsk(view, message);
}
/** Close the open live view (another session shown, or none): the stream stops in main. */
export function closeLive() {
  shared.liveMenu = null;
  clearInterval(clock);
  if (!view) return;
  window.pilot.liveClose(view.id);
  view.pictures.clear();
  view = null;
}
onLeaveView('sessions', closeLive);   // Why (2026-10-28, B follow-up 1): going to another page closes the stream too, not only drawing another session
const button = actionButton;
const KEEPS_USED = new Set(['filling', 'review', 'ready']);   // the card kinds a written field's "Filled in the page" stays on
/**
 * What the person typed in the drawer's boxes belongs to the open view (one per session), not to a block: a redraw while they type or while one field is written, or a card between that asks nothing
 * (the run going on, a bot check), never empties a box (A01: ae's journey; Codex review on #4971).
 */
const keepTyped = v => { v.typed = {...v.typed, ...Object.fromEntries((v.asks?.answers() || []).map(one => [one.question, one.value]))}; };
// Why (Claude review on #4903): a held form's drawer is drawn again on every page event, and a new list would empty what the person typed; the same questions keep the same list.
function asksBlock(v, item, card, on) {
  const state = on?.formState?.(item.id) || item.background, key = [item.id, card.kind, !!card.names, JSON.stringify(askedItems(state))].join('\n');
  if (v.asks && v.asksKey === key) return v.asks;
  v.asksKey = key;
  v.given ||= [];   // what was written into this form so far, for the one keep question after the last answer
  // A held page takes each answer as it is given; the run goes on after the last one. A closed form's answers go in with Fill it again.
  const write = answersInPage(item) && card.kind !== 'closed' ? async (asked, answer, {last}) => {
    const given = [{question: asked.label, ...answer}], earlier = v.given;
    v.given = last ? [] : answer.value !== undefined ? [...earlier, ...given] : earlier;   // the last answer's keep question is about all of them; a question the form asks later starts a new one (Claude review on #5006). A tick is for this form only: never in the keep question
    const result = await answerInPage(item, given, on, undefined, {more: !last, earlier});
    if (result !== 'done') v.given = earlier;
    return result;
  } : null;
  return askedList(state, {write, namesOnly: !!card.names, showInPage: label => on.showInPage?.(label), typed: v.typed});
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

function drawCard(item, on = view?.on) {
  const form = on?.formState?.(item.id) || item.background, drafts = readyDrafts(item.background, form);
  const named = askedItems(form).filter(one => !drafts.includes(one.label)).length;   // what the drawer's one list asks: the number said is the number of its rows
  const v = viewFor(item), card = liveCard(item.background || {}, v.facts, {asks: named, note: item.note || '', stuck: item.stuck, linkOff: shared.formsOpen?.linkOff, cancelling: !!item.cancelling, inWindow: item.stage === 'window', closed: v.state.kind === 'closed', takes: answersInPage(item)});
  v.card = card; v.item = item;
  $('ss-decision').className = `ss-next tone-${card.tone}`;
  $('ss-next-title').textContent = card.title;
  // Why (18 Dec 2026, coordinator 27 and QA N17): clear the previous session ticker so it cannot overwrite the current session status or its last recovery time.
  const state = $('ss-next-state'); delete state.dataset.since; delete state.dataset.prefix; state.textContent = savedMeta(v);
  $('ss-stage').replaceChildren(...(card.pill ? [pill(card.pill[0], card.pill[1], {dot: true})] : []));   // none: its title says the state already
  $('ss-form-state').replaceChildren();
  v.root.dataset.frame = card.frame;
  v.root.classList.toggle('is-filling', card.kind === 'filling');
  if (card.live) checkPage(v, card.kind);   // a queued job has no page yet: nothing to ask main for
  drawStage(v);
  v.filling.hidden = !card.filling;
  v.filling.replaceChildren(el('span', 'spinner'), el('span', '', t('pagesShortSettings.m306', {"filling": card.filling})));
  // Why (16 Dec 2026, owner approved the render): with fields left the marks are numbered as the banner names them, so the person sees which box is which.
  const left = card.marks ? (v.facts?.left || []) : [];
  v.marks.replaceChildren(...left.map((box, at) => {
    const mark = Object.assign(el('span', 'live-mark'), {title: box.label, style: `left:${box.x * 100}%;top:${box.y * 100}%;width:${box.w * 100}%;height:${box.h * 100}%`});
    if (card.show) mark.append(el('b', 'live-mark-n', String(at + 1)));
    return mark;
  }));
  // A card that asks in the drawer already lists those fields and ends with Send: the banner names only the others, without "press the page's Submit".
  const listed = new Set(card.asks || card.names ? askedItems(on?.formState?.(item.id) || item.background).map(one => keyOf(one.label)) : []);
  const others = left.map((box, at) => ({label: box.label, text: `${at + 1} ${box.label}`})).filter(one => !listed.has(keyOf(one.label))), list = others.map(one => one.text).join(' · ');
  v.left.hidden = !(card.show && others.length);
  v.left.replaceChildren(...(v.left.hidden ? [] : [el('span', '', card.asks || card.names ? t('pagesReadyTab.alsoOnPage', {list}) : t('helperFlow.thingsLeft', {count: others.length, list}))]));
  // While Show in a window opens (7-8 s measured), a busy line under the title says what happens (owner approved the render, 17 Dec 2026).
  const busy = opening === item.id ? [el('p', 'muted small live-busy')] : [];
  busy[0]?.append(el('span', 'spinner'), el('span', '', t('helperFlow.windowBusy')));
  // A closed form keeps what it still asked the person, with a box to answer each (asked-list.js): the row's "answer 1 question" has its answer here.
  // A field written from here stays said ("Filled in the page") while the same form goes on, is reviewed or is ready (A01); a new question draws a new block.
  keepTyped(v);
  const asks = card.asks || card.names ? asksBlock(v, item, card, on) : KEEPS_USED.has(card.kind) && v.asks?.used?.() ? v.asks : null;
  v.asks = asks;
  drawInPlace($('ss-question'), [...busy, ...(card.live ? [v.root] : []), el('p', 'rich-p muted small', card.note), ...(asks ? [asks] : [])]);
  focusAsked(item, asks);
  clearInterval(clock);
  if (card.kind === 'countdown') clock = setInterval(() => { if (view?.id === item.id && view.card?.kind === 'countdown') $('ss-next-title').textContent = liveCard(item.background, v.facts).title; }, 1000);
  return card;
}
/**
 * Draw a hidden-browser session's card (renderNextStep hands background sessions here) -> the card drawn. on: {open, again, skip, unsure() (the buttons of a pressed Submit without a confirmation), problem(title, text), redraw(), toast(title, text, place, tone), formState(id)} the session's own actions; the last two feed a closed card's questions (passed in: importing them here closes an import cycle).
 * Submit presses the page's own sending button through main (liveSubmit), which reads the page again first.
 */
export function renderLive(shown, on) {
  const item = asReopening(shown);   // from the press on Continue, not only once the store has answered (renderer/reopening.js)
  if (!listening) { listening = true; window.pilot.onLiveEvent(liveEvent); }
  shared.liveMenu = null;   // only the card drawn now fills the drawer's ⋯: a pressed Submit (unsure), a wait or a closed card offers none (Claude review on #4832)
  const card = drawCard(item, on);
  shared.liveAsks = card.asks ? item.id : null;
  view.on = on;
  // Why (owner, 17 Dec 2026, via coordinator 27: "only the most relevant shows, the rest is hidden"): one primary button; the rest go into the drawer's ⋯ (live-card.js liveButtons says which).
  const asks = viewFor(item).asks;
  const {row, menu} = liveButtons(card, {window: !!on.window});
  const stop = () => button(t('pagesCommon.stop'), 'secondary', async event => { event.currentTarget.disabled = true; await window.pilot.liveStop(item.id); });
  // A redraw while its Submit is on its way keeps Sending…, disabled (ready-sending.js; Codex review on #4917).
  const submit = () => (sending(item.id) ? Object.assign(button(t('pagesNextStep.lineSending'), 'primary', () => {}), {disabled: true}) : button(t('pagesSession.submit'), 'primary', async event => {
    const pressed = event.currentTarget;
    pressed.disabled = true;
    const result = await window.pilot.liveSubmit(item.id).catch(error => ({ok: false, error: error.message}));
    if (!result?.ok) { pressed.disabled = false; on.problem(t('pagesJobs.notSubmitted'), result?.error || t('pagesCommon.tryAgain')); return; }
    // Why (owner, 18 Dec 2026, via coordinator 27, "Only forward": "I expect it to stay there while it's being sent"): pressed, it says Sending… here and on its Ready to send row, in the same words (the next step catalog), until the page answers.
    pressed.textContent = t('pagesNextStep.lineSending');
    markSending(item.id);
    document.dispatchEvent(new Event('ready-sending'));
  }));
  const goOnWords = buttonOf([card.kept ? 'Continue' : 'FillAgain']);   // the row's own words for a closed form (next-step.js)
  // Fill it again (a closed form): the press turns it off until main answers; a refusal says why and the card stays as it was.
  const again = () => button(goOnWords, 'primary', async event => { event.currentTarget.disabled = true; await on.again?.(); });
  // Show it: the same held page, large, the fields left numbered and named (owner, 16 Dec 2026, approved as rendered); the person clicks and types on it as in the small view.
  const onPage = step => () => button(buttonOf([step]), 'primary', () => revealPreview(item.id, true));
  // No Submit to press: what to do instead stays said ("Use the page's own Submit", "After the check, use the page's own Submit", "Reading the page…"; Claude review on #4832).
  const hint = () => el('span', 'muted small live-hint', card.submit.hint);
  // In the row, Open in my browser is the one way on of a form our servers filled (primary), and the second way of a closed one (secondary).
  const open = () => button(t('pagesSession.openBrowser'), ['served', 'noform'].includes(card.kind) ? 'primary' : 'secondary', on.open, 'external');
  // Fill it again on a closed form that still asks something: a page found open after all takes the answers in place (pages/held-answer-press.js, A01); a page that is gone keeps each answer like a Needs-you answer, then the form
  // is filled again in the background from its kept copy (lib/fill-again.js: it stops at Ready, nothing is pressed).
  const carryOn = () => button(goOnWords, 'primary', async event => {
    const pressed = event.currentTarget, given = asks.answers().filter(one => (one.picks ? one.picks.length : one.value));
    pressed.disabled = true;   // with nothing answered it still fills the form again: what is left is asked on the new page
    const inPage = given.length && answersInPage(item) ? await answerInPage(item, given, on) : 'gone';
    if (inPage !== 'gone') { pressed.disabled = inPage === 'done'; return; }
    for (const one of given.filter(each => !each.picks)) {   // this form's own options are never kept as an answer (Claude review on #5041): they are asked again
      const kept = await Promise.resolve(window.pilot.rememberAnswer(one.question, one.value)).catch(error => ({ok: false, error: String(error?.message || error)}));
      if (!kept?.ok) { pressed.disabled = false; on.toast?.(t('pagesReadyTab.answerNotSaved'), kept?.error || t('pagesCommon.tryAgain'), sessionPlace(item), 'bad'); return; }
    }
    await on.again?.();
  });
  // The next thing asked, by name: the press goes to its control, it answers nothing itself.
  // It brings the person to the next question and never ticks: a second press where Answer had been would accept an agreement nobody read. Only the page can take what is left (a file, several answers): the one button opens it; an agreement not known whole opens at its box.
  const answerNext = () => {
    const next = asks?.next();
    if (!next) return [];
    if (next.kind === 'page') return onPage('FinishForm')();
    if (next.onPage) return button(t('pagesSession.openInForm'), 'primary', () => on.showInPage?.(next.question));
    return button(next.kind === 'tick' ? t('pagesPipeline.readTick') : t('pagesPipeline.answerOne', {name: shortQuestion(next.question)}), 'primary', () => { const now = asks.next() || next; now.input?.scrollIntoView?.({block: 'center'}); now.input?.focus?.(); });
  };
  const draw = {stop, submit, fillAgain: again, solveCheck: onPage('SolveCheck'), signIn: onPage('SignIn'), finishForm: onPage('FinishForm'), removeJob: () => button(buttonOf(['PostingClosed']), 'primary', () => on.skip?.()), hint, openBrowser: open, sent: () => on.sent(), unsure: () => on.unsure(), continueFilling: carryOn, answerNext,
    renewLinkedin: () => button(t('pagesLinkedinServices.renewLabel'), 'primary', () => on.renewLinkedin?.())};
  const opens = () => { const node = button(buttonOf([item.background.kept ? 'Continue' : 'FillAgain']), 'primary', () => {}); node.disabled = true; node.setAttribute('aria-busy', 'true'); return node; };
  const actions = reopening(item.id) ? [opens()] : row.flatMap(name => [].concat(draw[name]()));
  const items = {
    openBrowser: {label: t(card.asks ? 'pagesPipeline.openBrowserAgain' : 'pagesSession.openBrowser'), icon: 'external', run: on.open},
    showIt: {label: t('helperFlow.showIt'), icon: 'maximize', run: () => { setExpanded(view, true); view.screen.focus(); }},
    skip: {label: t('pagesCommon.skipRole'), run: on.skip},
    renewLinkedin: {label: t('pagesLinkedinServices.renewLabel'), run: () => on.renewLinkedin?.()},
    // Show in a window (owner, 17 Dec 2026: "Ship it" on the render): first in the ⋯, only on a held form with fields left; while it opens it reads "Opening the window…" and is off.
    showWindow: {label: t(opening === item.id ? 'helperFlow.windowOpening' : 'helperFlow.showWindow'), icon: 'maximize', disabled: opening === item.id, run: async () => {
      opening = item.id; renderLive(item, on);
      const result = await on.window().catch(error => ({ok: false, error: error.message}));
      opening = null;
      if (!result?.ok) { on.problem(t('helperFlow.windowFailed'), result?.error || t('pagesCommon.tryAgain')); if (view?.id === item.id) renderLive(item, on); }
    }},
  };
  const more = menu.map(name => items[name]);
  view.more = more;
  // Why (owner, 17 Dec 2026, via coordinator 27; ar): the drawer's own ⋯ (#ss-more, pages/session-log.js detailMenu) shows these first, so there is one menu, not two; a card with none (a wait, a pressed Submit) leaves it empty.
  if (more.length) shared.liveMenu = {id: item.id, items: more};
  drawActions($('ss-actions'), actions);
  return card;
}

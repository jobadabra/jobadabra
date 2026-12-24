// The live page as it is drawn: its strip (address, zoom, the buttons its owner gives), the picture, and the person's mouse and keys on it. One builder for the drawer (session-live.js) and the page's
// own window (live-window.js), so the same form looks and behaves the same in both (owner, 21 Dec 2026: "opening in a new/separate window. But preserving the state").
// Invariants: pictures reach the image only through the sink (renderer/live-frames.js); the person's input is sent only while its owner takes it (`takes()`); nothing is picked for them.
// Guard: test/unit/renderer/live-stage.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, liveDot} from '../components.js';
import {icon} from '../icons.js';
import {plainError} from '../run-warnings.js';
import {keyMessage, toPage} from '../live-card.js';
import {createLagMeter, createPictureSink, createQuietWatch, createSteadyGate, quietWhileShown, stageState, wheelGoesToPage} from '../live-frames.js';

const ZOOMS = [50, 75, 100, 125, 150];

/**
 * `id`: the session; `buttons`: the strip's own, after the zoom; `takes()`: the page takes the person's input now; `streams()`: pictures count now; `onPicture()`: one was painted.
 * -> {id, root, img, marks, ask, filling, address, zoomText, screen, page, empty, left, w, h, zoom, pictures, takes, streams}; `left`: the "2 things left" banner while fields are the person's.
 */
export function buildStage({id, buttons = [], takes, streams, onPicture = () => {}}) {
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
  const zoomButton = (text, label, step) => Object.assign(el('button', 'secondary live-zoom', text), {ariaLabel: label, onclick: () => setZoom(view, step)});
  strip.append(liveDot('live'), el('b', '', t('pagesSession.live')), address, el('span', 'live-gap'), zoomButton('−', t('pagesFinalLabels.zoomOut'), -1), zoomText, zoomButton('+', t('pagesFinalLabels.zoomIn'), 1), ...buttons);
  const left = el('div', 'alert tone-warn live-left');
  left.hidden = true;
  const root = el('div', 'live-view');
  root.append(strip, stage, left);   // under the picture: what is left is known a moment after the hand-over, and above it pushed the page away under the person's press (owner's live test, 23 Dec 2026)
  const view = {id, root, img, marks, ask, filling, address, zoomText, screen, page, empty, left, w: 0, h: 0, zoom: 100, takes, streams};
  const lag = createLagMeter();
  let reported = Date.now();
  // A108: a picture that stops coming while the page moved on writes one line (lib/live-quiet.js tells a freeze from a still page).
  const pictured = quietWhileShown(img, createQuietWatch({watching: () => streams() && !document.hidden, check: ms => window.pilot.liveQuiet?.(id, ms)}));
  // Pictures reach the image only through the sink: the newest, once per display refresh (renderer/live-frames.js).
  view.pictures = createPictureSink(img, requestAnimationFrame, message => {
    if (!streams()) return;   // a picture still in flight after Hide is not shown
    if (message.w && message.h) { view.w = message.w; view.h = message.h; }
    // A226: null is a picture whose place in the page is not proven; a press says so and goes nowhere (ready-fill/live.mjs).
    view.sx = message.sx ?? null; view.sy = message.sy ?? null; view.shape = message.shape ?? null; view.kind = message.kind; view.at = message.at;
    if (view.sx !== null) view.seen = `${view.sx},${view.sy}`;
    view.place?.();
    onPicture();
    pictured();
    lag.record(message.at);
    if (Date.now() - reported > 10000) { reported = Date.now(); window.pilot.uiLog('live view: picture age at paint (ms) and pictures a second', lag.take()).catch(() => {}); }   // the app log has the numbers when it feels slow
  });
  wireInput(view);
  return view;
}
function setZoom(view, step) {
  view.zoom = ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(view.zoom) + step))];
  view.page.style.width = `${view.zoom}%`;
  view.zoomText.textContent = `${view.zoom}%`;
}
/** What the press log says about the picture pressed on: which kind, how old, how large it was shown. Numbers and a code only. */
const pictureOf = v => (v.at ? {picture: v.kind === 'first' ? 'still' : 'stream', ageMs: Date.now() - v.at, viewScale: v.img.getBoundingClientRect().width / v.w, pictureW: v.w, pictureH: v.h} : {});
// The person's mouse, wheel and keys on the picture go to the page as theirs; while the fill runs they wait (the card says so).
const nativePasteKey = event => !event.altKey && (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v')
  || (event.shiftKey && event.key === 'Insert'));
/** Sends the person's mouse, wheel and keys on `v.img` / `v.screen` to the page (window.pilot.liveInput), while `v.takes()`. Exported for its test. Returns nothing. */
export function wireInput(v) {
  // A click that stops here is the app's to log too (A207), with its reason and nothing else.
  const unsent = press => window.pilot.liveTrace?.(v.id, {press})?.catch?.(error => console.warn('live view press not logged', String(error?.message || error)));
  const send = message => {
    if (!v.takes()) { if (message.type === 'mousePressed') unsent('not-taking-input'); return; }
    Promise.resolve(window.pilot.liveInput(v.id, message)).then(answer => { if (answer?.held && !(message.t === 'mouse' && message.type === 'mouseMoved')) noteHeld(v, answer.sending); }, () => {});
  };
  // Why (A170, safety, owner live on 0.9.93, 22 Dec 2026): the card above grew and pushed the picture down while the person was clicking, so the click landed elsewhere on the employer's page.
  // Where the picture stands (its place here, the page's scroll inside it) is looked at all the time; a press within half a second of a change is not sent, nor its release.
  const gate = createSteadyGate();
  const place = () => { const box = v.img.getBoundingClientRect(); if (!box.width) return;   // not laid out yet: no place, so appearing is no move (CI, 22 Dec 2026: the window's first click was dropped)
    gate.see([box.left, box.top, box.width].map(Math.round).join() + `|${v.seen ?? `${v.sx || 0},${v.sy || 0}`}`); };
  // The watch runs only while the picture is on screen: each picture painted, pointer move or press starts it, leaving the page ends it (CI, 22 Dec 2026: a timer that outlived its view kept test runs open).
  let watch = 0;
  const look = () => { if (v.img.isConnected) place(); else { clearInterval(watch); watch = 0; } };
  v.place = () => { place(); watch ||= setInterval(look, 100); };
  let dropped = false;
  const mouse = type => event => {
    if (!v.w || !v.h) return;
    if (type === 'mousePressed') { v.place(); dropped = !gate.steady(); if (dropped) { if (v.takes()) { noteMoved(v); unsent('picture-moved'); } return; } }
    if (type === 'mouseReleased' && dropped) { dropped = false; return; }
    const at = toPage(event.clientX, event.clientY, v.img.getBoundingClientRect(), v.w, v.h);
    send({t: 'mouse', type, ...at, ...(type === 'mousePressed' ? {sx: v.sx === undefined ? 0 : v.sx, sy: v.sy === undefined ? 0 : v.sy, ...(v.shape ? {shape: v.shape} : {}), ...(v.zoom ? {zoom: v.zoom} : {}), ...pictureOf(v)} : {}), button: type === 'mouseMoved' ? 'none' : 'left', buttons: event.buttons, clickCount: type === 'mouseMoved' ? 0 : 1});
  };
  let moved = 0;
  v.img.addEventListener('mousedown', event => { v.screen.focus(); mouse('mousePressed')(event); });
  v.img.addEventListener('mouseup', mouse('mouseReleased'));
  v.img.addEventListener('mousemove', event => { if (Date.now() - moved > 50) { moved = Date.now(); v.place(); mouse('mouseMoved')(event); } });
  v.img.addEventListener('wheel', event => {
    if (!v.w || !wheelGoesToPage(event, v.takes())) return;
    event.preventDefault();
    const at = toPage(event.clientX, event.clientY, v.img.getBoundingClientRect(), v.w, v.h);
    send({t: 'mouse', type: 'mouseWheel', ...at, deltaX: event.deltaX, deltaY: event.deltaY});
  }, {passive: false});
  v.screen.addEventListener('keydown', event => { if (v.takes() && !event.metaKey && !nativePasteKey(event)) { event.preventDefault(); send(keyMessage(event)); } });
  v.screen.addEventListener('keyup', event => { if (v.takes() && !event.metaKey && !nativePasteKey(event)) { event.preventDefault(); send(keyMessage(event, true)); } });
  v.screen.addEventListener('paste', event => {
    if (!v.takes() || !v.streams() || event.target !== v.screen) return;
    const text = event.clipboardData?.getData('text/plain');
    if (!text) return;
    event.preventDefault();
    send({t: 'paste', text});
  });
}
/** The words for input the app held back while it fills: with the page's own count of fields when it is known. `progress`: {filled, fields} from the page's last "needs". */
export const heldWords = progress => (progress?.fields ? t('helperFlow.fillingHeldCount', {filled: progress.filled || 0, fields: progress.fields}) : t('helperFlow.fillingHeld'));
/** The page's latest field count, for the words above (the drawer's and the window's "needs" events). */
export const noteProgress = (v, message) => { v.progress = {filled: message.filled, fields: message.fields}; };
// A click, key or scroll that did not reach the page says why on the picture for a few seconds, never silently (A96, owner via coordinator 27, 22 Dec 2026).
function sayOnPicture(v, ...parts) {
  v.hold ||= v.screen.parentNode.appendChild(el('div', 'live-hold'));
  v.hold.replaceChildren(...parts);
  v.hold.hidden = false;
  clearTimeout(v.holdTimer);
  v.holdTimer = setTimeout(() => { v.hold.hidden = true; }, 4000);
}
/** `v`: a stage view. Shows the words for input held back while the app fills (A96), or checks and presses a Send (`sending`); returns nothing. */
export const noteHeld = (v, sending) => sayOnPicture(v, el('span', 'spinner'), el('span', '', sending ? t('pagesApplying.sendingTitle') : heldWords(v.progress)));
/** A click on a picture that had just moved: nothing was sent to the page (A170). */
export const noteMoved = v => sayOnPicture(v, el('span', '', t('helperFlow.pageMoved')));
/** Draws what stands in the picture's place for the view's state `v.state` (live-frames.js stageState): a waiting, closed or not-watched note. Its way to the picture is the band's corner button (A208). */
export function drawStage(v) {
  const state = stageState({kind: v.state.kind, note: v.state.note, input: !!v.card?.input});
  v.address.textContent = plainError(v.facts?.address || '');
  const key = JSON.stringify(state);
  if (state.kind !== 'off') v.root.hidden = false;
  if (key === v.drawn) return;
  v.drawn = key;
  v.root.classList.toggle('is-empty', state.kind !== 'picture');
  v.root.dataset.stage = state.kind;
  if (state.kind === 'picture') { v.empty.replaceChildren(); return; }
  // A page that is only not being watched is no status (owner, 21 Dec 2026): the band says the state, so nothing stands here.
  if (state.kind === 'off' && !v.state.note) { v.root.hidden = true; v.empty.replaceChildren(); return; }
  const lead = state.kind === 'waiting' ? el('span', 'spinner') : icon(state.kind === 'off' ? 'eye' : 'alert');
  const words = el('div', 'live-empty-words');
  words.append(el('b', 'live-empty-title', state.title), el('p', 'muted small', state.text));
  v.empty.replaceChildren(lead, words);
}
// The page asked for a choice the hidden browser cannot draw: a dropdown's list, or a file. The person answers here; nothing is picked for them.
export function showAsk(v, message) {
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

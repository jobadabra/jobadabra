// The code a site e-mailed after Send, as one step of the drawer (owner, 23 Dec 2026): one box for the whole code, Use puts it in the form, and Send. The eye shows the live page.
// Invariants: the code lives in the box alone, never in a draft, a log or a report's picture (code-hidden.js); Send is on only while the page itself holds the whole code; nothing is sent but by a press here.
// Main reads the page: lib/code-step.js. session-live.js draws the card. Guard: test/unit/renderer/code-step.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {icon} from '../icons.js';
import {streaming} from '../live-view-state.js';
import {actionButton} from './action-row.js';

const w = (key, values) => t(`pagesReadyReview.${key}`, values);
const LOOK_MS = 2000;   // while the step is on screen: the page may answer, ask for a new code or close by itself

/** Whether this application was sent and its site then asked for something: a code, or a check. */
const mayAsk = background => !!background?.submittedAt && ['needs_user_handoff', 'manual_submit_required'].includes(background.state) && background.reason === 'captcha_runtime';   // words-ok: our own hand-off reason id

async function look(v, on) {
  if (v.codeLooking) return;
  v.codeLooking = true;
  try {
    while (on.current() && mayAsk(v.item.background)) {
      const next = await Promise.resolve(window.pilot.codeLook?.(v.id)).catch(() => null) || {asks: false}, before = v.code;
      if (!on.current()) return;
      v.code = next;
      if (next.refused && !before?.refused && v.codeBox) { v.codeBox.input.value = ''; v.codeBox.paint(); }
      if (JSON.stringify(before) !== JSON.stringify(next)) on.redraw();
      await new Promise(done => setTimeout(done, LOOK_MS));
    }
  } finally { v.codeLooking = false; }
}

function buildBox(v, on) {
  const root = el('section', 'rv-list code-step'), line = el('div', 'rv-edit'), note = el('p', 'muted small', w('codeNote'));
  const input = Object.assign(el('input', ''), {type: 'text', placeholder: w('codeWhole'), ariaLabel: w('codeLabel'), autocomplete: 'off', spellcheck: false, maxLength: 64});
  const label = el('label', 'rv-q', w('codeLabel'));
  let busy = false;
  const put = async () => {
    if (use.disabled) return;
    busy = true; paint();
    const done = await Promise.resolve(window.pilot.codeUse(v.id, input.value)).catch(() => null);
    busy = false;
    if (done?.ok) { v.code = {...v.code, filled: v.code.boxes, refused: false}; if (on.current()) on.redraw(); } else on.problem(w('notTaken'), w('notTakenHint'));
    paint();
  };
  const use = actionButton(w('codeUse'), 'secondary', put);
  const paint = () => {
    const {boxes = 1, filled = 0, sending = false} = v.code || {}, letters = [...input.value.replace(/[\s-]/g, '')].length, isIn = filled >= boxes;
    use.disabled = busy || sending || !letters || (boxes > 1 && letters !== boxes);
    use.className = isIn ? 'secondary' : 'secondary is-signal';
    input.disabled = busy || sending;
    note.hidden = isIn;
  };
  input.addEventListener('input', paint);
  input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); put(); } });
  line.append(input, use);
  root.append(label, line, note);
  return {root, input, paint};
}

/**
 * The step for the open view `v`: null when the site asks no code. `on`: {current(), redraw(), problem(title, text)}.
 * -> {waiting: true} until the page was looked at once, {sending: true, background} while the site's answer is awaited, else {root, title, text, ready}.
 */
export function codeHere(v, item, on) {
  if (!mayAsk(item.background) || !window.pilot.codeLook) { v.code = null; v.codeBox = null; return null; }
  look(v, on);
  if (!v.code) return {waiting: true};
  if (!v.code.asks) { v.codeBox = null; return null; }
  v.codeBox ||= buildBox(v, on);
  v.codeBox.paint();
  const {boxes, filled, address, sending, refused} = v.code, ready = filled >= boxes;
  if (sending) return {sending: true, ready: false, background: {...item.background, send: {step: 'waiting', at: v.codeSentAt ||= Date.now()}}};   // the band says "Sending", as for the application itself
  if (ready) return {root: v.codeBox.root, title: w('codePress'), text: w('codeIn'), ready: true};
  return {root: v.codeBox.root, title: w('codeTitle'), text: refused ? w('codeRefused') : address ? w('codeSentTo', {address}) : w('codeSent'), ready: false};
}

/** What the drawer draws for the step on `card`: {code: codeHere's answer or null, marks, opens: the card its marks and its by-itself opening follow, item: the item its band follows}. With a code asked the box says it all: nothing marked, nothing opened. */
export function codeCard(v, item, card, on) {
  const code = v.codeStep = card.kind === 'check' ? codeHere(v, item, on) : null;
  if (!code) return {code, marks: card, opens: card, item};
  return {code, marks: {...card, marks: false, show: false}, opens: {kind: ''}, item: code.sending ? {...item, background: code.background} : item};
}

/** The band's words for the step, over what the card said (drawer-status.js). `code`: codeHere's answer or null. */
export const codeStatus = (status, code) => (code?.root ? {...status, title: code.title, text: code.text} : status);

/** Send and the eye. `on`: {current(), redraw(), problem(title, text), watch(type)}. */
export function codeButtons(v, code, on) {
  const send = actionButton(t('pagesNextStep.buttonReviewSend'), 'primary', async () => {
    if (!v.code || v.code.sending) return;
    v.code = {...v.code, sending: true}; v.codeSentAt = Date.now(); on.redraw();
    const done = await Promise.resolve(window.pilot.codeSend(v.id)).catch(() => null);
    if (done?.ok || !on.current()) return;
    v.code = {...v.code, sending: false}; on.redraw();
    on.problem(t('pagesJobs.notSubmitted'), t('pagesCommon.tryAgain'));
  }, 'send');
  send.disabled = !code.ready;
  const shown = streaming(v.state), eye = el('button', 'secondary icon-btn code-eye', icon('eye'));
  eye.type = 'button';
  eye.addEventListener('click', () => on.watch(shown ? 'hide' : 'watch'));
  eye.title = eye.ariaLabel = shown ? t('pagesCommon.hide') : w('showLive');
  eye.setAttribute('aria-pressed', String(shown));
  return [send, eye];
}

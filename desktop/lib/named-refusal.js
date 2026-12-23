// A Send the site itself refused, naming what it still needs (A169): the job is a form with questions again, so the person answers and presses Send once more. Nothing here presses.
// Why (owner, 22 Dec 2026, through 27, "Yes, build it (Recommended)"): "Was it sent?" asked the person what the page had already said. Only the page's own refusal naming a field counts, never a timeout or a guess; the press stays used and Full
// automation never presses again (mode 'fill' here, and the reserved attempt stays).
import {UNKNOWN} from './after-send.js';

const LET_GO = new Set(['stopped', 'cancelled']);
const QUESTION = 'incomplete_or_uncertain';   // words-ok: our own hand-off reason id, not page knowledge
const names = list => (Array.isArray(list) ? list : []).map(each => String(each || '').trim().slice(0, 120)).filter(Boolean).slice(0, 5);

/** Whether this hand-over is the page's refusal of a press, with the fields named. */
export const namedRefusal = (state, {reason, afterPress, missing}) => reason === UNKNOWN && afterPress === 'form' && names(missing).length > 0
  && !LET_GO.has(state.reason) && state.state !== 'receipt_confirmed' && !state.cloudAt;

/** The run after that refusal. `attempt`: the used one, kept so a later confirmation of it is still accepted. */
export const refusedState = (state, {missing, attempt, at, realAt}) => ({...state, state: 'needs_user_handoff', manualOverride: true, reason: QUESTION, handoffAt: at, mode: 'fill', autoConfirmedAt: '', linkedinConfirmedAt: '',
  attempt: '', submittedAt: 0, humanSubmittedAt: 0, humanPressAt: 0, unsurePress: false, afterPress: '', afterAt: 0, refusedPress: attempt, refusedAt: realAt, afterMissing: names(missing)});

/** A run still waiting on that refusal's answers. */
export const waitsAfterRefusal = state => !!state.refusedPress && !state.attempt && !!state.manualOverride && state.reason === QUESTION;

/** Whether this list item's form is Ready again after such a refusal: emptying a required field takes it back. */
export const readyAfterRefusal = item => !item?.outcome && item?.background?.state === 'ready_for_review' && item.background.refusedAt > 0;

/** Whether this list item's form still waits on the answers a refused Send named. */
export const waitsOnRefusal = item => !item?.outcome && item?.background?.state === 'needs_user_handoff' && item.background.reason === QUESTION && item.background.refusedAt > 0;

/**
 * Whether this list item's form is held on a question in a run the person sends (the refused Send above is one such case).
 * Why (A256, 23 Dec 2026, seen live): the app's own refused press filled the last field, the extension judged the form ready twice, and the job stayed in Needs you with no Send.
 * Full automation is left to the person's Continue filling: going on there could send by itself.
 */
export const waitsOnQuestion = item => !item?.outcome && item?.background?.mode === 'fill' && item.background.state === 'needs_user_handoff' && item.background.reason === QUESTION && !item.background.unsurePress;

let heardReady = () => {};
/** The extension judged a held form ready (lib/background-apply-controller.js judgment); `page`: that page's signature. */
export const formSaidReady = (id, page) => heardReady(id, page);
/** The controller's judgment of a form it gives no proof for: a ready one of this run's own held form is heard (sure enough for the gate, else the job would only bounce back). -> null. */
export function judgedWhileHeld(state, owner, id, answer, page) {
  if (state?.manualOverride && state.owner === owner && state.session === id && answer?.answer === 'ready' && answer.confidence >= 0.9) formSaidReady(id, page);
  return null;
}

const EDIT_REST_MS = 4000;   // as the panel's own re-check after an edit (extension/panel-recheck.js): judged once they have let go

/**
 * A held or refused form that is completed (on the live page, or judged ready by the extension) goes on to Ready by itself (A199, A256), with the person's own Send; a refused one goes back to "Not sent" when they empty it again: nothing here presses.
 * `item(id)`: the list's session; `left(id)`: the required fields the page shows empty, null when unread; `goOn(item)`: the run goes on and is judged; `back(item)`: theirs to finish again.
 * -> edited(id), called after each of their edits. A ready judgment (formSaidReady) counts like an edit, once for one page, so a judge and a gate that disagree never loop.
 */
export function createAfterEdit({item, left, goOn, back, log, wait = EDIT_REST_MS}) {
  const timers = new Map(), judging = new Set(), heard = new Set();   // one judgment at a time for a form: an edit during one waits for its end
  const ours = id => waitsOnQuestion(item(id)) || readyAfterRefusal(item(id));
  const look = async id => {
    timers.delete(id);
    if (!ours(id)) return;
    if (judging.has(id)) { later(id); return; }
    judging.add(id);
    try { await judge(id); } finally { judging.delete(id); }
  };
  const judge = async id => {
    const empty = await left(id);
    if (empty === 0 && waitsOnQuestion(item(id))) {
      log('apply', 'a held form was completed: judged again', {session: id, refused: waitsOnRefusal(item(id))});
      await goOn(item(id));
    } else if (empty > 0 && readyAfterRefusal(item(id))) await back(item(id));
  };
  function later(id) {
    clearTimeout(timers.get(id));
    if (!ours(id)) return;
    timers.set(id, setTimeout(() => look(id).catch(error => log('apply', 'the completed form could not be judged', {session: id, error: String(error?.message || error).slice(0, 120)})), wait));
  }
  heardReady = (id, page) => {
    if (!ours(id) || heard.has(`${id}\n${page}`)) return;
    heard.add(`${id}\n${page}`);
    later(id);
  };
  return later;
}

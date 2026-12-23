// Joins the held form's connection (lib/held-form.js) to an application's session: which job the site knows it by, our site's calls, and what the store must know of a press. The live view's handlers (lib/live-view-handlers.js) ask it first.
// Off for everyone while JOBADABRA_HELD_FORMS is not 1 (lib/ready-site.js heldFormsOn): `has` is then always false, so every live view is the one on this computer. Guard: test/unit/ready-fill/held-form-wiring.test.js.
// Invariant: a press is in the store before it leaves, and only the site's own word takes it out again: a job that may have been sent is never filled or sent a second time here.
import {cloudRunsOf} from './cloud-runs.js';
import {createHeldForms} from './held-form.js';
import {heldForm, heldFormsOn, heldSocket} from './ready-site.js';

/** What the store must know now: 'sent' | 'press' (it may have been sent, also by the page's own Submit) | 'moved' | 'form' (the same, and what the page then was) | 'back' (nothing was) | '' (nothing new). Pure. */
export function stepOf({link, press, next}) {
  if (['sent', 'moved', 'form'].includes(next)) return next;
  if (next === 'here') return 'back';
  if (press.state !== 'idle') return 'press';
  return next === 'send' && !press.untold && (press.reason || link === 'ended') ? 'back' : '';
}

/** `tell(session, event)` -> {has(session), look(session), open(session), input(session, message), send(session), close(session)}: `has` = our server filled this application and may still keep its page open. `note(session, step)`: lib/cloud-runs.js heldPress. */
export function heldFormsFor(storage, {tell, log, on = heldFormsOn, code = session => cloudRunsOf(storage)?.codeOf(session) || '', ask = heldForm, socket = heldSocket, note = async (session, step) => !!await cloudRunsOf(storage)?.heldPress(session, step)}) {
  const last = new Map();   // session -> the step last written, so each is written once
  const write = async (session, step) => { const done = await note(session, step); if (done) last.set(session, step); return done; };
  const settle = (session, state) => {
    const step = stepOf(state);
    if (step && last.get(session) !== step) write(session, step).catch(error => log('held form: a press not written', {step, error: String(error?.message || error).slice(0, 120)}));
  };
  const forms = createHeldForms({log, tell: (session, event) => { if (event.kind === 'state') settle(session, event); tell(session, event); }, pressing: (session, leaves) => write(session, leaves ? 'press' : 'back'),
    ask: session => ask(storage, code(session)), connect: (session, heard) => socket(storage, code(session), heard)});
  return {...forms, look: async session => { const state = await forms.look(session); settle(session, state); return state; }, has: session => on() && !!code(session)};
}

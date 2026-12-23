// A form our server keeps open, in the drawer (pages/session-live.js): whether there is one, its card, and its buttons. The live picture, the band and the drawing are the ones every hidden form has.
// With no held form (every install while lib/ready-site.js heldFormsOn is off) `heldHere` gives null and the drawer is what it was. Guard: test/unit/renderer/held-live.test.js.
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {actionButton as button} from './action-row.js';
import {heldCard} from '../held-card.js';
import {buttonOf} from '../next-step.js';
import {servedForm} from '../server-form.js';

const LOOK_AGAIN_MS = 10000;   // no connection yet and nothing opened: the card says it connects by itself, so it does; also after a look that got no answer at all

async function look(v, current, redraw) {
  const result = await window.pilot.livePage(v.id).catch(() => null);
  if (!current() || v.heldOpened) return;   // once opened, main's own events say where it stands
  v.held = result?.held || null;
  if (v.held) redraw();
  if (!result || v.held?.link === 'offline') setTimeout(() => { if (current() && !v.heldOpened) look(v, current, redraw); }, LOOK_AGAIN_MS);
}

/** The held form's card for the open view `v`, or null when this application has none. Asked once per view; `current()`: is `v` still the one shown. */
export function heldHere(v, item, {current, redraw}) {
  const {reason, server} = item.background || {}, asks = reason === 'submission_outcome_unknown' && !!server;   // words-ok: our own reason id: its Send may have gone, and the site may know more by now
  if (!servedForm(item.background) && !asks) return null;
  if (!v.heldAsked) { v.heldAsked = true; look(v, current, redraw); }
  if (asks && v.held?.link !== 'open' && v.held?.next === 'send') return null;   // nobody can say yet: the ordinary "did it go?" stays
  return v.held ? heldCard(v.held, {facts: v.facts, background: item.background}) : null;
}

/** Main's word on the held form. A new connection, or an end, forgets what the page before it said. */
export function heldState(v, {link, form, press, next}) {
  if (link !== 'open') v.facts = null;
  v.held = {link, form, press, next};
}

/** Its buttons by name (held-card.js `row`). `on`: {watch() opens the live view, show() brings the page into view, problem(title, text)}. */
export function heldButtons(v, on) {
  const primary = (text, run) => button(text, 'primary', run);
  return {
    heldOpen: () => primary(t('pagesReadyTab.openForm'), () => { v.heldOpened = true; on.watch(); }),
    heldSend: () => primary(t('pagesNextStep.buttonReviewSend'), async event => {
      event.currentTarget.disabled = true;   // the card follows main's word; a refusal that never reached our server gives the button back
      const result = await window.pilot.liveSubmit(v.id).catch(() => null);
      if (!result?.ok) on.problem(t('pagesHeldForm.notYet'), t('pagesHeldForm.again'));
    }),
    heldFinish: () => primary(buttonOf(['FinishForm']), on.show), heldCheck: () => primary(buttonOf(['SolveCheck']), on.show), heldLook: () => primary(buttonOf(['Refused']), on.show),
    heldBusy: () => { const node = Object.assign(primary(t('pagesApplying.sendingButton'), () => {}), {disabled: true}); node.prepend(el('span', 'spinner')); return node; },
  };
}

// Documents → Tailored CV: "Tell the AI what to change" and "Tailor again" (owner, 12 Dec 2026, "Yes, this design"). The CV is made again from the person's current CV; an empty box
// is a plain new try. A request that states something new about them is confirmed first: saved, it joins Experience and this job's score is updated; else it is left out of the CV.
// The CV they have stays (and still opens) until the new one is ready; a failure says why and keeps the words. A run still going is shown when the tab is reopened (cvOf.working).
// What the AI may use is the app's rule, not this box's: lib/tailor-request.js, lib/kit-handlers.js tailorCv. Guarded by test/unit/renderer/tailor-again.test.js.
import '../../i18n/screens-helpers.js';
import {t} from '../../i18n/index.js';
import {aiWriting} from '../ai-writing.js';
import {el, pill} from '../components.js';
import {wand} from '../magic.js';
import {docButton} from './documents-rows.js';

const POLL = 2000;   // how often a reopened tab asks whether the run ended

/**
 * Adds the request box and "Tailor again" to the card. list: the card's rows (dl); actions: its Actions cell.
 * run({ask, use, skip}) tailors and draws the tab from the new CV: null when done, else the reason; redraw() draws it after a run another tab started.
 */
export function addTailorAgain({list, actions, job, run, redraw, every = setTimeout}) {
  const usual = [...actions.children];
  const box = Object.assign(el('textarea', 'letter-text'), {rows: 2, placeholder: t('helpers.changeExample'), maxLength: 1000});
  box.setAttribute('aria-label', t('helpers.whatChange'));
  const said = el('span', 'muted small');
  said.hidden = true;
  const cell = el('dd', 'doc-value'), name = [...list.children].at(-2);   // the Actions row's label: actions is the list's last cell
  cell.append(box, said);
  name.before(el('dt', 'is-top', t('helpers.whatChange')), cell);
  const lock = on => { box.readOnly = on; actions.querySelectorAll('button').forEach(button => { button.disabled = on && button !== usual[0]; }); };   // Open keeps working: the CV they have is still there
  const busy = title => { said.hidden = true; lock(true); const stop = aiWriting(box, {title, note: t('helpers.cvKept')}); return () => { stop(); lock(false); }; };
  const failed = error => { said.replaceChildren(pill(t('helpers.failed'), 'bad'), ` ${error}`); said.hidden = false; };
  const make = async request => {
    const stop = busy(t('helpers.tailoringAgain'));
    const error = await run(request);
    stop();
    if (error) failed(error);
  };
  // The new facts, in the person's words, before anything is saved or written.
  const confirm = (ask, facts) => {
    const label = el('dt', 'is-top', t('helpers.newForExperience')), shown = el('dd', 'doc-value tailor-facts');
    shown.append(...facts.map(fact => { const line = el('span', 'tailor-fact', fact.text); if (fact.where) line.append(el('span', 'muted small', fact.where)); return line; }),
      el('span', 'muted small', t('helpers.newFactNote')));
    name.before(label, shown);
    box.readOnly = true;
    const answer = request => () => { label.remove(); shown.remove(); actions.replaceChildren(...usual, again); box.readOnly = false; if (request) make(request); };
    actions.replaceChildren(wand(docButton(t('helpers.saveAndTailor'), answer({ask, use: facts}), true)), docButton(t('helpers.tailorWithout'), answer({ask, skip: facts})), docButton(t('helpers.cancel'), answer(null)));
  };
  const again = wand(docButton(t('helpers.tailorAgain'), async () => {
    const ask = box.value.trim();
    if (!ask) { make({ask}); return; }
    const stop = busy(t('helpers.readingRequest'));
    const read = await window.pilot.tailorRequest(ask).catch(error => ({ok: false, error: error.message}));
    stop();
    if (!read.ok) failed(read.error); else if (read.facts.length) confirm(ask, read.facts); else make({ask});
  }));
  actions.append(again);
  const follow = async (stop = null) => {
    const now = await window.pilot.cvOf(job.url).catch(() => null);
    if (!stop && !box.value) box.value = now?.ask || '';   // the last request, to change or clear: each run starts from the CV, so an earlier wish is lost unless it is here
    if (now?.working) { const end = stop || busy(t('helpers.tailoringAgain')); every(() => { if (box.isConnected !== false) follow(end); }, POLL); } else if (stop) { stop(); if (now?.tailorError) failed(now.tailorError); else redraw(); }
  };
  follow();
}

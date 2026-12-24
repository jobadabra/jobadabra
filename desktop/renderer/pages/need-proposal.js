// "Needs your attention", a field the form still has empty, with its proposed answer back (owner, 8 Oct 2026: "we had this, it got
// overwritten": the 30 Sep rows proposed Claude's answer, but only from Claude's message, so once Apply went through the extension the
// rows were bare). The answer comes from what the fill proposed for that field (extension/page/propose.js, reported with what is left),
// else, for a contact detail you have not given, from your CV (lib/contact-from-cv.js). "Use" fills it in the form through the
// extension, then can keep a reusable answer after the form verifies it. Guarded by
// test/unit/renderer/need-proposal.test.js.
import {oneWorded} from '../row-actions.js';
import {lineBox} from '../question-control.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {renderSessionPage} from './session-log.js';
import {badge, reviewStates, showInForm, smallButton, submitOnEnter, titleLine} from './session-needs.js';
import {keyAsker, onChoices, pickProposal, rowPicks} from '../proposal-pick.js';
import {plainError} from '../run-warnings.js';
import {atCheck} from '../at-check.js';
import {armCheck, isCurrent, settleAttempt} from '../use-attempt.js';
import {pressed} from './press-watch.js';

// What the row needs besides the form's report, asked once per window and kept: your details, the CV's proposals, and which detail a
// label asks for (Claude reads the labels the extension doesn't know: lib/contact-keys.js).
let contact = null, fromCv = null;
const keys = keyAsker(labels => window.pilot.contactKeysFor(labels), () => renderSessionPage());   // proposal-pick.js: once per label, never twice in flight
function load() {
  if (contact) return;
  contact = {}; fromCv = [];
  window.pilot.contact().then(found => { contact = found || {}; renderSessionPage(); }).catch(() => {});
  window.pilot.contactProposals({}).then(result => { fromCv = result?.proposals || []; if (fromCv.length) renderSessionPage(); }).catch(() => {});
}

// → {value, key, from} or null (proposal-pick.js decides).
export function proposalFor(item, label) {
  load();
  const {proposals = [], knockouts = [], choices: fieldChoices = []} = reviewStates.get(item.id) || {};   // the field's own options, not `choices` below (the AI's picks)
  const reported = proposals.find(proposal => proposal.label === label);
  if (!reported?.value && !reported?.key) keys.request(label);
  const proposal = pickProposal({proposals, knockouts, choices: fieldChoices, label, key: keys.key(label), contact, cv: fromCv});
  if (!proposal?.options?.length || !proposal.value) return proposal;
  const ask = `${proposal.value}|${proposal.options.join('|')}`;
  if (!choices.has(ask) && !proposal.options.some(option => option.toLowerCase() === proposal.value.toLowerCase())) {
    choices.set(ask, undefined);   // asked once per window; the answer redraws the row
    window.pilot.formChoiceFor({label, value: proposal.value, options: proposal.options})
      .then(found => { choices.set(ask, found?.choice || ''); renderSessionPage(); }).catch(() => choices.set(ask, ''));
  }
  return onChoices(proposal, choices.get(ask));
}
const choices = new Map();   // `${answer}|${choices}` -> the form's choice that means the same ('' none, undefined asking)

// What "Use" did, per session and field. The editor can redraw while the employer is still validating the value.
const used = new Map();
// Counted once per session and field (lib/proposal-use.js): shown when first drawn, then used or edited on Use. Fixed words only.
const counted = new Set();
const noteUse = (id, source, act) => { if (source) window.pilot.sessionProposalUse?.(id, source, act)?.catch?.(() => {}); };
const picks = rowPicks();   // a redraw builds a new box: what the person chose lives here, not in the box

// The form's own report settles a row: a newer report without the field ends "Checking…" in place; one that lists it again after a receipt is a failure; a check past its limit is a
// recoverable error (use-attempt.js; owner's 0.9.71 retest A02: 9fin's answer took 18.2 s while the form already had the value).
const timers = new Map();
function lastAttempt(item, label, key) {
  const tried = used.get(key), next = settleAttempt(tried, reviewStates.get(item.id), label);
  if (next?.state === 'waiting') armCheck(timers, key, next.at || Date.now(), renderSessionPage);
  if (next === tried) return tried;
  const settled = next.state === 'failed' ? {...next, error: t(next.timedOut ? 'pagesSession.checkTookLong' : 'pagesSession.fillFailed')} : next;
  used.set(key, settled);
  return settled;
}

/** Render a proposed answer and reflect the current readback after Use. */
export function proposedRow(item, label, proposal) {
  const li = el('li', 'ss-need is-ask'), body = el('div', 'ss-need-body'), actions = el('span', 'ss-need-actions'), line = el('div', 'ss-ask-line');   // askRow's layout
  li.dataset.empty = label;
  const key = `${item.id}|${label}`, tried = lastAttempt(item, label, key);
  if (!counted.has(key)) { counted.add(key); noteUse(item.id, proposal.source, 'shown'); }
  // A menu: the form's own choices, the one that means the same picked (proposal-pick.js onChoices); otherwise a text box.
  const input = proposal.options?.length ? el('select', 'ss-ask-input') : lineBox('', t('pagesCommon.yourAnswer'));
  if (proposal.options?.length) input.append(el('option', '', proposal.waiting ? t('pagesStrategy.findingChoice') : ''), ...proposal.options.map(option => el('option', '', option)));
  else input.classList.add('ss-ask-input');
  input.value = picks.start(key, tried?.value || proposal.value);
  input.addEventListener('input', () => picks.note(key, input.value));   // a text box and a menu both fire input
  const note = el('span', 'ss-need-desc small', proposal.from);
  line.append(input, actions);
  body.append(titleLine(label.replace(/^\s*\*\s*|\s*\*\s*$/g, '')), note, line);
  li.append(badge(), body);
  if (tried?.state === 'waiting' || tried?.state === 'filled') {
    input.disabled = true;
    note.textContent = tried.state === 'waiting' ? t('pagesCommon.checking')
      : tried.kept ? t('pagesStrategy.filledRemembered') : `${t('pagesFinalLabels.filledForm')} · ${t('pagesSession.onlyApplication')}`;
    if (tried.state === 'filled') li.classList.add('is-done');
    return li;
  }
  if (tried?.state === 'failed') note.textContent = plainError(tried.error);
  if (tried?.state === 'kept' && atCheck(item.background)) note.textContent = t('pagesSession.keptForCheck');   // the box stays open: another Use changes the kept answer
  const use = smallButton(t('pagesStrategy.use'), 'secondary is-answer', async () => {
    const value = input.value.trim();
    if (!value) { note.textContent = t('pagesSession.writeFirst'); input.focus(); return; }
    if (used.get(key)?.state === 'waiting') return;
    use.disabled = input.disabled = true;
    note.textContent = t('pagesCommon.checking');
    const report = reviewStates.get(item.id);
    const at = Date.now();
    used.set(key, {state: 'waiting', value, at, report});
    armCheck(timers, key, at, renderSessionPage);   // the limit runs even when nothing redraws while the fill is awaited
    pressed('use', item.id, key);
    const filled = await window.pilot.sessionFillField(item.id, label, value, !!proposal.key).catch(error => ({ok: false, error: error.message}));
    if (!isCurrent(used.get(key), at)) return;   // a newer Use was pressed after this one timed out: its own answer decides the row
    if (filled?.afterCheck) { used.set(key, {state: 'kept', value, at}); renderSessionPage(); return; }
    if (!filled?.ok) {   // the fill's own failure wins, even over a row a report already settled (Claude review on #4926)
      const error = filled?.error || t('pagesSession.fillFailed');
      used.set(key, {state: 'failed', value, error, at});
      renderSessionPage();
      return;
    }
    // A row the form's report already settled as filled (lastAttempt) still goes on: a contact detail is saved below for every later form (Codex review on #4926).
    noteUse(item.id, proposal.source, proposal.value && value === String(proposal.value).trim() ? 'used' : 'edited');
    let kept = filled.remembered === true;
    if (proposal.key) {
      const already = [value, proposal.original].includes(String(contact?.[proposal.key] || '')) && value === proposal.value;
      if (already) kept = true;
      else {
        const saved = await window.pilot.saveContactField(proposal.key, value).catch(() => ({ok: false}));
        kept = !!saved?.ok;
        if (kept) contact = {...contact, [proposal.key]: value};
      }
    }
    if (!isCurrent(used.get(key), at)) return;
    used.set(key, {state: 'filled', value, kept, report, at});
    picks.forget(key);
    renderSessionPage();
  });
  submitOnEnter(input, use);
  actions.append(use);
  if (tried?.state === 'failed') actions.append(smallButton(t('pagesSession.openInForm'), 'secondary is-review', event => showInForm(item, label, event.currentTarget)));
  oneWorded(actions);
  return li;
}
export const _used = used, _counted = counted;   // tests

// Mode, availability and last recorded step of a Needs you row, independent of its next action.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {MODES} from './apply-settings-model.js';
import {formGone} from './handed-words.js';
import {liveCard} from './live-card.js';
import {servedForm, serverSteps} from './server-form.js';
import {sessionSteps} from './session-steps-list.js';

const word = (key, values) => t(`pagesReadyTab.${key}`, values);

/** A saved readiness check is a finding about a job before any application run. */
export const readinessRowState = status => ({
  context: status || word('needsPreflight'),
  last: word('needsLastStep', {step: word('needsChecked')}),
});

// Why (21 Dec 2026): a handoff journal line can still tell the person to use a page that has closed. Show the recorded fill progress or the recorded stop.
function lastStep(item, {remote, form, time}) {
  const held = item.background;
  if (remote) return held.server?.why === 'check' ? word('needsCheckReached') : serverSteps(item, time).at(-1)?.text;
  if (held) {
    if (liveCard(held).kind === 'check') return word('needsCheckReached');
    return item.journal?.findLast(step => step.key === 'fill')?.text || (held.kept === true ? word('needsRecoverySaved') : '');
  }
  if (form?.total) return sessionSteps(item, form, {time}).findLast(step => step.tone === 'done')?.text;
  return '';
}

/** Derive the visible context from recorded session facts. A handoff alone is no proof of a live page. */
export function sessionRowState(item, {page, form, time}) {
  const held = item.background;
  const remote = servedForm(held) || held?.state === 'cloud';
  const mode = MODES.find(({id}) => id === (held?.mode ?? (item.kind === 'form' && !held ? 'check' : null)))?.title;
  const status = remote ? 'needsRemote' : page === false || formGone(held) ? 'needsClosed' : page === true ? 'needsLive' : 'needsUnverified';
  const last = lastStep(item, {remote, form, time});
  return {
    context: [mode || word('needsModeUnknown'), word(status)].join(' · '),
    last: word('needsLastStep', {step: last || word('needsNoStep')}),
  };
}

// Reports → Funnel's two funnel cards (Application funnel, Inbound funnel), drawn from Focus's funnel read; a step's click lists those opportunities in Jobs.
// Why (owner, 8 Dec 2026: "should this move from Focus to "Reports"?" → "Yes, all of it (Recommended)"): Focus answers "what do I do now?", the funnels
// "how has my search gone?", so they live in Reports; Focus keeps one line in Today's progress and the advice as a Suggestions item (funnel-entry.js).
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {copyField} from '../../i18n/display-copy.js';
import {el} from '../components.js';
import {icon} from '../icons.js';
import {EMPTY_FUNNEL_HINT, funnelIsEmpty, funnelName, funnelSteps, inboundSteps} from '../funnel-view.js';

// A card's head: its glyph, its name and the muted note after it ("· ever reached"), the note's tooltip saying how it counts.
function head(glyph, name, note, hint) {
  const h2 = el('h2', 'with-glyph');
  const aside = el('span', 'muted small', note);
  aside.title = hint;
  h2.append(icon(glyph), el('span', '', name), document.createTextNode(' '), aside);
  const box = el('div', 'focus-card-head');
  box.append(h2);
  return box;
}

/** The application funnel's steps: how many ever reached each step and their share of the first step; the weak step marked. */
export function applicationSteps(funnel) {
  const steps = (funnel?.steps || []).slice(0, 5);
  const first = Math.max(steps[0]?.reached || 0, 1);
  return steps.map(step => {
    const share = Math.round(100 * step.reached / first), name = funnelName(step);
    return {name, reached: step.reached, share, urls: step.urls, label: t('pagesDynamicFocusInterviews.m181', {name}), weak: funnel.improve?.step === step.step,
      title: t('pagesDynamicFocusInterviews.m182', {reached: step.reached, share})};
  });
}

/** The cards for Reports → Funnel: the application funnel (once the engine sends steps), then the inbound one (once someone contacted you). */
export function funnelCards(funnel, open) {
  const cards = [];
  const steps = applicationSteps(funnel);
  if (steps.length) {
    const card = el('section', 'card funnel-card');
    const empty = funnelIsEmpty(funnel.steps.slice(0, 5));   // nothing prepared yet: the steps keep the pipeline's shape, greyed, with a line saying so
    card.classList.toggle('is-empty', empty);
    const list = el('ol', 'funnel-steps');
    list.append(...funnelSteps(steps, open));
    card.append(head('chart', t('screenStaticMain.text62'), t('screenStaticMain.text63'), t('screenStaticAttributes.text32')), list);
    if (empty) card.append(el('p', 'muted small', EMPTY_FUNNEL_HINT));
    cards.push(card);
  }
  const inbound = inboundSteps(funnel?.inbound);
  if (inbound.length) {
    const card = el('section', 'card funnel-card');
    const list = el('ol', 'funnel-steps');
    list.append(...funnelSteps(inbound, open));
    card.append(head('inbox', t('screenStaticMain.text65'), t('screenStaticMain.text66'), t('screenStaticAttributes.text33')), list);
    cards.push(card);
  }
  return cards;
}

/** Today's progress's one funnel line: {applied, replies} from the application funnel's Applied and Human reply steps; null before any step is known. */
export function funnelLine(funnel) {
  const steps = funnel?.steps || [];
  if (steps.length < 3) return null;
  return {applied: steps[1].reached || 0, replies: steps[2].reached || 0};
}

/** The funnel's advice as one Suggestions item on Focus (the step to improve and what to do), with its own button to the funnel; [] when the engine names no step.
 *  Topic 'results', not a Jobs topic: it stays out of the Jobs bar. */
export function funnelEntries(funnel) {
  const weak = funnel?.improve;
  if (!weak?.step) return [];
  return [{kind: 'funnel', key: `focus:funnel:${weak.step}`, home: 'focus', topic: 'results', source: '', evidence: [], answers: ['Not now'],
    title: t('pagesDynamicFocusInterviews.m183', {value1: funnelName(weak), advice: ''}).replace(/\s+$/, ''), detail: copyField(weak, 'advice'),
    actions: [{label: t('pagesFocusReports.openReports'), do: 'open_funnel'}]}];
}

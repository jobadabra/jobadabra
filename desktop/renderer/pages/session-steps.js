// "What happened" on the session page (owner, 9 Oct 2026: "not sure we want the Claude terminal visible all the time … it confuses non-technical users"): the
// session's steps in plain words, from what the app already knows (the session, the form's report), drawn as Recent activity's step list (.activity-phases:
// ✓ done, ! needs you, ● now). The terminal (#ss-log) is shown instead only for a Claude conversation with Claude help on (claude-help.js); elsewhere it is
// one click away ("Technical log", for support). Guard: test/unit/renderer/session-steps.test.js.
import {date as displayDate} from '../../i18n/format.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {resumeOffered} from '../claude-help.js';
import {isSubmitted} from '../session-state.js';
import {goName, sessionSteps} from '../session-steps-list.js';
import {shared} from './shared.js';
import {clockTime} from './activity.js';
import {$, show} from './core.js';
import {reviewStates} from './session-needs.js';

// A live-log step's time: steps of a hidden form come seconds apart.
const secondsTime = at => displayDate(new Date(at), {hour: '2-digit', minute: '2-digit', second: '2-digit'});
// The terminal only for a Claude conversation with Claude help on; else the steps, and the terminal when "Technical log" was pressed for this session.
const logAsked = new Set();
export const terminalShown = item => (resumeOffered() && (item.kind || 'claude') === 'claude') || logAsked.has(item.id);
const stepLines = item => sessionSteps(item, reviewStates.get(item.id), {submitted: isSubmitted(item), time: clockTime, clock: secondsTime, go: goName(item, shared.held)}).map(step => el('li', step.tone, step.text));
/**
 * The Technical log of a form in Jobadabra's own browser: its recorded steps (lib/session-journal.js). -> whether `item` is one; a Claude session keeps its terminal.
 * Why (A97, 0.9.85, seen live): it has no Claude conversation, so the log was an empty terminal that said "This session has ended" while the form was being reopened.
 */
export function renderFormLog(item) {
  if (!item.background) return false;
  const list = el('ul', 'activity-phases');
  const lines = stepLines(item), last = lines.at(-1);
  list.append(...lines);
  if (last) $('ss-log-last').textContent = `> ${last.textContent}`;   // folded, the log's one line is its last step
  $('ss-transcript').replaceChildren(list);
  show($('ss-transcript'), true);
  show($('ss-terminal'), false);
  show($('ss-offline'), false);
  return true;
}
/** The same steps as plain text, for Copy log. */
export const formLogText = item => stepLines(item).map(line => line.textContent).join('\n');
export function renderSteps(item) {
  const steps = !(resumeOffered() && (item.kind || 'claude') === 'claude');
  show($('ss-steps-card'), steps);
  $('ss-steps-title').textContent = t('pagesSessionSimple.whatHappened');
  if (steps) $('ss-steps').replaceChildren(...stepLines(item));
  renderFormLog(item);   // a step that arrives while the log is open is shown at once
  $('ss-steps-log').textContent = logAsked.has(item.id) ? t('pagesCommon.hideLog') : t('pagesCommon.technicalLog');
}
export function toggleTechnicalLog(item) { if (logAsked.has(item.id)) logAsked.delete(item.id); else logAsked.add(item.id); }

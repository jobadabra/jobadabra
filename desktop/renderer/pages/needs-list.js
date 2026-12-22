// The rows of Needs you and Ready to send, drawn. Needs you: its sections, the easiest first, and one orange button per row that does the row's next step (renderer/next-step.js decides both).
// Why (owner, 20 Dec 2026, on the renders: "B, every button orange"; via coordinator 27: "guide him with call to action button on what is next step"): these sections replace "Submission needs
// verification" and "Needs you first", so a job is in one place only. Rows come from session-log.js (applications) and ready-tab.js (checked jobs, not started); nothing here submits.
import {statusMark} from '../status-mark.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {titleCase} from '../fragment-words.js';
import {hostOf} from '../form-fills-view.js';
import {el, moreButton, pill} from '../components.js';
import {actionButton} from './action-row.js';
import {endedBadly} from '../report-places.js';
import {WORKING, buttonOf, lineOf, needSections} from '../next-step.js';
import {readyPress} from '../ready-action.js';
import {reopening} from '../reopening.js';

const word = (key, values) => t(`pagesNextStep.${key}`, values);
/** A section's head: the first says the gain ("4 jobs need just one step from you"), the others their name and count. */
function headOf(name, count) {
  const head = el('div', 'ready-group-head');
  head.append(el('h2', '', name === 'one' ? word('oneTitle', {count}) : word(`${name}Title`)));
  if (name !== 'one') head.append(pill(String(count), 'warn'));
  if (name === 'answer') head.append(el('span', 'muted', word('answerLead')));
  return head;
}
/** A row's ⋯ (owner, 21 Dec 2026: "let's add this action menu in the main list."): its menu opens without opening the row; off while the application is being ended. */
export function rowMore(items, title, ending = false) {
  const more = moreButton(items, t('pagesCommon.more'));
  more.classList.add('ss-row-more');
  more.setAttribute('aria-label', `${t('pagesCommon.more')}: ${title}`);
  more.disabled = ending;
  more.addEventListener('click', event => event.stopPropagation());
  return more;
}
// The drawer's mark before a row's line; a refusal's words are red beside it, as the drawer's band.
function markStatus(line, status) {
  if (!status) return;
  line.prepend(statusMark(status, true));
  if (status.tone === 'bad') line.classList.add('is-bad');
}
/** Long named questions fold in place. An unchanged question can stay open when Needs you redraws. */
function questionPreview(next, question, expandedText) {
  next.classList.add('ss-question-text');
  if (question.length <= 100) return next;
  const preview = el('div', 'ss-question-preview');
  // Why (21 Dec 2026, Needs you review): the row can open a drawer, but reading or selecting its question must leave the person here.
  preview.addEventListener('click', event => event.stopPropagation());
  const toggle = actionButton('', 'secondary small-btn', () => show(!preview.classList.contains('is-open')));
  const label = toggle.querySelector('span');
  const show = open => {
    preview.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    label.textContent = t(open ? 'pagesStatus.showLess' : 'pagesCommon.more');
  };
  show(next.textContent === expandedText);
  preview.append(next, toggle);
  return preview;
}
/**
 * One row. `identity` holds the Needs you job's company, location and code when available. `menu()` gives its ⋯, `ending`: it is being cancelled or dismissed, so its button says "Cancelling…" and nothing in it can be pressed; `open` is the press on the row itself.
 * The button shows it is busy while its press runs, also across the list's redraws (ready-action.js), and a press that throws calls `failed(reason)` (the window's toast, passed in: importing it here would load the whole window). A step the app does itself has no button.
 * `expanded` enables question previews in Needs you and holds the open question text by row key.
 */
export function rowOf({key, step, fit, title, company, identity = company, tell = '', logo, press, menu = null, ending = false, open = null, line = '', current = false, status = null}, failed, expanded = null) {
  const mine = !ending && !WORKING.has(step[0]), li = el('li', `ss-row tone-${mine ? 'warn' : 'info'}${current ? ' is-current' : ''}${open ? '' : ' is-job'}`), words = el('div', 'ss-row-words'), role = el('b', 'ss-row-role', title);
  Object.assign(li.dataset, {stage: 'needs', step: step[0], key});
  role.title = title;   // one line in the list; the whole title on hover
  const opens = reopening(key);   // pressed here or in its drawer: the row stays where it is and says so until the app answers
  const said = opens ? (step[1]?.fresh ? t('pagesCommon.starting') : word('lineReopening')) : line || lineOf(step), next = el('span', `small ss-row-next ${mine ? 'is-needs' : 'is-filling'}`, said);
  const question = expanded && !opens && !line && step[1]?.question;
  if (!question) next.title = said;
  markStatus(next, status);
  words.append(role, el('span', 'muted small ss-row-top', [identity, tell, Number.isFinite(fit) ? t('pagesReadyTab.match', {fit}) : ''].filter(Boolean).join(' · ')),
    question ? questionPreview(next, question, expanded.get(String(key))) : next);
  words.append(...reportLinks(mine, step, key));
  const label = ending ? t('pagesSessionStates.cancelling') : buttonOf(step);
  let button = null;
  if (label) {
    const action = readyPress(`step:${key}:${step[0]}`, async () => { await press(step, button); }, reason => failed(reason, open ? {view: 'sessions', session: key} : {view: 'jobs', job: key}), t('pagesCommon.tryAgain'));
    button = actionButton(label, ending ? 'secondary' : 'primary', event => { event.stopPropagation(); return action.run(); });
    button.classList.add('small-btn', 'ss-row-do');
    button.setAttribute('aria-label', [`${label}: ${title}`, step[1]?.question].filter(Boolean).join(', '));
    action.made(button);
    if (opens || ending) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
  }
  li.append(...[logo, words, button, menu && rowMore(menu, title, ending)].filter(Boolean));
  if (open) li.addEventListener('click', open);
  return li;
}
// A dead end, or a stop of ours: the person can tell us from the row (owner, 21 Dec 2026: "so that we can make it easy for the user to provide as feedback"). report.js listens.
function reportLink(id) {
  const link = Object.assign(el('button', 'secondary small ss-row-report', t('pagesReport.somethingWrong')), {type: 'button'});
  link.addEventListener('click', event => { event.stopPropagation(); document.dispatchEvent(new CustomEvent('report-application', {detail: {id}})); });
  return link;
}
const reportLinks = (mine, step, key) => (mine && endedBadly(step) ? [reportLink(key)] : []);
const companyWords = name => (name ?? '').trim().replace(/\s+/g, ' ');
/** Case variants share a spelling, preferring the supplied mixed case over a formatted slug or an all-caps name. */
function companySpellings(entries) {
  const names = new Map();
  for (const entry of entries) {
    const raw = companyWords(entry.company), key = raw.toLowerCase();
    if (!raw) continue;
    const name = raw === key ? titleCase(raw) : raw;
    const supplied = raw !== key && raw !== raw.toUpperCase();
    const rank = supplied ? 2 : Number(raw === key);
    if (rank > (names.get(key)?.rank ?? -1)) names.set(key, {name, rank});
  }
  return names;
}
/** The job's identity uses available facts only. Its code belongs to the posting across application attempts. */
function identityOf(entry, names) {
  // Why (21 Dec 2026, #5074): a live application without a company still identifies the site it came from.
  const company = names.get(companyWords(entry.company).toLowerCase())?.name || (entry.url && hostOf(entry.url));
  const code = entry.code?.trim();
  return [company, entry.location?.trim(), code && `#${code}`].filter(Boolean).join(' · ');
}
/** Draws the sections of `entries` into `box`; no entry leaves it empty. */
export function paintNeeds(box, entries, failed) {
  const expanded = new Map([...box.querySelectorAll('.ss-question-preview.is-open')]
    .map(preview => [preview.closest('.ss-row').dataset.key, preview.querySelector('.ss-question-text').textContent]));
  const names = companySpellings(entries);
  box.replaceChildren(...needSections(entries).map(({name, rows}) => {
    const card = el('section', 'card ready-group ap-now'), list = el('ol', 'ss-list');
    card.dataset.section = name;
    list.append(...rows.map(entry => rowOf({...entry, identity: identityOf(entry, names)}, failed, expanded)));
    card.append(headOf(name, rows.length), list);
    return card;
  }));
}

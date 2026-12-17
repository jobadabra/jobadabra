// Applying → Ready to send (owner, 13 Dec 2026: "put it as a new tab in the Applying screen"): the one place a check or a scheduled run ends, as four groups (renderer/ready-groups.js).
// Invariant: nothing here submits. Review opens the filled form on the Applications tab, where its own Submit is, so nobody sends answers they have not seen.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el, pill} from '../components.js';
import {emptyState, reviewList} from '../page-parts.js';
import {chipOf} from '../apply-triage-pick.js';
import {fixAllOf, readinessOf} from '../apply-readiness-view.js';
import {handedWords} from '../handed-words.js';
import {readyCount, readyGroups} from '../ready-groups.js';
import {$, show} from './core.js';
import {shared} from './shared.js';
import {readOf} from './jobs-triage.js';
import {toastMessage} from './startup.js';
import {readyPress} from '../ready-action.js';

const WORDS = {unsure: 'warn', submit: 'good', auto: 'info', needs: 'warn', waiting: 'neutral'};   // each group's tone; its words are pagesReadyTab.<name>Title and <name>Lead
const word = (key, values) => t(`pagesReadyTab.${key}`, values);
let tab = 'apps', deps = {sessions: () => [], open: {}};

const whoOf = ({title, company, fit}) => ({title: title || '', why: [company, Number.isFinite(fit) ? word('match', {fit}) : ''].filter(Boolean).join(' · ')});
// Each button's press, kept by its row and words (press-state.js): busy while it runs, across the tab's redraws; a failure says why in a toast.
const failed = reason => toastMessage(word('actionFailed'), reason, null, 'bad');
function rowsOf(name, entries, lead) {
  const action = (label, run, job, key = job.url) => ({label, ...readyPress(`ready:${key}:${label}`, run, failed, t('pagesCommon.tryAgain')), primary: lead,
    aria: `${label}: ${[job.title, job.company].filter(Boolean).join(' · ')}`});
  return entries.map(({session, job, read}) => {
    if (session) return {key: session.id, ...whoOf({fit: shared.allJobs.find(each => each.url === session.url)?.fit, ...session}), status: name === 'needs' && handedWords(session.background) ? {text: handedWords(session.background), tone: 'neutral'} : null,
      actions: [action(word('review'), () => deps.open.session(session), session, session.id), ...(name !== 'unsure' ? [] : [['wasSent', 'sent'], ['wasNotSent', 'notSent']]
        .map(([label, run]) => ({...action(word(label), () => deps.open[run](session), session, session.id), primary: false})))]};
    if (name === 'waiting') return {key: job.url, ...whoOf(job), actions: []};   // the app's own work: nothing to press
    const missing = name === 'needs' ? fixAllOf(readinessOf(read).todo) : null, blocked = readinessOf(read).blocked;
    const press = name === 'auto' ? action(word('apply'), () => deps.open.apply(job), job)
      : missing && !blocked ? action(word('answer'), () => deps.open.answer(job, missing.first), job) : action(word('openForm'), () => deps.open.form(job), job);
    return {key: job.url, ...whoOf(job), status: name === 'needs' ? {text: chipOf(read).detail, tone: 'neutral', title: chipOf(read).detail} : null, actions: [press]};
  });
}
function groupCard(name, entries, lead) {
  const card = el('section', 'card ready-group'), head = el('div', 'ready-group-head');
  card.dataset.group = name;
  head.append(el('h2', '', word(`${name}Title`)), pill(String(entries.length), WORDS[name]), el('span', 'muted', word(`${name}Lead`)));
  card.append(head, reviewList(rowsOf(name, entries, lead), {joined: true}));
  return card;
}

/** Draws the tab's count, and the tab when it is the one shown. */
export function paintReady() {
  const checks = new Map((shared.allJobs || []).map(job => [job.url, job.check]));   // the row's stored check, for a row the Jobs page has not drawn yet
  const groups = readyGroups(shared.allJobs || [], deps.sessions(), url => readOf(url) || checks.get(url) || null), count = readyCount(groups);
  $('ss-ready-count').textContent = count || '';
  show($('ss-ready-count'), count > 0);
  if (tab !== 'ready') return;
  const names = Object.keys(WORDS).filter(name => groups[name].length);
  $('ready-groups').replaceChildren(...(names.length ? names.map((name, at) => groupCard(name, groups[name], at === 0))
    : [emptyState({icon: 'send', chip: word('emptyChip'), title: word('emptyTitle'), text: word('emptyText'), actions: [{label: word('checkJobs'), run: () => deps.open.check()}]})]));
}
let painting = false;   // a list read tells of every stored check in one go: one paint for all of them
const paintSoon = () => { if (painting) return; painting = true; setTimeout(() => { painting = false; paintReady(); }, 0); };
/** Shows one of Applying's two tabs: 'apps' (the sessions) or 'ready'. */
export function showApplyingTab(name) {
  tab = name;
  document.querySelectorAll('[data-applying-tab]').forEach(node => { const on = node.dataset.applyingTab === name; node.classList.toggle('is-active', on); node.setAttribute('aria-selected', String(on)); });
  show($('ss-apps'), name === 'apps');
  show($('ss-ready'), name === 'ready');
  paintReady();
}
/** `sessions()` -> the Applying list; `open` = {session, sent, notSent, apply, answer, form, check, schedule}: what each button starts, handed in so this page imports no other page. */
export function init(given) {
  deps = given;
  document.querySelectorAll('[data-applying-tab]').forEach(node => node.addEventListener('click', () => showApplyingTab(node.dataset.applyingTab)));
  $('ready-check').addEventListener('click', () => deps.open.check());
  $('ready-schedule').addEventListener('click', () => deps.open.schedule());
  document.addEventListener('session-opened', () => showApplyingTab('apps'));   // an application opened from anywhere is on the Applications tab
  document.addEventListener('sessions-loaded', paintSoon);
  document.addEventListener('readiness-changed', paintSoon);
  paintReady();
}

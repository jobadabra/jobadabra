// A job's apply readiness as the ⋯ menu and the drawer draw it, from the job's ONE stored check (pages/jobs-triage.js readOf; lib/apply-readiness.js keeps it per posting). Pure: the menu item, what
// the check found and what is missing, and the saved sign-in that matches the job (never a password).
// Why (13 Nov 2026, owner, screenshots 888-889 via the coordinator): "let's add a new action on the job to fulffull the apply readiness" ("One action, changes with state") and, on the drawer's
// Application tab, "a tab with Apply readiness and with Account/Credentials"; one model so the menu and both parts read the same check.
// Guard: test/unit/renderer/apply-readiness-view.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {chipOf} from './apply-triage-pick.js';
import {accountNeed, answerableHere, modeOfRead} from './apply-triage-mode.js';
import {keyOf} from './question-filter.js';
import {wasSent} from './open-to-apply.js';
import {shortDay} from './date.js';

const hostOf = url => { try { return new URL(String(url)).hostname.toLowerCase(); } catch { return ''; } };
const lower = text => String(text || '').trim().toLowerCase();

/** Whether the check left something the person can do: a sign-in, an account, a check only they can pass, or saved details the form asks for. */
function fixable(read) {
  const {mode, reason} = modeOfRead(read);
  return mode === 'check' || (mode === 'fill' && reason === 'needs your details');
}

/** The ⋯ menu's one readiness item: "Check apply readiness" before a check, "Fix what's missing" while it needs the person, else "Check again". -> {action: 'check' | 'fix', label}. */
export function menuItemOf(read) {
  if (!read) return {action: 'check', label: t('pagesReadinessTab.check')};
  return fixable(read) ? {action: 'fix', label: t('pagesReadinessTab.fix')} : {action: 'check', label: t('pagesReadinessTab.checkAgain')};
}

/**
 * What is missing, in the person's words, each with its kind ('sign-in' | 'account' | 'check' | 'detail' | 'answer') and the one button it gets (`action`): a sign-in, an account or a check only
 * the person can pass is done on the posting ({type: 'site'}); a saved detail or a question in their own words is answered in the queue ({type: 'queue', queue: 'details' | 'learned', label}).
 * Why (14 Nov 2026, #4325, owner: "The apply readiness should give some call to actions, to make it ready"): every to-do says what to press.
 */
function todoOf(read) {
  const out = [], site = {type: 'site'};
  if (read.login === true) out.push({kind: 'sign-in', words: t('pagesReadinessTab.signIn'), action: site});
  else if (read.accountCreation === true) out.push({kind: 'account', words: t('pagesReadinessTab.account'), action: site});
  if (read.captcha === true) out.push({kind: 'check', words: t('pagesReadinessTab.personCheck'), action: site});
  for (const item of read.match?.missing || []) {   // Why (14 Nov 2026, #4325): the match's items are {kind, label} (lib/triage-match.js missingOf), so the label is read, never `name`
    if (!item?.label) continue;
    const answer = item.kind === 'answer';
    out.push({kind: answer ? 'answer' : 'detail', words: String(item.label), action: {type: 'queue', queue: answer ? 'learned' : 'details', label: String(item.label), asked: String(item.asked || item.label), ...(item.formOnly === true ? {formOnly: true} : {})}});   // Why (17 Dec 2026, owner; formOnly 21 Dec 2026, so a Needs you row can leave those out): keep the short fact label for display and the full asked wording for the queue's question/also lookup
  }
  return out;
}

/** The to-dos the queue can close: {count, first: {queue, label, labels, others}}, or null when none. `first` is the drawer to open (Your details before the questions) with the labels of this job's items in it; `others` the labels of the other drawer, which follows in the same queue (#4421 Gitar: the count covers both). */
export function fixAllOf(todo) {
  // Why (21 Dec 2026, owner audit): a question only the application's own form can take (a consent, a one-job question) has no queue to open; it is asked when the application runs, and no count includes it (answerableHere).
  const queued = (todo || []).filter(item => item.action?.type === 'queue' && answerableHere(item.action));
  const queue = queued.some(item => item.action.queue === 'details') ? 'details' : queued[0]?.action.queue;
  const labelOf = item => item.action.queue === 'details' ? item.action.label : item.action.asked || item.action.label;
  const labels = queued.filter(item => item.action.queue === queue).map(labelOf);
  const asked = queued.filter(item => item.action.queue === queue).map(item => item.action.asked || item.action.label);
  const others = queued.filter(item => item.action.queue !== queue).map(labelOf);
  const otherAsked = queued.filter(item => item.action.queue !== queue).map(item => item.action.asked || item.action.label);
  return queued.length ? {count: queued.length, first: {queue, label: labels[0], labels, asked, others, otherAsked}} : null;
}

/** What Needs you asks of a checked job: fixAllOf, which leaves out the questions only the form can take (a consent, a one-job question). null when none is left to answer here, so its step is to open the saved details. */
export const askedHere = read => fixAllOf(readinessOf(read).todo);

/**
 * The form's required questions as counts: {questions, answered, unjudged}, each null when the check did not read or match them (never a guess).
 * Invariant: answered = questions − missing details − unjudged, so the three never add up to more than the form asked.
 */
function countsOf(read) {
  const questions = Array.isArray(read.questions) ? read.questions.length : null;
  if (questions === null || !read.match) return {questions, answered: null, unjudged: null};
  const unjudged = Number(read.match.unjudged) || 0;
  return {questions, answered: Math.max(0, questions - (read.match.missing || []).length - unjudged), unjudged};
}

/**
 * The drawer's "Apply readiness" part: {checked, chip: {label, tone}, found (the chip's detail), todo [{kind, words}], missing [words], counts {questions, answered, unjudged}, ready (it can be filled as it is), blocked (a sign-in,
 * an account or a person's check: the posting is where the person does it), button ("Check apply readiness" or "Check again")}.
 */
export function readinessOf(read) {
  const {label, tone, detail} = chipOf(read);
  if (!read) return {checked: false, chip: {label, tone}, found: '', todo: [], missing: [], counts: {questions: null, answered: null, unjudged: null}, blocked: false, button: t('pagesReadinessTab.check')};
  // A question only the application's own form can take is listed after the ones the person can answer here, and is not counted with them (21 Dec 2026, owner audit).
  const all = todoOf(read), todo = [...all.filter(item => !item.action.formOnly), ...all.filter(item => item.action.formOnly)];
  const here = all.filter(item => !item.action.formOnly).length;
  const counts = countsOf(read);
  // Why (14 Nov 2026, Gitar on #4379): "it can be filled" only when the check read and matched every question and found it good; an unreadable, unmatched or not-simple form says its own words.
  const ready = !todo.length && tone === 'good' && counts.answered !== null;
  return {checked: true, chip: {label, tone}, found: detail, todo, here, onlyForm: todo.length > 0 && here === 0, missing: todo.map(item => item.words), counts, ready, blocked: todo.some(item => item.action.type === 'site'),
    button: t('pagesReadinessTab.checkAgain')};
}

/**
 * What the Apply readiness part says of a sent job, or null for one not sent: {title, text}. "Filled and sent" only where the form's answers were captured at sending (`submitted.captured`
 * 'Form', job-page-view.js submittedOf); a job marked Applied by hand or sent elsewhere was never seen, so it is only "Sent". No date is invented.
 */
export function sentOf(job, app = null, submitted = null) {
  if (!wasSent(job, app)) return null;
  const on = app?.applied_on || job?.applied_on;
  const date = submitted?.when || (on ? shortDay(on) : '');
  const key = !date ? 'sentNoDate' : submitted?.captured === 'Form' ? 'sentFilled' : 'sentOn';
  return {title: t(`pagesReadinessTab.${key}`, {date}), text: t('pagesReadinessTab.sentText')};
}

/**
 * The drawer's "Account / Credentials" part: what the site asks ('sign-in' | 'create' | 'none', or 'unknown' before a check) and the saved sign-in of Settings → Credentials that matches the job
 * (`rows` from the credentials channel: {host, email, job, state, companies}), by the job's own link, then the link's host, then the company. -> {need, saved: {host, email, state} | null}.
 * Invariant: only host, e-mail and state leave this function; a password never does.
 */
export function accountOf(job, read, rows = []) {
  const need = !read ? 'unknown' : accountNeed(read)?.why || 'none';
  const list = (rows || []).filter(row => row && !row.unassigned);
  const host = hostOf(job?.url), company = lower(job?.company);
  const row = list.find(item => item.job && item.job === job?.url) || list.find(item => host && lower(item.host) === host)
    || list.find(item => company && (item.companies || []).some(name => lower(name) === company)) || null;
  return {need, saved: row ? {host: String(row.host), email: String(row.email || ''), state: String(row.state || '')} : null};
}

/**
 * Where a queue press goes (#4850 review). `hidden`: a wanted question held on the form only (a consent or one-job verdict), `keys`: the wanted items the queue holds,
 * -> 'queue' | 'queue-and-name' (the queue for the rest, a toast names the form-only one) | 'elsewhere' (pending, never a new application).
 */
export function queueRoute({hidden, keys}) {
  if (keys.length) return hidden ? 'queue-and-name' : 'queue';
  return 'elsewhere';
}

/** Match a fact or the question's wording. Prefer the active employer among duplicate form rows, including pooled wordings. */
export function keyFor(now, queue, label, company = '') {
  const wanted = keyOf(label);
  if (!wanted) return '';
  const rows = now[queue] || [];
  if (queue === 'details') return rows.find(row => keyOf(row.details?.fact) === wanted)?.key || '';
  const wording = row => keyOf(row.question) === wanted;
  const matches = rows.filter(row => wording(row) || (row.also || []).some(wording));
  if (!company) return matches[0]?.key || '';
  const employer = row => lower(row.company) === lower(company) && wording(row);
  // A sole pooled row can serve this job via its own stored question. With several other employers' rows there is no single key to open.
  const own = matches.find(employer) || matches.find(row => (row.also || []).some(employer));
  return own?.key || (matches.length === 1 ? matches[0].key : '');
}

/**
 * The keys a job's queue opens on, from a list of questions (`now`, as jobs-questions.js questionsNow): `labels`/`asked` in drawer `queue`, then Fix all's `others`/`otherAsked` in the other one.
 * -> {drawer: the drawer to open (the asked one when it holds any), keys}. Pure.
 */
export function queueScope(now, {queue, labels, asked = labels, others = [], otherAsked = others, company = ''}) {
  const other = queue === 'details' ? 'learned' : 'details';
  const keysFor = (drawer, names, original) => names.map((label, at) => keyFor(now, drawer, label, company) || keyFor(now, drawer, original[at] || label, company)).filter(Boolean);
  const mine = keysFor(queue, labels, asked);
  return {drawer: mine.length ? queue : other, keys: [...new Set([...mine, ...keysFor(other, others, otherAsked)])]};
}

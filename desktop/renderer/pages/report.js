// The report window of a place (a search, an application, a page): a reason to pick, optional words, Send. The app gathers what goes with it; the person picks nothing to attach.
// Why (21 Dec 2026, owner: "Report this search or report this apply sessions and normal \"Send feedback\" should have a bit different UIs… it should not be up-to-the user to select things or include screenshots"):
// same route and same held snapshot as Send feedback (lib/feedback-handlers.js: redacted, and "See what's sent" shows exactly what leaves), never the Profile. Places: ../report-places.js. Guard: integration/app/screen-report.test.js.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {el} from '../components.js';
import {addCommand} from '../palette.js';
import {readScreenData, screenKey} from '../feedback-data.js';
import {placeOf} from '../report-places.js';
import {withoutCode} from '../code-hidden.js';
import {plainError} from '../run-warnings.js';
import {NO_PLACE} from '../targets.js';
import {$, runWhen} from './core.js';
import {shared} from './shared.js';

const STRATEGY_WAIT = 700;
let open = null;
let app = {};   // what app.js hands in (init): the session opener, the list, a form's reported state, the toast. Imported here they would close import cycles.
let strategyRead = null;
/** Reads the roles and places ahead, as soon as a search's report button is on screen. Takes nothing; returns the one shared read (null when it failed, then read again next time). */
export function warmStrategy() {
  strategyRead ||= window.pilot.strategyData().catch(() => null).then(found => { if (!found?.roles) strategyRead = null; return found; });
  return strategyRead;
}   // this window's report: {about, attempt source, held, chips}; a new one replaces it

const drawnChips = place => place.chips.map(([code, word]) => {
  const button = Object.assign(el('button', 'secondary small', t(`pagesReport.${word}`)), {type: 'button'});
  button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', () => {
    const on = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', String(on));
    button.className = `${on ? 'primary' : 'secondary'} small`;
    open.chips[on ? 'add' : 'delete'](code);
  });
  return button;
});

// "See what's sent": what is always sent, then the held text of each part, exactly as it leaves.
function preview({identity, page, logs, shot}) {
  const always = [`app version: ${identity?.version || '-'}`, `system: ${identity?.platform || '-'}`, `install id: ${identity?.install || '-'}`, ...(shot ? ['a picture of this window'] : [])].join('\n');
  return [['Always sent', always], ...(page ? [['What this is about', page.text]] : []), ...(logs ? [['Logs', logs.text]] : [])].map(([title, text]) => `===== ${title} =====\n${text}`).join('\n\n');
}

/** Opens the window for `about` (a place of ../report-places.js or a page's key). `line`: what it is about, in words; `data`: what that place knows; `run`: the search's run, for its log; `key`: the session or search it was pressed on. */
export async function openReport({about, title = '', attempt = '', include = {screenshot: true, logs: true, page: true, profile: false}, line = '', data = null, run = null, sessionId = '', only = '', latestSearch = false}) {
  const place = placeOf(about), mine = open = {about, captureId: '', chips: new Set(), include};
  const shown = data || readScreenData(about).data;
  // The picture is taken now, before this window draws over what the person is reporting.
  // Its own held copy (captureId): Send feedback opened on top takes another, and the attempt is the one of this moment.
  const held = await withoutCode(() => window.pilot.feedbackPrepare(about, {screen: about, source: 'report', data: shown}, {run, report: {sessionId, latestSearch, attempt, only}})).catch(() => null);
  if (open !== mine) return;
  mine.captureId = held?.captureId || '';
  $('report-title').textContent = title || t(`pagesReport.${place.title}`);
  $('report-about').textContent = line;
  $('report-about').hidden = !line;
  $('report-ask').textContent = place.ask ? t(`pagesReport.${place.ask}`) : '';
  $('report-ask').hidden = $('report-chips').hidden = !place.chips.length;
  $('report-chips').replaceChildren(...drawnChips(place));
  $('report-words-label').textContent = t(`pagesReport.${place.words}`);
  $('report-words').value = '';
  $('report-sent').textContent = t(`pagesReport.${place.sent}`);
  $('report-answer').textContent = t('pagesReport.answerHere');
  $('report-send').textContent = t('pagesReport.send');
  $('report-send').disabled = false;
  $('report-preview').textContent = preview({...held, shot: include.screenshot ? held?.shot : null});
  $('report-message').textContent = '';
  $('report-dialog').showModal();
}

/** The report of one finished search (the card, or Reports → Searches). `run`: {pageId, startedAt, endedAt, new, problem, log}; `latest`: the find card's own search, the one this app ran last, so the report carries its attempt. */
export async function reportSearch(run, {failed = false, few = false, latest = false} = {}) {
  if (!run) return;
  // The strategy is read by the engine and can take seconds: a press must answer, so it goes with the report only when it is there at once.
  const strategy = await Promise.race([warmStrategy(), new Promise(done => setTimeout(done, STRATEGY_WAIT, null))]), about = failed ? 'search-failed' : few ? 'search-few' : 'search';
  strategyRead = null;   // used once: the next report reads what is set then
  const added = Number.isInteger(run.new) ? t('pagesReport.added', {count: run.new}) : '';
  await openReport({about, latestSearch: latest, line: [run.startedAt ? runWhen(run.startedAt) : '', failed ? run.problem || '' : added].filter(Boolean).join(' · '),
    data: {search: {startedAt: run.startedAt || '', endedAt: run.endedAt || '', added: run.new ?? null, found: run.found ?? null, scored: run.scored ?? null, problem: run.problem || ''},
      roles: strategy?.roles || [], places: strategy?.locations || []},
    run: {id: run.pageId, kind: 'search', trigger: run.trigger, where: run.where, startedAt: run.startedAt, endedAt: run.endedAt, summary: run.summary || run.result, log: run.log || []}});
}

const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g, LOG_TAIL = 6000;
// What the report of an application is judged by: the form's state, the answers the app can read (the open page of a held form, else its saved copy) and the end of its log.
async function evidenceOf(item, id) {
  const read = item?.background?.state === 'ready_for_review' ? await window.pilot.reviewRead(id).catch(() => null) : null;
  const answers = [...(read?.rows || []), ...(read?.saved || [])].map(({label, value}) => ({question: label, answer: value}));
  const output = await window.pilot.sessionOutput(id).catch(() => '');
  return {form: app.form(id) || null, answers, log: String(output || '').replace(ANSI, '').slice(-LOG_TAIL)};
}

/** The report of one application, from its row or the drawer: the drawer is opened first, so what is sent and pictured is what the person sees of it. `id`: the session's; returns when the window is open. */
export async function reportApplication(id, about = 'application') {
  await app.openSession(id);   // already open: it stays as it is
  const item = app.sessions().find(each => each.id === id), words = node => $(node)?.textContent.trim() || '';
  await openReport({about, sessionId: id, line: [words('ss-title'), words('ss-role').replace(/^·\s*/, ''), words('ss-next-title')].filter(Boolean).join(' · '),
    data: {application: {url: item?.url || '', status: item?.status || '', stopped: item?.stuck || '', state: item?.background?.state || '', reason: item?.background?.reason || '', mode: item?.background?.mode || ''},
      shown: ($('ss-drawer')?.innerText || '').replace(/\n{3,}/g, '\n\n'), ...await evidenceOf(item, id)}});
}

/** The report of one connection that did not connect: codes and counts only, and no picture (a sign-in or an address can be on screen). `why`: its words. */
export const reportConnection = (service, tried, why) => openReport({about: 'connect', only: 'app', title: t('pagesReport.connectTitle', {name: service.name, why}), attempt: tried.attempt,
  include: {screenshot: false, logs: true, page: true, profile: false},
  data: {connection: service.id, step: tried.step, reason: tried.reason, seconds: tried.seconds, at: new Date(tried.at).toISOString()}});

/** The report of an update that did not finish, from its pop-up: its own facts and no picture. `state`: the install as the app last said it (lib/app-updates.js). */
export const reportUpdate = state => openReport({about: 'update', only: 'app', title: t('pagesReport.updateTitle', {version: state.version}), include: {screenshot: false, logs: true, page: true, profile: false},
  data: {update: {version: String(state.version || ''), from: String(state.from || ''), beta: !!state.beta, why: String(state.why || ''), error: String(state.error || '').slice(0, 200), bytes: Number(state.bytes) || 0, total: Number(state.total) || 0}}});

/** Report whatever page is open: ⌘K. */
export const reportPage = () => openReport({about: screenKey().split(':')[0]});

/** Called once by app.js: wires Send, the drawer's flag, the Needs you rows' event and the ⌘K command. Takes {openSession, sessions(), form(id), toast}; returns nothing; a send that fails says why in the window. */
export function init(deps) {
  app = deps;
  addCommand({group: 'Go to', name: () => t('pagesReport.problemTitle'), hint: '', keywords: 'report bug broken wrong problem feedback', run: () => void reportPage()});
  const flag = $('ss-tell');
  flag.title = t('pagesReport.applicationButton');
  flag.setAttribute('aria-label', flag.title);
  flag.addEventListener('click', () => reportApplication(shared.openSessionId));
  // The Needs you row's "Something wrong?" (needs-list.js) asks here by an event: importing this file there would close an import cycle.
  document.addEventListener('report-application', event => reportApplication(event.detail.id, 'application-end'));
  $('report-send').addEventListener('click', async event => {
    event.preventDefault();
    const mine = open, button = $('report-send'), text = $('report-words').value.trim();
    button.disabled = true;
    const result = await window.pilot.sendFeedback(text, '', mine.include,
      {about: mine.about, chips: [...mine.chips], captureId: mine.captureId}).catch(error => ({ok: false, error: error.message}));
    if (open !== mine) { if (result?.ok) app.toast(t('pagesReport.sent'), t('pagesReport.answerHere'), NO_PLACE.done, 'good'); return; }   // another report window opened meanwhile: it is not this answer's to close
    if (!result?.ok) { button.disabled = false; $('report-message').textContent = plainError(result?.error || t('pagesStatus.notSent')); return; }
    $('report-dialog').close();
    app.toast(t('pagesReport.sent'), t('pagesReport.answerHere'), NO_PLACE.done, 'good');
  });
}

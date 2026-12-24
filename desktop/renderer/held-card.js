// The drawer's card of a form our server keeps open for the person: what it says and its one next step, from what main says of it (lib/held-form.js) and the page's own facts. Pure, no DOM.
// The pictures the owner approved, 23 Dec 2026: "Yes, build it", "Send in our drawer", and "yes" to the words for a form that is not sent. Guard: test/unit/renderer/held-card.test.js.
// Invariants: "Sent" only for a confirmed press; while the form can go on there, nothing offers to fill it again; once it cannot, Continue goes on here from the saved answers.
import '../i18n/screens-pages.js';
import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
import {date} from '../i18n/format.js';

const applying = (key, values) => t(`pagesApplying.${key}`, values), own = (key, values) => t(`pagesHeldForm.${key}`, values), step = key => t(`pagesNextStep.${key}`);
const clock = at => (at ? date(at, {hour: '2-digit', minute: '2-digit'}) : '');
const day = at => date(at, {weekday: 'short', hour: '2-digit', minute: '2-digit'});
const TONES = {ready: ['good', 'send'], yours: ['warn', 'hand'], reopening: ['info', 'refresh'], sending: ['info', 'send'], sent: ['good', 'check-circle'], unknown: ['warn', 'help'], refused: ['bad', 'x-circle']};
const PATHS = {sending: ['done', 'done', 'now'], unknown: ['done', 'done', 'now'], sent: ['done', 'done', 'done'], refused: ['done', 'done', 'failed']};
const ENDINGS = {hold_over: () => ['ready', t('pagesCloudConsent.savedFilledTitle')], consent_withdrawn: () => ['yours', own('turnedOff')], server_stopped: () => ['yours', t('pagesCloudConsent.needsTitle')], not_held: () => ['yours', own('over')]};

/** Our server's page is not the way on any more: Continue here with the answers saved on this computer, else the form's copy in the person's browser. */
function goOnHere(kind, title, background) {
  const saved = background.kept === true && background.server?.saved === true;
  return {kind, title, text: saved ? t('pagesCloudConsent.savedFilledNote') : t('activityNotice.reviewSelf'), row: [saved ? 'fillAgain' : 'openBrowser']};
}

const UNSURE = {ask: 'unsureTitle', moved: 'notConfirmedYet', form: 'formStillTitle'};   // a Send without a confirmation, in the words every form has (ready-groups.js sendTitleKey)
function pressed({next}) {
  if (next === 'sent') return {kind: 'sent', title: applying('sentTitle')};
  if (next === 'wait') return {kind: 'sending', title: applying('sendingTitle'), text: applying('sendWaiting'), row: ['heldBusy']};
  if (UNSURE[next]) return {kind: 'unknown', title: applying(UNSURE[next]), text: applying('unsureNote'), row: ['unsure']};
  return next === 'refused' ? {kind: 'refused', title: applying('refusedTitle'), row: ['heldLook']} : null;
}

// Before it is opened: what the server left for the person, and until when it stays.
function resting(form, background) {
  const why = background.server?.why, text = form.until ? own('until', {until: day(form.until)}) : '';
  if (form.check || why === 'check') return {kind: 'yours', title: step('lineSolveCheck'), text, row: ['heldOpen']};
  return background.reason === 'filled_on_server' ? {kind: 'ready', title: t('pagesPipeline.ready'), text, row: ['heldOpen']} : {kind: 'yours', title: step('lineFinishForm'), text, row: ['heldOpen']};   // words-ok: our own hand-off reason id
}

function opened({form, press}, facts) {
  const left = facts?.left?.length || 0;
  if (form.check) return {kind: 'yours', title: step('lineSolveCheck'), row: ['heldCheck']};
  if (press.reason === 'not_taken') return {kind: 'yours', title: applying('formStillTitle'), text: applying('yoursNoteOne'), row: left ? ['heldFinish'] : ['heldSend']};
  if (!facts) return {kind: 'reopening', title: t('helperFlow.reopeningTitle'), text: applying('stepOpening')};   // no Send before the page said what it still needs
  if (left) return {kind: 'yours', title: applying('answersLeft', {count: left}), text: applying('yoursAfter'), row: ['heldFinish']};
  if (form.paused) return {kind: 'yours', title: own('paused'), text: own('pausedNote'), row: ['heldSend']};
  if (press.reason) return {kind: 'yours', title: own('notYet'), text: own(press.reason === 'reserve_failed' ? 'noAnswer' : 'again'), row: ['heldSend']};
  return {kind: 'ready', title: t('pagesPipeline.ready'), text: applying('readyNote'), row: ['heldSend']};
}

function choose(held, facts, background) {
  const {link, form, press, next} = held, after = form.check && form.held && UNSURE[next] ? null : pressed(held);   // while a site's check stands the card shows only the check (owner, 22 Dec 2026, A148)
  if (link === 'offline') return {kind: 'reopening', title: own('offline'), text: own('offlineNote')};
  if (after) return next === 'sent' && press.at ? {...after, text: applying('sentNoteAt', {time: clock(press.at)})} : after;
  if (link === 'ended' || !form.held) return goOnHere(...(ENDINGS[form.ended] || ENDINGS.not_held)(), background);
  if (next === 'here') return goOnHere('yours', own('notFromHere'), background);
  if (link === 'connecting') return {kind: 'reopening', title: t('helperFlow.reopeningTitle'), text: applying('stepOpening')};
  return link === 'open' ? opened(held, facts) : resting(form, background);
}

/**
 * `held`: {link: closed | connecting | open | offline | ended, form, press, next}; `facts`: the open page's ({left}); `background`: the session's.
 * -> {kind: 'held', live, row, status}, `status` as drawer-status.js drawerStatus gives it, `row` the drawer's buttons by name (pages/held-live.js draws those that start with "held").
 */
export function heldCard(held, {facts = null, background = {}} = {}) {
  const {kind, title, text = '', row = []} = choose(held, facts, background), [tone, icon] = TONES[kind], marks = PATHS[kind] || ['done', 'todo', 'todo'];
  const labels = [applying('pathFilled'), applying('pathPressed'), applying('pathAnswer')], live = held.link === 'open' && held.next !== 'here' && held.next !== 'sent';
  return {kind: 'held', live, input: live, row, title, meta: '', note: text, tone, frame: '', filling: '', marks: live, show: false, pill: null, submit: null,
    status: {kind, tone, icon, busy: kind === 'sending', moving: ['sending', 'reopening'].includes(kind), working: ['sending', 'reopening'].includes(kind), title, text, since: kind === 'sending' ? held.press.at : 0,
      path: marks.map((mark, at) => ({label: labels[at], mark, time: at === 1 && mark === 'done' ? clock(held.press.at) : ''}))}};
}

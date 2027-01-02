// The live card's pure parts (renderer/pages/session-live.js draws them): what a hidden-browser session's Applying card says in each of its
// states, which buttons the drawer shows for it (liveButtons), and how a press or a key on the page's picture becomes the page's own. No DOM here. Guard: test/unit/renderer/session-live.test.js.
import '../i18n/screens-helpers.js';
import '../i18n/screens-pages.js';
import '../i18n/activity-notices.js';
import {t} from '../i18n/index.js';
import {date} from '../i18n/format.js';
import {backgroundStatus} from './background-status.js';
import {pressedForm, pressedRefused, afterPressOf, pressedUnsure, sendTitleKey} from './ready-groups.js';
import {endingTitle} from './ending-words.js';
import {formGone} from './handed-words.js';
import {servedForm, servedTitle, serverReason} from './server-form.js';
import {isFileQuestion, isSecretQuestion, keyOf} from './question-filter.js';
import {linkOffLine, sessionLabel} from './session-state.js';
import {wasReady} from './ready-groups.js';
import {answersInPage} from './answers-in-page.js';
import {ownBrowserCard} from './own-browser-card.js';
const FILLING = new Set(['preflight', 'filling']);
const HANDOFF = new Set(['needs_user_handoff', 'manual_submit_required']);
// The card's pill is the session's one label (session-state.js sessionLabel) with the card's own page facts; a hand-off with no word of its own says Needs you.
const pillOf = (background, cancelling, facts = {}) => (cancelling || backgroundStatus({background}) ? sessionLabel({background, cancelling}, facts) : [t('helperState.needsYou'), 'warn']);
const dayTime = ms => date(ms, {weekday: 'short', hour: '2-digit', minute: '2-digit'});   // the server deletes its copy at this time
const clock = ms => (ms ? date(ms, {hour: '2-digit', minute: '2-digit'}) : '');

/** The last recovery checkpoint on disk, in local time. Omit the label until a checkpoint is available. */
export function recoveryLabel(at) {
  return Number.isFinite(at) ? t('helperFlow.recoverySavedAt', {time: date(at, {month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit'})}) : '';
}

/** "9:41" for the time left until `dueAt` (a started second counts); '' when there is no due time or it has passed. */
export function countdownLabel(dueAt, now) {
  const left = Math.ceil((dueAt - now) / 1000);
  if (!dueAt || left <= 0) return '';
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}

/** The card of a job that has not started: waiting for its turn, or (connection closed) waiting on the connection. Pure. */
function waitingCard(background, linkOff, cancelling, pageOpen = false) {
  const base = {kind: 'waiting', live: false, meta: t('helperFlow.liveBrowserHidden'), frame: '', input: false, filling: '', submit: null, marks: false};
  if (linkOff) return {...base, title: t('helperFlow.liveBrowserUnheard'), pill: pillOf(background, cancelling, {linkOff}), tone: 'warn', note: linkOffLine(linkOff, t('helperFlow.liveHiddenBrowser'))};
  // Why (owner, 18 Dec 2026; coordinator 27, 20 Dec 2026): a kept form being reopened says so: closed by a restart it comes back by itself (lib/kept-forms.js), and one queued behind the others is titled "Waiting for its turn" until it opens (24 Dec 2026: six said "Reopening" while two were),
  // and one the person opened again (`pressed`, Fill it again) says nothing about a restart. Its page opens before the run says so, so `probe` makes the drawer look for it and `pageOpen` then offers Watch live (A95, 22 Dec 2026).
  const queued = !!background.waitsForSlot && !pageOpen;
  if (background.restored) return {...base, live: pageOpen, probe: true, queued, title: t(queued ? 'helperFlow.waitingTurn' : 'helperFlow.reopeningTitle'), pill: pillOf(background, cancelling), tone: queued ? 'neutral' : 'info', note: t(background.pressed ? 'helperFlow.reopeningPressedNote' : 'helperFlow.reopeningNote')};
  // Why (owner's live test on 0.9.72, via coordinator 27, 19 Dec 2026): a job not yet claimed while slots are free is starting, not waiting its turn (background-status.js).
  if (!background.waitsForSlot) return {...base, title: t('pagesCommon.starting'), pill: pillOf(background, cancelling), tone: 'neutral', note: t('pagesReadyTab.startingNote')};
  return {...base, title: t('helperFlow.waitingTurn'), pill: pillOf(background, cancelling), tone: 'neutral', note: t('helperFlow.waitingTen')};
}

/** The card of an application our servers have or gave back (lib/cloud-runs.js), or null: no page here to draw or press. Stop while they have it (pages/session-live.js draws it for every 'waiting' card), Open in my browser once they gave it back. Pure. */
function serverCard(background, cancelling) {
  const base = {live: false, meta: '', pill: pillOf(background, cancelling), frame: '', input: false, filling: '', submit: null, marks: false};
  if (background.state === 'cloud') return {...base, kind: 'waiting', title: t(background.mode === 'fill' ? 'pagesCloudConsent.fillingTitle' : 'pagesCloudConsent.cloudTitle'), tone: 'info', note: t(background.mode === 'fill' ? 'pagesCloudConsent.fillingNote' : 'pagesCloudConsent.cloudNote')};
  if (!servedForm(background) || !HANDOFF.has(background.state)) return null;
  // Why (A118, owner, 22 Dec 2026, on the picture: "Yes, with both changes"): answers kept here go on in the app (Continue), so no Open in my browser; since 23 Dec 2026 (A270) a form with nothing filled has Continue too. Whether a copy is kept is read at each draw, and only a fill that never presses marks it saved.
  const saved = background.kept === true && background.server?.saved === true, filled = background.reason === 'filled_on_server', served = {...base, kind: 'served', ...servedTitle(background, saved)};
  const why = note => [serverReason(background), note].filter(Boolean).join(' ');
  if (saved) return {...served, saved, note: filled ? t('pagesCloudConsent.savedFilledNote') : why(t('pagesCloudConsent.savedNeedsNote'))};
  if (!filled && background.server?.empty === true) return {...served, empty: true, note: why(t('pagesCloudConsent.emptyNote'))};   // A270: nothing to put back, so it is filled here
  const until = background.server?.until, kept = words => (until ? t(words, {until: dayTime(until)}) : t('activityNotice.reviewSelf'));   // an application of Apply for me has no form kept there: it is done afresh
  return {...served, note: filled ? kept('pagesCloudConsent.filledNote') : why(kept('pagesCloudConsent.needsNote'))};
}

// Why (13 Dec 2026, the end-to-end run): Submit was pressed and no confirmation came, so nothing here offers to fill or submit. While its page is open in this app, the person's own mouse and keys reach it: a site may
// ask for a check after the press, and only the person can do it. Why-changed (owner, 21 Dec 2026, live on 0.9.81: "I cannot click, cannot solve the captcha in this live preview"; "Can't we make the clicks propagate?"): it was only to be looked at.
function unsureCard(background, cancelling) {
  // Why (21 Dec 2026, owner via coordinator 27, A63/A65, A88; the pictures approved): a form still open after Send says what it still asks, a refused one says the site did not accept it, each with when Send was pressed (the person's own Send comes after reading that);
  // every other case asks plainly "Was it sent?" with the press time. Neither draws a Submit: the person's own Send is on the page.
  const refused = pressedRefused(background), form = refused || pressedForm(background), at = background.submittedAt, when = at ? t('pagesApplying.pressedAt', {date: date(at, {day: 'numeric', month: 'short'}), time: new Date(at).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}) : '';
  return {kind: 'unsure', live: !background.cloudAt, title: t(sendTitleKey(background)), meta: when, pill: cancelling ? pillOf(background, cancelling) : null, tone: 'warn', frame: '',
    note: t(pressNoteKey(background, refused, form)), input: !background.cloudAt, filling: '', marks: false,
    submit: form ? {on: false, hint: t('helperFlow.usePageSubmit')} : null, ...(refused ? {refused} : {})};
}

// Why (A01, 20 Dec 2026): LinkedIn's own sign-in page ended this run. The general card ("The form closed", Fill it again) hid that, and a new fill inside LinkedIn's 24 h pause
// (lib/easy-apply-batch.js) is only handed back. So: renew the sign-in now, fill it again after the pause.
const LINKEDIN_PAUSE_MS = 24 * 3600 * 1000;
function linkedinCard(background, cancelling, now) {
  if (background.reason !== 'linkedin_signed_out' || !HANDOFF.has(background.state)) return null;   // words-ok: our own hand-off reason id
  const until = (background.handoffAt || 0) + LINKEDIN_PAUSE_MS, paused = !background.handoffAt || until > now();   // an unknown time counts as inside the pause, as the row does (next-step.js)
  return {kind: 'linkedin', paused, live: false, title: t('pagesReadyTab.linkedinOutTitle'), meta: '', pill: pillOf(background, cancelling), tone: 'warn', frame: '',
    note: paused && background.handoffAt ? t('pagesReadyTab.linkedinOutNote', {until: dayTime(until)}) : t('pagesReadyTab.linkedinOutAfter'), input: false, filling: '', submit: null, marks: false};
}

/** The card of an application whose job is no longer online: nothing to fill, so its one button takes the job off the list; else null. Pure. */
const postingGoneCard = (background, cancelling, note) => (background.reason !== 'posting_gone' || !HANDOFF.has(background.state) ? null   // words-ok: our own hand-off reason id, not page knowledge
  : {kind: 'posting', live: false, title: t('pagesNextStep.linePostingClosed'), meta: '', pill: pillOf(background, cancelling), tone: 'warn', frame: '', note, input: false, filling: '', submit: null, marks: false});

/** The card of an application whose form was never found: how it ended, and its one way on, the person's own browser; else null. `stuck`: the session's ending. Pure.
 * Why (21 Dec 2026, seen live, via coordinator 27): it said "Finish the fields that are left" about a page with no form. */
const unreadCard = (background, cancelling) => (background.reason !== 'run_unreadable' || !HANDOFF.has(background.state) ? null   // words-ok: our own hand-off reason id, not page knowledge
  : {kind: 'unread', live: false, title: t('pagesNextStep.lineStartAgain'), meta: '', pill: pillOf(background, cancelling), tone: 'warn', frame: '', note: '', input: false, filling: '', submit: null, marks: false});
/** The card of a fill that stopped because the job's prepared answers could not be read (extension/kit-ask.js): nothing was filled; else null. Pure. */
const kitUnreadCard = (background, cancelling) => (background.reason !== 'kit_unread' || !HANDOFF.has(background.state) ? null   // words-ok: our own hand-off reason id, not page knowledge
  : {kind: 'kit', live: false, title: t('helperTail.kitUnreadTitle'), meta: '', pill: pillOf(background, cancelling), tone: 'warn', frame: '', note: t('helperTail.kitUnreadNote'), input: false, filling: '', submit: null, marks: false});
const noFormCard = (background, {cancelling, note, stuck}) => (background.reason !== 'no_form' || !HANDOFF.has(background.state) ? null   // words-ok: our own hand-off reason id, not page knowledge
  : {kind: 'noform', live: false, title: endingTitle(stuck), meta: '', pill: pillOf(background, cancelling), tone: 'warn', frame: '', note, input: false, filling: '', submit: null, marks: false});

/** The card of an application nothing here may fill or send: its Submit was pressed without a confirmation, or our servers have it or gave it back; else null. Pure. */
const handedCard = (background, cancelling) => (pressedUnsure(background) ? unsureCard(background, cancelling) : serverCard(background, cancelling));

/** The title and step of a form the person finishes or reviews: its sign-in first, then the fields left (`left`, null until the page is read), then the review. Pure. */
function reviewStep({left, judged, signIn}) {
  if (signIn) return {step: 'signIn', title: t('pagesNextStep.lineSignIn')};
  if (left > 0) return {step: 'finishForm', title: t('helperFlow.youFinish', {count: left})};
  if (left === null) return judged ? {step: '', title: t('helperFlow.reviewFilled')} : {step: 'finishForm', title: t('pagesNextStep.lineFinishForm')};
  return {step: 'finishForm', title: t('helperFlow.reviewFilled')};
}
/** The site's own refusal, naming what it still needs (A169, lib/named-refusal.js). */
function refusedByThePage(card, {refusedAt, afterMissing: names}) {
  if (!(refusedAt > 0) || !names?.length) return card;
  return {...card, step: 'finishForm', refused: true, tone: 'bad', title: names.length === 1 ? t('helperFlow.refusedNeeds', {field: names[0]}) : t('helperFlow.refusedNeedsMany', {count: names.length}), note: t('helperFlow.refusedNeedsNote')};
}

/** The card of a filled form the person reviews or finishes (the last state of liveCard): with required fields left it says they are the person's. Pure. */
function reviewCard(background, facts, {left, filled, note, cancelling, count}) {
  const judged = background.state === 'ready_for_review';
  // Why (16 Dec 2026, owner: "there are 2 fields left … can I just switch … and have the exact session?"; the render approved as shown): with fields left, the card says how many
  // are yours and offers Show it: the same live page, large, with the fields left numbered and named (pages/session-live.js).
  const yours = left > 0;
  const signIn = background.reason === 'sign_in_required';   // words-ok: our own hand-off reason id
  const card = {kind: 'review', live: true, ...reviewStep({left, judged, signIn}),
    meta: yours && count ? t('helperState.filledOf', {done: count.total - count.left, total: count.total}) : yours && facts.fields ? t('helperFlow.filledOf', {done: facts.filled ?? facts.fields - left, of: facts.fields}) : filled ? t('helperFlow.filledBrowser', {time: filled}) : t('helperFlow.inBrowser'),
    pill: pillOf(background, cancelling), tone: 'warn', frame: '', note: signIn ? t('pagesReadyTab.signInNote') : judged ? t('helperFlow.livePageEdit') : note || t('helperFlow.applicationNeedsYou'), show: yours,
    ...(left === 0 && !judged && !signIn ? {full: true} : {}), input: true, filling: '', marks: true, submit: {on: false, hint: !judged ? t('helperFlow.usePageSubmit') : left === null ? t('helperFlow.readingPage') : t('helperFlow.requiredLeft', {count: left})}};
  return !judged && !signIn ? refusedByThePage(card, background) : card;
}

// Why (owner, 18 Dec 2026: "Too many times the tab/session is getting lost … there is no way to restore in the exact state"; 27's report: the drawer said "The page is closed … Open in my browser"
// with no such button and no way to fill it again): a form whose page is gone says so, and Continue is its one action (lib/fill-again.js; one word since 21 Dec 2026, owner).
const GONE_KINDS = new Set(['review', 'check', 'ready']);
const GO_ON = () => ({button: t('pagesNextStep.buttonContinue')});   // the closed card's one button, as next-step.js names it
// What the card says of its words (owner, 21 Dec 2026, "Yes, use these (Recommended)"): nothing kept goes on from the saved answers; and since the refill keeps the job's own mode, one that will send by itself (`refillSends`, lib/fill-again.js refillMode) says so.
// A pressed Submit without a confirmation never gets here (handedCard comes first), so "Nothing has been sent yet" is always true. Guard: test/unit/renderer/session-live.test.js.
const closedWords = (background, key) => [t(`${key}${background.kept === true ? '' : 'Fresh'}`, GO_ON()), background.refillSends === true ? t('pagesReadyTab.closedNoteAuto') : ''].filter(Boolean).join(' ');
// A136: one that waited at the site's check says so; after the one refill the app makes by itself (lib/background-continue.js refillsOnceAfterCheck) it is not opened again without the person's press.
const checkWords = background => [t('pagesNextStep.lineContinueCheck', GO_ON()), background.refillSends === true ? t('pagesReadyTab.closedNoteAuto') : ''].filter(Boolean).join(' ');
// A325: after the person's "No, it wasn't" (lib/not-sent.js) the card says that, what is kept and that the next Send is theirs.
const saidNo = background => background.reason === 'not_sent';   // words-ok: our own hand-off reason id
const closedNote = (card, background) => {
  if (card.kind === 'check') return checkWords(background);
  return saidNo(background) && background.kept === true ? t('pagesReadyTab.notSentNote', GO_ON()) : closedWords(background, 'pagesReadyTab.closedNote');
};
const closedCard = (card, background, cancelling) => ({kind: 'closed', was: card.kind, kept: background.kept === true, live: false, title: t(saidNo(background) ? 'pagesReadyTab.notSentTitle' : 'pagesReadyTab.closedTitle'), meta: '', pill: pillOf(background, cancelling), tone: 'warn', frame: '',
  note: closedNote(card, background), input: false, filling: '', submit: null, marks: false});

// A closed form's questions (pages/asked-list.js draws them with an answer box).
const unnamed = label => /^\d+ more fields?$/.test(label);   // session-needs.js's marker for fields the page did not name: there is nothing to ask about them

/** Pure: the named questions a form state (session-needs.js reviewStates: pending, else missing labels) still left, each once, in its order. */
export function closedQuestions(state) {
  const seen = new Set((state?.manual || []).map(label => label.toLowerCase())), personOnly = new Set((state?.personalChoices || []).map(keyOf));
  return (state?.pending || state?.missing || []).map(label => String(label || '').replace(/^\s*\*\s*|\s*\*\s*$/g, '').trim())
    .filter(label => label && !unnamed(label) && !isFileQuestion(label) && !isSecretQuestion(label) && !personOnly.has(keyOf(label)))
    .filter(label => !seen.has(label.toLowerCase()) && seen.add(label.toLowerCase()));
}

/**
 * Pure: what the card says for a session's background state and the page's latest facts (null until read).
 * `asks`: how many named questions the form still asks (closedQuestions): a closed card or one with fields left then offers Continue filling.
 * `open`: how many of them a closed form's drawer still has an empty box for (application-state.js openHere): its button says Answer until there is none; `left`: those and the ones only its page can take (leftClosed), the number its title says.
 * `takes`: false when this open page takes no answer from the app (answers-in-page.js): its questions are then only named (`names`) and finished on the page, never typed into boxes nothing reads.
 * `linkOff`: `formsOpen.linkOff` ({port, code}) when the app's own connection for the extension is closed; `inWindow`: the session moved into a form window; `closed`: the page check found no page.
 * `stuck`: the session's own ending (item.stuck), the title of a card whose form was never found.
 * -> {kind: waiting|unsure|linkedin|posting|unread|noform|filling|countdown|check|review|ready|served|window|closed|receipt, live (the page exists: draw its picture), title, meta, pill: [text, tone], tone, frame: ''|'warn'|'good', note, input, filling, submit: {on, hint}|null, marks; was: the kind a closed card replaced}
 * Invariant: Submit is on only in Ready to submit: the form judge's ready stands AND the page has no required field empty (main checks both again at the press).
 */
export function liveCard(background = {}, facts = null, options = {}) {
  if (background.state === 'receipt_confirmed') return {kind: 'receipt', live: false, title: t('pagesApplying.receiptConfirmed'), meta: '', pill: null, tone: 'good',
    note: t(background.receiptWriteFailed ? 'pagesApplying.receiptSaveFailed' : 'pagesApplying.receiptSaving'), input: false, frame: '', filling: '', submit: null, marks: false};
  const card = cardOf(background, facts, options);
  // A form from Ready to send says that stage in its pill, whatever it waits on (owner, 18 Dec 2026, via coordinator 27, "Only forward"): never "Needs you" beside its Ready to send row.
  // `later`: the person's own Send comes after what is left, so the footer shows it, off; Full automation sends by itself, and after a Send there is none to wait for.
  const later = background.mode !== 'auto' && !background.submittedAt;
  return {...card, ...(later ? {later} : {}), ...(wasReady(background) && card.pill ? {pill: [t('pagesPipeline.ready'), 'neutral']} : {})};
}
/** Pure: the card of the application `item` (`pageOpen`: the drawer found the hidden page of a reopening form open, so it offers Watch live); the drawer passes what its open page said (`facts`, `closed`), a row of the list what it knows, so both read one state. */
export const sessionCard = (item, {facts = null, asks = 0, open = 0, left, closed = false, linkOff = null, pageOpen = false, check = false, count = null} = {}) => liveCard(item.background || {}, facts, {asks, open, left, check, count, note: item.note || '', stuck: item.stuck, linkOff, cancelling: !!item.cancelling,
  inWindow: item.stage === 'window', closed, pageOpen, takes: answersInPage(item)});
/** A closed card that still asks: the questions left in its title, and words that name the button it shows (A140). */
const askingClosed = (closed, background, {asks, open = 0, left = asks}) => ({...closed, asks, open, title: left ? t('pagesPipeline.asksClosedTitle', {count: left}) : closed.title,
  note: closedWords(background, open ? 'pagesPipeline.asksNoteClosedOpen' : 'pagesPipeline.asksNoteClosed')});
/** The card for a session's state, before liveCard words its pill: a gone page, questions to ask, or the page as it stands. */
/** The card of a form whose site check is still open before any Send (A166): the check first, the questions left listed under it (`names`). */
// Why (30 Dec 2026, JOBADABRA-APP-7B): a `full` card means "nothing left, only Send"; with a check standing that is not so, and its Send hint is gone, so the mark goes too.
const checkOnForm = ({full, ...card}, auto, asks, takes) => ({...card, kind: 'check', live: true, title: t('helperFlow.checkAfterSendTitle'), tone: 'warn', frame: 'warn',
  note: t(auto ? 'helperFlow.checkOnFormNoteAuto' : 'helperFlow.checkOnFormNote'), input: true, submit: null, marks: false, ...(asks ? {names: asks, ...(takes ? {answers: true} : {})} : {})});
/** A card that only gains the questions the form still asks, or null. */
function namedCard(card, background, asks, options) {
  if (!asks) return null;
  if (card.kind === 'unsure' && pressedForm(background)) return {...card, names: asks};   // Codex on #5087: the drawer names what the form still asks (names only: the page takes the answer, the person's own Send comes after)
  if (card.kind === 'served' && card.saved) return {...card, asks, open: options.open || 0};   // A333: the questions our servers named are asked under its own words, each with a box (pages/asked-list.js)
  return null;
}
function cardOf(background, facts, options) {
  const card = openCard(background, facts, options), asks = options.asks || 0;
  const named = namedCard(card, background, asks, options);
  if (named) return named;
  if (background.state === 'submitting') return card;   // never "closed, nothing sent yet, Fill it again", nor questions: its Submit is out, and only the site's reply or the person settles it
  if (GONE_KINDS.has(card.kind) && (options.closed || formGone(background))) {
    const closed = closedCard(card, background, !!options.cancelling);
    // Why-changed: a closed form from Ready to send offered only Open in my browser (18 Dec 2026) — owner, 21 Dec 2026: "We should never have to 'Open in my browser'". It goes on here like any other and keeps its place in Ready to send.
    return asks && card.kind !== 'check' && !wasReady(background) ? askingClosed(closed, background, options) : closed;
  }
  // Why (A166, owner live on 0.9.89, 22 Dec 2026: "the 'Click you are a human' not showed/detected in the drawer"): a site's check on the form before any Send is the drawer's first step, in
  // the owner's approved words ("Solve the site’s check"), on the live page; the questions left stay under it, with their controls where the held page takes answers (A195, 22 Dec 2026: names alone left nothing to answer with), and the form is never ready while it stands.
  if (options.check && !background.submittedAt && ['review', 'ready'].includes(card.kind)) return checkOnForm(card, background.mode === 'auto', asks, options.takes);
  // Why (owner, 18 Dec 2026, AskUserQuestion "Build Continue filling"; mockup board 4): a held page with fields left and named questions asks them in the drawer, one main button to the next one (owner, 19 Dec 2026, "Build it (Recommended)"); Show it waits in the ⋯.
  // Codex review on #4903: the page's facts come only once the live preview opens, so a held form asks its named questions before them (card.show waits on the facts).
  // Why (27, 19 Dec 2026): Full automation sends by itself once nothing is left, so the panel says it before the last answer.
  if (asks && card.kind === 'review' && options.takes === false) return {...card, names: asks, ...(card.step ? {} : {step: 'finishForm', title: t('helperFlow.youFinish', {count: asks})})};   // Codex review on #5006: a run stopped part-way, or a filled form with a field emptied since
  const auto = background.mode === 'auto';
  return asks && card.kind === 'review' ? {...card, asks, title: t(auto ? 'pagesPipeline.asksThenAuto' : 'pagesPipeline.asksThenSend', {count: asks}), note: t(auto ? 'pagesPipeline.asksNoteAuto' : 'pagesPipeline.asksNote')} : card;
}
/** The words of a Send with no confirmation: the site refused it (spam, a check it could not verify, or plainly), kept the form open, or said nothing. */
const REFUSED_NOTES = {spam: 'pagesApplying.spamNote', check_failed: 'pagesApplying.checkFailedNote'};
const pressNoteKey = (background, refused, form) => (refused ? REFUSED_NOTES[afterPressOf(background)] || 'pagesApplying.refusedNote' : form ? 'pagesApplying.formStillNote' : 'pagesApplying.verifyHelp');

/** The title and what to do for a site's check: after the Send it goes on from the check, so no Submit is asked of the person (A148); before it, the person's own Submit follows or the run goes on. */
function liveCheckWords(background) {
  if (background.submittedAt) return {title: t('helperFlow.checkAfterSendTitle'), note: t('helperFlow.checkAfterSendNote'), submit: null};
  const title = t('helperFlow.botNeedsYou');
  return goesOnAfterCheck(background) ? {title, note: t('helperFlow.checkThenGoesOn'), submit: null} : {title, note: t('helperFlow.solveBotYourself'), submit: {on: false, hint: t('helperFlow.afterBotSubmit')}};
}

// Why (2026-10-28, owner: "Finish the 'Full automation' flow"; A176, owner's words, 22 Dec 2026): Full automation waits before it presses Submit; the person sees the clock and can Stop, and Stop keeps the filled
// form for them (a hand-off), never discards it. While their cursor is still in a field they typed in there is no clock to show: the card says what it waits for.
function countdownCard(background, now, cancelling) {
  const left = countdownLabel(background.dueAt, now() + (background.waitClockOffset || 0));
  const title = background.sendHold ? t('helperFlow.heldTitle') : background.typing ? t('helperFlow.typingTitle') : left ? t('helperFlow.submittingIn', {left}) : t('helperFlow.submittingNow');
  return {kind: 'countdown', live: true, title, meta: t('helperFlow.everyCheckPassed'), pill: pillOf(background, cancelling), tone: 'info', frame: '', stop: true,
    note: t(background.sendHold === 'moving' ? 'helperFlow.heldCardMoving' : background.sendHold ? 'helperFlow.heldCard' : background.typing ? 'helperFlow.typingNote' : 'helperFlow.submitTimerNote'), input: false, filling: '', submit: null, marks: false};
}

// The check card's line: when the form was filled before the page asked, or only that it asked.
const askedMeta = filled => (filled ? t('helperFlow.filledThenAsked', {time: filled}) : t('helperFlow.pageAsked'));
// 3/4: a job at a check in Jobadabra's own browser (own-browser-card.js) comes first in openCard's chain.
function openCard(background, facts, {note = '', at = clock, now = Date.now, linkOff = null, cancelling = false, inWindow = false, stuck = '', pageOpen = false, count = null} = {}) {
  const left = facts ? facts.left.length : count?.total > 0 && !count.left ? 0 : null, filled = at(background.readyAt);
  // A form filled again after a Submit with no result keeps asking; it has no page yet, so no picture (lib/unsure-restore.js).
  if (background.state === 'queued' && background.unsurePress) return {...unsureCard(background, cancelling), live: false};
  // Why (2026-10-28, owner screenshot: Air France, queued behind GLOCK, drew "Filling" and a broken picture): a queued job has no page yet, so no picture is asked for (waitingCard: live false).
  // Why (30 Oct 2026, owner's demo: cards stuck with no reason; A95, 22 Dec 2026: only a reopening one may offer Watch live, via `pageOpen`): with the app's connection closed (`formsOpen.linkOff`) the hidden browser's extension is never told to start, so a queued job is worded as waiting on the connection, not on the job before it; its pill is the session's one label (session-state.js sessionLabel, 8 Nov 2026), Cancel all included.
  if (background.state === 'queued') return waitingCard(background, linkOff, cancelling, pageOpen);
  const there = ownBrowserCard(background, {pill: pillOf(background, cancelling), meta: askedMeta(filled)}) || handedCard(background, cancelling) || linkedinCard(background, cancelling, now) || postingGoneCard(background, cancelling, note) || unreadCard(background, cancelling) || kitUnreadCard(background, cancelling) || noFormCard(background, {cancelling, note, stuck});
  if (there) return there;
  // A form an earlier version moved into a visible browser of its own (gone 21 Dec 2026, lib/live-window.js): no page here any more, the person sends it there.
  if (inWindow) return {kind: 'window', live: false, title: t('helperFlow.inWindowTitle'), meta: '', pill: null, tone: 'info', frame: '', note: t('helperFlow.inWindowNote'), input: false, filling: '', submit: null, marks: false};
  if (background.state === 'waiting_to_submit') return countdownCard(background, now, cancelling);
  if (FILLING.has(background.state)) {
    return {kind: 'filling', live: true, title: t('helperFlow.fillingApplication'), meta: t('helperFlow.liveBrowserHidden'), pill: pillOf(background, cancelling, {fields: facts?.fields ? {done: facts.filled, of: facts.fields} : null}),
      tone: 'info', frame: '', note: t('helperFlow.watchWhileFilling'), input: false, filling: facts?.active || '', submit: null, marks: false};
  }
  if (HANDOFF.has(background.state) && /^captcha_/.test(background.reason || '')) {   // words-ok: our own hand-off reason id, not page knowledge
    return {kind: 'check', live: true, ...liveCheckWords(background), meta: filled ? t('helperFlow.filledThenAsked', {time: filled}) : t('helperFlow.pageAsked'), pill: pillOf(background, cancelling), tone: 'warn', frame: 'warn', input: true, filling: '', marks: true};
  }
  if (background.state === 'ready_for_review' && left === 0) {
    return {kind: 'ready', live: true, title: t('helperState.readySubmit'), meta: t('helperFlow.requiredFilled'), pill: pillOf(background, cancelling, {ready: true}), tone: 'good', frame: 'good',
      note: t('helperFlow.submitIsYou'), input: true, filling: '', submit: {on: true, hint: ''}, marks: false};
  }
  return reviewCard(background, facts, {left, filled, note, cancelling, count});   // A98: the panel's one count, when its report carries it, is the drawer's N of M
}

/** A card that asks something (liveCard `asks`): Send, off until nothing is left, or Continue on a closed form with nothing left to answer here; the rest waits in the ⋯ (owner, 19 Dec 2026, "Build it (Recommended)" on the render). */
const laterRow = card => (card.later ? ['sendLater'] : []);
const askButtons = (card, window) => {
  const held = card.kind === 'review';   // the page is still open: Show it (and Show in a window) can open it
  return {row: held ? laterRow(card) : [card.open ? 'answerHere' : 'continueFilling'], menu: [...(held ? ['showIt'] : []), ...(held && window ? ['showWindow'] : []), ...(held ? ['openBrowser'] : []), 'skip']};
};

// The kinds whose buttons never depend on anything else. One button, never two ways to choose from (owner, 20 Dec 2026, via coordinator 27: the next step is "very clear at any point").
// Why-changed: Open in my browser waited in a closed form's ⋯ — owner, 21 Dec 2026: it "opens the session from scrtach. We never want to reset a sessions."
// A refused application is not asked "was it sent?": the person looks at it, or says it was not sent (A88).
const KIND_BUTTONS = {
  receipt: () => ({row: [], menu: []}),
  waiting: () => ({row: ['stop'], menu: []}), unsure: card => ({row: card.refused ? ['lookAtForm', 'wasNotSent'] : ['unsure'], menu: []}), posting: () => ({row: ['removeJob'], menu: []}), unread: () => ({row: ['cancelRun'], menu: []}), noform: () => ({row: ['openBrowser'], menu: ['skip']}), window: () => ({row: ['sent'], menu: ['skip']}),
  linkedin: card => (card.paused ? {row: ['renewLinkedin'], menu: ['openBrowser', 'skip']} : {row: ['fillAgain'], menu: ['renewLinkedin', 'openBrowser', 'skip']}),
  closed: () => ({row: ['fillAgain'], menu: ['skip']}), kit: () => ({row: ['fillAgain'], menu: ['skip']}),
  held: card => ({row: card.row, menu: card.status.working ? [] : ['skip']}),   // a form our server keeps open (held-card.js)
};

/** The action row of a card with no list of its own: the app's Stop, the page's Submit, the one way on named after its step, or the Send that waits. */
function stepRow(card) {
  const row = card.kind === 'filling' || card.stop ? ['stop'] : card.submit?.on ? ['submit'] : card.submit?.hint && !card.show ? ['hint'] : [];
  // The way on named after its step (next-step.js); each opens the live page large. The hint beside it says how it is sent after that.
  const step = card.kind === 'check' ? 'solveCheck' : card.kind === 'review' ? card.step : '';
  // Why-changed: the footer said Answer, Finish the form or Solve the check beside the same thing above it — owner, 23 Dec 2026, on the pictures, via coordinator 27, "Yes, build it (Recommended)": each open item has one place and one
  // button (its row, or the live view a check opens by itself), and the footer is Send, off until nothing is left. A form with fields left that no row names keeps its one way in here: finishForm.
  if (step === 'signIn') row.length = 0;   // nothing to submit before the sign-in
  if (step === 'solveCheck' || (step === 'finishForm' && card.names)) row.splice(0, row.length, ...laterRow(card));
  else if (step) row.unshift(step);
  return row;
}

/**
 * Pure: the drawer's buttons for a card, by name, where each one goes: `row` (the action row, the first one primary) or `menu` (the drawer's ⋯). `window`: Show in a window is offered here.
 * Names: removeJob, cancelRun, signIn, finishForm, renewLinkedin, stop, submit, sendLater, hint, showIt, sent, unsure, lookAtForm, wasNotSent, fillAgain, answerHere, continueFilling, openBrowser, skip, showWindow. pages/session-live.js renderLive draws exactly these.
 * Why (27, 18 Dec 2026: "every drawer state the text names a button for actually renders that button"): one pure list, so a test reads each card's words against its buttons.
 */
export function liveButtons(card, {window = false} = {}) {
  if ((card.saved && !card.asks) || card.empty) return {row: ['fillAgain'], menu: ['skip']};   // one that names questions (A333) asks first: Answer, then Continue (owner, 24 Dec 2026, on the picture)
  if (card.asks) return askButtons(card, window);
  if (KIND_BUTTONS[card.kind]) return KIND_BUTTONS[card.kind](card);
  const row = stepRow(card);
  const menu = [];
  // Open in my browser: the one way on of a form our servers filled; for any other card it waits in the ⋯ (owner, 17 Dec 2026: "only the most relevant shows, the rest is hidden").
  (card.kind === 'served' ? row : menu).push('openBrowser');
  if (card.kind !== 'filling' && !card.stop) menu.push('skip');
  if (window && (card.step === 'finishForm' || card.step === 'signIn')) menu.unshift('showWindow');   // by the step, which a row knows before the page's facts, so the drawer and the row offer it alike
  return {row, menu};
}

// Whether a solved check lets the app's own run fill on (main's lib/check-resume.js wentOn, which decides it): then nothing sends the person to the page's Submit (#5127's words).
const goesOnAfterCheck = background => !!background.manualOverride && !background.submittedAt && (background.check?.again || 0) < 2;

/** Pure: a press at (x, y) on a picture drawn at `box` ({left, top, width, height}) -> the page's own CSS pixels, for a viewport of w × h. */
export const toPage = (x, y, box, w, h) => ({x: Math.round(((x - box.left) / box.width) * w), y: Math.round(((y - box.top) / box.height) * h)});
/** Pure: a key event -> the live view's key message ({t: 'key', key, text, code, up}); text only for what types a character. */
export const keyMessage = (event, up = false) => ({t: 'key', key: event.key, code: event.keyCode || undefined, up,
  text: up ? undefined : event.key === 'Enter' ? '\r' : event.key.length === 1 ? event.key : undefined});
